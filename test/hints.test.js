const test = require('node:test');
const assert = require('node:assert/strict');
const { Chess } = require('chess.js');
const { buildHint } = require('../lib/hints');

function hint(fen, uci, loss = 180) {
  const chess = new Chess(fen);
  const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || 'q' });
  return buildHint({ fenBefore: fen, bestUci: uci, bestSan: move.san, loss });
}

test('a capture is the first hint after the scan rung', () => {
  const result = hint('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'e4d5');
  assert.equal(result.motif, 'capture');
  assert.equal(result.piece, 'p');
  assert.equal(result.square, 'e4');
  assert.equal(result.target, 'd5');
  assert.match(result.rungs[1], /capture/i);
  assert.match(result.rungs[2], /pawn on e4/);
  assert.match(result.rungs[3], /Better was exd5 .* capture/);
  assert.match(result.rungs[3], /1\.8 pawns/);
});

test('a check is detected', () => {
  const result = hint('4k3/8/8/8/8/8/8/4K2R w K - 0 1', 'h1h8');
  assert.equal(result.motif, 'check');
  assert.match(result.rungs[1], /check/i);
});

test('mate outranks capture and names a back-rank mate', () => {
  const result = hint('q5k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'a1a8');
  assert.equal(result.motif, 'mate');
  assert.match(result.rungs[3], /back-rank mate/);
});

test('promotion outranks check', () => {
  const result = hint('8/P7/8/8/8/8/8/K6k w - - 0 1', 'a7a8q');
  assert.equal(result.motif, 'promotion');
  assert.match(result.rungs[3], /a promotion/);
});

test('castling is detected', () => {
  const result = hint('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'e1g1');
  assert.equal(result.motif, 'castle');
  assert.match(result.rungs[1], /castl/i);
});

test('an undefended own piece is named', () => {
  const result = hint('2r1k3/8/8/8/8/2N5/8/4K3 w - - 0 1', 'e1e2');
  assert.equal(result.motif, 'hanging');
  assert.equal(result.side, 'you');
  assert.equal(result.square, 'c3');
  assert.match(result.rungs[1], /your pieces undefended/);
  assert.match(result.rungs[2], /Your knight on c3 is undefended/);
  assert.ok(!result.rungs[2].includes(result.target));
});

test('a quiet move with nothing hanging falls back to neutral', () => {
  const result = hint('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'g1f3');
  assert.equal(result.motif, null);
  assert.match(result.rungs[1], /engine seeing/);
  assert.match(result.rungs[2], /knight on g1/);
  assert.match(result.rungs[3], /^Better was Nf3\./);
});

test('capture outranks check', () => {
  const result = hint('4k2r/8/8/8/8/8/8/4K2R w K - 0 1', 'h1h8');
  assert.equal(result.motif, 'capture');
});

test('a forced mate is spelled out in the answer', () => {
  const result = hint('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'g1f3', 9999);
  assert.match(result.rungs[3], /a forced mate/);
});

test('a voluntary hint omits the loss and always has four rungs', () => {
  const result = hint('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'g1f3', null);
  assert.equal(result.rungs.length, 4);
  assert.equal(result.rungs[3], 'The best move is Nf3.');
  assert.ok(result.rungs.every((rung) => typeof rung === 'string' && rung.length > 0));
});

test('the narrow rung never leaks the target square', () => {
  for (const [fen, uci] of [
    ['rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'e4d5'],
    ['4k3/8/8/8/8/8/8/4K2R w K - 0 1', 'h1h8'],
    ['6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'a1a8'],
    ['8/P7/8/8/8/8/8/K6k w - - 0 1', 'a7a8q'],
    ['r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'e1g1'],
  ]) {
    const result = hint(fen, uci);
    assert.ok(!result.rungs[2].includes(result.target), `${uci}: narrow rung leaked ${result.target}`);
  }
});
