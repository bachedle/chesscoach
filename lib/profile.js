const fs = require('node:fs');
const path = require('node:path');
const { applyResult } = require('./rating');

const DEFAULT_PROFILE = {
  rating: 500,
  games: 0,
  wins: 0,
  draws: 0,
  losses: 0,
  openings: 'unknown',
  mistakes: 'none yet',
  notes: [],
};

function defaultProfile() {
  return { ...DEFAULT_PROFILE, notes: [] };
}

function parseProfile(text) {
  const profile = defaultProfile();
  const rating = text.match(/^- Current rating: (\d+)/m);
  const games = text.match(/^- Games played: (\d+)/m);
  const record = text.match(/^- Record \(W\/D\/L\): (\d+)\/(\d+)\/(\d+)/m);
  const openings = text.match(/^- Openings: (.+)$/m);
  const mistakes = text.match(/^- Recurring mistakes: (.+)$/m);
  if (rating) profile.rating = Number(rating[1]);
  if (games) profile.games = Number(games[1]);
  if (record) {
    profile.wins = Number(record[1]);
    profile.draws = Number(record[2]);
    profile.losses = Number(record[3]);
  }
  if (openings) profile.openings = openings[1].trim();
  if (mistakes) profile.mistakes = mistakes[1].trim();
  const notes = text.split('## Recent coach notes')[1] || '';
  profile.notes = notes
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('- ') && line !== '- none yet')
    .map((line) => line.slice(2))
    .slice(0, 10);
  return profile;
}

function renderProfile(profile) {
  const floor = Math.max(100, profile.rating - 200);
  return `# Player Profile

- Current rating: ${profile.rating}
- Strength floor: ${floor}
- Games played: ${profile.games}
- Record (W/D/L): ${profile.wins}/${profile.draws}/${profile.losses}
- Openings: ${profile.openings}
- Recurring mistakes: ${profile.mistakes}

## Recent coach notes

${profile.notes.length ? profile.notes.map((note) => `- ${note}`).join('\n') : '- none yet'}
`;
}

function readProfile(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return defaultProfile();
    throw error;
  }
  // never fall back to 500: the next save would overwrite the real rating
  if (!/^- Current rating: \d+/m.test(text)) {
    throw new Error(`${file} has no "- Current rating:" line; fix it or delete the file`);
  }
  return parseProfile(text);
}

function writeProfile(file, profile) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, renderProfile(profile));
  fs.renameSync(temp, file);
}

function recordResult(profile, result, opponentElo) {
  profile.rating = applyResult(profile.rating, result, opponentElo);
  profile.games += 1;
  if (result === 'win') profile.wins += 1;
  else if (result === 'loss') profile.losses += 1;
  else profile.draws += 1;
  return profile;
}

function addNote(profile, note) {
  profile.notes.unshift(note);
  profile.notes = profile.notes.slice(0, 10);
  return profile;
}

module.exports = {
  defaultProfile,
  parseProfile,
  renderProfile,
  readProfile,
  writeProfile,
  recordResult,
  addNote,
};
