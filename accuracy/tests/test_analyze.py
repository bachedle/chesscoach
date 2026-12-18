"""Orchestration tests with a fake engine: sign flips, mate, caching."""

import io
import unittest

import chess
import chess.pgn

from accuracy.analyze import analyze_game
from accuracy.engine import Line, PositionEval
from accuracy.metrics import MATE_CP, win_percent


class FakeEngine:
    name = "Fake"
    depth = 1
    movetime = None

    def __init__(self, evals=None):
        self.evals = evals or {}
        self.calls = []

    def analyse(self, board):
        self.calls.append(board.fen())
        if board.is_checkmate():
            return PositionEval(cp=-MATE_CP, win=0.0, mate=None)
        if board.is_game_over():
            return PositionEval(cp=0.0, win=50.0, mate=None)
        cp = float(self.evals.get(board.fen(), 0.0))
        pv = [next(iter(board.legal_moves))]
        return PositionEval(
            cp=cp,
            win=win_percent(cp),
            mate=None,
            lines=[Line(cp=cp, win=win_percent(cp), mate=None, pv=pv)],
        )


def read(pgn: str) -> chess.pgn.Game:
    game = chess.pgn.read_game(io.StringIO(pgn))
    assert game is not None
    return game


class AnalyzeGameTest(unittest.TestCase):
    def test_after_eval_is_flipped_to_mover_perspective(self):
        pgn = '[Result "*"]\n\n1. e4 e5 *'
        game = read(pgn)

        start = chess.Board()
        after_e4 = chess.Board()
        after_e4.push_san("e4")
        # Fake scores are side-to-move POV: black is +100 after e4.
        engine = FakeEngine({start.fen(): 0.0, after_e4.fen(): 100.0})
        report = analyze_game(game, engine)

        first = report.moves[0]
        self.assertEqual(first.san, "e4")
        self.assertEqual(first.eval_before_cp, 0.0)
        self.assertEqual(first.eval_after_cp, -100.0)  # white POV
        self.assertLess(first.win_after, first.win_before)
        self.assertLess(first.accuracy, 100.0)

    def test_checkmate_after_is_plus_10000_for_mover(self):
        pgn = (
            '[White "A"]\n[Black "B"]\n[Result "1-0"]\n\n'
            "1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0"
        )
        game = read(pgn)
        engine = FakeEngine()
        report = analyze_game(game, engine)

        last = report.moves[-1]
        self.assertEqual(last.san, "Qxf7#")
        self.assertEqual(last.color, "white")
        self.assertEqual(last.eval_after_cp, 10000.0)
        self.assertAlmostEqual(last.win_after, 100.0)
        self.assertIn(last.classification, {"best", "great", "brilliant"})

    def test_each_position_is_searched_once(self):
        pgn = '[Result "*"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 *'
        game = read(pgn)
        engine = FakeEngine()
        report = analyze_game(game, engine)

        self.assertEqual(len(report.moves), 5)
        self.assertEqual(len(engine.calls), len(set(engine.calls)))
        self.assertEqual(len(engine.calls), len(report.moves) + 1)

    def test_all_zero_loss_scores_100(self):
        pgn = '[Result "*"]\n\n1. e4 e5 2. Nf3 Nc6 *'
        report = analyze_game(read(pgn), FakeEngine())
        self.assertAlmostEqual(report.white_accuracy, 100.0)
        self.assertAlmostEqual(report.black_accuracy, 100.0)
        self.assertEqual(report.players, {"white": None, "black": None})
        self.assertEqual(report.result, "*")


if __name__ == "__main__":
    unittest.main()
