const test = require('node:test');
const assert = require('node:assert/strict');
const {
  eloForLevel,
  levelForElo,
  floorLevel,
  expectedScore,
  applyResult,
} = require('../lib/rating');

test('level to Elo mapping is stable', () => {
  assert.equal(eloForLevel(0), 400);
  assert.equal(eloForLevel(10), 1400);
  assert.equal(eloForLevel(20), 2400);
  assert.equal(levelForElo(650), 3);
});

test('strength floor is 200 points below the rating', () => {
  assert.equal(floorLevel(500), 0);
  assert.equal(floorLevel(1000), 4);
});

test('equal opponents gain or lose 16 points', () => {
  assert.equal(expectedScore(500, 500), 0.5);
  assert.equal(applyResult(500, 'win', 500), 516);
  assert.equal(applyResult(500, 'loss', 500), 484);
  assert.equal(applyResult(500, 'draw', 500), 500);
});

test('a win against a stronger opponent gains more', () => {
  assert.ok(applyResult(500, 'win', 900) > applyResult(500, 'win', 500));
});

test('rating is clamped to the supported range', () => {
  assert.equal(applyResult(100, 'loss', 2400), 100);
  assert.equal(applyResult(3000, 'win', 400), 3000);
});
