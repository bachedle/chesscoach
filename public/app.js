import { Chess } from '/vendor/chess.js';
import '/vendor/gchessboard.js';
import { ICONS } from '/icons.js';
const LEVEL_ELO = [
  400, 500, 600, 700, 800, 900, 1000, 1100, 1200, 1300, 1400,
  1500, 1600, 1700, 1800, 1900, 2000, 2100, 2200, 2300, 2400,
];
const HYPE = [
  'Slow down. One clean move at a time.',
  'Find the threat before you find the move.',
  'You are not playing the engine. You are playing the pattern.',
  'Every game is a note in the notebook.',
];
const WIN_LINES = [
  'Good. Now name the one move you almost missed.',
  'Win logged. The pattern matters more than the score.',
  'That is one more page in the notebook.',
];

const SYMBOLS = { brilliant: '!!', great: '!', best: '\u2713', inaccuracy: '?!', mistake: '?', blunder: '??', good: '' };
const LABELS = {
  brilliant: 'Brilliant', great: 'Great move', best: 'Best move', good: 'Good',
  inaccuracy: 'Inaccuracy', mistake: 'Mistake', blunder: 'Blunder',
};
const NOTED = new Set(['brilliant', 'great', 'inaccuracy', 'mistake', 'blunder']);

const boardEl = document.getElementById('board');
const statusEl = document.getElementById('status');
const coachLineEl = document.getElementById('coach-line');
const ratingEl = document.getElementById('rating');
const profileEl = document.getElementById('profile');
const reviewEl = document.getElementById('review');
const nudgeEl = document.getElementById('nudge');
const planningEl = document.getElementById('planning');
const evalFillEl = document.getElementById('eval-fill');
const evalLabelEl = document.getElementById('eval-label');
const hintTextEl = document.getElementById('hint-text');
const colorSelect = document.getElementById('color');
const levelInput = document.getElementById('level');
const levelLabel = document.getElementById('level-label');
const newGameBtn = document.getElementById('new-game');
const hintBtn = document.getElementById('hint');
const resignBtn = document.getElementById('resign');
const pgnInput = document.getElementById('pgn');
const pgnFile = document.getElementById('pgn-file');
const importResult = document.getElementById('import-result');
const importBtn = document.getElementById('import');
const importStatus = document.getElementById('import-status');
const manualRating = document.getElementById('manual-rating');
const saveRatingBtn = document.getElementById('save-rating');

let game = new Chess();
let humanColor = 'white';
let levelValue = 0;
let hints = 0;
let phase = 'idle';
let premove = null;
let lastMove = null;
let hintMove = null;
let verdictMark = null;
let userArrows = [];
let userMarks = [];
let drawing = null;
let engineToken = 0;
let saved = false;
// review / replay + what-if
let reviewGame = null;     // separate chess.js; never mutates the live `game`
let recorded = [];         // verbose recorded plies
let reviewInfo = null;     // { moves, counts, players, opening, pgn }
let reviewNames = { white: 'White', black: 'Black' };
let reviewIndex = 0;       // plies applied to reviewGame from the recorded line
let whatIf = false;
let reviewBest = null;     // { from, to }
let reviewToken = 0;
const VERDICTS = ['brilliant', 'great', 'best', 'good', 'inaccuracy', 'mistake', 'blunder'];
let profile = {
  rating: 500,
  games: 0,
  wins: 0,
  draws: 0,
  losses: 0,
  openings: 'unknown',
  mistakes: 'none yet',
  notes: [],
};

async function api(url, body) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || response.statusText);
  return data;
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char]));
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function setStatus(text) {
  statusEl.textContent = text;
}

function hide(element) {
  element.classList.add('hidden');
}

function show(element) {
  element.classList.remove('hidden');
}

function updateLevelLabel() {
  levelValue = Number(levelInput.value);
  levelLabel.textContent = `Level ${levelValue} · ~${LEVEL_ELO[levelValue]} Elo`;
}

function setLevelBounds() {
  const floor = Number(profile.floorLevel ?? 0);
  levelInput.min = String(floor);
  if (Number(levelInput.value) < floor) levelInput.value = String(floor);
  updateLevelLabel();
}

function renderProfile() {
  ratingEl.textContent = `Rating ${profile.rating} · floor ${Math.max(100, profile.rating - 200)}`;
  manualRating.value = profile.rating;
  const notes = profile.notes?.length
    ? `<ul>${profile.notes.map((note) => `<li>${esc(note)}</li>`).join('')}</ul>`
    : '';
  profileEl.innerHTML = `<p>Record ${profile.wins}/${profile.draws}/${profile.losses} · ${profile.games} games</p>
    <p class="muted">Openings: ${esc(profile.openings)}</p>
    <p class="muted">Mistakes: ${esc(profile.mistakes)}</p>${notes}`;
}

function viewGame() {
  return reviewGame || game;
}

function findKing(color) {
  const board = viewGame().board();
  for (let rank = 0; rank < 8; rank += 1) {
    for (let file = 0; file < 8; file += 1) {
      const piece = board[rank][file];
      if (piece?.type === 'k' && piece.color === color) {
        return 'abcdefgh'[file] + (8 - rank);
      }
    }
  }
  return null;
}

function render() {
  const active = viewGame();
  boardEl.fen = active.fen();
  boardEl.orientation = humanColor;
  boardEl.turn = phase === 'over' || phase === 'review' ? undefined : humanColor;
  boardEl.interactive = phase !== 'over'; // human + premove + review
  syncArrows();
  markSquares();
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const FILES = 'abcdefgh';

function squareCenter(square, flipped) {
  const file = FILES.indexOf(square[0]);
  const rank = Number(square[1]) - 1;
  return [(flipped ? 7 - file : file) + 0.5, (flipped ? rank : 7 - rank) + 0.5];
}

// L-shaped arrow only for knight-shaped (2x1) moves; everything else is straight.
function syncArrows() {
  planningEl.querySelectorAll('polyline').forEach((el) => el.remove());
  const arrows = hintMove ? [{ ...hintMove, brush: 'primary' }] : [];
  for (const arrow of userArrows) arrows.push({ ...arrow, brush: 'secondary' });
  if (reviewBest) arrows.push({ ...reviewBest, brush: 'primary' });
  const flipped = boardEl.orientation === 'black';
  for (const { from, to, brush } of arrows) {
    const [x1, y1] = squareCenter(from, flipped);
    const [x2, y2] = squareCenter(to, flipped);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const knight = (Math.abs(dx) === 1 && Math.abs(dy) === 2) || (Math.abs(dx) === 2 && Math.abs(dy) === 1);
    // knight: elbow on the longer axis; otherwise a straight line to the target
    const elbow = knight ? (Math.abs(dx) > Math.abs(dy) ? [x2, y1] : [x1, y2]) : null;
    const fromX = elbow ? elbow[0] : x1;
    const fromY = elbow ? elbow[1] : y1;
    const segX = x2 - fromX;
    const segY = y2 - fromY;
    const length = Math.hypot(segX, segY); // always > 0; head pulled back onto the square
    const tip = [x2 - (segX / length) * 0.38, y2 - (segY / length) * 0.38];
    const line = document.createElementNS(SVG_NS, 'polyline');
    line.setAttribute('points', `${x1},${y1} ${elbow ? `${elbow[0]},${elbow[1]} ` : ''}${tip[0]},${tip[1]}`);
    line.setAttribute('class', brush);
    line.setAttribute('marker-end', `url(#arrow-head-${brush})`);
    planningEl.append(line);
  }
}

function markSquares() {
  boardEl.querySelectorAll('[data-mark]').forEach((el) => el.remove());
  const marks = [];
  if (lastMove) marks.push([lastMove.from, 'last'], [lastMove.to, 'last']);
  if (premove) marks.push([premove.from, 'premove'], [premove.to, 'premove']);
  if (viewGame().inCheck()) marks.push([findKing(viewGame().turn()), 'check']);
  for (const square of userMarks) marks.push([square, 'user']);
  for (const [square, kind] of marks) addMark(square, kind);
  if (verdictMark) {
    addMark(verdictMark.square, `tint ${verdictMark.kind}`);
    addMark(verdictMark.square, `badge ${verdictMark.kind}`, verdictMark.symbol);
  }
}

function addMark(square, kind, text) {
  if (!square) return;
  const span = document.createElement('span');
  span.slot = square;
  span.className = `mark ${kind}`;
  span.dataset.mark = '';
  if (text) span.textContent = text;
  boardEl.append(span);
}

function squareFromEvent(event) {
  for (const node of event.composedPath()) {
    if (node && node.dataset && node.dataset.square) return node.dataset.square;
  }
  return null;
}

function toggleUserMark(square) {
  const index = userMarks.indexOf(square);
  if (index === -1) userMarks.push(square);
  else userMarks.splice(index, 1);
  markSquares();
}

// chess.com-style right-click planning: drag to draw an arrow, click to highlight a square
boardEl.addEventListener('pointerdown', (event) => {
  if (event.button !== 2) return;
  event.preventDefault();
  const square = squareFromEvent(event);
  drawing = square ? { from: square, to: square } : null;
});

window.addEventListener('pointerup', () => { drawing = null; });

boardEl.addEventListener('pointerup', (event) => {
  if (event.button !== 2 || !drawing) return;
  event.preventDefault();
  const to = squareFromEvent(event) || drawing.to;
  const from = drawing.from;
  drawing = null;
  if (to && to !== from) {
    const existing = userArrows.findIndex((a) => a.from === from && a.to === to);
    if (existing === -1) userArrows.push({ from, to });
    else userArrows.splice(existing, 1);
  } else if (to) {
    toggleUserMark(to);
  }
  syncArrows();
});

boardEl.addEventListener('contextmenu', (event) => event.preventDefault());

boardEl.addEventListener('pointermove', (event) => {
  if (!drawing) return;
  const square = squareFromEvent(event);
  if (square) drawing.to = square;
});

function updateControls() {
  hintBtn.disabled = phase !== 'human' || game.isGameOver();
  resignBtn.disabled = phase === 'over' || phase === 'idle' || phase === 'review' || game.history().length === 0;
}

function gameResult() {
  const human = humanColor === 'white' ? 'w' : 'b';
  if (game.isCheckmate()) return game.turn() === human ? 'loss' : 'win';
  if (game.isDraw() || game.isStalemate() || game.isThreefoldRepetition()
    || game.isInsufficientMaterial() || game.isDrawByFiftyMoves()) return 'draw';
  return null;
}

function newGame() {
  if (game.history().length > 0 && !saved
    && !window.confirm('Discard this game without a review?')) return;
  stopReview();
  engineToken += 1;
  game = new Chess();
  humanColor = colorSelect.value === 'black' ? 'black' : 'white';
  hints = 0;
  premove = null;
  lastMove = null;
  hintMove = null;
  verdictMark = null;
  userArrows = [];
  userMarks = [];
  saved = false;
  phase = 'human';
  hide(nudgeEl);
  hide(hintTextEl);
  reviewEl.textContent = 'New game. The review will appear here when it ends.';
  render();
  updateControls();
  setEval(0);
  setStatus('Your move.');
  coachLineEl.textContent = pick(HYPE);
  if (humanColor === 'black') {
    phase = 'engine';
    render();
    engineReply(++engineToken);
  }
}

async function engineReply(token) {
  if (phase !== 'engine') return;
  setStatus('Stockfish is thinking…');
  updateControls();
  const fen = game.fen();
  try {
    const result = await api('/api/engine-move', { fen, level: levelValue });
    if (token !== engineToken || game.fen() !== fen) return;
    if (result.gameOver) {
      finishGame();
      return;
    }
    const move = game.move({
      from: result.from,
      to: result.to,
      promotion: result.promotion || 'q',
    });
    if (!move) throw new Error('engine returned an illegal move');
    lastMove = move;
    render();
    setEval(engineToWhite(result.eval, game.fen().split(' ')[1]));
    if (game.isGameOver()) {
      finishGame();
      return;
    }
    if (premove) {
      const queued = premove;
      premove = null;
      phase = 'human';
      if (attemptHumanMove(queued.from, queued.to)) return;
      setStatus('Premove was illegal.');
      updateControls();
      return;
    }
    phase = 'human';
    setStatus('Your move.');
    updateControls();
  } catch (error) {
    if (token !== engineToken) return;
    phase = 'human';
    setStatus(`Engine error: ${error.message}`);
    updateControls();
  }
}

function attemptHumanMove(from, to) {
  if (phase !== 'human' || game.isGameOver()) return false;
  const before = game.fen();
  const move = game.move({ from, to, promotion: 'q' });
  if (!move) {
    render();
    return false;
  }
  lastMove = move;
  hintMove = null;
  userArrows = [];
  userMarks = [];
  hide(hintTextEl);
  hide(nudgeEl);
  render();
  const token = ++engineToken;
  phase = 'engine';
  updateControls();
  setStatus('Coach is checking that move…');
  api('/api/check-move', {
    fenBefore: before,
    move: { from: move.from, to: move.to, promotion: move.promotion || 'q' },
    humanColor,
  }).then((result) => {
    if (token !== engineToken || phase === 'over') return;
    noteVerdict(result, move.to);
    setEval(humanToWhite(result.afterEval, humanColor));
    if (result.verdict === 'mistake' || result.verdict === 'blunder') showNudge(result, before);
  }).catch(() => {});
  if (game.isGameOver()) {
    finishGame();
    return true;
  }
  setTimeout(() => {
    if (token === engineToken) engineReply(token);
  }, 250);
  return true;
}

function noteVerdict(result, square) {
  const kind = result.verdict || 'good';
  // a badge with no symbol (good / fine) reads as a meaningless coloured dot
  const symbol = SYMBOLS[kind] || '';
  verdictMark = symbol ? { square, kind, symbol } : null;
  markSquares();
  if (NOTED.has(kind)) {
    coachLineEl.textContent = `${LABELS[kind]} ${SYMBOLS[kind] || ''}`.trim();
  }
}

function humanToWhite(cp, humanColor) {
  return humanColor === 'white' ? cp : -cp;
}

function setEval(cpWhite) {
  if (!evalFillEl || !Number.isFinite(cpWhite)) return;
  const clamped = Math.max(-2000, Math.min(2000, cpWhite));
  const pct = 100 / (1 + Math.exp(-clamped / 400)); // sigmoid, white fills from the bottom
  evalFillEl.style.height = `${pct.toFixed(1)}%`;
  const label = Math.abs(cpWhite) >= 10000 ? 'M' : (cpWhite / 100).toFixed(1);
  evalLabelEl.textContent = `${cpWhite > 0 ? '+' : ''}${label}`;
}

function showNudge(result, fenBefore) {
  nudgeEl.innerHTML = '';
  const text = document.createElement('div');
  const loss = result.loss >= 9000 ? 'a forced mate' : `${(result.loss / 100).toFixed(1)} pawns`;
  text.textContent = `${result.verdict[0].toUpperCase()}${result.verdict.slice(1)}: `
    + `${loss}. Better was ${result.bestSan || 'another move'}.`;
  const button = document.createElement('button');
  button.textContent = 'Undo and rethink';
  button.addEventListener('click', () => undoTo(fenBefore));
  nudgeEl.append(text, button);
  show(nudgeEl);
}

function engineToWhite(cp, turn) {
  // Stockfish scores for the side to move (the engine); turn is who moves next (you)
  return turn === 'w' ? -cp : cp;
}

function undoTo(fen) {
  engineToken += 1;
  try {
    game.load(fen);
  } catch {
    return;
  }
  phase = 'human';
  premove = null;
  lastMove = null;
  hintMove = null;
  verdictMark = null;
  hide(nudgeEl);
  hide(hintTextEl);
  render();
  setStatus('Rethink: find a better move.');
  updateControls();
}

async function finishGame(forcedResult) {
  if (phase === 'over') return;
  const result = forcedResult || gameResult();
  if (!result) return;
  const token = ++engineToken;
  phase = 'over';
  saved = true;
  premove = null;
  hintMove = null;
  hide(nudgeEl);
  hide(hintTextEl);
  render();
  updateControls();
  setStatus(result === 'win' ? 'You won. Saving the review…' : result === 'loss' ? 'You lost. Saving the review…' : 'Draw. Saving the review…');
  reviewEl.textContent = 'Coach is reviewing the game. On CPU this can take a minute…';
  try {
    const response = await api('/api/games', {
      pgn: game.pgn(),
      result,
      color: humanColor,
      level: levelValue,
      hints,
      imported: false,
    });
    if (token !== engineToken) return;
    profile = response.profile;
    renderProfile();
    setLevelBounds();
    reviewEl.textContent = `${response.review}\n\nSaved to ${response.path}`;
    startReview({ pgn, analysis: response.analysis, names: {} });
    renderSaved();
    startReview({ pgn: game.pgn(), analysis: response.analysis, names: appNames() });
    if (result === 'win') coachLineEl.textContent = pick(WIN_LINES);
    renderSaved();
  } catch (error) {
    if (token !== engineToken) return;
    saved = false;
    reviewEl.textContent = `Review failed: ${error.message}`;
  }
}

function formatEval(cp, mate) {
  if (mate !== null && mate !== undefined) return `mate in ${Math.abs(mate)}`;
  const value = (cp || 0) / 100;
  return `${value >= 0 ? '+' : ''}${value.toFixed(1)}`;
}

async function requestHint() {
  if (phase !== 'human' || game.isGameOver()) return;
  hintBtn.disabled = true;
  const fen = game.fen();
  const token = engineToken;
  setStatus('Stockfish is finding a move…');
  try {
    const result = await api('/api/hint', { fen });
    if (token !== engineToken || game.fen() !== fen || phase !== 'human') return;
    if (result.gameOver) {
      finishGame();
      return;
    }
    hints += 1;
    hintMove = result;
    render();
    hintTextEl.textContent = `Stockfish suggests ${result.san} (${formatEval(result.eval, result.mate)}). `
      + 'Find the idea behind it before you move.';
    show(hintTextEl);
    setStatus('Your move.');
  } catch (error) {
    setStatus(`Hint failed: ${error.message}`);
  } finally {
    updateControls();
  }
}

boardEl.addEventListener('movestart', (event) => {
  const { from, piece, setTargets } = event.detail;
  if (phase === 'review') { // what-if: either side may move
    setTargets(viewGame().moves({ square: from, verbose: true }).map((move) => move.to));
    return;
  }
  if (phase === 'over' || piece.color !== humanColor) {
    setTargets([]);
    return;
  }
  if (phase !== 'human') return; // premove: any square is a target
  setTargets(game.moves({ square: from, verbose: true }).map((move) => move.to));
});

boardEl.addEventListener('moveend', (event) => {
  event.preventDefault();
  const { from, to } = event.detail;
  // reset the board's own move state first; we always drive the position ourselves
  queueMicrotask(() => {
    boardEl.cancelMove();
    if (phase === 'review') {
      reviewMove(from, to);
    } else if (phase === 'human') {
      attemptHumanMove(from, to);
    } else if (phase === 'engine') {
      premove = { from, to, promotion: 'q' };
      render();
      setStatus(`Premove ${from}\u2013${to}.`);
    }
  });
});


newGameBtn.addEventListener('click', newGame);
hintBtn.addEventListener('click', requestHint);
resignBtn.addEventListener('click', () => {
  if (phase !== 'over' && game.history().length > 0) finishGame('loss');
});
levelInput.addEventListener('input', updateLevelLabel);

importBtn.addEventListener('click', async () => {
  const pgn = pgnInput.value.trim();
  if (!pgn) return;
  importBtn.disabled = true;
  importStatus.textContent = 'Reviewing…';
  try {
    const response = await api('/api/games', {
      pgn,
      imported: true,
      color: colorSelect.value,
      level: levelValue,
      hints: 0,
      result: importResult.value || undefined,
    });
    profile = response.profile;
    renderProfile();
    setLevelBounds();
    reviewEl.textContent = `${response.review}\n\nSaved to ${response.path}`;
    startReview({ pgn, analysis: response.analysis, names: {} });
    renderSaved();
    importStatus.textContent = 'Saved.';
  } catch (error) {
    importStatus.textContent = `Failed: ${error.message}`;
  } finally {
    importBtn.disabled = false;
  }
});

pgnFile.addEventListener('change', async () => {
  const file = pgnFile.files[0];
  if (file) pgnInput.value = await file.text();
});

saveRatingBtn.addEventListener('click', async () => {
  try {
    const response = await api('/api/profile/rating', { rating: Number(manualRating.value) });
    profile = response;
    renderProfile();
    setLevelBounds();
    setStatus(`Rating set to ${profile.rating}.`);
  } catch (error) {
    setStatus(`Rating update failed: ${error.message}`);
  }
});


// ---------------- review / replay + what-if ----------------
function cleanName(value) {
  return typeof value === 'string' && value.trim() && value.trim() !== '?' ? value.trim() : null;
}

function bestArrow(bestUci, playedUci) {
  if (!bestUci || bestUci === '(none)') return null;
  const from = bestUci.slice(0, 2);
  const to = bestUci.slice(2, 4);
  if (from === to) return null;
  if (playedUci && bestUci === playedUci) return null; // played == best: no arrow
  return { from, to };
}

function stopReview() {
  reviewGame = null;
  recorded = [];
  reviewInfo = null;
  reviewBest = null;
  whatIf = false;
  reviewToken += 1;
  renderReview();
}

function startReview({ pgn, analysis, names }) {
  reviewInfo = { ...analysis, pgn };
  recorded = analysis.moves;
  reviewNames = {
    white: cleanName(names && names.white) || cleanName(analysis.players && analysis.players.white) || 'White',
    black: cleanName(names && names.black) || cleanName(analysis.players && analysis.players.black) || 'Black',
  };
  reviewBest = null;
  verdictMark = null;
  lastMove = null;
  premove = null;
  hintMove = null;
  userArrows = [];
  userMarks = [];
  whatIf = false;
  reviewToken += 1;
  phase = 'review';
  setReviewIndex(0);
}

function setReviewIndex(index) {
  const clamped = Math.max(0, Math.min(recorded.length, index));
  reviewIndex = clamped;
  whatIf = false;
  reviewToken += 1; // drop in-flight what-if
  reviewGame = new Chess();
  for (let k = 0; k < clamped; k += 1) reviewGame.move(recorded[k].san);
  lastMove = null;
  verdictMark = null;
  reviewBest = null;
  const last = recorded[clamped - 1];
  if (last) {
    lastMove = { from: last.from, to: last.to };
    const symbol = SYMBOLS[last.verdict] || '';
    verdictMark = symbol ? { square: last.to, kind: last.verdict, symbol } : null;
    reviewBest = bestArrow(last.bestUci, last.uci);
    setEval(humanToWhite(last.afterEval, last.color));
  } else {
    setEval(0);
  }
  render();
  renderReview();
}

function reviewMove(from, to) {
  const active = viewGame();
  if (!active) return;
  const fenBefore = active.fen();
  const mover = active.turn() === 'w' ? 'white' : 'black';
  const move = active.move({ from, to, promotion: 'q' });
  if (!move) { render(); return; }
  whatIf = true;
  verdictMark = null;
  reviewBest = null;
  lastMove = { from, to };
  const token = (reviewToken += 1);
  render();
  renderReview();
  const playedUci = `${move.from}${move.to}${move.promotion || ''}`;
  api('/api/check-move', { fenBefore, move: { from, to, promotion: 'q' }, humanColor: mover })
    .then((result) => {
      if (token !== reviewToken || phase !== 'review') return;
      noteVerdict(result, move.to);          // classification badge in this branch
      setEval(humanToWhite(result.afterEval, mover));
      reviewBest = bestArrow(result.bestmove, playedUci); // best for the resulting position
      render();
      renderReview();
    })
    .catch(() => {});
}

function renderReview() {
  const panel = document.getElementById('review-panel');
  if (!panel) return;
  if (!reviewInfo) { panel.classList.add('hidden'); panel.innerHTML = ''; return; }
  panel.classList.remove('hidden');
  const { counts, opening, moves } = reviewInfo;
  const o = opening || { name: 'Unknown opening', eco: null };
  const rows = VERDICTS.map((verdict) => `
    <tr><td>${SYMBOLS[verdict] ? `<span class="sym">${SYMBOLS[verdict]}</span>` : ''}</td>
    <td>${LABELS[verdict]}</td><td class="num">${counts.white[verdict]}</td><td class="num">${counts.black[verdict]}</td></tr>`).join('');
  const total = moves.length;
  let list = '';
  for (let i = 0; i < moves.length; i += 2) {
    const w = moves[i];
    const b = moves[i + 1];
    const cell = (m) => {
      if (!m) return '';
      const sym = SYMBOLS[m.verdict] ? ` <span class="sym">${SYMBOLS[m.verdict]}</span>` : '';
      const cur = (m.ply === reviewIndex && !whatIf) ? ' cur' : '';
      return `<button class="ply${cur}" data-ply="${m.ply}">${esc(m.san)}${sym}</button>`;
    };
    list += `<div class="moverow"><span class="movenum">${w.moveNumber}.</span>${cell(w)}${cell(b)}</div>`;
  }
  panel.innerHTML = `
    <div class="review-panel">
      <p class="opening"><strong>${esc(o.name)}</strong>${o.eco ? ` <span class="muted">${esc(o.eco)}</span>` : ''}</p>
      <p class="muted players">${esc(reviewNames.white)} vs ${esc(reviewNames.black)} · move ${reviewIndex === 0 ? 'start' : `${Math.ceil(reviewIndex / 2)}`}${whatIf ? ' · what-if' : ''}</p>
      <div class="replay-nav">
        <button data-nav="start" title="Back to start" aria-label="Back to start" ${reviewIndex === 0 && !whatIf ? 'disabled' : ''}>${ICONS.backToStart}</button>
        <button data-nav="prev" title="Back one move" aria-label="Back one move" ${reviewIndex === 0 && !whatIf ? 'disabled' : ''}>${ICONS.backOne}</button>
        <button data-nav="next" title="Forward one move" aria-label="Forward one move" ${reviewIndex >= total && !whatIf ? 'disabled' : ''}>${ICONS.forwardOne}</button>
        <button data-nav="end" title="To end" aria-label="To end" ${reviewIndex >= total && !whatIf ? 'disabled' : ''}>${ICONS.toEnd}</button>
      </div>
      <div class="movelist">${list}</div>
      <table class="counts"><thead><tr><th></th><th></th><th>${esc(reviewNames.white)}</th><th>${esc(reviewNames.black)}</th></tr></thead>
      <tbody>${rows}</tbody></table>
    </div>`;
}

// event delegation (panel re-rendered each time)
document.addEventListener('click', (event) => {
  const panel = document.getElementById('review-panel');
  if (!panel || !panel.contains(event.target)) return;
  const nav = event.target.closest('[data-nav]');
  if (nav && !nav.disabled) {
    const total = recorded.length;
    const to = { start: 0, prev: reviewIndex - 1, next: reviewIndex + 1, end: total }[nav.dataset.nav];
    setReviewIndex(to);
    return;
  }
  const ply = event.target.closest('[data-ply]');
  if (ply) setReviewIndex(Number(ply.dataset.ply));
});

// ---------------- saved-game history ----------------
let savedByName = new Map();
async function renderSaved() {
  const list = document.getElementById('saved-games');
  if (!list) return;
  let games = [];
  try { games = await fetch('/api/games').then((r) => r.json()); } catch { games = []; }
  savedByName = new Map(games.map((g) => [g.name, g]));
  list.innerHTML = games.length
    ? games.map((g) => `<button data-load="${esc(g.name)}">${esc(g.name)}${g.white || g.black ? ` · ${esc(g.white || '?')} vs ${esc(g.black || '?')}` : ''}</button>`).join('')
    : '<span class="muted">No saved games yet.</span>';
}

document.addEventListener('click', async (event) => {
  const btn = event.target.closest('[data-load]');
  if (!btn) return;
  const saved = savedByName.get(btn.dataset.load);
  if (!saved || !saved.pgn) return;
  try {
    const analysis = await api('/api/analyze', { pgn: saved.pgn, color: colorSelect.value });
    startReview({ pgn: saved.pgn, analysis, names: { white: saved.white, black: saved.black } });
  } catch (error) { setStatus(`Could not load game: ${error.message}`); }
});

function stockfishName(color) {
  return `Stockfish level ${levelValue}`;
}
function appNames() {
  return humanColor === 'white'
    ? { white: 'You', black: stockfishName('black') }
    : { white: stockfishName('white'), black: 'You' };
}

async function init() {
  try {
    const response = await fetch('/api/profile');
    if (!response.ok) throw new Error((await response.json()).error || response.statusText);
    profile = await response.json();
  } catch (error) {
    setStatus(`Could not load the profile: ${error.message}`);
  }
  renderProfile();
  setLevelBounds();
  newGame();
  renderSaved();
}

init();
