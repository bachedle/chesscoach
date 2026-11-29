const OLLAMA_URL = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'qwen2.5:3b';

function resultLabel(result, color) {
  if (result === 'draw') return 'drew';
  return result === 'win' ? 'won' : 'lost';
}

function lossText(loss) {
  return loss >= 9000 ? 'a forced mate' : `${(loss / 100).toFixed(1)} pawns`;
}

function fallbackReview({ meta, analysis, profile }) {
  const color = meta.color === 'white' ? 'White' : 'Black';
  const opponent = `Stockfish level ${meta.level} (~${meta.levelElo} Elo)`;
  const head = `You played ${analysis.moveCount} moves as ${color} against ${opponent} and ${resultLabel(meta.result, meta.color)}.`;
  const opening = profile?.openings && profile.openings !== 'unknown'
    ? ` Your latest opening was ${profile.openings}; keep one opening and learn its first six moves before adding another.`
    : '';
  if (!analysis.mistakes.length) {
    return `${head} No major evaluation swings were found. Keep the same process: check checks, captures and threats before every move, and review the game once without the engine. Drill: 10 tactics puzzles focused on undefended pieces.${opening}`;
  }
  const worst = analysis.mistakes
    .slice(0, 3)
    .map((mistake) => `${mistake.moveNumber}. ${mistake.san} (${lossText(mistake.loss)}; better was ${mistake.bestSan || 'another move'})`)
    .join('; ');
  return `${head} The costliest moments were ${worst}. Before each move, scan for undefended pieces, opponent checks and captures. Drill: 10 tactics puzzles on hanging pieces, then replay this game move by move and say the threat out loud before every move.${opening}`;
}

function buildPrompt({ profile, meta, analysis, history = [] }) {
  const notes = profile.notes.length ? profile.notes.join('\n') : 'none yet';
  const recent = history.length ? history.join('\n---\n') : 'none yet';
  const mistakes = analysis.mistakes.length
    ? analysis.mistakes
        .map((mistake) => `${mistake.moveNumber}. ${mistake.san} lost ${lossText(mistake.loss)}; better: ${mistake.bestSan}`)
        .join('\n')
    : 'none above 1 pawn';
  return `You are a blunt but encouraging chess coach. Write 120-180 words of plain prose, no headings, no lists.
The student is rated ${profile.rating}. They played ${meta.color} against Stockfish level ${meta.level} (~${meta.levelElo} Elo) and ${resultLabel(meta.result, meta.color)}. Hints used: ${meta.hints}.
Their latest opening: ${profile.openings}
Their recurring issues from previous notes: ${profile.mistakes}
Recent coach notes:
${notes}
Recent game notes (for recall only; do not repeat them verbatim):
${recent}
Biggest mistakes in this game:
${mistakes}
Name the single most important pattern, explain it in plain language, and give exactly two concrete drills for the next session. Do not invent moves that are not listed.`;
}

async function askOllama(prompt) {
  if (process.env.OLLAMA_DISABLED === '1') return null;
  try {
    const response = await fetch(`${OLLAMA_URL}/api/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        prompt,
        stream: false,
        options: { temperature: 0.4, num_predict: 350 },
      }),
      signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) return null;
    const data = await response.json();
    return data.response ? data.response.trim() : null;
  } catch {
    return null;
  }
}

async function generateReview(context) {
  const prompt = buildPrompt(context);
  const generated = await askOllama(prompt);
  return generated || fallbackReview(context);
}

module.exports = { generateReview, fallbackReview, buildPrompt, askOllama, lossText };
