import { COLS, ROWS, CELLS, COVER, PIECES, BLACK } from '../engine/pieces.js';
import { randomLayout, visibleGems, sameLayout } from '../engine/board.js';
import { PORTS, DX, DY, portEntry, exitPort, turn, sendWave } from '../engine/wave.js';

// L'IA ne connaît que le journal de ses propres questions et réponses.
//
// Recherche : on suit chaque onde dans une grille encore inconnue. Dès qu'elle
// atteint une case inconnue, on essaie « vide » puis chaque gemme qui pourrait
// couvrir cette case. L'exploration est exacte et sans doublon.

const UNKNOWN = 0;
const VOID = 1;
const TAKEN = 2;

const EXACT_LIMIT = 4000; // au-delà, on se contente d'un échantillon
const now = () => performance.now();

/** Placements de chaque gemme classés par case couverte. */
const BY_CELL = {};
for (const [id, piece] of Object.entries(PIECES)) {
  BY_CELL[id] = Array.from({ length: CELLS }, () => []);
  piece.placements.forEach((p) => p.cells.forEach((c) => BY_CELL[id][c].push(p)));
}

class Search {
  constructor(ids, facts, rnd) {
    this.ids = ids;
    this.rnd = rnd;
    this.waves = [];
    this.need = []; // cases dont on connaît la gemme
    this.state = new Uint8Array(CELLS);
    this.kind = new Uint8Array(CELLS);
    this.color = new Uint8Array(CELLS);
    this.owner = new Array(CELLS).fill(null);
    this.want = new Int16Array(CELLS).fill(-1);
    this.placed = {};
    for (const { q, a } of facts) {
      if (q.t === 'wave') this.waves.push({ port: q.p, exit: a.absorbed ? -1 : a.exit, mask: a.absorbed ? 15 : a.mask });
      if (q.t === 'cell') {
        if (a.gem === null) this.state[q.c] = VOID;
        else { this.want[q.c] = a.gem; this.need.push(q.c); }
      }
    }
  }

  fits(p, color) {
    for (let i = 0; i < p.cells.length; i++) {
      const c = p.cells[i];
      if (this.state[c] !== UNKNOWN) return false;
      if (this.want[c] >= 0 && this.want[c] !== color) return false;
      const cov = COVER[p.kinds[i]];
      const x = c % COLS;
      if ((cov & 1) && c >= COLS && (COVER[this.kind[c - COLS]] & 4)) return false;
      if ((cov & 4) && c + COLS < CELLS && (COVER[this.kind[c + COLS]] & 1)) return false;
      if ((cov & 2) && x < COLS - 1 && (COVER[this.kind[c + 1]] & 8)) return false;
      if ((cov & 8) && x > 0 && (COVER[this.kind[c - 1]] & 2)) return false;
    }
    return true;
  }

  put(id, p) {
    this.placed[id] = p;
    p.cells.forEach((c, i) => {
      this.state[c] = TAKEN;
      this.kind[c] = p.kinds[i];
      this.color[c] = PIECES[id].color;
      this.owner[c] = id;
    });
  }

  remove(id) {
    for (const c of this.placed[id].cells) {
      this.state[c] = UNKNOWN;
      this.kind[c] = 0;
      this.color[c] = 0;
      this.owner[c] = null;
    }
    delete this.placed[id];
  }

  /** Suit une onde : -1 satisfaite, -2 contredite, sinon première case inconnue. */
  trace(w) {
    let { x, y, d } = portEntry(w.port);
    let mask = 0;
    for (let guard = 0; guard < 2000; guard++) {
      if (x < 0 || y < 0 || x >= COLS || y >= ROWS) {
        return exitPort(x, y) === w.exit && mask === w.mask ? -1 : -2;
      }
      const c = y * COLS + x;
      if (this.state[c] === UNKNOWN) return c;
      const k = this.kind[c];
      if (k) {
        if (this.color[c] === BLACK) return w.exit === -1 ? -1 : -2;
        mask |= this.color[c];
        if (mask & ~w.mask) return -2;
        d = COVER[k] & (1 << ((d + 2) & 3)) ? (d + 2) & 3 : turn(k, d);
      }
      x += DX[d];
      y += DY[d];
    }
    return -2;
  }

  options(cell, mask, absorbed) {
    const list = [];
    for (const id of this.ids) {
      if (this.placed[id]) continue;
      const { color } = PIECES[id];
      if (color === BLACK ? !absorbed : color & ~mask) continue;
      for (const p of BY_CELL[id][cell]) if (this.fits(p, color)) list.push([id, p]);
    }
    return list;
  }

  /**
   * Parcourt les dispositions compatibles. `emit` renvoie true pour arrêter.
   * Renvoie true si le parcours a été interrompu.
   */
  run(emit, budget) {
    if (--budget.nodes < 0 || ((budget.nodes & 127) === 0 && now() > budget.until)) {
      budget.spent = true;
      return true;
    }
    let best = null;
    for (const w of this.waves) {
      const c = this.trace(w);
      if (c === -2) return false;
      if (c === -1) continue;
      const list = this.options(c, w.mask, w.exit === -1);
      const mayBeVoid = this.want[c] < 0;
      const n = list.length + (mayBeVoid ? 1 : 0);
      if (n === 0) return false;
      if (!best || n < best.n) best = { n, c, list, mayBeVoid };
      if (n === 1) break;
    }
    if (!best || best.n > 1) {
      for (const c of this.need) {
        if (this.state[c] === TAKEN) continue;
        const list = this.options(c, 15, true);
        if (!list.length) return false;
        if (!best || list.length < best.n) best = { n: list.length, c, list, mayBeVoid: false };
      }
    }
    if (best) {
      const tryVoid = () => {
        if (!best.mayBeVoid) return false;
        this.state[best.c] = VOID;
        const stop = this.run(emit, budget);
        this.state[best.c] = UNKNOWN;
        return stop;
      };
      const voidFirst = this.rnd() < 0.7;
      if (voidFirst && tryVoid()) return true;
      if (this.place(best.list, emit, budget)) return true;
      return !voidFirst && tryVoid();
    }
    // Toutes les ondes sont expliquées : les gemmes restantes vont où elles peuvent.
    const id = this.ids.find((i) => !this.placed[i]);
    if (!id) {
      if (visibleGems(this.owner).size < this.ids.length) return false;
      return emit({ ...this.placed });
    }
    const { color, placements } = PIECES[id];
    return this.place(placements.filter((p) => this.fits(p, color)).map((p) => [id, p]), emit, budget);
  }

  place(list, emit, budget) {
    for (let i = list.length - 1; i >= 0; i--) {
      const j = Math.floor(this.rnd() * (i + 1));
      const [id, p] = list[j];
      list[j] = list[i];
      this.put(id, p);
      const stop = this.run(emit, budget);
      this.remove(id);
      if (stop) return true;
    }
    return false;
  }
}

const strip = (placed) => Object.fromEntries(
  Object.entries(placed).map(([id, { o, x, y }]) => [id, { o, x, y }]),
);

function gridOf(ids, layout) {
  const kind = new Uint8Array(CELLS);
  const color = new Uint8Array(CELLS);
  for (const id of ids) {
    const { o, x, y } = layout[id];
    for (const [cx, cy, k] of PIECES[id].orients[o].cells) {
      const c = (y + cy) * COLS + x + cx;
      kind[c] = k;
      color[c] = PIECES[id].color;
    }
  }
  return { kind, color };
}

const code = (grid, q) => {
  if (q.t === 'cell') return grid.kind[q.c] ? grid.color[q.c] : -1;
  const r = sendWave(grid, q.p);
  return r.absorbed ? -1 : r.exit * 16 + r.mask;
};
const codeOf = (q, a) => {
  if (q.t === 'cell') return a.gem === null ? -1 : a.gem;
  return a.absorbed ? -1 : a.exit * 16 + a.mask;
};

const QUESTIONS = [
  ...Array.from({ length: PORTS }, (_, p) => ({ t: 'wave', p })),
  ...Array.from({ length: CELLS }, (_, c) => ({ t: 'cell', c })),
];

// pool : dispositions examinées ; near : qualité minimale d'une question, en
// part de la meilleure ; dare : chance d'oser proposer une fois la mine trouvée.
export const LEVELS = {
  easy: { pool: 25, near: 0, dare: 0.2 },
  medium: { pool: 80, near: 0.45, dare: 0.5 },
  hard: { pool: 500, near: 1, dare: 1 },
};

export class Brain {
  constructor(ids, level = 'medium', { rnd = Math.random, thinkMs = 1200 } = {}) {
    this.ids = ids;
    this.level = LEVELS[level] ?? LEVELS.medium;
    this.rnd = rnd;
    this.thinkMs = thinkMs;
    this.known = 0; // nombre de réponses déjà prises en compte
    this.pool = [];
    this.exact = false; // true : `pool` contient toutes les dispositions possibles
  }

  /** Met à jour les dispositions compatibles avec les réponses reçues. */
  learn(facts) {
    const fresh = facts.slice(this.known);
    this.known = facts.length;
    this.pool = this.pool.filter((s) => fresh.every(({ q, a }) => code(s.grid, q) === codeOf(q, a)));
    if (this.exact) return;

    const add = (layout) => this.pool.push({ layout, grid: gridOf(this.ids, layout) });
    if (!facts.length) {
      while (this.pool.length < this.level.pool) add(randomLayout(this.ids, this.rnd));
      return;
    }
    const until = now() + this.thinkMs / 2;
    if (facts.length >= 3) {
      const found = [];
      const budget = { nodes: 1e9, until };
      const stopped = new Search(this.ids, facts, this.rnd).run((s) => {
        found.push(strip(s));
        return found.length > EXACT_LIMIT;
      }, budget);
      if (!stopped) {
        this.pool = [];
        found.forEach(add);
        this.exact = true;
        return;
      }
    }
    // Trop de possibilités : échantillon varié par redémarrages aléatoires.
    const end = now() + this.thinkMs / 2;
    let nodes = 300;
    while (this.pool.length < this.level.pool && (now() < end || !this.pool.length)) {
      const search = new Search(this.ids, facts, this.rnd);
      const budget = { nodes, until: Infinity };
      search.run((s) => { add(strip(s)); return true; }, budget);
      if (budget.spent) nodes = Math.min(nodes * 1.2, 50000);
    }
  }

  /** Choisit l'action à jouer. `mustSolve` : dernier tour, il faut proposer. */
  decide(facts, mustSolve = false) {
    this.learn(facts);
    const { pool } = this;
    if (!pool.length) throw new Error('aucune disposition compatible');
    const pickOne = () => pool[Math.floor(this.rnd() * pool.length)].layout;
    const solve = (layout) => ({ t: 'solve', layout });
    if (mustSolve) return solve(pickOne());
    const asked = new Set(facts.map(({ q }) => q.t + (q.p ?? q.c)));
    const left = QUESTIONS.filter((q) => !asked.has(q.t + (q.p ?? q.c)));
    if (this.exact && pool.every((s) => sameLayout(s.layout, pool[0].layout))) {
      if (!left.length || this.rnd() < this.level.dare) return solve(pool[0].layout);
      return left[Math.floor(this.rnd() * left.length)];
    }

    let sample = pool;
    if (sample.length > this.level.pool) {
      sample = [...pool];
      for (let i = 0; i < this.level.pool; i++) {
        const j = i + Math.floor(this.rnd() * (sample.length - i));
        [sample[i], sample[j]] = [sample[j], sample[i]];
      }
      sample.length = this.level.pool;
    }
    const rate = (set) => QUESTIONS.map((q) => {
      const counts = new Map();
      for (const s of set) {
        const k = code(s.grid, q);
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
      let bits = 0;
      for (const n of counts.values()) bits -= (n / set.length) * Math.log2(n / set.length);
      return { q, bits };
    }).filter((r) => r.bits > 1e-9).sort((a, b) => b.bits - a.bits);

    let useful = rate(sample);
    if (!useful.length && sample !== pool) useful = rate(pool);
    if (!useful.length) {
      // Échantillon trop pauvre : une question jamais posée, sinon on tranche.
      if (this.exact || !left.length) return solve(pickOne());
      return left[Math.floor(this.rnd() * left.length)];
    }
    const top = useful[0].bits;
    const among = useful.filter((r) => r.bits >= top * this.level.near - 1e-9);
    return among[Math.floor(this.rnd() * among.length)].q;
  }
}
