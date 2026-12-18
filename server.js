const express = require('express');
const path = require('node:path');
const { Chess } = require('chess.js');
const { search, uciToSan } = require('./lib/engine');
const { evaluateMove, analyzeGame } = require('./lib/analysis');
const { generateReview } = require('./lib/coach');
const { buildHint } = require('./lib/hints');
const { readProfile, writeProfile, recordResult, addNote } = require('./lib/profile');
const { saveGameNote, readRecentGames, listSavedGames } = require('./lib/store');
const { eloForLevel, floorLevel, clamp } = require('./lib/rating');

const ROOT = __dirname;
const PROFILE_FILE = process.env.PROFILE_FILE || path.join(ROOT, 'profile.md');
const GAMES_DIR = process.env.GAMES_DIR || path.join(ROOT, 'games');
const PORT = Number(process.env.PORT || 3000);

let profileQueue = Promise.resolve();
function runProfile(fn) { const result = profileQueue.then(fn); profileQueue = result.catch(() => {}); return result; }

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use((req, res, next) => {
  req.body ??= {};
  next();
});
app.use(express.static(path.join(ROOT, 'public')));
app.get('/vendor/chess.js', (req, res) => {
  res.sendFile(path.join(ROOT, 'node_modules/chess.js/dist/esm/chess.js'));
});
app.get('/vendor/gchessboard.js', (req, res) => {
  res.sendFile(path.join(ROOT, 'node_modules/gchessboard/dist/index.es.js'));
});

function validFen(fen) {
  if (typeof fen !== 'string' || !fen) return false; // new Chess(undefined) is the start position
  try {
    new Chess(fen);
    return true;
  } catch {
    return false;
  }
}

function parseResult(pgn) {
  const match = pgn.match(/\[Result "([^"]+)"\]/);
  if (!match) return null;
  if (match[1] === '1-0') return 'win';
  if (match[1] === '0-1') return 'loss';
  if (match[1] === '1/2-1/2') return 'draw';
  return null;
}

function resultForColor(pgn, color, fallback = 'draw') {
  const white = parseResult(pgn);
  if (!white) return fallback;
  if (white === 'draw') return 'draw';
  return color === 'white' ? white : white === 'win' ? 'loss' : 'win';
}

app.get('/api/profile', (req, res) => {
  const profile = readProfile(PROFILE_FILE);
  res.json({ ...profile, floorLevel: floorLevel(profile.rating), levelElo: eloForLevel(floorLevel(profile.rating)) });
});

app.post('/api/profile/rating', async (req, res, next) => {
  try {
    const rating = Number(req.body.rating);
    if (!Number.isFinite(rating) || rating < 100 || rating > 3000) {
      return res.status(400).json({ error: 'rating must be between 100 and 3000' });
    }
    return res.json(await runProfile(() => {
      const profile = readProfile(PROFILE_FILE);
      profile.rating = Math.round(rating);
      writeProfile(PROFILE_FILE, profile);
      return { ...profile, floorLevel: floorLevel(profile.rating) };
    }));
  } catch (error) {
    return next(error);
  }
});

app.post('/api/engine-move', async (req, res, next) => {
  try {
    const { fen } = req.body;
    if (!validFen(fen)) return res.status(400).json({ error: 'invalid fen' });
    const profile = readProfile(PROFILE_FILE);
    const level = clamp(Number(req.body.level ?? floorLevel(profile.rating)), floorLevel(profile.rating), 20);
    const result = await search({ fen, depth: 8, skill: level });
    if (!result.bestmove || result.bestmove === '(none)') return res.json({ gameOver: true });
    const chess = new Chess(fen);
    const move = chess.move({
      from: result.bestmove.slice(0, 2),
      to: result.bestmove.slice(2, 4),
      promotion: result.bestmove[4] || 'q',
    });
    return res.json({
      uci: result.bestmove,
      san: move.san,
      from: move.from,
      to: move.to,
      promotion: move.promotion,
      level,
      eval: result.eval,
      mate: result.mate,
    });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/hint', async (req, res, next) => {
  try {
    const { fen } = req.body;
    if (!validFen(fen)) return res.status(400).json({ error: 'invalid fen' });
    const result = await search({ fen, depth: 10, skill: 20 });
    if (!result.bestmove || result.bestmove === '(none)') return res.json({ gameOver: true });
    const san = uciToSan(fen, result.bestmove);
    const hint = buildHint({ fenBefore: fen, bestUci: result.bestmove, bestSan: san, loss: null });
    return res.json({
      uci: result.bestmove,
      san,
      from: result.bestmove.slice(0, 2),
      to: result.bestmove.slice(2, 4),
      promotion: result.bestmove[4] || 'q',
      eval: result.eval,
      mate: result.mate,
      hint,
    });
  } catch (error) {
    return next(error);
  }
});

app.post('/api/check-move', async (req, res, next) => {
  try {
    const { fenBefore, move, humanColor } = req.body;
    if (!validFen(fenBefore)) return res.status(400).json({ error: 'invalid fen' });
    if (humanColor !== 'white' && humanColor !== 'black') {
      return res.status(400).json({ error: 'humanColor must be white or black' });
    }
    if (!move || typeof move !== 'object'
        || typeof move.from !== 'string' || typeof move.to !== 'string') {
      return res.status(400).json({ error: 'move is required' });
    }
    try {
      new Chess(fenBefore).move({
        from: move.from,
        to: move.to,
        promotion: move.promotion === undefined ? undefined : move.promotion,
      });
    } catch {
      return res.status(400).json({ error: 'illegal move' });
    }
    const result = await evaluateMove(fenBefore, move, humanColor, 8);
    const hint = buildHint({
      fenBefore,
      bestUci: result.bestmove,
      bestSan: result.bestSan,
      loss: result.loss,
    });
    return res.json({ ...result, hint });
  } catch (error) {
    return next(error);
  }
});

// list saved games for replay; no engine work
app.get('/api/games', (req, res) => {
  res.json(listSavedGames(GAMES_DIR));
});

// analyse a PGN for replay without saving anything
app.post('/api/analyze', async (req, res, next) => {
  const { pgn, color = 'white' } = req.body;
  if (!pgn || typeof pgn !== 'string') return res.status(400).json({ error: 'pgn is required' });
  const probe = new Chess();
  try {
    probe.loadPgn(pgn);
  } catch {
    return res.status(400).json({ error: 'invalid pgn' });
  }
  try {
    const humanColor = color === 'black' ? 'black' : 'white';
    return res.json(await analyzeGame(pgn, humanColor, 8));
  } catch (error) {
    return next(error);
  }
});

app.post('/api/games', async (req, res, next) => {
  try {
    const { pgn, hints = 0, imported = false } = req.body;
    const color = req.body.color === 'black' ? 'black' : 'white';
    if (typeof pgn !== 'string' || !pgn.trim()) {
      return res.status(400).json({ error: 'pgn is required' });
    }
    const chess = new Chess();
    try {
      chess.loadPgn(pgn);
    } catch {
      return res.status(400).json({ error: 'invalid pgn' });
    }
    const level = clamp(Number(req.body.level ?? 0), 0, 20);
    const levelElo = eloForLevel(level);
    const result = resultForColor(pgn, color, req.body.result);
    if (!['win', 'loss', 'draw'].includes(result)) {
      return res.status(400).json({ error: 'result must be win, loss or draw' });
    }

    const analysis = await analyzeGame(pgn, color, 8);
    const replay = new Chess();
    replay.loadPgn(pgn);
    const opening = replay.history().slice(0, 8).join(' ');

    // serialize profile read->write so concurrent saves don't lose rating/history
    return await runProfile(async () => {
      const profile = readProfile(PROFILE_FILE);
      const ratingBefore = profile.rating;
      if (!imported) recordResult(profile, result, levelElo);
      const ratingAfter = profile.rating;
      if (opening) profile.openings = opening;
      const meta = {
        result,
        color,
        level,
        levelElo,
        hints: clamp(Number(hints) || 0, 0, 999),
        ratingBefore,
        ratingAfter,
        imported: Boolean(imported),
      };
      const review = await generateReview({ profile, meta, analysis, history: readRecentGames(GAMES_DIR, 5) });
      if (analysis.mistakes.length) {
        // shortcut: one game overwrites the "recurring" pattern; upgrade when enough history exists.
        profile.mistakes = `${analysis.mistakes[0].verdict} around move ${analysis.mistakes[0].moveNumber} (e.g. ${analysis.mistakes[0].san})`;
      }
      const firstSentence = review.split(/(?<=[.!?])\s/)[0].slice(0, 200);
      addNote(profile, `${new Date().toISOString().slice(0, 10)}: ${firstSentence}`);

      const file = saveGameNote({ gamesDir: GAMES_DIR, meta, pgn, review, analysis });
      profile.floorLevel = floorLevel(ratingAfter);
      writeProfile(PROFILE_FILE, profile);
      return res.json({
        path: path.relative(ROOT, file),
        review,
        analysis,
        ratingBefore,
        ratingAfter,
        profile,
      });
    });
  } catch (error) {
    return next(error);
  }
});

app.use((error, req, res, next) => {
  console.error(error);
  res.status(error.status || 500).json({ error: error.message || 'internal error' });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Chess Coach: http://localhost:${PORT}`);
    console.log(`Profile: ${PROFILE_FILE}`);
    console.log(`Games:   ${GAMES_DIR}`);
  });
}

module.exports = { app, parseResult, resultForColor };
