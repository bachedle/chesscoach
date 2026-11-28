const test = require('node:test');
const assert = require('node:assert/strict');
const {
  defaultProfile,
  parseProfile,
  renderProfile,
  recordResult,
  addNote,
} = require('../lib/profile');

test('profile Markdown round-trips', () => {
  const profile = defaultProfile();
  profile.rating = 812;
  profile.games = 4;
  profile.wins = 2;
  profile.draws = 1;
  profile.losses = 1;
  profile.openings = 'Italian';
  profile.mistakes = 'hanging pieces';
  addNote(profile, '2026-11-28: stop hanging knights');

  const parsed = parseProfile(renderProfile(profile));
  assert.equal(parsed.rating, 812);
  assert.equal(parsed.games, 4);
  assert.equal(parsed.wins, 2);
  assert.equal(parsed.draws, 1);
  assert.equal(parsed.losses, 1);
  assert.equal(parsed.openings, 'Italian');
  assert.equal(parsed.mistakes, 'hanging pieces');
  assert.deepEqual(parsed.notes, ['2026-11-28: stop hanging knights']);
});

test('empty profile notes do not become a fake note', () => {
  const parsed = parseProfile(renderProfile(defaultProfile()));
  assert.deepEqual(parsed.notes, []);
});

test('notes are capped at ten', () => {
  const profile = defaultProfile();
  for (let index = 0; index < 12; index += 1) addNote(profile, `note ${index}`);
  assert.equal(profile.notes.length, 10);
  assert.equal(profile.notes[0], 'note 11');
});

test('recording a result updates rating and record', () => {
  const profile = defaultProfile();
  recordResult(profile, 'win', 500);
  assert.equal(profile.games, 1);
  assert.equal(profile.wins, 1);
  assert.equal(profile.rating, 516);
});
