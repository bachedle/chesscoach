"""Pure-math tests. No Stockfish needed."""

import math
import unittest

import chess

from accuracy.metrics import (
    classify,
    game_accuracy,
    harmonic_mean,
    is_sacrifice,
    mate_to_cp,
    material_balance,
    move_accuracy,
    win_percent,
)


class MateConversionTest(unittest.TestCase):
    def test_mate_to_cp_sign_and_distance(self):
        self.assertEqual(mate_to_cp(1), 9990.0)
        self.assertEqual(mate_to_cp(7), 9930.0)
        self.assertEqual(mate_to_cp(-3), -9970.0)
        self.assertEqual(mate_to_cp(0), 10000.0)
        self.assertIsNone(mate_to_cp(None))

    def test_mate_win_percent_is_saturated(self):
        self.assertGreater(win_percent(mate_to_cp(1)), 99.0)
        self.assertLess(win_percent(mate_to_cp(-1)), 1.0)

    def test_shorter_mate_is_better(self):
        # Win% saturates near 100/0 for any mate, so compare the converted
        # centipawns for ordering and allow equal saturated win percentages.
        self.assertGreater(mate_to_cp(1), mate_to_cp(3))
        self.assertGreater(mate_to_cp(3), mate_to_cp(5))
        self.assertLess(mate_to_cp(-1), mate_to_cp(-3))
        self.assertGreaterEqual(
            win_percent(mate_to_cp(1)), win_percent(mate_to_cp(3))
        )
        self.assertLessEqual(
            win_percent(mate_to_cp(-1)), win_percent(mate_to_cp(-3))
        )

    def test_win_percent_is_symmetric_and_centred(self):
        self.assertEqual(win_percent(0), 50.0)
        for cp in (-9990, -500, -100, 0, 100, 500, 9990):
            self.assertAlmostEqual(
                win_percent(cp) + win_percent(-cp), 100.0, places=6
            )


class MoveAccuracyTest(unittest.TestCase):
    def test_no_loss_is_100(self):
        self.assertEqual(move_accuracy(70, 70), 100.0)
        self.assertEqual(move_accuracy(70, 80), 100.0)

    def test_formula_matches_spec(self):
        expected = 103.1668 * math.exp(-0.04354 * 10.0) - 3.1669
        self.assertAlmostEqual(move_accuracy(60, 50), expected)
        self.assertGreaterEqual(move_accuracy(60, 50), 0.0)
        self.assertLessEqual(move_accuracy(60, 50), 100.0)

    def test_large_loss_clamps_to_zero(self):
        self.assertEqual(move_accuracy(99, 0), 0.0)


class ClassificationTest(unittest.TestCase):
    def test_win_diff_tiers(self):
        self.assertEqual(classify(win_diff=0.0, is_best=True), "best")
        self.assertEqual(classify(win_diff=0.004, is_best=False), "best")
        self.assertEqual(classify(win_diff=1.0), "excellent")
        self.assertEqual(classify(win_diff=2.0), "excellent")
        self.assertEqual(classify(win_diff=2.1), "good")
        self.assertEqual(classify(win_diff=5.0), "good")
        self.assertEqual(classify(win_diff=5.1), "inaccuracy")
        self.assertEqual(classify(win_diff=10.0), "inaccuracy")
        self.assertEqual(classify(win_diff=10.1), "mistake")
        self.assertEqual(classify(win_diff=20.0), "mistake")
        self.assertEqual(classify(win_diff=20.1), "blunder")

    def test_great_needs_best_and_a_wide_pv_gap(self):
        self.assertEqual(classify(win_diff=0.0, is_best=True, pv_gap=12.0), "great")
        self.assertEqual(classify(win_diff=0.0, is_best=True, pv_gap=9.9), "best")
        # Not the top move, even with a wide gap, is not Great.
        self.assertEqual(
            classify(win_diff=0.1, is_best=False, pv_gap=12.0), "excellent"
        )

    def test_brilliant_guards(self):
        base = dict(
            win_diff=0.0,
            is_best=True,
            pv_gap=2.0,
            win_before=70.0,
            win_after=60.0,
            sacrifice=True,
        )
        self.assertEqual(classify(**base), "brilliant")

        already_winning = dict(base, win_before=95.0)
        self.assertNotEqual(classify(**already_winning), "brilliant")

        not_enough_after = dict(base, win_after=40.0)
        self.assertNotEqual(classify(**not_enough_after), "brilliant")

        no_sacrifice = dict(base, sacrifice=False)
        self.assertNotEqual(classify(**no_sacrifice), "brilliant")

    def test_brilliant_allows_one_win_percent_slip(self):
        self.assertEqual(
            classify(
                win_diff=0.8,
                is_best=False,
                win_before=70.0,
                win_after=60.0,
                sacrifice=True,
            ),
            "brilliant",
        )


class AggregationTest(unittest.TestCase):
    def test_harmonic_mean_zero_division_safety(self):
        self.assertEqual(harmonic_mean([0, 100]), 0.0)
        self.assertEqual(harmonic_mean([0, 0]), 0.0)
        self.assertIsNone(harmonic_mean([]))
        self.assertAlmostEqual(harmonic_mean([100, 100]), 100.0)
        self.assertAlmostEqual(harmonic_mean([50, 100]), 200.0 / 3.0)

    def test_empty_side_is_none(self):
        self.assertIsNone(game_accuracy([], "white"))

    def test_all_perfect_is_100(self):
        records = [
            {"color": "white", "accuracy": 100.0, "win_before": 50.0}
            for _ in range(20)
        ]
        self.assertAlmostEqual(game_accuracy(records, "white"), 100.0)

    def test_lopsided_endgame_weight_clamp_stays_finite(self):
        # Every Win% is identical, so window std-dev is 0 and the 0.5
        # minimum weight must keep the weighted mean defined.
        records = [
            {"color": "white", "accuracy": 100.0, "win_before": 99.99}
            for _ in range(10)
        ] + [
            {"color": "white", "accuracy": 0.0, "win_before": 99.99}
            for _ in range(2)
        ]
        value = game_accuracy(records, "white")
        self.assertIsNotNone(value)
        self.assertTrue(math.isfinite(value))
        self.assertGreaterEqual(value, 0.0)
        self.assertLessEqual(value, 100.0)

    def test_zero_accuracy_does_not_raise(self):
        records = [
            {"color": "black", "accuracy": 0.0, "win_before": 50.0},
            {"color": "black", "accuracy": 100.0, "win_before": 50.0},
        ]
        value = game_accuracy(records, "black")
        self.assertIsNotNone(value)
        self.assertTrue(math.isfinite(value))


class SacrificeTest(unittest.TestCase):
    def test_material_balance(self):
        board = chess.Board("4k3/8/8/8/8/8/8/3QK3 w - - 0 1")
        self.assertEqual(material_balance(board, chess.WHITE), 9.0)
        self.assertEqual(material_balance(board, chess.BLACK), -9.0)

    def test_undefended_queen_next_to_king_is_sacrifice(self):
        before = chess.Board("4k3/8/8/8/8/8/8/3QK3 w - - 0 1")
        move = chess.Move.from_uci("d1d8")
        after = before.copy()
        after.push(move)
        self.assertTrue(is_sacrifice(before, move, after, [], chess.WHITE))

    def test_quiet_move_is_not_sacrifice(self):
        before = chess.Board("4k3/8/8/8/8/8/8/3QK3 w - - 0 1")
        move = chess.Move.from_uci("d1e2")
        after = before.copy()
        after.push(move)
        self.assertFalse(is_sacrifice(before, move, after, [], chess.WHITE))

    def test_pv_recapture_counts_as_material_drop(self):
        before = chess.Board("3rk3/8/8/3p4/8/8/8/3QK3 w - - 0 1")
        move = chess.Move.from_uci("d1d5")
        after = before.copy()
        after.push(move)
        reply = chess.Move.from_uci("d8d5")
        self.assertTrue(is_sacrifice(before, move, after, [reply], chess.WHITE))

    def test_equal_trade_is_not_sacrifice(self):
        # Bxd5 wins a knight; exd5 recaptures the bishop. Net material 0.
        before = chess.Board("4k3/8/4p3/3n4/2B5/8/8/4K3 w - - 0 1")
        move = chess.Move.from_uci("c4d5")
        after = before.copy()
        after.push(move)
        reply = chess.Move.from_uci("e6d5")
        self.assertFalse(is_sacrifice(before, move, after, [reply], chess.WHITE))


if __name__ == "__main__":
    unittest.main()
