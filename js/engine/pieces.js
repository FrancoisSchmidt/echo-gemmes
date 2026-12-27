// Gemmes et géométrie des cases.
//
// Une case occupée est soit pleine, soit à moitié couverte par un triangle
// rectangle. Le triangle est nommé par le coin où se trouve son angle droit :
// NW couvre donc entièrement les côtés nord et ouest de la case.

export const COLS = 10;
export const ROWS = 8;
export const CELLS = COLS * ROWS;

export const EMPTY = 0;
export const FULL = 1;
export const NW = 2;
export const NE = 3;
export const SE = 4;
export const SW = 5;

// Côtés entièrement couverts : N=1, E=2, S=4, W=8
export const COVER = [0, 15, 9, 3, 6, 12];

const ROT = [EMPTY, FULL, NE, SE, SW, NW];
const FLIP = [EMPTY, FULL, NE, NW, SW, SE];

// Couleurs portées par une gemme (bits combinables)
export const RED = 1;
export const BLUE = 2;
export const YELLOW = 4;
export const WHITE = 8;
export const CLEAR = 0;
export const BLACK = 16;

// cells : [x, y, forme] ; outline : contour en unités de case
const BASE = {
  red: {
    name: 'Rubis', color: RED, w: 3, h: 1,
    cells: [[0, 0, SE], [1, 0, FULL], [2, 0, NW]],
    outline: [[1, 0], [3, 0], [2, 1], [0, 1]],
  },
  yellow: {
    name: 'Topaze', color: YELLOW, w: 2, h: 2,
    cells: [[0, 0, SW], [0, 1, FULL], [1, 1, SW]],
    outline: [[0, 0], [2, 2], [0, 2]],
  },
  blue: {
    name: 'Saphir', color: BLUE, w: 4, h: 2,
    cells: [[1, 0, SE], [2, 0, SW], [0, 1, SE], [1, 1, FULL], [2, 1, FULL], [3, 1, SW]],
    outline: [[2, 0], [4, 2], [0, 2]],
  },
  whiteL: {
    name: 'Grand quartz', color: WHITE, w: 4, h: 2,
    cells: [[1, 0, SE], [2, 0, SW], [0, 1, SE], [1, 1, FULL], [2, 1, FULL], [3, 1, SW]],
    outline: [[2, 0], [4, 2], [0, 2]],
  },
  whiteS: {
    name: 'Petit quartz', color: WHITE, w: 2, h: 2,
    cells: [[0, 0, SE], [1, 0, SW], [0, 1, NE], [1, 1, NW]],
    outline: [[1, 0], [2, 1], [1, 2], [0, 1]],
  },
  clear: {
    name: 'Cristal', color: CLEAR, w: 2, h: 1,
    cells: [[0, 0, SE], [1, 0, SW]],
    outline: [[1, 0], [2, 1], [0, 1]],
  },
  black: {
    name: 'Obsidienne', color: BLACK, w: 2, h: 1,
    cells: [[0, 0, FULL], [1, 0, FULL]],
    outline: [[0, 0], [2, 0], [2, 1], [0, 1]],
  },
};

const rotate = (s) => ({
  w: s.h, h: s.w,
  cells: s.cells.map(([x, y, k]) => [s.h - 1 - y, x, ROT[k]]),
  outline: s.outline.map(([x, y]) => [s.h - y, x]),
});
const flip = (s) => ({
  w: s.w, h: s.h,
  cells: s.cells.map(([x, y, k]) => [s.w - 1 - x, y, FLIP[k]]),
  outline: s.outline.map(([x, y]) => [s.w - x, y]).reverse(),
});
const keyOf = (s) => s.cells.map((c) => c.join()).sort().join('|');

function orientations(base) {
  const list = [];
  for (let s = base, f = 0; f < 2; f++, s = flip(base)) {
    for (let r = 0; r < 4; r++, s = rotate(s)) {
      if (!list.some((o) => keyOf(o) === keyOf(s))) {
        list.push({ w: s.w, h: s.h, cells: s.cells, outline: s.outline });
      }
    }
  }
  const find = (s) => list.findIndex((o) => keyOf(o) === keyOf(s));
  for (const o of list) {
    o.rot = find(rotate(o));
    o.flip = find(flip(o));
  }
  return list;
}

export const PIECES = {};
for (const [id, base] of Object.entries(BASE)) {
  const orients = orientations(base);
  const placements = [];
  orients.forEach((s, o) => {
    for (let y = 0; y + s.h <= ROWS; y++) {
      for (let x = 0; x + s.w <= COLS; x++) {
        placements.push({
          o, x, y,
          cells: s.cells.map(([cx, cy]) => (y + cy) * COLS + x + cx),
          kinds: s.cells.map((c) => c[2]),
        });
      }
    }
  });
  PIECES[id] = { id, name: base.name, color: base.color, orients, placements };
}

export const BASE_SET = ['red', 'yellow', 'blue', 'whiteL', 'whiteS'];

/** Liste des gemmes en jeu selon les extensions choisies. */
export function pieceSet({ clear = false, black = false } = {}) {
  return [...BASE_SET, ...(clear ? ['clear'] : []), ...(black ? ['black'] : [])];
}
