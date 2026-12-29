import { COLS, ROWS, PIECES } from '../engine/pieces.js';
import { portName, portEntry, DX, DY } from '../engine/wave.js';
import { WAVE, GEM_COLOR, inkOn } from '../engine/colors.js';

// Le plateau est un SVG de 120 × 100 : une case vaut 10, avec une bordure de
// 10 pour les repères.
const U = 10;

const SKIN = {
  red: '#d93a44', yellow: '#efb92a', blue: '#2f6fe0', whiteL: '#e9ece6', whiteS: '#e9ece6',
  clear: '#a9e4e0', black: '#2a2433',
};

function mix(hex, to, t) {
  const p = (h, i) => parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16);
  return `#${[0, 1, 2].map((i) => Math.round(p(hex, i) * (1 - t) + p(to, i) * t).toString(16).padStart(2, '0')).join('')}`;
}
const pts = (list) => list.map(([x, y]) => `${+x.toFixed(2)},${+y.toFixed(2)}`).join(' ');

/** Dessin d'une gemme taillée : une table centrale et un biseau par côté. */
export function gemSVG(id, { o, x, y }, { cls = '' } = {}) {
  const outer = PIECES[id].orients[o].outline.map(([px, py]) => [(px + x) * U, (py + y) * U]);
  const cx = outer.reduce((s, p) => s + p[0], 0) / outer.length;
  const cy = outer.reduce((s, p) => s + p[1], 0) / outer.length;
  const depth = id === 'black' ? 0.12 : 0.52;
  const inner = outer.map(([px, py]) => [cx + (px - cx) * depth, cy + (py - cy) * depth]);
  const base = SKIN[id];
  let s = `<g class="gem gem-${id} ${cls}" stroke-linejoin="round">`;
  outer.forEach((a, i) => {
    const j = (i + 1) % outer.length;
    const b = outer[j];
    let nx = b[1] - a[1];
    let ny = a[0] - b[0];
    const len = Math.hypot(nx, ny);
    nx /= len; ny /= len;
    if ((a[0] - cx) * nx + (a[1] - cy) * ny < 0) { nx = -nx; ny = -ny; }
    const light = -0.45 * nx - 0.89 * ny; // lampe en haut à gauche
    const fill = light > 0 ? mix(base, '#ffffff', light * 0.42) : mix(base, '#0b1614', -light * 0.42);
    s += `<polygon points="${pts([a, b, inner[j], inner[i]])}" fill="${fill}"/>`;
  });
  s += `<polygon points="${pts(inner)}" fill="${mix(base, '#ffffff', 0.12)}"/>`;
  s += `<polygon class="gem-edge" points="${pts(outer)}" fill="none"/></g>`;
  return s;
}

/** Vignette d'une gemme seule. */
export function gemIcon(id, o = 0) {
  const { w, h } = PIECES[id].orients[o];
  return `<svg viewBox="-1 -1 ${w * U + 2} ${h * U + 2}" style="--w:${w};--h:${h}" aria-hidden="true">${gemSVG(id, { o, x: 0, y: 0 })}</svg>`;
}

/** Position du centre d'un repère, en unités de case. */
const portPos = (p) => {
  const { x, y, d } = portEntry(p);
  return [x + 0.5 - DX[d], y + 0.5 - DY[d]];
};

/** Repère ou case sous un point (unités de case), sinon null. */
export function targetAt(ux, uy) {
  const x = Math.floor(ux);
  const y = Math.floor(uy);
  const inX = x >= 0 && x < COLS;
  const inY = y >= 0 && y < ROWS;
  if (inX && inY) return { cell: y * COLS + x };
  if (inX && uy < 0 && uy > -1.6) return { port: x };
  if (inY && ux >= COLS && ux < COLS + 1.6) return { port: 10 + y };
  if (inY && ux < 0 && ux > -1.6) return { port: 18 + y };
  if (inX && uy >= ROWS && uy < ROWS + 1.6) return { port: 26 + x };
  return null;
}

/**
 * Plateau complet.
 *  gems  : [{ id, pos, cls }]
 *  ports : { repère: { a, to } }   réponse connue et repère associé
 *  cells : { case: couleur|null }  contenu connu
 *  marks : { case: 'x' | '?' }     marques personnelles
 *  rays  : [{ pts, hex }]         rayons tracés à la main
 *  faces : [[[x, y], [x, y]]]     arêtes notées à la main
 *  sel   : { port } ou { cell }    sélection en cours
 *  path  : points d'un trajet, pathHex sa couleur
 */
export function boardSVG({ gems = [], ports = {}, cells = {}, marks = {}, rays = [], faces = [], sel = null, path = null, pathHex = '#fff', flash = null } = {}) {
  let s = '<svg class="board" viewBox="0 0 120 100" role="img" aria-label="Grille de 10 colonnes sur 8 lignes">';
  s += '<g transform="translate(10 10)"><rect class="rock" x="0" y="0" width="100" height="80" rx="1.5"/>';
  if (sel?.port !== undefined) {
    const { x, y, d } = portEntry(sel.port);
    s += d % 2 ? `<rect class="lane" x="0" y="${y * U}" width="100" height="10"/>` : `<rect class="lane" x="${x * U}" y="0" width="10" height="80"/>`;
  }
  let lines = '';
  for (let x = 1; x < COLS; x++) lines += `M${x * U} 0V80`;
  for (let y = 1; y < ROWS; y++) lines += `M0 ${y * U}H100`;
  s += `<path class="grid" d="${lines}"/>`;

  for (let p = 0; p < 36; p++) {
    const [px, py] = portPos(p);
    const known = ports[p];
    const hex = known ? (known.a.absorbed ? '#15130f' : WAVE[known.a.mask].hex) : null;
    const on = sel?.port === p;
    const cls = `port${known ? ' known' : ''}${on ? ' on' : ''}${flash?.includes(p) ? ' flash' : ''}`;
    const ink = hex ? ` style="fill:${inkOn(hex)}"` : '';
    s += `<g class="${cls}" transform="translate(${px * U} ${py * U})">`;
    s += `<rect x="-4.4" y="-4.4" width="8.8" height="8.8" rx="2.4"${hex ? ` style="fill:${hex}"` : ''}/>`;
    if (known) {
      const to = known.a.absorbed ? '✕' : portName(known.to);
      s += `<text class="pl" y="-0.2"${ink}>${portName(p)}</text><text class="pt" y="3.4"${ink}>→${to}</text>`;
    } else s += `<text class="pl" y="1.6">${portName(p)}</text>`;
    s += '</g>';
  }

  for (const [c, gem] of Object.entries(cells)) {
    const x = (c % COLS) * U + 5;
    const y = Math.floor(c / COLS) * U + 5;
    s += gem === null
      ? `<circle class="void" cx="${x}" cy="${y}" r="1.3"/>`
      : `<rect class="found" x="${x - 4}" y="${y - 4}" width="8" height="8" rx="1.5" style="fill:${GEM_COLOR[gem].hex}"/>`;
  }
  for (const g of gems) s += gemSVG(g.id, g.pos, { cls: g.cls });
  // Une case connue reste lisible sous une gemme supposée.
  for (const [c, gem] of Object.entries(cells)) {
    if (gem === null) continue;
    s += `<circle class="pin" cx="${(c % COLS) * U + 5}" cy="${Math.floor(c / COLS) * U + 5}" r="1.4" style="fill:${GEM_COLOR[gem].hex}"/>`;
  }
  for (const [c, m] of Object.entries(marks)) {
    const x = (c % COLS) * U + 5;
    const y = Math.floor(c / COLS) * U + 5;
    s += m === 'x'
      ? `<path class="mark" d="M${x - 2} ${y - 2}l4 4m0-4l-4 4"/>`
      : `<circle class="mark" cx="${x}" cy="${y}" r="2.4"/>`;
  }
  if (faces.length) {
    const d = faces.map((ends) => `M${ends.map(([x, y]) => `${x * U} ${y * U}`).join('L')}`).join('');
    s += `<path class="face-bg" d="${d}"/><path class="face" d="${d}"/>`;
  }
  for (const { pts: list, hex } of rays) {
    const line = pts(list.map(([x, y]) => [Math.max(0, Math.min(COLS, x + 0.5)) * U, Math.max(0, Math.min(ROWS, y + 0.5)) * U]));
    s += `<polyline class="ray-bg" points="${line}" style="stroke:${inkOn(hex)}"/><polyline class="ray" points="${line}" style="stroke:${hex}"/>`;
  }
  if (sel?.cell !== undefined) {
    s += `<rect class="cellsel" x="${(sel.cell % COLS) * U}" y="${Math.floor(sel.cell / COLS) * U}" width="10" height="10" rx="1"/>`;
  }
  if (path) {
    const line = pts(path.map(([x, y]) => [x * U, y * U]));
    const [sx, sy] = path[0];
    s += `<polyline class="path-bg" points="${line}"/><polyline class="path" pathLength="1" points="${line}" style="stroke:${pathHex}"/>`;
    s += `<circle class="path-start" cx="${sx * U}" cy="${sy * U}" r="1.8"/>`;
  }
  return `${s}</g></svg>`;
}
