const test = require('node:test');
const assert = require('node:assert/strict');
const { analyzeGame } = require('../lib/analysis');
const { terminate } = require('../lib/engine');

test("analysis catches a beginner blunder", { timeout: 30000 }, async () => {
  const pgn = '[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1';
  const analysis = await analyzeGame(pgn, 'white', 6);
  assert.equal(analysis.moveCount, 4);
  assert.ok(analysis.mistakes.length >= 1);
  assert.equal(analysis.mistakes[0].san, 'g4');
  assert.ok(analysis.mistakes[0].loss > 500);
  terminate();
}); 

const { classify } = require('../lib/analysis');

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
