const { Chess } = require('chess.js');
const { lossText } = require('./coach');

const PIECE_NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const SQUARES = [];
for (const file of 'abcdefgh') for (let rank = 1; rank <= 8; rank += 1) SQUARES.push(file + rank);

const SCAN = 'Before you move: checks, captures, threats. What changed?';
const CATEGORY = {
  mate: 'Is there a mating idea?',
  promotion: 'Can a pawn promote?',
  capture: 'Is there a capture?',
  check: 'Is there a check?',
  castle: 'Would castling improve your king?',
  hangingYou: 'Is one of your pieces undefended?',
  hangingOpponent: 'Is one of their pieces undefended?',
  none: 'What is the engine seeing that you missed?',
};

// Four rungs for one position. Pure: no engine, no I/O.
function buildHint({ fenBefore, bestUci, bestSan, loss = null }) {
  if (typeof bestUci !== 'string' || bestUci.length < 4) return null;
  const before = new Chess(fenBefore);
  const mover = before.turn();
  const from = bestUci.slice(0, 2);
  const to = bestUci.slice(2, 4);
  const chess = new Chess(fenBefore);
  const move = chess.move({ from, to, promotion: bestUci[4] || 'q' });
  if (!move) return null;

  let motif = null;
  let side = null;
  let piece = move.piece;
  let square = move.from;
  let backRank = false;

  if (chess.isCheckmate()) {
    motif = 'mate';
    backRank = isBackRank(chess, move);
  } else if (move.promotion) {
    motif = 'promotion';
  } else if (move.flags.includes('c') || move.flags.includes('e')) {
    motif = 'capture';
  } else if (chess.isCheck()) {
    motif = 'check';
  } else if (move.flags.includes('k') || move.flags.includes('q')) {
    motif = 'castle';
  } else {
    const hanging = findHanging(before, mover);
    if (hanging) {
      motif = 'hanging';
      side = hanging.side;
      piece = hanging.piece;
      square = hanging.square;
    }
  }

  const pieceName = PIECE_NAMES[piece] || 'piece';
  const category = motif === 'hanging'
    ? (side === 'you' ? CATEGORY.hangingYou : CATEGORY.hangingOpponent)
    : (CATEGORY[motif] || CATEGORY.none);

  let narrow;
  if (motif === 'hanging') {
    const owner = side === 'you' ? 'Your' : (mover === 'w' ? "Black's" : "White's");
    narrow = `${owner} ${pieceName} on ${square} is undefended.`;
  } else {
    narrow = `Look at your ${pieceName} on ${square}.`;
  }

  const phrase = motifPhrase(motif, side, backRank);
  const answer = loss === null || loss === undefined
    ? `The best move is ${bestSan}${phrase}.`
    : `Better was ${bestSan}${phrase}. Your move lost ${lossText(loss)}.`;

  return {
    motif,
    side,
    piece,
    square,
    target: move.to, // kept for tests/debugging; never shown before the answer
    rungs: [SCAN, category, narrow, answer],
    arrow: { from: move.from, to: move.to },
  };
}

function motifPhrase(motif, side, backRank) {
  switch (motif) {
    case 'mate': return backRank ? ' \u2014 a back-rank mate' : ' \u2014 a mating move';
    case 'promotion': return ' \u2014 a promotion';
    case 'capture': return ' \u2014 a capture';
    case 'check': return ' \u2014 a check';
    case 'castle': return ' \u2014 castling';
    case 'hanging': return side === 'you'
      ? ' \u2014 one of your pieces is undefended'
      : ' \u2014 one of their pieces is undefended';
    default: return '';
  }
}

// SEE-lite: attacked and either undefended or attacked by something cheaper.
function findHanging(chess, mover) {
  const opponent = mover === 'w' ? 'b' : 'w';
  const scan = (color, side) => {
    let best = null;
    for (const square of SQUARES) {
      const piece = chess.get(square);
      if (!piece || piece.color !== color || piece.type === 'k') continue;
      const attackers = chess.attackers(square, opponent);
      if (!attackers.length) continue;
      const defenders = chess.attackers(square, color);
      const value = PIECE_VALUES[piece.type] || 0;
      let hanging = defenders.length === 0;
      if (!hanging) {
        const cheapest = Math.min(...attackers
          .map((attacker) => chess.get(attacker))
          .filter((attackerPiece) => attackerPiece && attackerPiece.type !== 'k')
          .map((attackerPiece) => PIECE_VALUES[attackerPiece.type] || 0));
        hanging = Number.isFinite(cheapest) && cheapest < value;
      }
      if (hanging && (!best || value > best.value || (value === best.value && square < best.square))) {
        best = { piece: piece.type, square, side, value };
      }
    }
    return best;
  };
  return scan(mover, 'you') || scan(opponent, 'opponent');
}

function isBackRank(chess, move) {
  const king = findKingSquare(chess, chess.turn());
  if (!king || (king[1] !== '1' && king[1] !== '8')) return false;
  const piece = chess.get(move.to);
  return Boolean(piece) && (piece.type === 'r' || piece.type === 'q') && move.to[1] === king[1];
}

function findKingSquare(chess, color) {
  for (const row of chess.board()) {
    for (const piece of row) {
      if (piece && piece.type === 'k' && piece.color === color) return piece.square;
    }
  }
  return null;
}

module.exports = { buildHint };
