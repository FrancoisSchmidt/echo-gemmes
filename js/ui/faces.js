import { COLS, ROWS } from '../engine/pieces.js';
import { track } from './rays.js';

// Arêtes notées à la main : « l'onde a rebondi ici », sans savoir sur quelle gemme.
//   d:x,y  arête en biais dans la case, '/' ou '\'
//   h:x,y  arête droite sur le bord haut de la case
//   v:x,y  arête droite sur le bord gauche de la case

const NEAR = 0.24; // distance à une ligne de la grille en deçà de laquelle on vise le bord

/** Arête droite ou en biais entre deux nœuds voisins de la grille ; null hors du plateau. */
function between([x0, y0], [x1, y1]) {
  const x = Math.min(x0, x1);
  const y = Math.min(y0, y1);
  const kind = x0 === x1 ? 'v' : y0 === y1 ? 'h' : 'd';
  if (x < 0 || y < 0 || x >= COLS + (kind === 'v') || y >= ROWS + (kind === 'h')) return null;
  return [`${kind}:${x},${y}`, kind === 'd' && (x1 - x0) * (y1 - y0) < 0 ? '/' : kind === 'd' ? '\\' : 1];
}

/** Trait du doigt : part du nœud le plus proche, dans l'une des huit directions. */
function stroke([ux0, uy0], [ux1, uy1]) {
  const from = [Math.round(ux0), Math.round(uy0)];
  const dx = ux1 - from[0];
  const dy = uy1 - from[1];
  const long = Math.max(Math.abs(dx), Math.abs(dy));
  const diagonal = Math.min(Math.abs(dx), Math.abs(dy)) > long * 0.41;
  const sx = diagonal || Math.abs(dx) === long ? Math.sign(dx) : 0;
  const sy = diagonal || Math.abs(dy) === long ? Math.sign(dy) : 0;
  const list = [];
  for (let i = 0; i < Math.round(long); i++) {
    const a = [from[0] + sx * i, from[1] + sy * i];
    const edge = between(a, [a[0] + sx, a[1] + sy]);
    if (edge) list.push(edge);
  }
  return list;
}

/** Extrémités de l'arête, en cases. */
export function faceEnds(key, value) {
  const [x, y] = key.slice(2).split(',').map(Number);
  if (key[0] === 'h') return [[x, y], [x + 1, y]];
  if (key[0] === 'v') return [[x, y], [x, y + 1]];
  return value === '/' ? [[x, y + 1], [x + 1, y]] : [[x, y], [x + 1, y + 1]];
}

/** Distance du point (ux, uy) au segment [a, b], en cases. */
function distance([ux, uy], [ax, ay], [bx, by]) {
  const len = (bx - ax) ** 2 + (by - ay) ** 2;
  const t = len ? Math.max(0, Math.min(1, ((ux - ax) * (bx - ax) + (uy - ay) * (by - ay)) / len)) : 0;
  return Math.hypot(ux - ax - t * (bx - ax), uy - ay - t * (by - ay));
}

/** Efface la note visée : le trait le plus proche, sinon la marque de la case. Faux s'il n'y a rien. */
export function eraseNote({ rays, faces, marks }, at) {
  let best = { d: 0.25 };
  rays.forEach((ray, i) => {
    for (let n = 1; n < ray.length; n++) {
      const d = distance(at, ...[ray[n - 1], ray[n]].map(([x, y]) => [x + 0.5, y + 0.5]));
      if (d < best.d) best = { d, drop: () => rays.splice(i, 1) };
    }
  });
  for (const [key, v] of Object.entries(faces)) {
    const d = distance(at, ...faceEnds(key, v));
    if (d < best.d) best = { d, drop: () => delete faces[key] };
  }
  const [x, y] = at.map(Math.floor);
  const cell = y * COLS + x;
  if (!best.drop && x >= 0 && y >= 0 && x < COLS && y < ROWS && marks[cell]) best.drop = () => delete marks[cell];
  best.drop?.();
  return Boolean(best.drop);
}

/** Outil Arête : un appui pose, change ou efface ; un trait en pose plusieurs. */
export class FacePen {
  constructor({ board, units, faces, active, onChange }) {
    Object.assign(this, { units, faces, active, onChange });
    this.current = null;
    board.addEventListener('pointerdown', (e) => this.down(e), true);
  }

  down(e) {
    if (!this.active()) return;
    e.preventDefault();
    e.stopPropagation();
    if (this.current || e.button > 0) return;
    const start = this.units(e);
    this.current = [];
    track(e, (ev) => {
      const at = this.units(ev);
      // Un doigt qui tremble reste un appui.
      const moved = Math.hypot(at[0] - start[0], at[1] - start[1]) > 0.45;
      this.current = moved ? stroke(start, at) : [];
      this.onChange();
    }, (cancelled) => {
      const list = this.current;
      this.current = null;
      if (!cancelled) {
        if (list.length) Object.assign(this.faces, Object.fromEntries(list));
        else this.tap(start);
      }
      this.onChange();
    });
  }

  tap([ux, uy]) {
    if (ux < -NEAR || uy < -NEAR || ux > COLS + NEAR || uy > ROWS + NEAR) return;
    const gapX = Math.abs(ux - Math.round(ux));
    const gapY = Math.abs(uy - Math.round(uy));
    const x = Math.max(0, Math.min(COLS - 1, Math.floor(ux)));
    const y = Math.max(0, Math.min(ROWS - 1, Math.floor(uy)));
    const { faces } = this;
    if (Math.min(gapX, gapY) < NEAR) {
      const key = gapX < gapY ? `v:${Math.round(ux)},${y}` : `h:${x},${Math.round(uy)}`;
      if (faces[key]) delete faces[key]; else faces[key] = 1;
      return;
    }
    const key = `d:${x},${y}`;
    const next = { undefined: '/', '/': '\\' }[faces[key]];
    if (next) faces[key] = next; else delete faces[key];
  }

  all() { return Object.entries({ ...this.faces, ...Object.fromEntries(this.current ?? []) }).map(([k, v]) => faceEnds(k, v)); }
}
