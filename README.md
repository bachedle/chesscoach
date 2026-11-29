# Chess Coach

A local, single-user chess training app. Play Stockfish on a board, get a
rethink nudge on mistakes, and keep a Markdown memory of every game.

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
- **Move classification** (chess.com style, Stockfish-only approximation):
  Brilliant `!!`, Great `!`, Best `✓`, Inaccuracy `?!`, Mistake `?`, Blunder `??`.
  Brilliant ≈ sound sacrifice + still best; Great ≈ only good move (gap to
  second-best ≥ 1 pawn, needs Stockfish MultiPV=2). Symbols/labels approximate
  chess.com; the exact proprietary thresholds aren't public.
- Stockfish opponent with a strength slider. The lowest allowed level is your
  rating − 200.
- Automatic rethink nudge when a move loses at least 1.5 pawns, with an undo.
- Post-game review: engine analysis, biggest mistakes, two drills, and a saved
  Markdown note.
- PGN paste or file import, reviewed the same way.
- Rating updated from results (Elo, K=32) and stored in `profile.md`.

## Data

- `profile.md` — rating, record, recurring mistakes, recent coach notes.
- `games/YYYY-MM-DD-HHMMSS.md` — one file per game: PGN, review, mistakes.

Both are plain text and safe to edit by hand. Keep the `- Current rating: <number>` line intact — the app refuses to start from a profile it cannot read instead of silently resetting your rating. They are ignored by git.

## Tests

```bash
npm test
```

## Limits

- Board pieces are gchessboard's bundled SVG set; there are no piece-art files
  to manage. Swapping piece sets would mean `customPieceTypes` + CSS `::part`.
- One user, one local process. No online rooms or multiplayer yet.
- Reviews load the profile, the five most recent game notes and the current
  game — not every past game at once.
- The rating-to-level mapping is approximate.
