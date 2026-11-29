const initEngine = require('stockfish');
const { Chess } = require('chess.js');

let engine = null;
let current = null;
let chain = null;
let stops = 0;

function start() {
  if (engine) return;
  stops = 0; // a terminated engine never sends the stopped search's bestmove
  let readyResolve;
  let readyReject;
  chain = new Promise((resolve, reject) => {
    readyResolve = resolve;
    readyReject = reject;
  });
  engine = initEngine('lite-single', (chunk) => {
    for (const line of String(chunk).split('\n')) {
      if (!line) continue;
      if (line === 'uciok') {
        readyResolve();
        continue;
      }
      if (line.startsWith('bestmove')) {
        // a stopped search still reports one bestmove; it belongs to the old job
        if (stops > 0) {
          stops -= 1;
          continue;
        }
        if (!current) continue;
        const job = current;
        current = null;
        clearTimeout(job.timer);
        job.resolve({
          bestmove: line.split(' ')[1],
          eval: job.eval,
          mate: job.mate,
          secondEval: job.secondEval,
        });
        continue;
      }
      if (!current) continue;
      if (line.startsWith('info') && line.includes(' score ')) {
        const cp = line.match(/score cp (-?\d+)/);
        const mate = line.match(/score mate (-?\d+)/);
        const pv = line.match(/multipv (\d+)/);
        const pvIndex = pv ? Number(pv[1]) : 1;
        let value = null;
        if (cp) value = Number(cp[1]);
        else if (mate) value = Number(mate[1]) > 0 ? 10000 : -10000;
        if (value === null) continue;
        if (pvIndex === 1) {
          current.eval = value;
          current.mate = mate ? Number(mate[1]) : null;
        } else if (pvIndex === 2) {
          current.secondEval = value;
        }
      }
    }
  });
  engine.processCommand('uci');
  setTimeout(() => readyReject(new Error('engine did not start')), 15000).unref();
}

function search({ fen, depth = 8, skill = 20, timeout = 30000, multipv = 1 }) {
  start();
  const job = chain.then(
    () =>
      new Promise((resolve, reject) => {
        current = { resolve, reject, eval: 0, mate: null, secondEval: null, timer: null };
        current.timer = setTimeout(() => {
          stops += 1;
          engine.processCommand('stop');
          current = null;
          reject(new Error('engine timeout'));
        }, timeout);
        engine.processCommand(`setoption name Skill Level value ${skill}`);
        engine.processCommand(`setoption name MultiPV value ${multipv}`);
        engine.processCommand(`position fen ${fen}`);
        engine.processCommand(`go depth ${depth}`);
      }),
  );
  chain = job.catch(() => {});
  return job;
}

function uciToSan(fen, uci) {
  if (!uci || uci === '(none)') return null;
  const chess = new Chess(fen);
  const move = chess.move({
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci[4] || 'q',
  });
  return move ? move.san : null;
}

function terminate() {
  if (engine) {
    engine.terminate();
    engine = null;
  }
}

module.exports = { search, uciToSan, terminate };
