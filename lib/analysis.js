const { Chess } = require('chess.js');
const { search, uciToSan } = require('./engine');
const { openingName } = require('./openings');

function humanEvalAfter(fen, humanColor) {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) { const mover = chess.turn() === 'w' ? 'white' : 'black'; return humanColor === mover ? -10000 : 10000; }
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
  let afterMate = null;
  if (afterEval === null) {
    const after = await search({ fen: chess.fen(), depth, skill: 20 });
    afterEval = -after.eval;
    afterMate = after.mate === null ? null : -after.mate; // side after move -> mover
  } else if (chess.isCheckmate()) {
    afterMate = 0; // the move delivered mate
  }
  const loss = Math.max(0, Math.round(best.eval - afterEval));
  const playedBest = `${played.from}${played.to}${played.promotion || ''}` === best.bestmove;
  return {
    bestmove: best.bestmove,
    bestSan: uciToSan(fenBefore, best.bestmove),
    bestEval: best.eval,
    secondBestEval: best.secondEval,
    afterEval,
    afterMate,
    loss,
    verdict: classify({
      loss,
      playedBest,
      secondBest: best.secondEval,
      bestEval: best.eval,
      afterEval,
      sacrifice: isSacrifice(before, played, chess, moverColor),
    }),
  };
}

// Centipawn loss cut-offs, shared by the badge and the game report (kept for compatibility).
const LOSS = { inaccuracy: 80, mistake: 150, blunder: 300 };
const VERDICTS = ['brilliant', 'great', 'best', 'good', 'inaccuracy', 'mistake', 'blunder'];

// Move quality is classified by Expected Points Lost, not raw centipawns.
const MATE_CP = 10000;
const EP_LOSS = { best: 0.02, inaccuracy: 0.05, mistake: 0.10, blunder: 0.20 };
const EP_GREAT_GAP = 0.15;
const EP_BRILLIANT_BEFORE_MAX = 0.90;
const EP_BRILLIANT_AFTER_MIN = 0.45;
const EP_NON_BLOWOUT_MAX = 0.90;

// Stockfish centipawn/mate score -> Expected Points in [0, 1], side-to-move perspective.
function expectedPoints(cp) {
  const clamped = Math.max(-MATE_CP, Math.min(MATE_CP, Number(cp) || 0));
  return 1 / (1 + Math.exp(-0.00368208 * clamped));
}

// Lichess-style accuracy: average of each move's score after its win-probability drop.
function accuracyFor(moves, color) {
  const own = moves.filter((move) => move.color === color);
  if (!own.length) return null;
  const total = own.reduce((sum, move) => {
    const drop = Math.max(0, (expectedPoints(move.bestEval) - expectedPoints(move.afterEval)) * 100);
    const accuracy = 103.1668 * Math.exp(-0.04354 * drop) - 3.1669;
    return sum + Math.max(0, Math.min(100, accuracy));
  }, 0);
  return Math.round((total / own.length) * 10) / 10;
}

// Chess.com-style classification from Expected Points. Brilliant before great before good.
function classify({ secondBest, bestEval, afterEval, sacrifice }) {
  const epBefore = expectedPoints(bestEval);
  const epAfter = expectedPoints(afterEval);
  const epLoss = Math.max(0, epBefore - epAfter);
  const epBest = epBefore;
  const epSecond = secondBest !== null && secondBest !== undefined ? expectedPoints(secondBest) : null;
  const best = epLoss <= EP_LOSS.best;

  // brilliant: best/near-best + real material sacrifice + not already winning + sound afterward
  if (best && sacrifice && epBefore < EP_BRILLIANT_BEFORE_MAX && epAfter >= EP_BRILLIANT_AFTER_MIN) {
    return 'brilliant';
  }
  // great: top-tier move with a clear Expected Points gap over second-best, not in a blowout
  if (best && epSecond !== null && epBest - epSecond >= EP_GREAT_GAP && epBefore < EP_NON_BLOWOUT_MAX) {
    return 'great';
  }
  if (best) return 'best';

  if (epLoss >= EP_LOSS.blunder) return 'blunder';
  if (epLoss >= EP_LOSS.mistake) return 'mistake';
  if (epLoss >= EP_LOSS.inaccuracy) return 'inaccuracy';
  return 'good';
}

// --- Real material sacrifice (Static Exchange Evaluation + newly hanging) ---

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const ALL_SQUARES = [];
for (const file of 'abcdefgh') for (let rank = 1; rank <= 8; rank += 1) ALL_SQUARES.push(file + rank);

function pieceValue(type) {
  return PIECE_VALUES[type] || 0;
}

// `color` is side to move; net material gain for `color` if `color` captures on `square`.
function see(board, square, color) {
  const target = board.get(square);
  if (!target || target.color === color || board.turn() !== color) return 0;
  const legalCaptures = board.moves({ verbose: true })
    .filter((move) => move.to === square && move.color === color)
    .sort((a, b) => pieceValue(a.piece) - pieceValue(b.piece));
  if (!legalCaptures.length) return 0;
  const copy = new Chess(board.fen());
  copy.move(legalCaptures[0]);
  return pieceValue(target.type) - see(copy, square, target.color);
}

function hanging(board, square, color) {
  const piece = board.get(square);
  if (!piece || piece.color !== color || piece.type === 'k') return false;
  const value = pieceValue(piece.type);
  const opponent = color === 'w' ? 'b' : 'w';
  const attackers = board.attackers(square, opponent);
  if (!attackers.length) return false;
  const defenders = board.attackers(square, color);
  if (!defenders.length) return true;
  const nonKing = attackers.filter((attacker) => board.get(attacker)?.type !== 'k');
  if (!nonKing.length) return false; // only the king attacks, and the piece is defended
  const cheapest = Math.min(...nonKing.map((attacker) => pieceValue(board.get(attacker)?.type)));
  return cheapest < value;
}

function hangingSquares(board, color) {
  const set = new Set();
  for (const square of ALL_SQUARES) if (hanging(board, square, color)) set.add(square);
  return set;
}

// A real sacrifice: non-pawn piece given up. Moved piece lands where opponent wins
// net material (SEE > 0), or another friendly non-pawn piece is newly left hanging.
function isSacrifice(before, move, after, mover) {
  const moved = after.get(move.to);
  if (!moved || moved.color !== mover || moved.type === 'k') return false;
  const opponent = mover === 'w' ? 'b' : 'w';
  // condition 1: moved non-pawn lands on a square where the opponent wins net material (SEE > 0)
  if (moved.type !== 'p' && see(after, move.to, opponent) > 0) return true;

  // condition 2: another friendly non-pawn piece is newly left hanging
  const beforeHanging = hangingSquares(before, mover);
  for (const square of hangingSquares(after, mover)) {
    if (square === move.to || beforeHanging.has(square)) continue;
    const piece = after.get(square);
    if (piece && piece.type !== 'p' && piece.type !== 'k' && see(after, square, opponent) > 0) return true;
  }
  return false;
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
      promotion: move.promotion || undefined, // only actual promotions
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
      afterMate: result.afterMate,
      loss: result.loss,
      verdict: result.verdict,
    };
    results.push(entry);
    counts[mover][result.verdict] += 1;
    if (move.color === human
        && (result.verdict === 'inaccuracy' || result.verdict === 'mistake' || result.verdict === 'blunder')) {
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
    accuracy: { white: accuracyFor(results, 'white'), black: accuracyFor(results, 'black') },
    players,
    opening: openingName(chess),
  };
}

function emptyCounts() {
  return Object.fromEntries(VERDICTS.map((verdict) => [verdict, 0]));
}

module.exports = { evaluateMove, analyzeGame, classify, LOSS, VERDICTS };
