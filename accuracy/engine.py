"""Stockfish UCI wrapper. MultiPV=2, evaluations normalized to side to move."""

from __future__ import annotations

from dataclasses import dataclass, field

import chess
import chess.engine

from .metrics import MATE_CP, mate_to_cp, win_percent


@dataclass
class Line:
    cp: float
    win: float
    mate: int | None
    pv: list[chess.Move]

    @property
    def uci(self) -> str | None:
        return self.pv[0].uci() if self.pv else None


@dataclass
class PositionEval:
    """One position, side-to-move perspective."""

    cp: float
    win: float
    mate: int | None
    lines: list[Line] = field(default_factory=list)

    @property
    def best(self) -> Line | None:
        return self.lines[0] if self.lines else None


class StockfishEngine:
    """Thin context-managed wrapper around ``chess.engine.SimpleEngine``."""

    def __init__(
        self,
        path: str,
        *,
        depth: int = 18,
        movetime: float | None = None,
        threads: int = 1,
        hash_mb: int = 256,
    ) -> None:
        self.depth = depth
        self.movetime = movetime
        self.engine = chess.engine.SimpleEngine.popen_uci(path)
        try:
            self.engine.configure({"Threads": threads, "Hash": hash_mb})
        except chess.engine.EngineError:
            pass
        self.name = self.engine.id.get("name", "Stockfish")

    def __enter__(self) -> "StockfishEngine":
        return self

    def __exit__(self, *_exc) -> None:
        self.close()

    def close(self) -> None:
        self.engine.quit()

    def _limit(self) -> chess.engine.Limit:
        if self.movetime is not None:
            return chess.engine.Limit(time=self.movetime)
        return chess.engine.Limit(depth=self.depth)

    def analyse(self, board: chess.Board) -> PositionEval:
        """Search ``board`` with MultiPV=2; scores are side-to-move POV."""
        if board.is_checkmate():
            return PositionEval(cp=-MATE_CP, win=0.0, mate=None)
        if board.is_game_over():
            return PositionEval(cp=0.0, win=50.0, mate=None)

        infos = self.engine.analyse(board, self._limit(), multipv=2)
        lines: list[Line] = []
        for info in infos:
            pov = info["score"].pov(board.turn)
            mate = pov.mate()
            cp = mate_to_cp(mate) if mate is not None else float(pov.score())
            lines.append(
                Line(
                    cp=cp,
                    win=win_percent(cp),
                    mate=mate,
                    pv=list(info.get("pv", [])),
                )
            )

        # MultiPV is already ordered, but mate conversion keeps that true.
        lines.sort(key=lambda line: line.cp, reverse=True)
        if not lines:
            return PositionEval(cp=0.0, win=50.0, mate=None)
        best = lines[0]
        return PositionEval(cp=best.cp, win=best.win, mate=best.mate, lines=lines)
