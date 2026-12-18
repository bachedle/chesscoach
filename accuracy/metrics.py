"""Pure math for Lichess-style accuracy. No engine, no I/O.

All win percentages are 0..100 from the perspective of the player being
scored. Centipawns are also that player's perspective.
"""

from __future__ import annotations

import math
import statistics

import chess

MATE_CP = 10_000.0

# Classification cut-offs are win-percentage points lost (ΔWin%), not
# expected points.  ΔEP = win_diff / 100 is the same number / 100.
BEST_EPS = 0.005
EXCELLENT_MAX = 2.0
GOOD_MAX = 5.0
INACCURACY_MAX = 10.0
MISTAKE_MAX = 20.0
GREAT_GAP = 10.0
BRILLIANT_MAX_DIFF = 1.0
BRILLIANT_WIN_BEFORE_MAX = 90.0
BRILLIANT_WIN_AFTER_MIN = 55.0
SACRIFICE_MIN_DROP = 1.0

SYMBOLS = {
    "brilliant": "!!",
    "great": "!",
    "best": "",
    "excellent": "",
    "good": "",
    "inaccuracy": "?!",
    "mistake": "?",
    "blunder": "??",
}

PIECE_VALUES = {
    chess.PAWN: 1.0,
    chess.KNIGHT: 3.0,
    chess.BISHOP: 3.0,
    chess.ROOK: 5.0,
    chess.QUEEN: 9.0,
    chess.KING: 0.0,
}


def mate_to_cp(mate: int | None) -> float | None:
    """Convert a mate score to a signed centipawn equivalent.

    ``#1`` -> +9990, ``#-1`` -> -9990, ``#0`` (already mate) -> +10000.
    """
    if mate is None:
        return None
    if mate == 0:
        return MATE_CP
    return math.copysign(MATE_CP - abs(mate) * 10.0, mate)


def win_percent(cp: float) -> float:
    """Lichess sigmoid: centipawns -> win probability in [0, 100]."""
    cp = max(-MATE_CP, min(MATE_CP, float(cp)))
    return 50.0 + 50.0 * (2.0 / (1.0 + math.exp(-0.00368208 * cp)) - 1.0)


def move_accuracy(win_before: float, win_after: float) -> float:
    """Per-move accuracy. A move that does not lose win% scores 100."""
    if win_after >= win_before:
        return 100.0
    win_diff = win_before - win_after
    accuracy = 103.1668 * math.exp(-0.04354 * win_diff) - 3.1669
    return max(0.0, min(100.0, accuracy))


def classify(
    *,
    win_diff: float,
    is_best: bool = False,
    pv_gap: float | None = None,
    win_before: float = 50.0,
    win_after: float = 50.0,
    sacrifice: bool = False,
) -> str:
    """Classify one move from its win-percentage loss and context."""
    best = is_best or win_diff <= BEST_EPS

    brilliant = (
        (best or win_diff <= BRILLIANT_MAX_DIFF)
        and sacrifice
        and win_before < BRILLIANT_WIN_BEFORE_MAX
        and win_after >= BRILLIANT_WIN_AFTER_MIN
    )
    if brilliant:
        return "brilliant"

    if best and pv_gap is not None and pv_gap >= GREAT_GAP:
        return "great"
    if best:
        return "best"

    if win_diff <= EXCELLENT_MAX:
        return "excellent"
    if win_diff <= GOOD_MAX:
        return "good"
    if win_diff <= INACCURACY_MAX:
        return "inaccuracy"
    if win_diff <= MISTAKE_MAX:
        return "mistake"
    return "blunder"


def harmonic_mean(values: list[float]) -> float | None:
    """Harmonic mean, with a zero-safe convention.

    A zero accuracy makes the harmonic mean zero (the move cannot be
    averaged away), and an empty list returns None.
    """
    if not values:
        return None
    if any(value <= 0.0 for value in values):
        return 0.0
    return len(values) / sum(1.0 / value for value in values)


def _field(record, name: str):
    return record[name] if isinstance(record, dict) else getattr(record, name)


def game_accuracy(
    records,
    color: str,
    *,
    window_min: int = 2,
    window_max: int = 8,
    min_weight: float = 0.5,
) -> float | None:
    """Volatility-weighted accuracy for one side.

    Sliding windows over that side's own moves; a move is weighted by the
    standard deviation of Win% inside its window, clamped to ``min_weight``.
    Final score is the mean of the weighted arithmetic mean and the harmonic
    mean, as specified.
    """
    side = [record for record in records if _field(record, "color") == color]
    if not side:
        return None

    accuracies = [float(_field(record, "accuracy")) for record in side]
    wins = [float(_field(record, "win_before")) for record in side]
    count = len(accuracies)

    window = max(window_min, min(window_max, math.ceil(count / 10)))
    half = window // 2

    weights = []
    for index in range(count):
        low = max(0, index - half)
        high = min(count, index + half + 1)
        chunk = wins[low:high]
        deviation = statistics.pstdev(chunk) if len(chunk) > 1 else 0.0
        weights.append(max(min_weight, deviation))

    weighted = sum(a * w for a, w in zip(accuracies, weights)) / sum(weights)
    harmonic = harmonic_mean(accuracies)
    return (weighted + harmonic) / 2.0


def material(board: chess.Board, color: chess.Color) -> float:
    """Piece value owned by ``color`` (kings are zero)."""
    return sum(
        PIECE_VALUES[piece.piece_type]
        for piece in board.piece_map().values()
        if piece.color == color
    )


def material_balance(board: chess.Board, color: chess.Color) -> float:
    return material(board, color) - material(board, not color)


def leaves_piece_hanging(
    board: chess.Board,
    move: chess.Move,
    color: chess.Color,
    captured_value: float = 0.0,
) -> bool:
    """SEE-lite: did the moved piece land en prise for less than it won?

    ``board`` is the position after the move. A piece attacked by a cheaper
    piece, or by anything when undefended, counts as hanging. If the move
    captured something of equal or greater value it is a trade, not a
    sacrifice.
    """
    piece = board.piece_at(move.to_square)
    if piece is None or piece.color != color or piece.piece_type == chess.KING:
        return False
    value = PIECE_VALUES[piece.piece_type]
    if value <= captured_value:
        return False

    attackers = board.attackers(not color, move.to_square)
    if not attackers:
        return False
    defenders = board.attackers(color, move.to_square)
    if not defenders:
        return True

    non_king = [
        square
        for square in attackers
        if board.piece_at(square).piece_type != chess.KING
    ]
    if not non_king:
        return False  # only the king attacks, and the piece is defended
    cheapest = min(
        PIECE_VALUES[board.piece_at(square).piece_type] for square in non_king
    )
    return cheapest < value


def is_sacrifice(
    before: chess.Board,
    move: chess.Move,
    after: chess.Board,
    pv: list[chess.Move] | tuple[chess.Move, ...] = (),
    color: chess.Color = chess.WHITE,
    min_drop: float = SACRIFICE_MIN_DROP,
) -> bool:
    """Material drop over the played move plus up to two PV plies.

    Also catches a piece left hanging when the opponent declines the
    material in the engine's PV.
    """
    before_balance = material_balance(before, color)
    lowest = material_balance(after, color)

    probe = after.copy(stack=False)
    for reply in list(pv)[:2]:
        if not probe.is_legal(reply):
            break
        probe.push(reply)
        lowest = min(lowest, material_balance(probe, color))

    if before_balance - lowest >= min_drop:
        return True

    # shortcut: only the moved piece is checked for "hanging"; a discovered
    # hanging piece is caught by the material drop when the PV takes it.
    captured = before.piece_at(move.to_square)
    captured_value = 0.0
    if captured is not None and captured.color != color:
        captured_value = PIECE_VALUES[captured.piece_type]
    elif before.is_en_passant(move):
        captured_value = PIECE_VALUES[chess.PAWN]

    return leaves_piece_hanging(after, move, color, captured_value)
