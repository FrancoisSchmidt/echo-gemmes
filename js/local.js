import { answer } from './engine/game.js';
import { Session } from './session.js';

const emptyNotes = () => ({ gems: {}, marks: {}, rays: [], faces: {} });
const coin = () => (Math.random() < 0.5 ? 0 : 1);

/**
 * Partie à deux sur un seul téléphone. `me` est le joueur qui le tient ; chacun a
 * sa mine et ses notes. L'étape « curtain » cache tout pendant le passage.
 */
export class LocalSession extends Session {
  constructor(data) {
    super({ mode: 'local', me: 0, names: ['', ''], first: coin(), ...data });
    // On ne sait pas qui rouvre une partie enregistrée : rien ne s'affiche d'emblée.
    if (this.stage !== 'curtain' && this.state.phase !== 'over') this.stage = 'curtain';
  }

  get fields() { return ['mode', 'ext', 'gameNo', 'first', 'me', 'stage', 'mines', 'books', 'done', 'log', 'names', 'score', 'limit']; }

  get mine() { return this.mines[this.me]; }

  get theirs() { return this.mines[this.foe]; }

  get notes() { return this.books[this.me]; }

  notesOf(i) { return this.books[i]; }

  mineOf(i) { return this.mines[i]; }

  get placed() { return this.done[0] && this.done[1]; }

  reset(first) {
    Object.assign(this, {
      first, me: 0, stage: 'curtain', mines: [{}, {}], books: [emptyNotes(), emptyNotes()], done: [false, false], log: [], pending: null,
    });
  }

  name(i) { return this.names[i] || `Joueur ${i + 1}`; }

  resume() { this.changed(); }

  /** Le joueur attendu a le téléphone en main. */
  reveal() {
    if (this.stage !== 'curtain') return;
    this.stage = this.done[this.me] ? 'playing' : 'placing';
    this.changed();
  }

  handTo(player) {
    this.me = player;
    this.stage = 'curtain';
    this.changed();
  }

  ready() {
    this.done[this.me] = true;
    if (!this.placed) this.handTo(this.foe);
    else if (this.me !== this.first) this.handTo(this.first);
    else { this.stage = 'playing'; this.changed(); }
  }

  ask(q) {
    if (!this.canAsk(q)) return;
    this.record(this.me, q, answer(this.theirs, q));
    this.changed();
  }

  /** Le joueur a lu sa réponse et complété ses notes. */
  get mustPass() { return this.stage === 'playing' && this.state.turn === this.foe; }

  pass() { if (this.mustPass) this.handTo(this.foe); }

  rematch() {
    this.gameNo++;
    this.reset(coin());
    this.changed();
  }
}
