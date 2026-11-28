const test = require('node:test');
const assert = require('node:assert/strict');
const { search, uciToSan, terminate } = require('../lib/engine');

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

test('engine returns a legal best move', { timeout: 20000 }, async () => {
  const result = await search({ fen: START, depth: 2, skill: 20 });
  assert.match(result.bestmove, /^[a-h][1-8][a-h][1-8][qrbn]?$/);
  assert.ok(uciToSan(START, result.bestmove));
  terminate();
});
