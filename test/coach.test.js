const test = require('node:test');
const assert = require('node:assert/strict');
const { fallbackReview, buildPrompt, askOllama } = require('../lib/coach');

const profile = {
  rating: 500,
  notes: ['2026-11-27: hangs pieces after move 15'],
  mistakes: 'hanging pieces',
};
const meta = {
  result: 'loss',
  color: 'white',
  level: 1,
  levelElo: 500,
  hints: 1,
};
const analysis = {
  moveCount: 32,
  mistakes: [
    { moveNumber: 12, san: 'Nf3', bestSan: 'Nc3', loss: 230, verdict: 'mistake' },
  ],
};

test('fallback review names the worst move and a drill', () => {
  const review = fallbackReview({ meta, analysis });
  assert.match(review, /12\. Nf3/);
  assert.match(review, /Nc3/);
  assert.match(review, /Drill/);
});

test('fallback mentions the latest opening when known', () => {
  const review = fallbackReview({
    meta,
    analysis,
    profile: { ...profile, openings: 'e4 e5 Nf3 Nc6' },
  });
  assert.match(review, /latest opening was e4 e5 Nf3 Nc6/);
});

test('a forced mate is not described as 99 pawns', () => {
  const review = fallbackReview({
    meta,
    analysis: { moveCount: 4, mistakes: [{ moveNumber: 2, san: 'g4', bestSan: 'e4', loss: 9932 }] },
  });
  assert.match(review, /forced mate/);
  assert.doesNotMatch(review, /99\.3/);
});

test('prompt includes profile memory and mistakes', () => {
  const prompt = buildPrompt({
    profile,
    meta,
    analysis,
    history: ['Old game: hung a knight on move 9.'],
  });
  assert.match(prompt, /hangs pieces after move 15/);
  assert.match(prompt, /Old game: hung a knight on move 9/);
  assert.match(prompt, /12\. Nf3/);
  assert.match(prompt, /two concrete drills/);
});

test('Ollama can be disabled for deterministic reviews', async () => {
  const previous = process.env.OLLAMA_DISABLED;
  process.env.OLLAMA_DISABLED = '1';
  try {
    assert.equal(await askOllama('test'), null);
  } finally {
    if (previous === undefined) delete process.env.OLLAMA_DISABLED;
    else process.env.OLLAMA_DISABLED = previous;
  }
});
