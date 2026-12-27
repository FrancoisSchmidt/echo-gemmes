import { COLS, ROWS, CELLS, COVER, PIECES } from './pieces.js';

// Une disposition est un objet { idGemme: { o, x, y } }.

const rowName = (y) => String.fromCharCode(65 + y);
export const cellName = (c) => rowName(Math.floor(c / COLS)) + ((c % COLS) + 1);

/** Cases d'une gemme posée : [{ c, k, x, y }] (x, y peuvent sortir du plateau). */
export function cellsOf(id, { o, x, y }) {
  return PIECES[id].orients[o].cells.map(([cx, cy, k]) => ({
    x: x + cx, y: y + cy, k, c: (y + cy) * COLS + x + cx,
  }));
}

const inside = (c) => c.x >= 0 && c.x < COLS && c.y >= 0 && c.y < ROWS;

/** Grille { kind, color, owner } d'une disposition supposée sans chevauchement. */
export function buildGrid(layout) {
  const kind = new Uint8Array(CELLS);
  const color = new Uint8Array(CELLS);
  const owner = new Array(CELLS).fill(null);
  for (const [id, pos] of Object.entries(layout)) {
    for (const { c, k } of cellsOf(id, pos)) {
      kind[c] = k;
      color[c] = PIECES[id].color;
      owner[c] = id;
    }
  }
  return { kind, color, owner };
}

/** Gemmes visibles en ligne droite depuis au moins un bord. */
export function visibleGems(owner) {
  const seen = new Set();
  const look = (start, step, n) => {
    for (let i = 0, c = start; i < n; i++, c += step) {
      if (owner[c] !== null) { seen.add(owner[c]); return; }
    }
  };
  for (let x = 0; x < COLS; x++) {
    look(x, COLS, ROWS);
    look((ROWS - 1) * COLS + x, -COLS, ROWS);
  }
  for (let y = 0; y < ROWS; y++) {
    look(y * COLS, 1, COLS);
    look(y * COLS + COLS - 1, -1, COLS);
  }
  return seen;
}

/**
 * Vérifie une disposition. Renvoie { ok, bad, reasons } :
 * bad = ensemble des gemmes fautives, reasons = codes des problèmes.
 */
export function checkLayout(layout, ids) {
  const bad = new Set();
  const reasons = new Set();
  const flag = (why, ...who) => { reasons.add(why); who.forEach((w) => bad.add(w)); };
  const placed = ids.filter((id) => layout[id]);
  if (placed.length < ids.length) reasons.add('missing');

  const owner = new Array(CELLS).fill(null);
  const kind = new Uint8Array(CELLS);
  for (const id of placed) {
    for (const cell of cellsOf(id, layout[id])) {
      if (!inside(cell)) { flag('outside', id); continue; }
      if (owner[cell.c] !== null) {
        // Deux moitiés opposées d'une case : collées par leur face oblique.
        const halves = kind[cell.c] > 1 && Math.abs(kind[cell.c] - cell.k) === 2 && cell.k > 1;
        flag(halves ? 'touch' : 'overlap', id, owner[cell.c]);
        continue;
      }
      owner[cell.c] = id;
      kind[cell.c] = cell.k;
    }
  }
  // Deux gemmes voisines ne peuvent pas partager un segment de côté.
  for (let c = 0; c < CELLS; c++) {
    if (owner[c] === null) continue;
    const right = c % COLS < COLS - 1 ? c + 1 : -1;
    const down = c + COLS < CELLS ? c + COLS : -1;
    if (right >= 0 && owner[right] !== null && owner[right] !== owner[c]
      && (COVER[kind[c]] & 2) && (COVER[kind[right]] & 8)) flag('touch', owner[c], owner[right]);
    if (down >= 0 && owner[down] !== null && owner[down] !== owner[c]
      && (COVER[kind[c]] & 4) && (COVER[kind[down]] & 1)) flag('touch', owner[c], owner[down]);
  }
  if (!bad.size) {
    const seen = visibleGems(owner);
    for (const id of placed) if (!seen.has(id)) flag('hidden', id);
  }
  return { ok: reasons.size === 0, bad, reasons };
}

/** Disposition légale tirée au hasard. */
export function randomLayout(ids, rnd = Math.random) {
  for (;;) {
    const layout = {};
    for (const id of ids) {
      const list = PIECES[id].placements;
      const { o, x, y } = list[Math.floor(rnd() * list.length)];
      layout[id] = { o, x, y };
    }
    if (checkLayout(layout, ids).ok) return layout;
  }
}

/** Deux dispositions sont égales si chaque case a la même forme et la même couleur. */
export function sameLayout(a, b) {
  const ga = buildGrid(a);
  const gb = buildGrid(b);
  for (let c = 0; c < CELLS; c++) {
    if (ga.kind[c] !== gb.kind[c]) return false;
    if (ga.kind[c] && ga.color[c] !== gb.color[c]) return false;
  }
  return true;
}

/** Contrôle d'une disposition reçue de l'extérieur (réseau, sauvegarde). */
export function isLayout(layout, ids) {
  if (!layout || typeof layout !== 'object') return false;
  if (Object.keys(layout).length !== ids.length) return false;
  return ids.every((id) => {
    const p = layout[id];
    return p && [p.o, p.x, p.y].every(Number.isInteger) && PIECES[id].orients[p.o];
  }) && checkLayout(layout, ids).ok;
}
