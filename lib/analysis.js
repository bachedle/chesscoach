const { Chess } = require('chess.js');
const { search, uciToSan } = require('./engine');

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
  const moves = chess.history({ verbose: true });
  const human = humanColor === 'white' ? 'w' : 'b';
  const mistakes = [];
  for (let index = 0; index < moves.length; index += 1) {
    const move = moves[index];
    if (move.color !== human) continue;
    const result = await evaluateMove(move.before, {
      from: move.from,
      to: move.to,
      promotion: move.promotion || 'q',
    }, humanColor, depth);
    if (result.loss >= LOSS.inaccuracy) {
      mistakes.push({
        moveNumber: Math.floor(index / 2) + 1,
        san: move.san,
        bestSan: result.bestSan,
        loss: result.loss,
        verdict: result.verdict,
      });
    }
  }
  return {
    moveCount: moves.filter((move) => move.color === human).length,
    mistakes: mistakes.sort((a, b) => b.loss - a.loss).slice(0, 5),
  };
}

module.exports = { evaluateMove, analyzeGame, classify };
