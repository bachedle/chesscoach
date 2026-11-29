const test = require('node:test');
const { after } = require('node:test');
const assert = require('node:assert/strict');
const { analyzeGame, evaluateMove, classify } = require('../lib/analysis');
const { terminate } = require('../lib/engine');

// one engine per file: terminate() cannot be undone, so only at the end
after(() => terminate());

test("analysis catches a beginner blunder", { timeout: 30000 }, async () => {
  const pgn = '[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1';
  const analysis = await analyzeGame(pgn, 'white', 6);
  assert.equal(analysis.moveCount, 2); // f3 and g4; the reply is not the human's
  assert.ok(analysis.mistakes.length >= 1);
  assert.equal(analysis.mistakes[0].san, 'g4');
  assert.ok(analysis.mistakes[0].loss > 500);
  // replay + counters need every ply, both sides
  assert.equal(analysis.moves.length, 4);
  assert.equal(analysis.moves[0].san, 'f3');
  assert.equal(analysis.moves[1].color, 'black');
  assert.ok(analysis.moves.every((m) => typeof m.verdict === 'string' && typeof m.bestUci === 'string'));
  assert.ok(analysis.moves[3].verdict === 'best' || analysis.moves[3].loss === 0); // Qh4# forced mate
  assert.equal(analysis.counts.white.inaccuracy + analysis.counts.white.blunder, analysis.mistakes.length); // f3+g4 only human mistakes
  assert.ok(analysis.opening && typeof analysis.opening.name === 'string');
  assert.equal(analysis.players.white, null); // chess.com would set [White]; none here
});

test('classify maps Stockfish loss to chess.com-style verdicts', () => {
  const base = { playedBest: true, secondBest: null, bestEval: 50, afterEval: 50, sacrifice: false };
  assert.equal(classify({ ...base, loss: 400 }), 'blunder');
  assert.equal(classify({ ...base, loss: 200 }), 'mistake');
  assert.equal(classify({ ...base, loss: 100 }), 'inaccuracy');
  assert.equal(classify({ ...base, loss: 10 }), 'best');
  assert.equal(classify({ ...base, loss: 10, playedBest: false }), 'good');
  assert.equal(classify({ ...base, loss: 0, secondBest: -80 }), 'great'); // only good move
  assert.equal(classify({ ...base, loss: 0, sacrifice: true, afterEval: 120, bestEval: 50 }), 'brilliant');
  assert.equal(classify({ ...base, loss: 0, sacrifice: true, afterEval: -50, bestEval: 50 }), 'best'); // unsound sacrifice
});

test('evaluateMove scores the human move from the human side', { timeout: 30000 }, async () => {
  const fen = 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2';
  const result = await evaluateMove(fen, { from: 'd8', to: 'h4' }, 'black', 6);
  assert.equal(result.loss, 0);
  assert.equal(result.afterEval, 10000); // Qh4# is mate for black
  assert.equal(result.bestSan, 'Qh4#');
});

test('a hanging move is a blunder with a better move named', { timeout: 30000 }, async () => {
  const fen = 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2';
  const result = await evaluateMove(fen, { from: 'g2', to: 'g4' }, 'white', 6);
  assert.ok(result.loss >= 300);
  assert.equal(result.verdict, 'blunder');
  assert.ok(result.bestSan);
});
