const fs = require('node:fs');
const path = require('node:path');
const { lossText } = require('./coach');

function stamp(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  return {
    file: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`,
    human: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`,
  };
}

function renderGameNote({ meta, pgn, review, analysis, date = new Date() }) {
  const when = stamp(date);
  const mistakes = analysis.mistakes.length
    ? analysis.mistakes
        .map((mistake) => `| ${mistake.moveNumber}. ${mistake.san} | ${mistake.bestSan || '-'} | ${lossText(mistake.loss)} |`)
        .join('\n')
    : '| none | - | 0 |';
  const rating = meta.imported
    ? `- Rating: ${meta.ratingBefore} (imported, unchanged)`
    : `- Rating: ${meta.ratingBefore} → ${meta.ratingAfter}`;
  return `# Game — ${when.human}

- Result: ${meta.result}
- Color: ${meta.color}
- Opponent: Stockfish level ${meta.level} (~${meta.levelElo} Elo)
${rating}
- Hints used: ${meta.hints}
- Source: ${meta.imported ? 'imported PGN' : 'played'}

## PGN

\`\`\`pgn
${pgn.trim()}
\`\`\`

## Coach review

${review.trim()}

## Biggest mistakes

| Move | Better | Pawns lost |
| --- | --- | --- |
${mistakes}
`;
}

function saveGameNote({ gamesDir, meta, pgn, review, analysis, date = new Date() }) {
  fs.mkdirSync(gamesDir, { recursive: true });
  const when = stamp(date);
  let file = path.join(gamesDir, `${when.file}.md`);
  let suffix = 1;
  while (fs.existsSync(file)) {
    file = path.join(gamesDir, `${when.file}-${suffix}.md`);
    suffix += 1;
  }
  fs.writeFileSync(file, renderGameNote({ meta, pgn, review, analysis, date }));
  return file;
}

function readRecentGames(gamesDir, limit = 5) {
  try {
    return fs
      .readdirSync(gamesDir)
      .filter((file) => file.endsWith('.md'))
      .sort()
      .reverse()
      .slice(0, limit)
      .map((file) => fs.readFileSync(path.join(gamesDir, file), 'utf8').slice(0, 1200));
  } catch {
    return [];
  }
}

module.exports = { stamp, renderGameNote, saveGameNote, readRecentGames };
