import { COLS, ROWS } from '../engine/pieces.js';

// Rayons tracés à la main sur la grille de notes. Un rayon est une suite de cases
// voisines [x, y] ; les repères sont les cases du pourtour (-1, COLS ou ROWS).
// Rien n'est calculé : c'est l'équivalent du trait de crayon.

const inside = ([x, y]) => x >= 0 && x < COLS && y >= 0 && y < ROWS;
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const valid = ([x, y]) => {
  const inX = x >= 0 && x < COLS;
  const inY = y >= 0 && y < ROWS;
  return (inX && y >= -1 && y <= ROWS) || (inY && x >= -1 && x <= COLS);
};

/** Prolonge le rayon jusqu'à `to`, case par case ; revenir en arrière l'efface. */
export function extend(ray, to) {
  for (let i = 0; i < 40 && !same(ray.at(-1), to); i++) {
    const [x, y] = ray.at(-1);
    let next;
    if (!inside([x, y])) {
      if (ray.length === 1 && !inside(to)) return;
      next = [Math.max(0, Math.min(COLS - 1, x)), Math.max(0, Math.min(ROWS - 1, y))];
    } else {
      const dx = to[0] - x;
      const dy = to[1] - y;
      next = Math.abs(dx) >= Math.abs(dy) ? [x + Math.sign(dx), y] : [x, y + Math.sign(dy)];
    }
    if (ray.length > 1 && same(ray.at(-2), next)) ray.pop();
    else ray.push(next);
  }
}

/** Repère (0-35) sur lequel se trouve ce point, ou null. */
export function portAt([x, y]) {
  if (y === -1) return x;
  if (x === COLS) return COLS + y;
  if (x === -1) return COLS + ROWS + y;
  if (y === ROWS) return COLS + 2 * ROWS + x;
  return null;
}

/** Suit le doigt ou la souris jusqu'au relâchement. */
export function track(e, onMove, onEnd) {
  const move = (ev) => { if (ev.pointerId === e.pointerId) onMove(ev); };
  const end = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    onEnd(ev.type === 'pointercancel');
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

/** Dessin au doigt ou à la souris. `active()` dit si l'outil est choisi. */
export class RayPen {
  constructor({ board, units, rays, active, onChange }) {
    Object.assign(this, { units, rays, active, onChange });
    this.current = null;
    // En phase de capture : passe avant le déplacement des gemmes.
    board.addEventListener('pointerdown', (e) => this.down(e), true);
  }

  point(e) {
    const [ux, uy] = this.units(e);
    const p = [Math.floor(ux), Math.floor(uy)];
    // Près d'une ligne de la grille, on attend de savoir dans quelle case va le doigt.
    const clear = Math.abs(ux - p[0] - 0.5) < 0.4 && Math.abs(uy - p[1] - 0.5) < 0.4;
    return { p, ok: valid(p), clear };
  }

  down(e) {
    if (!this.active()) return;
    e.preventDefault();
    e.stopPropagation();
    if (this.current || e.button > 0) return;
    const { p, ok } = this.point(e);
    if (!ok) return;
    const ray = [p];
    let moved = false;
    this.current = ray;
    track(e, (ev) => {
      const to = this.point(ev);
      if (!to.ok || !to.clear) return;
      extend(ray, to.p);
      if (ray.length > 1) moved = true;
      this.onChange();
    }, (cancelled) => {
      this.current = null;
      if (!cancelled) {
        if (ray.length > 1) this.rays.push(ray);
        else if (!moved) this.erase(p);
      }
      this.onChange();
    });
  }

  /** Un simple appui efface le dernier rayon passant par là. */
  erase(p) {
    const i = this.rays.findLastIndex((ray) => ray.some((q) => same(q, p)));
    if (i >= 0) this.rays.splice(i, 1);
  }

  all() { return this.current?.length > 1 ? [...this.rays, this.current] : this.rays; }
}
