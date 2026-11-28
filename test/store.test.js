const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { saveGameNote, renderGameNote, readRecentGames } = require('../lib/store');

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
