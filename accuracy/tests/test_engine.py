"""Integration tests against a real Stockfish binary (skipped if absent)."""

import io
import os
import shutil
import unittest

import chess
import chess.pgn

from accuracy.analyze import analyze_game
from accuracy.engine import StockfishEngine


def find_stockfish() -> str | None:
    candidates = [
        os.environ.get("STOCKFISH_PATH"),
        shutil.which("stockfish"),
        "/usr/games/stockfish",
        "/usr/local/bin/stockfish",
        "/opt/homebrew/bin/stockfish",
    ]
    for path in candidates:
        if path and os.path.exists(path):
            return path
    return None


STOCKFISH = find_stockfish()


@unittest.skipUnless(STOCKFISH, "Stockfish binary not found")
class EngineIntegrationTest(unittest.TestCase):
    def test_mate_in_one_is_converted(self):
        board = chess.Board("6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1")
        with StockfishEngine(STOCKFISH, depth=4) as engine:
            evaluation = engine.analyse(board)
        self.assertEqual(evaluation.best.mate, 1)
        self.assertAlmostEqual(evaluation.best.cp, 9990.0)
        self.assertGreater(evaluation.best.win, 99.0)

    def test_fools_mate_report(self):
        pgn = '[White "A"]\n[Black "B"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1'
        game = chess.pgn.read_game(io.StringIO(pgn))
        self.assertEqual(game.errors, [])

        with StockfishEngine(STOCKFISH, depth=4) as engine:
            report = analyze_game(game, engine)

        self.assertEqual(len(report.moves), 4)
        self.assertEqual(report.moves[2].san, "g4")
        self.assertEqual(report.moves[2].classification, "blunder")
        self.assertEqual(report.moves[3].san, "Qh4#")
        self.assertIn(report.moves[3].classification, {"best", "great"})
        self.assertAlmostEqual(report.moves[3].win_after, 100.0, places=1)
        self.assertEqual(report.moves[3].eval_after_cp, 10000.0)

        self.assertIsNotNone(report.white_accuracy)
        self.assertIsNotNone(report.black_accuracy)
        self.assertGreaterEqual(report.white_accuracy, 0.0)
        self.assertLessEqual(report.black_accuracy, 100.0)
        self.assertLess(report.white_accuracy, report.black_accuracy)
        self.assertEqual(report.players, {"white": "A", "black": "B"})
        self.assertEqual(report.result, "0-1")


if __name__ == "__main__":
    unittest.main()
