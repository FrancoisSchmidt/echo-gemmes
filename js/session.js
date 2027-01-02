import { pieceSet, PIECES, COLS, ROWS, CELLS } from './engine/pieces.js';
import { randomLayout, isLayout } from './engine/board.js';
import { answer, gameState, canPlay, validQuestion, validAnswer } from './engine/game.js';
import { Brain } from './ai/solver.js';
import { commitTo, newSalt } from './net/protocol.js';

const SAVE = 'echo-gemmes.partie';
const FIELDS = ['mode', 'level', 'ext', 'gameNo', 'first', 'me', 'stage', 'mine', 'theirs', 'notes', 'log', 'pending',
  'limit', 'salt', 'commit', 'theirCommit', 'wantRematch', 'theyWantRematch', 'verdict', 'theirNotes', 'score', 'code', 'token'];

export const loadSave = () => {
  try { return JSON.parse(localStorage.getItem(SAVE)); } catch { return null; }
};
export const clearSave = () => localStorage.removeItem(SAVE);

/** Temps par coup, en secondes ; 0 : pas de limite. */
export const LIMITS = [0, 15, 30, 60]; // choix proposés ; toute durée entre LIMIT_MIN et LIMIT_MAX convient
export const LIMIT_MIN = 5;
export const LIMIT_MAX = 600;
export const LIMIT = 30;
export const readLimit = (v) => (Number.isInteger(v) && v >= LIMIT_MIN && v <= LIMIT_MAX ? v : 0);

/** Notes reçues d'un autre téléphone : ne garde que ce qui est bien formé ; null sans notes. */
export function readNotes(ids, raw) {
  if (!raw || typeof raw !== 'object') return null;
  const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  const entries = (o) => (o && typeof o === 'object' ? Object.entries(o).slice(0, 400) : []);
  const gems = entries(raw.gems).filter(([id, p]) => {
    const shape = ids.includes(id) && p && PIECES[id].orients[p.o];
    return shape && int(p.x, 0, COLS - shape.w) && int(p.y, 0, ROWS - shape.h);
  }).map(([id, { o, x, y }]) => [id, { o, x, y }]);
  const marks = entries(raw.marks).filter(([c, v]) => /^\d+$/.test(c) && c < CELLS && (v === 'x' || v === 'o'));
  const faces = entries(raw.faces).filter(([key, v]) => {
    const [, kind, x, y] = /^([dhv]):(\d+),(\d+)$/.exec(key) ?? [];
    return kind && x <= COLS && y <= ROWS && (kind === 'd' ? v === '/' || v === '\\' : v === 1);
  });
  const rays = (Array.isArray(raw.rays) ? raw.rays : []).slice(0, 100).filter((ray) => Array.isArray(ray) && ray.length > 1 && ray.length < 200
    && ray.every((p) => Array.isArray(p) && p.length === 2 && int(p[0], -1, COLS) && int(p[1], -1, ROWS)));
  return { gems: Object.fromEntries(gems), marks: Object.fromEntries(marks), rays, faces: Object.fromEntries(faces) };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const coin = () => (Math.random() < 0.5 ? 0 : 1);

/** Partie en cours, vue par le joueur local (`me` vaut 0 ou 1). */
export class Session {
  constructor(data) {
    Object.assign(this, { score: [0, 0], gameNo: 1, limit: 0, clock: null }, data);
    this.onchange = () => {};
    this.dead = false;
    if (!this.stage) this.reset(data.first);
  }

  get fields() { return FIELDS; }

  get ids() { return pieceSet(this.ext); }

  get state() { return gameState(this.log, this.first); }

  get foe() { return 1 - this.me; }

  get facts() { return this.log.filter((e) => e.by === this.me && e.q.t !== 'solve'); }

  reset(first) {
    Object.assign(this, {
      first, stage: 'placing', mine: {}, theirs: null, notes: { gems: {}, marks: {}, rays: [], faces: {} }, log: [], pending: null,
      salt: null, commit: null, theirCommit: null, wantRematch: false, theyWantRematch: false, verdict: null, theirNotes: null,
    });
  }

  changed() {
    if (this.dead) return;
    localStorage.setItem(SAVE, JSON.stringify(Object.fromEntries(this.fields.map((f) => [f, this[f]]))));
    this.syncClock();
    this.onchange();
  }

  /** Identifie le tour chronométré ; null si le temps n'est pas compté. Le dernier tour ne l'est qu'en ligne. */
  get clockKey() {
    if (!this.limit || this.stage !== 'playing') return null;
    const { turn, phase } = this.state;
    return (this.mode === 'net' ? phase !== 'over' : phase === 'play' && turn === this.me) ? `${this.gameNo}:${this.log.length}` : null;
  }

  /** Durée du tour en cours, en secondes : le double pour répondre à une proposition exacte. */
  get turnLimit() { return this.state.phase === 'last' ? this.limit * 2 : this.limit; }

  /** Lance le temps au début d'un tour, l'arrête à la fin. */
  syncClock() {
    const key = this.clockKey;
    if (key === (this.clock?.key ?? null)) return;
    clearTimeout(this.clock?.timer);
    this.clock = key === null ? null : { key };
    if (key !== null) this.runClock(this.turnLimit * 1000);
  }

  runClock(left) {
    const { clock } = this;
    clearTimeout(clock.timer);
    // Sans autre téléphone, quitter l'écran des yeux suspend le temps.
    if (!this.room && document.hidden) { clock.end = null; clock.left = left; return; }
    clock.end = Date.now() + left;
    clock.timer = setTimeout(() => this.expire(), left + this.grace);
  }

  get timeLeft() {
    if (!this.clock || this.pending) return null;
    return Math.max(0, this.clock.end === null ? this.clock.left : this.clock.end - Date.now());
  }

  /** Délai de tolérance avant de passer le tour. */
  get grace() { return 0; }

  /** Chaque téléphone ne passe que son propre tour ; laisser filer le dernier, c'est y renoncer. */
  expire() {
    const { turn, phase } = this.state;
    if (!this.dead && turn === this.me) this.ask({ t: phase === 'last' ? 'pass' : 'skip' });
  }

  /** La page passe en arrière-plan ou en revient. */
  away(hidden) {
    if (this.room || !this.clock) return;
    if (hidden) {
      clearTimeout(this.clock.timer);
      this.clock.left = this.timeLeft ?? this.clock.end - Date.now();
      this.clock.end = null;
    } else if (this.clock.end === null) this.runClock(this.clock.left);
  }

  canAsk(q) { return this.stage === 'playing' && !this.pending && canPlay(this.state, this.me, q); }

  record(by, q, a) {
    this.log.push({ by, q, a });
    this.pending = null;
    const { phase, winner } = this.state;
    if (phase === 'over' && winner !== 'draw') this.score[winner]++;
    return phase === 'over';
  }

  leave() {
    this.dead = true;
    clearTimeout(this.clock?.timer);
  }
}

/** Partie contre l'ordinateur. */
export class AiSession extends Session {
  constructor(data) {
    super({ mode: 'ai', me: 0, first: coin(), ...data });
    this.uid = `${Date.now()}`;
    this.pending = null;
  }

  resume() { this.tick(); }

  ready(layout) {
    this.mine = layout;
    this.theirs = randomLayout(this.ids);
    this.stage = 'playing';
    this.changed();
    this.tick();
  }

  async ask(q) {
    if (!this.canAsk(q)) return;
    this.pending = q;
    this.onchange();
    await wait(450);
    if (this.dead) return;
    this.record(this.me, q, answer(this.theirs, q));
    this.changed();
    this.tick();
  }

  async tick() {
    const { turn, phase } = this.state;
    if (this.stage !== 'playing' || turn !== this.foe || this.busy) return;
    this.busy = true;
    const game = this.gameNo;
    const facts = this.log.filter((e) => e.by === this.foe);
    const [q] = await Promise.all([this.think(facts, phase === 'last'), wait(1100)]);
    this.busy = false;
    if (this.dead || game !== this.gameNo) return;
    this.record(this.foe, q, answer(this.mine, q));
    this.changed();
  }

  /** Calcul en arrière-plan ; à défaut, dans la page. */
  async think(facts, mustSolve) {
    const { ids, level } = this;
    const local = () => new Brain(ids, level).decide(facts, mustSolve);
    if (this.worker === null) return local();
    try {
      this.worker ??= new Worker(new URL('./ai/worker.js', import.meta.url), { type: 'module' });
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('trop long')), 15000);
        this.worker.onmessage = ({ data }) => {
          clearTimeout(timer);
          if (data.error) reject(new Error(data.error)); else resolve(data.q);
        };
        this.worker.onerror = (e) => { clearTimeout(timer); reject(e); };
        this.worker.postMessage({ game: this.uid + this.gameNo, ids, level, facts, mustSolve });
      });
    } catch (e) {
      console.warn('IA en arrière-plan indisponible', e);
      this.worker?.terminate?.();
      this.worker = null;
      return local();
    }
  }

  rematch() {
    this.gameNo++;
    this.reset(coin());
    this.changed();
  }

  leave() {
    super.leave();
    this.worker?.terminate?.();
  }
}

/**
 * Partie en ligne. Chaque téléphone garde sa mine et répond aux questions de
 * l'autre. Les messages portent le numéro de partie `g` et, pour les questions,
 * le rang `n` dans le journal : les renvoyer après une coupure est sans effet.
 */
export class NetSession extends Session {
  constructor(data, room) {
    super({ mode: 'net', ...data });
    this.room = room;
    room.onmessage = (m) => this.receive(m);
    room.onstatus = () => this.onchange();
  }

  get isHost() { return this.me === 0; }

  /** Notes et mine d'un joueur ; celles de l'adversaire n'arrivent qu'à la fin, null avant. */
  notesOf(i) { return i === this.me ? this.notes : this.theirNotes; }

  mineOf(i) { return i === this.me ? this.mine : this.theirs; }

  send(t, body = {}) { this.room.send({ t, g: this.gameNo, ...body }); }

  /** À appeler à chaque (re)connexion : renvoie tout ce qui a pu se perdre. */
  resume() {
    if (this.commit) this.send('ready', { commit: this.commit });
    if (this.pending) this.send('ask', { n: this.log.length, q: this.pending });
    if (this.stage === 'playing' && this.state.phase === 'over') this.reveal();
    if (this.wantRematch) this.send('rematch');
    this.onchange();
  }

  async ready(layout) {
    this.mine = layout;
    this.salt = newSalt();
    this.commit = await commitTo(layout, this.salt);
    this.stage = 'waiting';
    this.begin();
    this.changed();
    this.send('ready', { commit: this.commit });
  }

  begin() {
    if (this.stage === 'waiting' && this.theirCommit) this.stage = 'playing';
  }

  ask(q) {
    if (!this.canAsk(q)) return;
    this.pending = q;
    this.changed();
    this.send('ask', { n: this.log.length, q });
  }

  reveal() { this.send('reveal', { layout: this.mine, salt: this.salt, notes: this.notes }); }

  rematch() {
    this.wantRematch = true;
    this.changed();
    this.send('rematch');
    this.tryRestart();
  }

  tryRestart() {
    if (this.isHost && this.wantRematch && this.theyWantRematch) this.restart(this.gameNo + 1, coin());
  }

  restart(gameNo, first) {
    this.gameNo = gameNo;
    this.reset(first);
    this.changed();
    if (this.isHost) this.send('start', { first });
  }

  receive(m) {
    if (m.t === 'start' && !this.isHost) {
      if (Number.isInteger(m.g) && m.g > this.gameNo && (m.first === 0 || m.first === 1)) this.restart(m.g, m.first);
      return;
    }
    if (m.g !== this.gameNo) return;
    if (m.t === 'ready' && typeof m.commit === 'string') {
      if (this.theirCommit) return;
      this.theirCommit = m.commit;
      this.begin();
      this.changed();
    } else if (m.t === 'ask') this.onAsk(m);
    else if (m.t === 'ans') this.onAnswer(m);
    else if (m.t === 'reveal') this.onReveal(m);
    else if (m.t === 'rematch') {
      this.theyWantRematch = true;
      this.changed();
      this.tryRestart();
    }
  }

  onAsk({ n, q }) {
    if (this.stage !== 'playing') return;
    const old = this.log[n];
    if (old) {
      if (old.by === this.foe) this.send('ans', { n, a: old.a });
      return;
    }
    if (n !== this.log.length || !validQuestion(q, this.ids) || !canPlay(this.state, this.foe, q)) return;
    const a = answer(this.mine, q);
    const over = this.record(this.foe, q, a);
    this.changed();
    this.send('ans', { n, a });
    if (over) this.reveal();
  }

  onAnswer({ n, a }) {
    if (!this.pending || n !== this.log.length || !validAnswer(this.pending, a)) return;
    const over = this.record(this.me, this.pending, a);
    this.changed();
    if (over) this.reveal();
  }

  /** Fin de partie : la mine révélée doit correspondre à l'empreinte et aux réponses. */
  async onReveal({ layout, salt, notes }) {
    if (this.theirs || this.stage !== 'playing' || this.state.phase !== 'over' || !isLayout(layout, this.ids)) return;
    const game = this.gameNo;
    const sealed = this.theirCommit === await commitTo(layout, String(salt));
    if (game !== this.gameNo) return;
    const honest = this.log.filter((e) => e.by === this.me)
      .every(({ q, a }) => JSON.stringify(answer(layout, q)) === JSON.stringify(a));
    this.theirs = layout;
    this.theirNotes = readNotes(this.ids, notes);
    this.verdict = sealed && honest ? 'ok' : 'bad';
    this.changed();
  }

  leave() {
    this.send('bye');
    super.leave();
    this.room.close();
  }
}
