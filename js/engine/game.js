import { buildGrid, sameLayout, isLayout, cellName } from './board.js';
import { sendWave, askCell, PORTS, portName } from './wave.js';
import { CELLS } from './pieces.js';
import { WAVE, GEM_COLOR } from './colors.js';

// Une partie est entièrement décrite par son journal : [{ by, q, a }].
//   q : { t:'wave', p } | { t:'cell', c } | { t:'solve', layout } | { t:'pass' }
//   a : { exit, mask } | { absorbed } | { gem } | { ok } | {}
// « pass » n'existe que pour renoncer au dernier tour.

/** Réponse du joueur dont la mine est `layout`. */
export function answer(layout, q) {
  if (q.t === 'wave') return sendWave(buildGrid(layout), q.p);
  if (q.t === 'cell') return { gem: askCell(buildGrid(layout), q.c) };
  if (q.t === 'solve') return { ok: sameLayout(layout, q.layout) };
  return {};
}

/** Une question est-elle bien formée ? (messages venant du réseau) */
export function validQuestion(q, ids) {
  if (!q || typeof q !== 'object') return false;
  if (q.t === 'wave') return Number.isInteger(q.p) && q.p >= 0 && q.p < PORTS;
  if (q.t === 'cell') return Number.isInteger(q.c) && q.c >= 0 && q.c < CELLS;
  if (q.t === 'solve') return isLayout(q.layout, ids);
  return q.t === 'pass';
}

export function validAnswer(q, a) {
  if (!a || typeof a !== 'object') return false;
  if (q.t === 'wave') {
    return a.absorbed === true
      || (Number.isInteger(a.exit) && a.exit >= 0 && a.exit < PORTS && a.mask in WAVE);
  }
  if (q.t === 'cell') return a.gem === null || a.gem in GEM_COLOR;
  if (q.t === 'solve') return typeof a.ok === 'boolean';
  return true;
}

/**
 * État de la partie : { turn, phase, winner, reason }
 *   phase : 'play', 'last' (dernier tour du second joueur) ou 'over'
 *   winner : 0, 1 ou 'draw'
 */
export function gameState(log, first) {
  const second = 1 - first;
  let phase = 'play';
  let turn = first;
  for (const { by, q, a } of log) {
    if (phase === 'over' || by !== turn) throw new Error('journal incohérent');
    const over = (winner, reason) => ({ turn: null, phase: 'over', winner, reason });
    if (phase === 'last') {
      if (q.t === 'solve' && a.ok) return over('draw', 'both');
      return over(first, q.t === 'solve' ? 'lastWrong' : 'solved');
    }
    if (q.t === 'pass') throw new Error('journal incohérent');
    if (q.t === 'solve') {
      if (!a.ok) return over(1 - by, 'wrong');
      if (by === second) return over(second, 'solved');
      phase = 'last';
    }
    turn = 1 - by;
  }
  return { turn, phase, winner: null, reason: null };
}

/** L'action est-elle permise maintenant ? */
export function canPlay(state, by, q) {
  if (state.phase === 'over' || state.turn !== by) return false;
  return state.phase === 'last' ? q.t === 'solve' || q.t === 'pass' : q.t !== 'pass';
}

export const questionText = (q) => {
  if (q.t === 'wave') return `Onde ${portName(q.p)}`;
  if (q.t === 'cell') return `Case ${cellName(q.c)}`;
  return q.t === 'solve' ? 'Proposition' : 'Renonce';
};

export const answerText = (q, a) => {
  if (q.t === 'wave') return a.absorbed ? 'absorbée' : `sort en ${portName(a.exit)}, ${WAVE[a.mask].name}`;
  if (q.t === 'cell') return a.gem === null ? 'rien' : GEM_COLOR[a.gem].name;
  if (q.t === 'solve') return a.ok ? 'exacte' : 'fausse';
  return '';
};

export const answerHex = (q, a) => {
  if (q.t === 'wave') return a.absorbed ? '#15130f' : WAVE[a.mask].hex;
  if (q.t === 'cell' && a.gem !== null) return GEM_COLOR[a.gem].hex;
  return null;
};
