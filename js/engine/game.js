import { buildGrid, sameLayout, isLayout, cellName } from './board.js';
import { sendWave, askCell, PORTS, portName } from './wave.js';
import { CELLS } from './pieces.js';
import { WAVE, GEM_COLOR } from './colors.js';

// Une partie est entièrement décrite par son journal : [{ by, q, a }].
//   q : { t:'wave', p } | { t:'cell', c } | { t:'solve', layout } | { t:'skip' } | { t:'pass' }
//   a : { exit, mask } | { absorbed } | { gem } | { ok } | {}
// « skip » : temps écoulé, le tour passe. « pass » n'existe que pour renoncer au dernier tour.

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
  return q.t === 'pass' || q.t === 'skip';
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

/** Vies sur une grille commune : une proposition fausse en coûte une. */
export const TRIES = 2;
export const TRIES_CHOICES = [1, 2, 3, 5];

/**
 * État d'une partie de 2 à 5 joueurs qui cherchent la même mine :
 * { turn, phase, winner, misses, out, turns }. Le journal y connaît deux entrées de plus :
 * « skip » (temps écoulé, ou joueur déconnecté) et « quit » (départ, à tout moment),
 * ainsi que « hidden » : question d'un autre joueur, dont on ne sait rien en mode normal.
 * En mode Blitz, on propose à tout moment et une erreur ne consomme pas le tour.
 *   tries : vies de chacun ; turns : nombre de tours terminés
 *   winner : rang du gagnant, ou 'none' si tous sont éliminés
 */
export function groupState(log, first, count, blitz = false, tries = TRIES) {
  const misses = Array(count).fill(0);
  const out = Array(count).fill(false);
  let turn = first;
  let turns = 0;
  let winner = null;
  for (const { by, q, a } of log) {
    if (winner !== null || out[by] || (q.t !== 'quit' && by !== turn && !(blitz && q.t === 'solve'))) throw new Error('journal incohérent');
    if (q.t === 'quit') out[by] = true;
    if (q.t === 'solve') {
      if (a.ok) { winner = by; continue; }
      out[by] = ++misses[by] >= tries;
      if (blitz && !out[by]) continue;
    }
    if (by !== turn) continue;
    let next = null;
    for (let i = 1; i <= count && next === null; i++) if (!out[(by + i) % count]) next = (by + i) % count;
    turn = next;
    turns++;
    if (next === null) winner = 'none';
  }
  const over = winner !== null;
  return { turn: over ? null : turn, phase: over ? 'over' : 'play', winner, reason: null, misses, out, turns };
}

/** L'action est-elle permise maintenant ? */
export function canPlay(state, by, q) {
  if (state.phase === 'over' || state.turn !== by) return false;
  return state.phase === 'last' ? q.t === 'solve' || q.t === 'pass' : q.t !== 'pass';
}

export const questionText = (q) => {
  if (q.t === 'wave') return `Onde ${portName(q.p)}`;
  if (q.t === 'cell') return `Case ${cellName(q.c)}`;
  return { solve: 'Proposition', skip: 'Tour passé', quit: 'Départ' }[q.t] ?? 'Renonce';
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
