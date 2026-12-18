"""Lichess-style move accuracy and annotation for PGN games.

Public entry points:
    analyze_game(game, engine) -> Report
    StockfishEngine(path, depth=18) -> engine wrapper
"""

from .analyze import MoveRecord, Report, analyze_game
from .engine import PositionEval, StockfishEngine
from .metrics import (
    MATE_CP,
    SYMBOLS,
    classify,
    game_accuracy,
    harmonic_mean,
    is_sacrifice,
    mate_to_cp,
    move_accuracy,
    win_percent,
)

__all__ = [
    "MATE_CP",
    "SYMBOLS",
    "MoveRecord",
    "PositionEval",
    "Report",
    "StockfishEngine",
    "analyze_game",
    "classify",
    "game_accuracy",
    "harmonic_mean",
    "is_sacrifice",
    "mate_to_cp",
    "move_accuracy",
    "win_percent",
]
