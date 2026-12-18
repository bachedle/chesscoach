# Accuracy engine (Python)

A standalone CLI that scores a PGN with Lichess-style win probability and
accuracy. It uses `python-chess` + a native Stockfish binary over UCI and does
not touch the Node app or its saved Markdown format.

## Install

```bash
python3 -m pip install -r accuracy/requirements.txt
# Stockfish, e.g. on Debian/Ubuntu:
sudo apt install stockfish          # /usr/games/stockfish
```

## Run

```bash
# depth 18, MultiPV=2 (spec default)
python3 -m accuracy game.pgn --stockfish /usr/games/stockfish

# faster fixed time per position, and save JSON
python3 -m accuracy game.pgn --stockfish /usr/games/stockfish \
  --movetime 0.5 --json report.json

# JSON only
python3 -m accuracy game.pgn --stockfish /usr/games/stockfish --json -
```

`STOCKFISH_PATH` is used when `--stockfish` is omitted. Every position is
searched once and cached; the position after ply N is the position before ply
N+1.

## Output

Per move: SAN, UCI, eval before/after, Win% before/after, win% lost,
`MoveAccuracy%`, classification and symbol (`!!`, `!`, `?!`, `?`, `??`;
best/excellent/good have no symbol). Final White and Black accuracy.

Evals are centipawns from the **mover's** perspective (the engine wrapper itself
is side-to-move POV; the analysis layer flips the after-eval so the two win
percentages are comparable). Mate scores are converted to
`±(10000 - |N| * 10)`.

## Model

- `MultiPV=2` at depth 18 (or `--movetime`).
- `Win% = 50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)`.
- `MoveAccuracy% = 100` when `Win%_after >= Win%_before`, otherwise
  `clamp(103.1668 * exp(-0.04354 * (Win%_before - Win%_after)) - 3.1669, 0, 100)`.
- Classification by win-percentage points lost: Best `<= 0.005` (or the
  engine's top move), Excellent `<= 2`, Good `<= 5`, Inaccuracy `<= 10`,
  Mistake `<= 20`, Blunder `> 20`. (`ΔEP = win_diff / 100`; the cut-offs are
  percentage points.)
- Great `!`: Best move and the MultiPV 1 - MultiPV 2 win% gap is `>= 10`.
- Brilliant `!!`: Best (or `win_diff <= 1.0`), `Win%_before < 90`,
  `Win%_after >= 55`, and a material drop over the next 1-2 PV plies or a
  hanging piece (SEE-lite).
- Game accuracy: sliding window `ceil(n / 10)` clamped to 2-8 moves, where `n`
  is that side's move count; each move is weighted by the std-dev of Win%
  before the move inside its window (minimum 0.5). The final score is the mean
  of the volatility-weighted arithmetic mean and the harmonic mean. A zero
  move accuracy makes the harmonic term zero, not a division error.

## Tests

```bash
python3 -m unittest discover -s accuracy/tests -t .
```

Engine integration tests skip when no Stockfish binary is found; set
`STOCKFISH_PATH` to point at one.
