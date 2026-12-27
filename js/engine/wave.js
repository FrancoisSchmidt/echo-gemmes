import { COLS, ROWS, COVER, BLACK, NW, SE } from './pieces.js';

// Repères du bord : 0-9 haut (1-10), 10-17 droite (11-18),
// 18-25 gauche (A-H), 26-35 bas (I-R).
export const PORTS = 36;
export const portName = (p) => (p < 18 ? String(p + 1) : String.fromCharCode(65 + p - 18));

// Directions : 0 nord, 1 est, 2 sud, 3 ouest
export const DX = [0, 1, 0, -1];
export const DY = [-1, 0, 1, 0];

/** Case d'entrée et direction pour un repère. */
export function portEntry(p) {
  if (p < 10) return { x: p, y: 0, d: 2 };
  if (p < 18) return { x: COLS - 1, y: p - 10, d: 3 };
  if (p < 26) return { x: 0, y: p - 18, d: 1 };
  return { x: p - 26, y: ROWS - 1, d: 0 };
}

/** Repère par lequel on sort en quittant le plateau vers (x, y). */
export function exitPort(x, y) {
  if (y < 0) return x;
  if (x >= COLS) return 10 + y;
  if (x < 0) return 18 + y;
  return 26 + x;
}

/** Virage sur une face oblique. */
export const turn = (kind, d) => (kind === NW || kind === SE ? d ^ 1 : 3 - d);

/**
 * Envoie une onde. Renvoie { exit, mask } ou { absorbed: true }.
 * Si `path` est fourni, il reçoit les points du trajet en unités de case.
 */
export function sendWave(grid, port, path) {
  const { kind, color } = grid;
  let { x, y, d } = portEntry(port);
  let mask = 0;
  const side = () => path?.push([x + 0.5 - DX[d] / 2, y + 0.5 - DY[d] / 2]);
  side();
  for (let guard = 0; guard < 2000; guard++) {
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS) {
      side();
      return { exit: exitPort(x, y), mask };
    }
    const c = y * COLS + x;
    const k = kind[c];
    if (k) {
      if (color[c] === BLACK) { side(); return { absorbed: true }; }
      mask |= color[c];
      if (COVER[k] & (1 << ((d + 2) & 3))) {
        side(); // face droite : demi-tour
        d = (d + 2) & 3;
      } else {
        path?.push([x + 0.5, y + 0.5]);
        d = turn(k, d);
      }
    }
    x += DX[d];
    y += DY[d];
  }
  throw new Error('onde sans fin');
}

/** Contenu d'une case : null si vide, sinon la couleur de la gemme. */
export const askCell = (grid, c) => (grid.kind[c] ? grid.color[c] : null);
