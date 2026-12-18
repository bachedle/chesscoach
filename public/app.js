import { Chess } from '/vendor/chess.js';
import '/vendor/gchessboard.js';
import { ICONS } from '/icons.js';
const LEVEL_ELO = [
  400, 500, 600, 700, 800, 900, 1000, 1100, 1200, 1300, 1400,
  1500, 1600, 1700, 1800, 1900, 2000, 2100, 2200, 2300, 2400,
];



const SYMBOLS = { brilliant: '!!', great: '!', best: '\u2713', inaccuracy: '?!', mistake: '?', blunder: '??', good: '' };
const LABELS = {
  brilliant: 'Brilliant', great: 'Great move', best: 'Best move', good: 'Good',
  inaccuracy: 'Inaccuracy', mistake: 'Mistake', blunder: 'Blunder',
};
const TABLE_LABELS = { ...LABELS, great: 'Great', best: 'Best' };
const NOTED = new Set(['brilliant', 'great', 'inaccuracy', 'mistake', 'blunder']);
const PIECE_NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const PRAISE = { brilliant: 'Brilliant find!', great: 'Great move!' };
const COACH_AVATAR = '<svg class="coach-speaker" aria-hidden="true" focusable="false"><use href="#coach-avatar"></use></svg>';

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
const evalBarEl = document.getElementById('eval-bar');
const colorSelect = document.getElementById('color');
const levelInput = document.getElementById('level');
const levelLabel = document.getElementById('level-label');
const newGameBtn = document.getElementById('new-game');
const undoBtn = document.getElementById('undo');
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
// live hint ladder
const HINT_MAX = 4;
let hintCounts = new Map();     // FEN -> attempts
let hintHistory = new Map();    // FEN -> { moveNumber, san, verdict, attempts, answerRevealed }
let hintState = null;           // { fen, hint, rung, loss, verdict, san, pendingToken, auto, mode? }
let totalMistakes = 0;
let mistakeStreak = 0;
let rushingShown = false;
let streakShown = false;
let hintsShown = 0;             // every rung displayed
let answersRevealed = 0;        // every rung-4 display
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
  boardEl.interactive = phase !== 'over' && !hintState; // no premove/move while a hint is open
  evalBarEl.classList.toggle('live-hidden', phase !== 'review'); // eval bar only in review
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
  const active = viewGame();
  const marks = [];
  if (lastMove) marks.push([lastMove.from, 'last'], [lastMove.to, 'last']);
  if (premove) marks.push([premove.from, 'premove'], [premove.to, 'premove']);
  if (active.inCheck()) marks.push([findKing(active.turn()), 'check']);
  for (const square of userMarks) marks.push([square, 'user']);
  for (const [square, kind] of marks) addMark(square, kind);
  if (verdictMark) {
    addMark(verdictMark.square, `tint ${verdictMark.kind}`);
    addMark(verdictMark.square, `badge ${verdictMark.kind}`, verdictMark.symbol);
  }
  if (active.isCheckmate()) { // keep the board, mark who won
    const loser = active.turn();
    const winner = loser === 'w' ? 'b' : 'w';
    addMark(findKing(loser), 'king-tint loss');
    addMark(findKing(winner), 'king-tint win');
    addKingMark(findKing(loser), 'loss');
    addKingMark(findKing(winner), 'win');
  }
}

function addKingMark(square, kind) {
  if (!square) return;
  const span = document.createElement('span');
  span.slot = square;
  span.className = `mark badge king ${kind}`;
  span.dataset.mark = '';
  span.innerHTML = ICONS.crown;
  boardEl.append(span);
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
  hintBtn.disabled = phase !== 'human' || game.isGameOver() || hintState !== null;
  hintBtn.setAttribute('aria-pressed', String(hintState !== null && hintState.mode !== 'praise'));
  undoBtn.disabled = phase !== 'human' || !(hintState?.fen || lastMove?.before);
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
  // reset live hint ladder
  hintCounts.clear();
  hintHistory.clear();
  hintState = null;
  totalMistakes = 0;
  mistakeStreak = 0;
  rushingShown = false;
  streakShown = false;
  hintsShown = 0;
  answersRevealed = 0;
  reviewEl.textContent = 'No review yet.';
  render();
  updateControls();
  setEval(0);
  setStatus('Your move.');
  coachLineEl.textContent = '';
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
    const turn = game.fen().split(' ')[1];
    setEval(engineToWhite(result.eval, turn), engineToWhite(result.mate, turn));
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
  hintState = null;
  premove = null;
  userArrows = [];
  userMarks = [];
  hide(nudgeEl);
  render();
  const token = ++engineToken;
  phase = 'engine';
  updateControls();
  setStatus('Coach is checking that move…');

  if (game.isGameOver()) { // game over on the move: no hint pause, straight to review
    finishGame();
    return true;
  }

  api('/api/check-move', {
    fenBefore: before,
    move: { from: move.from, to: move.to, promotion: move.promotion || undefined },
    humanColor,
  }).then((result) => {
    if (token !== engineToken || phase !== 'engine') return;
    noteVerdict(result, move.to);
    setEval(humanToWhite(result.afterEval, humanColor), humanToWhite(result.afterMate, humanColor));
    if (result.verdict === 'brilliant' || result.verdict === 'great') {
      mistakeStreak = 0;
      streakShown = false;
      showPraise({
        hint: result.hint,
        verdict: result.verdict,
        move,
        pendingToken: token,
      });
      return; // engine stays paused while the praise bubble is open
    }
    if (result.verdict === 'mistake' || result.verdict === 'blunder') {
      totalMistakes += 1;
      mistakeStreak += 1;
      showHint({
        fen: before,
        hint: result.hint,
        loss: result.loss,
        verdict: result.verdict,
        san: move.san,
        auto: true,
        pendingToken: token,
      });
      maybePacingLine();
      return; // engine stays paused while the hint is open
    }
    mistakeStreak = 0;
    streakShown = false;
    scheduleEngineReply(token);
  }).catch(() => scheduleEngineReply(token));
  return true;
}

function scheduleEngineReply(token) {
  setTimeout(() => { if (token === engineToken) engineReply(token); }, 250);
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
  if (!Number.isFinite(cp)) return null; // setEval ignores non-finite
  return humanColor === 'white' ? cp : -cp;
}

function setEval(cpWhite, mateWhite = null) {
  if (!evalFillEl || !Number.isFinite(cpWhite)) return;
  const clamped = Math.max(-2000, Math.min(2000, cpWhite));
  const pct = 100 / (1 + Math.exp(-clamped / 400)); // sigmoid, white fills from the bottom
  evalFillEl.style.height = `${pct.toFixed(1)}%`;
  let label;
  let description;
  if (Number.isFinite(mateWhite)) {
    const n = Math.abs(mateWhite);
    if (mateWhite === 0) {
      label = 'M0';
      description = 'checkmate';
    } else {
      label = mateWhite > 0 ? `M${n}` : `-M${n}`;
      description = `${mateWhite > 0 ? 'White' : 'Black'} mates in ${n}`;
    }
  } else {
    const cp = (cpWhite / 100).toFixed(1);
    label = Math.abs(cpWhite) >= 10000 ? 'M' : `${cpWhite > 0 ? '+' : ''}${cp}`;
    description = label;
  }
  evalLabelEl.textContent = label;
  evalLabelEl.title = description;
  evalBarEl.setAttribute('aria-label', `Evaluation: ${description}`);
}

// praise pauses the engine through hintState but never touches the hint ladder
function showPraise({ hint, verdict, move, pendingToken }) {
  hintMove = null;
  premove = null;
  hintState = { mode: 'praise', hint, verdict, move, pendingToken };
  render();
  renderHint();
  updateControls();
}

function playedBest(hint, move) {
  return Boolean(hint?.arrow && move
    && hint.arrow.from === move.from && hint.arrow.to === move.to);
}

// only restates facts buildHint already proved about the engine's best move
function praiseIdea(hint, move, verdict) {
  if (playedBest(hint, move)) {
    const piece = PIECE_NAMES[hint.piece] || 'piece';
    switch (hint.motif) {
      case 'mate': return 'a mating move.';
      case 'promotion': return 'the pawn promotes.';
      case 'capture': return `a capture on ${hint.target}.`;
      case 'check': return 'a check.';
      case 'castle': return 'castling the king.';
      case 'hanging':
        if (hint.side === 'opponent') return `their ${piece} on ${hint.square} is undefended.`;
        break;
      default: return "the engine's top choice.";
    }
  }
  return verdict === 'brilliant'
    ? 'a sound material sacrifice.'
    : 'a move the engine ranks among the best here.';
}

function renderPraise() {
  const { hint, verdict, move } = hintState;
  nudgeEl.dataset.verdict = verdict;
  nudgeEl.innerHTML = `
    <div class="hint-head">${COACH_AVATAR}${esc(LABELS[verdict])} <span class="hint-sym" aria-hidden="true">${esc(SYMBOLS[verdict] || '')}</span></div>
    <div class="hint-body">
      <p class="praise">${esc(PRAISE[verdict])}</p>
      <p class="idea">The idea: ${esc(praiseIdea(hint, move, verdict))}</p>
    </div>
    <div class="hint-actions">
      <button type="button" data-hint="continue">Continue</button>
    </div>`;
  show(nudgeEl);
}

function showHint({ fen, hint, loss, verdict, san, auto, pendingToken }) {
  if (!hint) { // fallback: never stall
    hintState = null; hintMove = null; hide(nudgeEl);
    render();
    if (pendingToken && phase === 'engine') engineReply(pendingToken);
    else if (pendingToken) scheduleEngineReply(pendingToken);
    else { setStatus('Your move.'); updateControls(); }
    return;
  }
  const count = (hintCounts.get(fen) || 0) + 1;
  hintCounts.set(fen, count);
  const rung = Math.min(count, HINT_MAX);
  hintsShown += 1;
  if (rung === HINT_MAX) {
    answersRevealed += 1;
    hintMove = hint.arrow;
  } else {
    hintMove = null;
  }
  premove = null; // no premove while the hint is open
  hintState = { fen, hint, rung, loss, verdict, san, pendingToken, auto };
  if (verdict) { // track per-FEN attempts for auto mistakes + escalations
    const existing = hintHistory.get(fen);
    hintHistory.set(fen, {
      moveNumber: Number(fen.split(' ')[5]) || 0,
      san: san || existing?.san || '',
      verdict,
      attempts: count,
      answerRevealed: Boolean(existing?.answerRevealed) || rung === HINT_MAX,
    });
  }
  render();
  renderHint();
  updateControls();
}

function renderHint() {
  if (!hintState) {
    hide(nudgeEl);
    nudgeEl.innerHTML = '';
    nudgeEl.dataset.verdict = '';
    return;
  }
  nudgeEl.dataset.verdict = hintState.verdict || '';
  if (hintState.mode === 'praise') { renderPraise(); return; }
  const { hint, rung, verdict, pendingToken } = hintState;
  const head = verdict ? `${verdict[0].toUpperCase()}${verdict.slice(1)}` : 'Hint';
  const symbol = verdict ? (SYMBOLS[verdict] || '') : '';
  nudgeEl.innerHTML = `
    <div class="hint-head">${COACH_AVATAR}${esc(head)}${symbol ? ` <span class="hint-sym" aria-hidden="true">${esc(symbol)}</span>` : ''}</div>
    <div class="hint-body">${esc(hint.rungs[rung - 1])}</div>
    <div class="hint-actions">
      ${pendingToken ? '<button type="button" data-hint="undo">Undo and rethink</button>' : ''}
      ${rung < HINT_MAX ? '<button type="button" data-hint="more">Another hint</button>' : ''}
      <button type="button" data-hint="continue">Continue</button>
    </div>`;
  show(nudgeEl);
}

function continueHint() {
  const token = hintState?.pendingToken ?? null;
  hintState = null;
  hintMove = null;
  hide(nudgeEl);
  render();
  if (token) {
    engineReply(token);
  } else {
    setStatus('Your move.');
    updateControls();
  }
}

function maybePacingLine() {
  if (mistakeStreak >= 3 && !streakShown) {
    coachLineEl.textContent = 'Slow down.';
    streakShown = true;
  } else if (totalMistakes >= 3 && !rushingShown) {
    coachLineEl.textContent = 'Slow down.';
    rushingShown = true;
  }
}

// event delegation for the hint buttons (panel re-rendered each time)
nudgeEl.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-hint]');
  if (!btn || !hintState) return;
  if (btn.dataset.hint === 'undo') {
    undoTo(hintState.fen);
  } else if (btn.dataset.hint === 'more') {
    const { fen, hint, loss, verdict, san, pendingToken } = hintState;
    showHint({ fen, hint, loss, verdict, san, auto: false, pendingToken });
  } else if (btn.dataset.hint === 'continue') {
    continueHint();
  }
});

function engineToWhite(value, turn) {
  // Stockfish scores for the side to move (the engine); turn is who moves next (you)
  if (!Number.isFinite(value)) return null;
  return turn === 'w' ? -value : value;
}

function undoTo(fen) {
  engineToken += 1; // cancel any pending engine reply
  // undo removes the move from the game, so don't keep its pacing count
  if (mistakeStreak > 0) mistakeStreak -= 1;
  if (totalMistakes > 0) totalMistakes -= 1;
  if (mistakeStreak < 3) streakShown = false;
  if (totalMistakes < 3) rushingShown = false;
  hintState = null;
  hintMove = null;
  try {
    game.load(fen);
  } catch {
    return;
  }
  phase = 'human';
  premove = null;
  lastMove = null;
  verdictMark = null;
  hide(nudgeEl);
  render();
  setStatus('Rethink.');
  updateControls();
}

async function finishGame(forcedResult) {
  if (phase === 'over') return;
  const result = forcedResult || gameResult();
  if (!result) return;
  const token = ++engineToken;
  phase = 'over';
  saved = false; // only mark saved after the note is actually written
  premove = null;
  hintMove = null;
  hintState = null;
  hide(nudgeEl);
  render();
  updateControls();
  setStatus(result === 'win' ? 'You won.' : result === 'loss' ? 'You lost.' : 'Draw.');
  reviewEl.textContent = 'Analyzing…';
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
    startReview({
      pgn: game.pgn(),
      analysis: response.analysis,
      names: appNames(),
      hintHistory: [...hintHistory.values()],
      hintSummary: { hints: hintsShown, answers: answersRevealed },
      atEnd: true, // keep the final board; the eval bar + kings now show
    });
    saved = true;
    if (result === 'win') coachLineEl.textContent = 'You won.';
    renderSaved();
  } catch (error) {
    if (token !== engineToken) return;
    saved = false;
    reviewEl.textContent = `Review failed: ${error.message}`;
  }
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
    if (result.hint) hints += 1; // explicit hint count for the saved note
    showHint({ fen, hint: result.hint, loss: null, verdict: null, auto: false, pendingToken: null });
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
      setStatus(`Premove ${from}–${to}.`);
    }
  });
});


newGameBtn.addEventListener('click', newGame);
undoBtn.addEventListener('click', () => undoTo(hintState?.fen || lastMove?.before));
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
  hintState = null;
  hintMove = null;
  reviewToken += 1;
  renderReview();
}

function startReview({ pgn, analysis, names, hintHistory = null, hintSummary = null, atEnd = false }) {
  reviewInfo = { ...analysis, pgn, hintHistory, hintSummary };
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
  hintState = null;
  userArrows = [];
  userMarks = [];
  whatIf = false;
  reviewToken += 1;
  phase = 'review';
  hide(nudgeEl);
  setReviewIndex(atEnd ? recorded.length : 0);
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
    setEval(humanToWhite(last.afterEval, last.color), humanToWhite(last.afterMate, last.color));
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
  api('/api/check-move', { fenBefore, move: { from, to, promotion: move.promotion || undefined }, humanColor: mover })
    .then((result) => {
      if (token !== reviewToken || phase !== 'review') return;
      noteVerdict(result, move.to);          // classification badge in this branch
      setEval(humanToWhite(result.afterEval, mover), humanToWhite(result.afterMate, mover));
      reviewBest = bestArrow(result.bestmove, playedUci); // best for the resulting position
      render();
      renderReview();
    })
    .catch(() => {});
}

function accuracyText(value) {
  return Number.isFinite(value) ? `${value.toFixed(1)}%` : '—';
}

function winPercent(cp) {
  const clamped = Math.max(-10000, Math.min(10000, Number(cp) || 0));
  return 100 / (1 + Math.exp(-0.00368208 * clamped));
}

function evalGraph(moves, index) {
  if (!moves.length) return '';
  const points = moves.map((move, i) => {
    const cp = move.color === 'white' ? move.afterEval : -move.afterEval;
    return [((i + 1) / moves.length) * 100, 100 - winPercent(cp)];
  });
  const path = points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  const dots = moves.map((move, i) => {
    if (!NOTED.has(move.verdict)) return '';
    const x = ((i + 1) / moves.length) * 100;
    const cp = move.color === 'white' ? move.afterEval : -move.afterEval;
    const y = 100 - winPercent(cp);
    return `<rect x="${(x - 1).toFixed(2)}" y="${(y - 1).toFixed(2)}" width="2" height="2" class="graph-dot v-${move.verdict}"></rect>`;
  }).join('');
  const cursor = (index / moves.length) * 100;
  return `<figure class="eval-graph-wrap">
    <svg class="eval-graph" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Win probability by move">
      <polygon class="eval-area" points="0,100 0,50 ${path} 100,100"></polygon>
      <polyline class="eval-line" points="0,50 ${path}"></polyline>
      <line class="eval-mid" x1="0" y1="50" x2="100" y2="50"></line>
      ${dots}
      <line class="eval-cursor" x1="${cursor.toFixed(2)}" y1="0" x2="${cursor.toFixed(2)}" y2="100"></line>
    </svg>
    <figcaption class="muted graph-caption">Win probability, White rises.</figcaption>
  </figure>`;
}

function renderReview() {
  const card = document.getElementById('analysis-card');
  const panel = document.getElementById('review-panel');
  if (!panel) return;
  if (!reviewInfo) {
    card?.classList.add('hidden');
    panel.classList.add('hidden');
    panel.innerHTML = '';
    return;
  }
  card?.classList.remove('hidden');
  panel.classList.remove('hidden');
  const { counts, opening, moves } = reviewInfo;
  const accuracy = reviewInfo.accuracy || {};
  const o = opening || { name: 'Unknown opening', eco: null };
  const rows = VERDICTS.map((verdict) => `
    <tr class="verdict-${verdict}"><th scope="row">${TABLE_LABELS[verdict]}</th>
    <td class="num">${counts.white[verdict]}</td><td class="num">${counts.black[verdict]}</td>
    <td class="sym-cell"><span class="sym" aria-hidden="true">${SYMBOLS[verdict] || ''}</span></td></tr>`).join('');
  const total = moves.length;
  let list = '';
  for (let i = 0; i < moves.length; i += 2) {
    const w = moves[i];
    const b = moves[i + 1];
    const cell = (m) => {
      if (!m) return '';
      const sym = SYMBOLS[m.verdict] ? ` <span class="sym">${SYMBOLS[m.verdict]}</span>` : '';
      const selected = m.ply === reviewIndex && !whatIf;
      const cur = selected ? ' cur' : '';
      return `<button type="button" class="ply${cur}" aria-pressed="${selected}" data-ply="${m.ply}">${esc(m.san)}${sym}</button>`;
    };
    list += `<div class="moverow"><span class="movenum">${w.moveNumber}.</span>${cell(w)}${cell(b)}</div>`;
  }
  const current = !whatIf && reviewIndex > 0 ? moves[reviewIndex - 1] : null;
  const recommended = current && current.bestSan && current.bestSan !== current.san
    ? `<p class="recommended">Best here: <strong>${esc(current.bestSan)}</strong></p>`
    : '';
  panel.innerHTML = `
    <div class="review-panel">
      <p class="opening"><strong>${esc(o.name)}</strong>${o.eco ? ` <span class="muted">${esc(o.eco)}</span>` : ''}</p>
      <div class="analysis-players">
        <span class="muted">Players</span>
        <span class="player"><span class="swatch white" aria-hidden="true"></span>${esc(reviewNames.white)}</span>
        <span class="player"><span class="swatch black" aria-hidden="true"></span>${esc(reviewNames.black)}</span>
      </div>
      <div class="analysis-accuracy">
        <span class="muted">Accuracy</span>
        <span>${accuracyText(accuracy.white)}</span>
        <span>${accuracyText(accuracy.black)}</span>
      </div>
      ${evalGraph(moves, reviewIndex)}
      <p class="muted players">Move ${reviewIndex === 0 ? 'start' : Math.ceil(reviewIndex / 2)}${whatIf ? ' · what-if' : ''}</p>
      <div class="replay-nav">
        <button type="button" data-nav="start" title="Back to start" aria-label="Back to start" ${reviewIndex === 0 && !whatIf ? 'disabled' : ''}>${ICONS.backToStart}</button>
        <button type="button" data-nav="prev" title="Back one move" aria-label="Back one move" ${reviewIndex === 0 && !whatIf ? 'disabled' : ''}>${ICONS.backOne}</button>
        <button type="button" data-nav="next" title="Forward one move" aria-label="Forward one move" ${reviewIndex >= total && !whatIf ? 'disabled' : ''}>${ICONS.forwardOne}</button>
        <button type="button" data-nav="end" title="To end" aria-label="To end" ${reviewIndex >= total && !whatIf ? 'disabled' : ''}>${ICONS.toEnd}</button>
      </div>
      ${recommended}
      <div class="movelist">${list}</div>
      ${hintHistoryHtml(reviewInfo.hintHistory, reviewInfo.hintSummary)}
      <table class="counts"><thead><tr><th scope="col">Quality</th><th scope="col">${esc(reviewNames.white)}</th><th scope="col">${esc(reviewNames.black)}</th><th scope="col"><span class="sr-only">Symbol</span></th></tr></thead>
      <tbody>${rows}</tbody></table>
    </div>`;
}

// per-move coach attempts for the immediate review (not persisted)
function hintHistoryHtml(history, summary) {
  if (!history || !history.length) return '';
  const items = history
    .slice()
    .sort((a, b) => a.moveNumber - b.moveNumber)
    .map((h) => `<li>Move ${h.moveNumber}${h.san ? ` ${esc(h.san)}` : ''}: ${h.attempts} attempt${h.attempts === 1 ? '' : 's'}${h.answerRevealed ? ', answer revealed' : ''}</li>`)
    .join('');
  return `
    <div class="hint-history">
      <p class="muted">Coach attempts</p>
      <ul>${items}</ul>
      <p class="muted">Hints: ${summary?.hints || 0} · answers: ${summary?.answers || 0}</p>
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
    ? games.map((g) => `<button type="button" data-load="${esc(g.name)}">${esc(g.name)}${g.white || g.black ? ` · ${esc(g.white || '?')} vs ${esc(g.black || '?')}` : ''}</button>`).join('')
    : '<span class="muted">No saved games yet.</span>';
}

document.addEventListener('click', async (event) => {
  const btn = event.target.closest('[data-load]');
  if (!btn) return;
  const savedGame = savedByName.get(btn.dataset.load);
  if (!savedGame || !savedGame.pgn) return;
  try {
    const analysis = await api('/api/analyze', { pgn: savedGame.pgn, color: colorSelect.value });
    startReview({ pgn: savedGame.pgn, analysis, names: { white: savedGame.white, black: savedGame.black } });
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
