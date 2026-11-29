const test = require('node:test');
const assert = require('node:assert/strict');
const { Chess } = require('chess.js');
const { openingName } = require('../lib/openings');

function name(pgn) { const c = new Chess(); c.loadPgn(pgn); return openingName(c); }

test('matches knight/sicilian and known lines by move prefix', () => {
  assert.equal(name('1. e4 c5').name, 'Sicilian Defense');
  assert.equal(name('1. e4 e5 2. Nf3 Nc6 3. Bb5').name, 'Ruy Lopez');
  assert.equal(name('1. e4 e5 2. Nf3 Nc6 3. Bc4').name, 'Italian Game');
  assert.equal(name('1. e4 g6 2. Nf3 Bg7').name, 'Modern Defense'); // your sample
  assert.equal(name('1. d4 d5 2. c4 e6').name, "Queen's Gambit Declined");
});

test('PGN [Opening] header wins; ECO is passed through', () => {
  const o = name('[Opening "My House Line"]\n[ECO "A04"]\n\n1. e4 e5');
  assert.equal(o.name, 'My House Line');
  assert.equal(o.eco, 'A04');
});

test('unknown openings fall back, never invent a name', () => {
  const o = name('1. a3 h5 2. a4 h4');
  assert.ok(o.name.startsWith('Unknown opening'));
});
