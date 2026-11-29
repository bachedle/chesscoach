const test = require('node:test');
const { after } = require('node:test');
const assert = require('node:assert/strict');
const { search, uciToSan, terminate } = require('../lib/engine');

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

after(() => terminate());

test('engine returns a legal best move', { timeout: 20000 }, async () => {
  const result = await search({ fen: START, depth: 2, skill: 20 });
  assert.match(result.bestmove, /^[a-h][1-8][a-h][1-8][qrbn]?$/);
  assert.ok(uciToSan(START, result.bestmove));
});

test('multipv 2 exposes the second best score', { timeout: 20000 }, async () => {
  const result = await search({ fen: START, depth: 4, skill: 20, multipv: 2 });
  assert.equal(typeof result.secondEval, 'number');
});

test('a timed-out search does not swallow the next best move', { timeout: 20000 }, async () => {
  await assert.rejects(search({ fen: START, depth: 20, skill: 20, timeout: 100 }), /timeout/);
  const result = await search({ fen: START, depth: 2, skill: 20, timeout: 5000 });
  assert.match(result.bestmove, /^[a-h][1-8][a-h][1-8][qrbn]?$/);
});
