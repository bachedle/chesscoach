const { Chess } = require('chess.js');
const { search, uciToSan } = require('./engine');
const { openingName } = require('./openings');

function humanEvalAfter(fen, humanColor) {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) return humanColor === chess.turn() ? -10000 : 10000;
  if (chess.isDraw()) return 0;
  return null;
}

async function evaluateMove(fenBefore, move, humanColor, depth = 8) {
  const before = new Chess(fenBefore);
  const moverColor = before.turn();
  const best = await search({ fen: fenBefore, depth, skill: 20, multipv: 2 });
  const chess = new Chess(fenBefore);
  const played = chess.move(move);
  if (!played) throw new Error('illegal move');
  const terminal = humanEvalAfter(chess.fen(), humanColor);
  let afterEval = terminal;
  if (afterEval === null) {
    const after = await search({ fen: chess.fen(), depth, skill: 20 });
    afterEval = -after.eval;
  }
  const loss = Math.max(0, Math.round(best.eval - afterEval));
  const playedBest = `${played.from}${played.to}${played.promotion || ''}` === best.bestmove;
  return {
    bestmove: best.bestmove,
    bestSan: uciToSan(fenBefore, best.bestmove),
    bestEval: best.eval,
    secondBestEval: best.secondEval,
    afterEval,
    loss,
    verdict: classify({
      loss,
      playedBest,
      secondBest: best.secondEval,
      bestEval: best.eval,
      afterEval,
      // sacrifice approximation: the moved piece is attacked by the opponent
      sacrifice: chess.isAttacked(played.to, moverColor === 'w' ? 'b' : 'w'),
    }),
  };
}

// Centipawn loss cut-offs, shared by the badge and the game report.
const LOSS = { inaccuracy: 80, mistake: 150, blunder: 300 };
const VERDICTS = ['brilliant', 'great', 'best', 'good', 'inaccuracy', 'mistake', 'blunder'];

// Chess.com-style classification, computed from Stockfish evals only. Approximation.
function classify({ loss, playedBest, secondBest, bestEval, afterEval, sacrifice }) {
  if (loss >= LOSS.blunder) return 'blunder';
  if (loss >= LOSS.mistake) return 'mistake';
  if (loss >= LOSS.inaccuracy) return 'inaccuracy';
  if (!playedBest) return 'good';
  // brilliant: a sound sacrifice that is still the best move
  if (sacrifice && afterEval >= bestEval) return 'brilliant';
  // great: the only good move (a real gap to the second-best move)
  if (secondBest !== null && secondBest !== undefined && bestEval - secondBest >= 100) return 'great';
  return 'best';
}

async function analyzeGame(pgn, humanColor, depth = 8) {
  const chess = new Chess();
  chess.loadPgn(pgn);
  const verbose = chess.history({ verbose: true });
  const human = humanColor === 'white' ? 'w' : 'b';
  const counts = { white: emptyCounts(), black: emptyCounts() };
  const results = []; // every ply, both sides
  const mistakes = []; // human-only, for the saved report
  for (let index = 0; index < verbose.length; index += 1) {
    const move = verbose[index];
    const mover = move.color === 'w' ? 'white' : 'black';
    const result = await evaluateMove(move.before, {
      from: move.from,
      to: move.to,
      promotion: move.promotion || 'q',
    }, mover, depth); // score from the mover's perspective
    const entry = {
      ply: index + 1,
      moveNumber: Math.floor(index / 2) + 1,
      color: mover,
      san: move.san,
      from: move.from,
      to: move.to,
      promotion: move.promotion || null,
      uci: move.from + move.to + (move.promotion || ''),
      bestUci: result.bestmove,
      bestSan: result.bestSan,
      bestEval: result.bestEval,
      secondBestEval: result.secondBestEval,
      afterEval: result.afterEval,
      loss: result.loss,
      verdict: result.verdict,
    };
    results.push(entry);
    counts[mover][result.verdict] += 1;
    if (move.color === human && result.loss >= LOSS.inaccuracy) {
      mistakes.push({
        moveNumber: entry.moveNumber,
        san: move.san,
        bestSan: result.bestSan,
        loss: result.loss,
        verdict: result.verdict,
      });
    }
  }
  const header = chess.header() || {};
  const name = (value) => (typeof value === 'string' && value.trim() && value.trim() !== '?' ? value.trim() : null);
  const players = { white: name(header.White), black: name(header.Black) };
  return {
    moveCount: verbose.filter((move) => move.color === human).length,
    mistakes: mistakes.sort((a, b) => b.loss - a.loss).slice(0, 5),
    moves: results, // per-ply detail for replay + list + counters
    counts,
    players,
    opening: openingName(chess),
  };
}

function emptyCounts() {
  return Object.fromEntries(VERDICTS.map((verdict) => [verdict, 0]));
}

module.exports = { evaluateMove, analyzeGame, classify, LOSS, VERDICTS };
