# Chess Coach

A local, single-user chess training app. Play Stockfish on a board, get
progressive hints on mistakes, and keep a Markdown memory of every game.

## Run

```bash
npm install
npm start
```

Open <http://localhost:3000>.

No account, cloud service or API key is needed. Stockfish runs locally through
the `stockfish` npm package.

## Optional local coach model

Reviews use a local Ollama model when one is running:

```bash
ollama pull qwen2.5:3b
ollama serve
```

The default is `qwen2.5:3b`. Override with `OLLAMA_MODEL`, or set
`OLLAMA_DISABLED=1` to always use the built-in deterministic review. On a
CPU-only laptop the model is slow, so reviews are generated after the game, not
during it.

## What it does

- Board ([gchessboard](https://mganjoo.github.io/gchessboard/) web component)
  with click-to-move, drag-to-move and keyboard moves, legal-move dots, last-move
  and check highlights, premove, flipped orientation for black, and a hint arrow.
- **Premove**: while Stockfish thinks, drag your piece; it runs on its reply if
  still legal (purple marks).
- **Planning**: right-drag to draw an arrow, right-click a square to highlight it
  (chess.com style). gchessboard renders arrows but doesn't draw them, so this is
  a ~20-line add-on; `chessground`/`react-chessboard` have it built in.
- **Eval bar** on the left: Stockfish eval in pawns (white fills from the
  bottom), fed from `/api/check-move` + `/api/engine-move`, no extra search.
  Hidden for the whole live game; shown only in review.
- **Move classification** (chess.com style, Stockfish-only approximation):
  Brilliant `!!`, Great `!`, Best `✓`, Inaccuracy `?!`, Mistake `?`, Blunder `??`.
  Classified by Expected Points Lost (win-probability 0..1) vs raw centipawns:
  best ≤ 0.02, inaccuracy ≥ 0.05, mistake ≥ 0.10, blunder ≥ 0.20.
  Brilliant ≈ best/near-best + real non-pawn material sacrifice (SEE / newly
  hanging) + not already winning + sound afterward; Great ≈ top-tier + Expected
  Points gap over second-best ≥ 0.15, not in a blowout (Stockfish MultiPV=2).
  Symbols/labels approximate chess.com; the exact proprietary thresholds aren't public.
- Stockfish opponent with a strength slider. The lowest allowed level is your
  rating − 200.
- **Live hint ladder** (no LLM): on a mistake/blunder, instead of revealing the
  best move, a deterministic hint is shown and the engine pauses. Four rungs:
  scan → category → narrow → **answer on the 4th failure**. Per position, a
  mistake/blunder or a Hint press adds one; inaccuracies never count. Buttons:
  Undo and rethink / Another hint / Continue. The narrow rung names your piece +
  square; only the answer shows the pawn count + best-move arrow. Motif
  priority: mate > promotion > capture > check > castle > hanging piece.
- Live pacing: 3 total mistakes → one “you’re rushing” line; 3 in a row → one
  “slow down” line. Live only, never saved.
- When the game ends, the board stays on the final position; the two kings are
  highlighted (gold crown for the winner, red inverted crown for the loser)
  using the same badge slot as move classification. Eval bar and review appear.
- Post-game review: engine analysis, biggest mistakes, two drills, and a saved
  Markdown note. The immediate review also lists coach attempts per move + a
  total; not persisted.
- PGN paste or file import, reviewed the same way.
- Rating updated from results (Elo, K=32) and stored in `profile.md`.

## Data

- `profile.md` — rating, record, recurring mistakes, recent coach notes.
- `games/YYYY-MM-DD-HHMMSS.md` — one file per game: PGN, review, mistakes.

Both are plain text and safe to edit by hand. Keep the `- Current rating: <number>` line intact — the app refuses to start from a profile it cannot read instead of silently resetting your rating. They are ignored by git.

## Python accuracy engine

`accuracy/` is a separate CLI that scores a PGN with Lichess-style win
probability and harmonic-mean accuracy (per-move JSON/table, White/Black
accuracy). It uses `python-chess` and a native Stockfish binary, and does not
change the Node app. See [`accuracy/README.md`](accuracy/README.md).

## Tests

```bash
npm test
python3 -m unittest discover -s accuracy/tests -t .
```

## Limits

- Board pieces are gchessboard's bundled SVG set; there are no piece-art files
  to manage. Swapping piece sets would mean `customPieceTypes` + CSS `::part`.
- One user, one local process. No online rooms or multiplayer yet.
- Reviews load the profile, the five most recent game notes and the current
  game — not every past game at once.
- The rating-to-level mapping is approximate.
