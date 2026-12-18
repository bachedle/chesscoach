const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { saveGameNote, renderGameNote, readRecentGames, listSavedGames } = require('../lib/store');

const pgn = '[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1-0';

test('game note contains the PGN, review and mistakes', () => {
  const note = renderGameNote({
    meta: {
      result: 'win',
      color: 'white',
      level: 3,
      levelElo: 700,
      hints: 2,
      ratingBefore: 500,
      ratingAfter: 516,
      imported: false,
    },
    pgn,
    review: 'You won. Stop hanging pieces.',
    analysis: {
      mistakes: [{ moveNumber: 4, san: 'Nf3', bestSan: 'Nc3', loss: 220 }],
    },
    date: new Date('2026-11-28T10:30:00'),
  });
  assert.match(note, /# Game — 2026-11-28 10:30/);
  assert.match(note, /1\. e4 e5/);
  assert.match(note, /Stop hanging pieces/);
  assert.match(note, /Nf3/);
  assert.match(note, /500 → 516/);
});

test('saving writes one Markdown file per game', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chesscoach-'));
  const file = saveGameNote({
    gamesDir: dir,
    meta: {
      result: 'loss',
      color: 'black',
      level: 0,
      levelElo: 400,
      hints: 0,
      ratingBefore: 500,
      ratingAfter: 492,
      imported: false,
    },
    pgn,
    review: 'Review text.',
    analysis: { mistakes: [] },
    date: new Date('2026-11-28T10:30:00'),
  });
  assert.ok(fs.existsSync(file));
  assert.match(path.basename(file), /^2026-11-28-103000\.md$/);
  assert.match(fs.readFileSync(file, 'utf8'), /Review text/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('recent games are returned newest first', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chesscoach-'));
  fs.writeFileSync(path.join(dir, '2026-11-27-100000.md'), 'old game');
  fs.writeFileSync(path.join(dir, '2026-11-28-100000.md'), 'new game');
  assert.deepEqual(readRecentGames(dir, 5), ['new game', 'old game']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('listSavedGames returns saved notes with PGN and player names, newest first', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chesscoach-'));
  const pgn = '[White "Alice"]\n[Black "Bob"]\n[ECO "A04"]\n\n1. e4 e5 1-0';
  saveGameNote({ gamesDir: dir, meta: { result: 'win', color: 'white', level: 0, levelElo: 400, hints: 0, ratingBefore: 500, ratingAfter: 500 }, pgn, review: 'ok', analysis: { moveCount: 1, mistakes: [] } });
  const games = listSavedGames(dir);
  assert.equal(games.length, 1);
  assert.equal(games[0].white, 'Alice');
  assert.equal(games[0].black, 'Bob');
  assert.equal(games[0].eco, 'A04');
  assert.ok(games[0].pgn.includes('1. e4 e5'));
  assert.equal(games[0].result, 'win');
});

test('listSavedGames ignores a directory named like a markdown file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chesscoach-'));
  fs.mkdirSync(path.join(dir, 'fake.md'));
  assert.deepEqual(listSavedGames(dir), []);
  fs.rmSync(dir, { recursive: true, force: true });
});
