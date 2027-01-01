import { COLS, ROWS, PIECES } from '../engine/pieces.js';
import { cellsOf, checkLayout, randomLayout } from '../engine/board.js';
import { boardSVG, gemIcon, targetAt } from './board-view.js';

const REASONS = {
  outside: 'Une gemme dépasse du plateau.',
  overlap: 'Deux gemmes se chevauchent.',
  touch: 'Deux gemmes sont collées par un côté. Seuls les coins peuvent se toucher.',
  hidden: 'Une gemme n’est visible depuis aucun bord.',
};
/** Vrai avec une souris : on peut alors parler du clic droit. */
export const hasMouse = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;

export const reasonText = (check) => {
  for (const k of ['outside', 'overlap', 'touch', 'hidden']) if (check.reasons.has(k)) return REASONS[k];
  return '';
};

/**
 * Plateau interactif : on y glisse des gemmes et on y désigne repères et cases.
 * Sert à poser sa mine comme à noter ses hypothèses.
 */
export class GemEditor {
  constructor({ board, tray, tools, ids, layout, onChange, decor = () => ({}), onPoint = () => {}, onTap = () => {}, onErase = () => false, canEdit = () => true }) {
    Object.assign(this, { board, tray, tools, ids, layout, onChange, decor, onPoint, onTap, onErase, canEdit });
    this.selected = null;
    this.drag = null;
    board.addEventListener('pointerdown', (e) => this.erase(e), true); // avant les outils de dessin
    board.addEventListener('contextmenu', (e) => e.preventDefault());
    board.addEventListener('pointerdown', (e) => this.down(e));
    tray.addEventListener('pointerdown', (e) => this.downTray(e));
    tools.addEventListener('click', (e) => {
      const act = e.target.closest('[data-tool]')?.dataset.tool;
      if (act) this.tool(act);
    });
    this.render();
  }

  units(e) {
    const r = this.board.firstElementChild.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * 12 - 1, ((e.clientY - r.top) / r.height) * 10 - 1];
  }

  gemAt(ux, uy) {
    const x = Math.floor(ux);
    const y = Math.floor(uy);
    return Object.keys(this.layout).reverse()
      .find((id) => cellsOf(id, this.layout[id]).some((c) => c.x === x && c.y === y));
  }

  /** Clic droit : efface ce qui est visé. `onErase` traite ce qui est dessiné par-dessus les gemmes. */
  erase(e) {
    if (e.button !== 2 || e.pointerType !== 'mouse' || this.drag || !this.canEdit()) return;
    e.preventDefault();
    const at = this.units(e);
    if (!this.onErase(at)) {
      const id = this.gemAt(...at);
      if (!id) return;
      delete this.layout[id];
      if (this.selected === id) this.selected = null;
    }
    this.changed();
  }

  down(e) {
    if (this.drag || e.button > 0) return;
    e.preventDefault();
    const [ux, uy] = this.units(e);
    const id = this.canEdit() ? this.gemAt(ux, uy) : null;
    if (id) {
      const pos = this.layout[id];
      this.start(e, { id, dx: ux - pos.x, dy: uy - pos.y, origin: pos, wasSelected: this.selected === id });
    } else {
      this.selected = null;
      const target = targetAt(ux, uy);
      this.start(e, { target });
      this.onPoint(target);
    }
  }

  downTray(e) {
    const id = e.target.closest('[data-gem]')?.dataset.gem;
    if (!id || this.drag || !this.canEdit()) return;
    e.preventDefault();
    const { w, h } = PIECES[id].orients[0];
    // La gemme flotte au-dessus du doigt pour rester visible.
    this.start(e, { id, dx: w / 2, dy: h / 2 + (e.pointerType === 'touch' ? 1.2 : 0), origin: null, o: 0 });
  }

  start(e, info) {
    const drag = { ...info, x0: e.clientX, y0: e.clientY, moved: false, pointer: e.pointerId };
    this.drag = drag;
    if (drag.id) this.selected = drag.id;
    const move = (ev) => { if (ev.pointerId === drag.pointer) this.move(ev); };
    const end = (ev) => {
      if (ev.pointerId !== drag.pointer) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      this.end(ev.type === 'pointercancel');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    this.render();
  }

  move(e) {
    const { drag } = this;
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 7) drag.moved = true;
    if (!drag.moved) return;
    const [ux, uy] = this.units(e);
    if (!drag.id) {
      const target = targetAt(ux, uy);
      if (target) { drag.target = target; this.onPoint(target); }
      return;
    }
    const { w, h } = PIECES[drag.id].orients[drag.origin?.o ?? 0];
    const x = Math.round(ux - drag.dx);
    const y = Math.round(uy - drag.dy);
    // Loin du plateau : la gemme retourne dans la réserve.
    drag.off = ux < -1.2 || uy < -1.2 || ux > COLS + 1.2 || uy > ROWS + 1.2;
    if (drag.off) delete this.layout[drag.id];
    else {
      this.layout[drag.id] = {
        o: drag.origin?.o ?? 0,
        x: Math.max(0, Math.min(COLS - w, x)),
        y: Math.max(0, Math.min(ROWS - h, y)),
      };
    }
    this.render();
  }

  end(cancelled) {
    const { drag } = this;
    this.drag = null;
    if (!drag.id) {
      if (!drag.moved && !cancelled) this.onTap(drag.target);
      this.render();
      return;
    }
    if (cancelled) {
      if (drag.origin) this.layout[drag.id] = drag.origin;
      else delete this.layout[drag.id];
    } else if (!drag.moved) {
      if (!drag.origin) this.autoPlace(drag.id);
      else if (drag.wasSelected) this.turn('rot');
    }
    if (!this.layout[drag.id]) this.selected = null;
    this.changed();
  }

  /** Pose une gemme de la réserve au premier endroit permis. */
  autoPlace(id) {
    const list = PIECES[id].placements;
    const spot = list.find((p) => !checkLayout({ ...this.layout, [id]: p }, [...Object.keys(this.layout), id]).bad.size) ?? list[0];
    this.layout[id] = { o: spot.o, x: spot.x, y: spot.y };
  }

  turn(kind) {
    const id = this.selected;
    const pos = this.layout[id];
    if (!pos) return;
    const from = PIECES[id].orients[pos.o];
    const o = from[kind];
    const to = PIECES[id].orients[o];
    this.layout[id] = {
      o,
      x: Math.max(0, Math.min(COLS - to.w, Math.floor(pos.x + (from.w - to.w) / 2))),
      y: Math.max(0, Math.min(ROWS - to.h, Math.floor(pos.y + (from.h - to.h) / 2))),
    };
  }

  tool(act) {
    if (!this.canEdit()) return;
    if (act === 'rot' || act === 'flip') this.turn(act);
    if (act === 'remove' && this.selected) { delete this.layout[this.selected]; this.selected = null; }
    if (act === 'clear') { for (const id of this.ids) delete this.layout[id]; this.selected = null; }
    if (act === 'random') { Object.assign(this.layout, randomLayout(this.ids)); this.selected = null; }
    this.changed();
  }

  changed() {
    this.render();
    this.onChange?.();
  }

  render() {
    const check = checkLayout(this.layout, this.ids);
    this.check = check;
    const edit = this.canEdit();
    const gems = Object.entries(this.layout).map(([id, pos]) => ({
      id, pos, cls: [edit && check.bad.has(id) ? 'bad' : '', edit && this.selected === id ? 'sel' : ''].join(' '),
    }));
    this.board.innerHTML = boardSVG({ gems, ...this.decor() });
    this.tray.innerHTML = this.ids.map((id) => {
      const out = Boolean(this.layout[id]);
      return `<button type="button" class="chip${out ? ' out' : ''}" data-gem="${id}" ${out ? 'disabled' : ''} aria-label="${PIECES[id].name}">${gemIcon(id)}</button>`;
    }).join('');
    for (const b of this.tools.querySelectorAll('[data-tool]')) {
      if (['rot', 'flip', 'remove'].includes(b.dataset.tool)) b.disabled = !this.selected || !this.layout[this.selected];
    }
  }
}
