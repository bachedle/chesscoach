const test = require('node:test');
const assert = require('node:assert/strict');
const { parseResult, resultForColor } = require('../server');

test('PGN headers map to the player color', () => {
  const pgn = '[Result "1-0"]\n\n1. e4 e5 1-0';
  assert.equal(parseResult(pgn), 'win');
  assert.equal(resultForColor(pgn, 'white'), 'win');
  assert.equal(resultForColor(pgn, 'black'), 'loss');
});

test('a provided result is used when the PGN has no header', () => {
  assert.equal(resultForColor('1. e4 e5', 'black', 'win'), 'win');
  assert.equal(resultForColor('1. e4 e5', 'white', 'loss'), 'loss');
});

test('draw headers stay draws for both colors', () => {
  const pgn = '[Result "1/2-1/2"]\n\n1. e4 e5 1/2-1/2';
  assert.equal(resultForColor(pgn, 'white'), 'draw');
  assert.equal(resultForColor(pgn, 'black'), 'draw');
});
