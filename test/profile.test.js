const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  readProfile,
  writeProfile,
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

function tempProfile(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chesscoach-'));
  const file = path.join(dir, 'profile.md');
  if (text !== undefined) fs.writeFileSync(file, text);
  return { dir, file };
}

test('a missing profile file starts a fresh one', () => {
  const { file } = tempProfile();
  assert.equal(readProfile(file).rating, 500);
});

test('an unreadable rating line is an error, not a silent reset to 500', () => {
  const { file } = tempProfile('# Player Profile\n\n- Current Rating: 900\n');
  assert.throws(() => readProfile(file), /Current rating/);
});

test('writing the profile is atomic and round-trips', () => {
  const { dir, file } = tempProfile();
  const profile = defaultProfile();
  profile.rating = 777;
  writeProfile(file, profile);
  assert.equal(readProfile(file).rating, 777);
  assert.deepEqual(fs.readdirSync(dir), ['profile.md']);
});
