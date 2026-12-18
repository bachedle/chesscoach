"""Command-line entry point: PGN file + Stockfish binary -> table + JSON."""

from __future__ import annotations

import argparse
import json
import os
import sys

import chess.engine
import chess.pgn

from .analyze import Report, analyze_game
from .engine import StockfishEngine


def _eval_text(cp: float) -> str:
    return f"{cp:+.0f}"


def print_table(report: Report) -> None:
    engine = report.engine
    limit = (
        f"movetime {engine['movetime']}s"
        if engine.get("movetime")
        else f"depth {engine['depth']}"
    )
    print(f"{engine['name']} · {limit} · MultiPV {engine['multipv']}")
    if report.players["white"] or report.players["black"]:
        print(
            f"{report.players['white'] or 'White'} vs "
            f"{report.players['black'] or 'Black'} · {report.result or '?'}"
        )
    print()

    header = (
        f"{'#':>3}  {'Side':<5}  {'SAN':<9}  {'EvalB':>6}  {'EvalA':>6}  "
        f"{'WinB':>5}  {'WinA':>5}  {'Acc%':>5}  {'Class':<11}  Sym"
    )
    print(header)
    print("-" * len(header))
    for move in report.moves:
        print(
            f"{move.move_number:>3}  {move.color.capitalize():<5}  "
            f"{move.san:<9}  {_eval_text(move.eval_before_cp):>6}  "
            f"{_eval_text(move.eval_after_cp):>6}  "
            f"{move.win_before:5.1f}  {move.win_after:5.1f}  "
            f"{move.accuracy:5.1f}  {move.classification:<11}  {move.symbol}"
        )

    print()
    white = "n/a" if report.white_accuracy is None else f"{report.white_accuracy:.2f}%"
    black = "n/a" if report.black_accuracy is None else f"{report.black_accuracy:.2f}%"
    print(f"White accuracy: {white}")
    print(f"Black accuracy: {black}")
    print("Eval columns: centipawns, mover's perspective; mate = ±(10000 - |N|*10).")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m accuracy",
        description="Score a PGN with Lichess-style win probability and accuracy.",
    )
    parser.add_argument("pgn", help="PGN file to analyze")
    parser.add_argument(
        "--stockfish",
        default=os.environ.get("STOCKFISH_PATH", "stockfish"),
        help="Stockfish binary (default: $STOCKFISH_PATH or 'stockfish')",
    )
    parser.add_argument(
        "--depth",
        type=int,
        default=18,
        help="search depth per position (default: 18; spec range 18-20)",
    )
    parser.add_argument(
        "--movetime",
        type=float,
        default=None,
        help="seconds per position; overrides --depth when set",
    )
    parser.add_argument("--threads", type=int, default=1)
    parser.add_argument("--hash", type=int, default=256, dest="hash_mb")
    parser.add_argument(
        "--json",
        dest="json_path",
        default=None,
        help="write JSON here; '-' prints JSON instead of the table",
    )
    args = parser.parse_args(argv)

    try:
        with open(args.pgn, encoding="utf-8") as handle:
            game = chess.pgn.read_game(handle)
    except OSError as error:
        parser.error(str(error))

    if game is None or not any(True for _ in game.mainline()):
        parser.error("no moves found in PGN")
    if game.errors:
        print(f"warning: PGN parse issues: {game.errors}", file=sys.stderr)

    try:
        with StockfishEngine(
            args.stockfish,
            depth=args.depth,
            movetime=args.movetime,
            threads=args.threads,
            hash_mb=args.hash_mb,
        ) as engine:
            report = analyze_game(game, engine)
    except (chess.engine.EngineError, OSError) as error:
        print(
            f"error: could not use Stockfish at {args.stockfish!r}: {error}",
            file=sys.stderr,
        )
        return 2

    payload = report.to_dict()
    if args.json_path == "-":
        print(json.dumps(payload, indent=2))
    else:
        print_table(report)
        if args.json_path:
            with open(args.json_path, "w", encoding="utf-8") as handle:
                json.dump(payload, handle, indent=2)
                handle.write("\n")
            print(f"\nJSON written to {args.json_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
