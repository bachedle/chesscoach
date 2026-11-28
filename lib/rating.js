// Approximate Elo for Stockfish "Skill Level" 0-20. Shortcut: the real curve
// is not linear, upgrade to measured levels if rating accuracy matters.
const LEVEL_ELO = [
  400, 500, 600, 700, 800, 900, 1000, 1100, 1200, 1300, 1400,
  1500, 1600, 1700, 1800, 1900, 2000, 2100, 2200, 2300, 2400,
];

function clamp(value, min, max) {
  const number = Number(value);
  return Math.min(max, Math.max(min, Number.isFinite(number) ? number : min));
}

function eloForLevel(level) {
  return LEVEL_ELO[clamp(Math.round(level), 0, 20)];
}

function levelForElo(elo) {
  const index = LEVEL_ELO.findIndex((value) => value >= elo);
  return index === -1 ? 20 : index;
}

function floorLevel(rating) {
  return levelForElo(rating - 200);
}

function expectedScore(playerElo, opponentElo) {
  return 1 / (1 + 10 ** ((opponentElo - playerElo) / 400));
}

function applyResult(rating, result, opponentElo, k = 32) {
  const score = result === 'win' ? 1 : result === 'loss' ? 0 : 0.5;
  const next = rating + k * (score - expectedScore(rating, opponentElo));
  return clamp(Math.round(next), 100, 3000);
}

module.exports = {
  LEVEL_ELO,
  clamp,
  eloForLevel,
  levelForElo,
  floorLevel,
  expectedScore,
  applyResult,
};
