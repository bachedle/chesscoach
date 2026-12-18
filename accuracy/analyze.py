"""Turn a PGN game into per-move annotations and game accuracy."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field

import chess
import chess.pgn

from .engine import PositionEval, StockfishEngine
from .metrics import (
    SYMBOLS,
    classify,
    game_accuracy,
    is_sacrifice,
    move_accuracy,
    win_percent,
)


@dataclass
class MoveRecord:
    ply: int
    move_number: int
    color: str
    san: str
    uci: str
    eval_before_cp: float
    eval_after_cp: float
    win_before: float
    win_after: float
    win_diff: float
    accuracy: float
    classification: str
    symbol: str
    best_uci: str | None
    best_san: str | None
    pv_gap: float | None
    sacrifice: bool


@dataclass
class Report:
    white_accuracy: float | None
    black_accuracy: float | None
    moves: list[MoveRecord]
    players: dict[str, str | None]
    result: str | None
    engine: dict[str, object] = field(default_factory=dict)

    def to_dict(self) -> dict:
        return {
            "white_accuracy": _round(self.white_accuracy),
            "black_accuracy": _round(self.black_accuracy),
            "players": self.players,
            "result": self.result,
            "engine": self.engine,
            "moves": [_record_dict(move) for move in self.moves],
        }


def _round(value: float | None, digits: int = 2) -> float | None:
    return None if value is None else round(float(value), digits)


def _record_dict(record: MoveRecord) -> dict:
    data = asdict(record)
    for key in ("eval_before_cp", "eval_after_cp"):
        data[key] = _round(data[key], 1)
    for key in ("win_before", "win_after", "win_diff", "accuracy", "pv_gap"):
        data[key] = _round(data[key])
    return data


def _header_name(headers, key: str) -> str | None:
    value = (headers.get(key) or "").strip()
    return value if value and value != "?" else None


def analyze_game(
    game: chess.pgn.Game,
    engine: StockfishEngine,
) -> Report:
    """Analyze every ply. Each position is searched once and cached.

    The position after ply N is the position before ply N+1, so a cache
    halves the number of engine searches without changing the result.
    """
    cache: dict[str, PositionEval] = {}

    def evaluate(board: chess.Board) -> PositionEval:
        key = board.fen()
        if key not in cache:
            cache[key] = engine.analyse(board)
        return cache[key]

    records: list[MoveRecord] = []
    board = game.board()

    for node in game.mainline():
        move = node.move
        before = board.copy(stack=False)
        before_eval = evaluate(before)
        if before_eval.best is None:
            break  # terminal or malformed continuation

        best_line = before_eval.best
        best_move = best_line.uci
        best_san = before.san(best_line.pv[0]) if best_line.pv else None

        mover = before.turn
        color = "white" if mover == chess.WHITE else "black"

        board.push(move)
        after = board.copy(stack=False)
        after_eval = evaluate(after)

        # before_eval is mover POV; after_eval is opponent POV.
        eval_before = before_eval.cp
        eval_after = -after_eval.cp
        win_before = win_percent(eval_before)
        win_after = win_percent(eval_after)
        win_diff = win_before - win_after

        pv_gap = None
        if len(before_eval.lines) >= 2:
            pv_gap = max(
                0.0,
                before_eval.lines[0].win - before_eval.lines[1].win,
            )

        pv = after_eval.best.pv if after_eval.best else []
        sacrifice = is_sacrifice(before, move, after, pv, mover)

        verdict = classify(
            win_diff=win_diff,
            is_best=best_move == move.uci(),
            pv_gap=pv_gap,
            win_before=win_before,
            win_after=win_after,
            sacrifice=sacrifice,
        )

        records.append(
            MoveRecord(
                ply=node.ply(),
                move_number=before.fullmove_number,
                color=color,
                san=before.san(move),
                uci=move.uci(),
                eval_before_cp=eval_before,
                eval_after_cp=eval_after,
                win_before=win_before,
                win_after=win_after,
                win_diff=win_diff,
                accuracy=move_accuracy(win_before, win_after),
                classification=verdict,
                symbol=SYMBOLS[verdict],
                best_uci=best_move,
                best_san=best_san,
                pv_gap=pv_gap,
                sacrifice=sacrifice,
            )
        )

    headers = game.headers
    return Report(
        white_accuracy=game_accuracy(records, "white"),
        black_accuracy=game_accuracy(records, "black"),
        moves=records,
        players={
            "white": _header_name(headers, "White"),
            "black": _header_name(headers, "Black"),
        },
        result=(headers.get("Result") or None),
        engine={
            "name": engine.name,
            "depth": engine.depth,
            "movetime": engine.movetime,
            "multipv": 2,
        },
    )
