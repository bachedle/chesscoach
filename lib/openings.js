// Minimal opening-name table, matched as a SAN-prefix. Not full ECO;
// shortcut: small curated list, extend entries / vendor full ECO when wanted.
const TABLE = [
  { name: 'Italian Game', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'] },
  { name: 'Giuoco Piano', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5'] },
  { name: 'Ruy Lopez', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'] },
  { name: "Petrov's Defense", moves: ['e4', 'e5', 'Nf3', 'Nf6'] },
  { name: 'Philidor Defense', moves: ['e4', 'e5', 'Nf3', 'd6'] },
  { name: 'Vienna Game', moves: ['e4', 'e5', 'Nc3'] },
  { name: "King's Gambit", moves: ['e4', 'e5', 'f4'] },
  { name: 'Sicilian Defense', moves: ['e4', 'c5'] },
  { name: 'Caro-Kann Defense', moves: ['e4', 'c6'] },
  { name: 'French Defense', moves: ['e4', 'e6'] },
  { name: 'Scandinavian Defense', moves: ['e4', 'd5'] },
  { name: 'Pirc Defense', moves: ['e4', 'd6'] },
  { name: 'Modern Defense', moves: ['e4', 'g6'] },
  { name: "Alekhine's Defense", moves: ['e4', 'Nf6'] },
  { name: 'Queen\'s Gambit', moves: ['d4', 'd5', 'c4'] },
  { name: "Queen's Gambit Declined", moves: ['d4', 'd5', 'c4', 'e6'] },
  { name: 'Slav Defense', moves: ['d4', 'd5', 'c4', 'c6'] },
  { name: "King's Indian Defense", moves: ['d4', 'Nf6', 'c4', 'g6'] },
  { name: 'Nimzo-Indian Defense', moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4'] },
  { name: "Queen's Indian Defense", moves: ['d4', 'Nf6', 'c4', 'e6', 'Nf3', 'b6'] },
  { name: 'Dutch Defense', moves: ['d4', 'f5'] },
  { name: 'London System', moves: ['d4', 'd5', 'Bf4'] },
  { name: 'London System', moves: ['d4', 'Nf6', 'Bf4'] },
  { name: 'Reti Opening', moves: ['Nf3', 'd5'] },
  { name: 'Reti Opening', moves: ['Nf3'] },
  { name: 'English Opening', moves: ['c4'] },
  { name: "King's Fianchetto", moves: ['g3'] },
  { name: "Nimzowitsch-Larsen Attack", moves: ['b3'] },
  { name: "Bird's Opening", moves: ['f4'] },
].sort((a, b) => b.moves.length - a.moves.length); // longest prefix wins

function isPrefix(prefix, moves) {
  return prefix.length <= moves.length && prefix.every((san, i) => san === moves[i]);
}

// chess: chess.js instance with a loaded PGN. Returns { name, eco, header }.
function openingName(chess) {
  const header = chess.header() || {};
  const eco = typeof header.ECO === 'string' ? header.ECO.trim() : null;
  if (typeof header.Opening === 'string' && header.Opening.trim()) {
    return { name: header.Opening.trim(), eco, header: true };
  }
  const sans = chess.history();
  const hit = TABLE.find((entry) => isPrefix(entry.moves, sans));
  if (hit) return { name: hit.name, eco, header: false };
  if (sans.length === 0) return { name: 'Starting position', eco, header: false };
  const shown = sans.slice(0, 4).join(' ');
  return { name: `Unknown opening (${shown}${sans.length > 4 ? '…' : ''})`, eco, header: false };
}

module.exports = { openingName };
