import { randomLayout, isLayout } from './engine/board.js';
import { pieceSet, PIECES, COLS, ROWS, CELLS } from './engine/pieces.js';
import { answer, groupState, validQuestion, validAnswer, TRIES, TRIES_CHOICES } from './engine/game.js';
import { Session, readLimit } from './session.js';

// Grille commune, de 2 à 5 joueurs : une seule mine, tirée au hasard, que tous cherchent.
// Le téléphone de l'hôte la garde et arbitre. À chaque changement, il envoie
// l'état complet de la partie : une coupure se rattrape donc d'elle-même.
// Mode normal : chacun ne reçoit que ses propres réponses. Mode Blitz : toutes les
// réponses sont communes, et chacun peut proposer une solution à tout moment.

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const NAME_LENGTH = 14;

export const cleanName = (name) => String(name ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, NAME_LENGTH).trim();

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

const SECRET = ['wave', 'cell'];
const movesOf = (log, i) => log.filter((e) => e.by === i).length;

class GroupSession extends Session {
  constructor(data) {
    super({ mode: 'group', blitz: false, tries: TRIES, me: 0, players: [], ...data });
  }

  get fields() {
    return ['mode', 'blitz', 'isHost', 'ext', 'gameNo', 'first', 'me', 'stage', 'theirs', 'notes', 'log', 'pending', 'players', 'code', 'token', 'tries', 'limit'];
  }

  get state() { return groupState(this.log, this.first, this.players.length, this.blitz, this.tries); }

  get triesLeft() { return this.tries - this.state.misses[this.me]; }

  get out() { return this.state.out[this.me]; }

  get over() { return this.stage === 'playing' && this.state.phase === 'over'; }

  /** Notes d'un joueur, connues une fois la partie finie ; null si elles ne sont pas arrivées. */
  notesOf(i) { return i === this.me ? this.notes : this.players[i].notes ?? null; }

  /** Le joueur `i` peut-il jouer `q` maintenant ? */
  allows(i, q) {
    if (this.stage !== 'playing' || q.t === 'pass' || q.t === 'skip') return false;
    const { phase, turn, out } = this.state;
    return phase !== 'over' && !out[i] && (turn === i || (this.blitz && q.t === 'solve'));
  }

  canAsk(q) { return !this.pending && this.allows(this.me, q); }

  reset(first = 0) {
    Object.assign(this, { first, stage: 'lobby', theirs: null, notes: { gems: {}, marks: {}, rays: [], faces: {} }, log: [], pending: null });
  }
}

export class GroupHost extends GroupSession {
  constructor(data, room) {
    super({ isHost: true, ...data });
    this.room = room;
    for (const p of this.players) p.on = p.token === this.token;
    room.admit = (token) => this.index(token) >= 0 || (this.stage === 'lobby' && this.players.length < MAX_PLAYERS);
    room.onopen = (token, hello) => this.arrive(token, hello);
    room.onlink = (token, on) => { const p = this.players[this.index(token)]; if (p) { p.on = on; this.publish(); } };
    room.onmessage = (token, m) => this.receive(token, m);
    room.onleave = (token) => this.depart(token);
    room.onstatus = () => this.onchange();
  }

  index(token) { return this.players.findIndex((p) => p.token === token); }

  resume() { this.publish(); }

  /** Ce qu'un invité a le droit de savoir : mine, réponses et notes des autres une fois la partie finie. */
  view(i) {
    const { over } = this;
    return {
      mode: 'group', g: this.gameNo, me: i, stage: this.stage, first: this.first, ext: this.ext, blitz: this.blitz,
      tries: this.tries, limit: this.limit, left: this.timeLeft,
      log: this.log.map((e) => {
        if (!over && !this.blitz && e.by !== i && SECRET.includes(e.q.t)) return { by: e.by, q: { t: 'hidden' }, a: {} };
        return e.q.t === 'solve' && !over ? { ...e, q: { t: 'solve' } } : e;
      }),
      players: this.players.map(({ name, on, score }, j) => ({ name, on, score, ...(over ? { notes: this.notesOf(j) } : {}) })), theirs: over ? this.theirs : null,
    };
  }

  publish() {
    this.changed();
    this.players.forEach((p, i) => { if (i !== this.me && p.on) this.room.sendTo(p.token, { t: 'state', ...this.view(i) }); });
  }

  arrive(token, hello) {
    let i = this.index(token);
    if (i < 0) i = this.players.push({ token, score: 0 }) - 1;
    const p = this.players[i];
    p.on = true;
    p.name = cleanName(hello.name) || p.name || '';
    this.room.sendTo(token, { t: 'welcome', ...this.view(i) });
    this.publish();
  }

  depart(token) {
    const i = this.index(token);
    if (i < 0) return;
    if (this.stage === 'lobby') this.players.splice(i, 1);
    else {
      this.players[i].on = false;
      const { phase, out } = this.state;
      if (phase !== 'over' && !out[i]) this.log.push({ by: i, q: { t: 'quit' }, a: {} });
    }
    this.publish();
  }

  receive(token, m) {
    const i = this.index(token);
    if (i < 0) return;
    if (m.t === 'name') this.rename(cleanName(m.name), i);
    if (m.t === 'notes' && m.g === this.gameNo && this.stage === 'playing') {
      this.players[i].notes = readNotes(this.ids, m.notes);
      if (this.over) this.publish();
    }
    if (m.t === 'ask' && m.g === this.gameNo && m.n === movesOf(this.log, i) && validQuestion(m.q, this.ids)) this.play(i, m.q);
  }

  rename(name, i = this.me) {
    this.players[i].name = name;
    this.publish();
  }

  setBlitz(blitz) {
    if (this.stage !== 'lobby') return;
    this.blitz = blitz;
    this.publish();
  }

  /** Vies et temps par coup, choisis dans le salon. */
  setRules({ tries = this.tries, limit = this.limit }) {
    if (this.stage !== 'lobby') return;
    Object.assign(this, { tries, limit });
    this.publish();
  }

  /** L'hôte chronomètre tout le monde, sauf si plus personne ne joue depuis deux tours de table. */
  get clockKey() {
    if (!this.limit || this.stage !== 'playing') return null;
    const { phase, turns } = this.state;
    const recent = this.log.slice(-2 * this.players.length);
    const idle = recent.length === 2 * this.players.length && recent.every((e) => e.q.t === 'skip');
    return phase === 'play' && !idle ? `${this.gameNo}:${turns}` : null;
  }

  /** Une réponse partie à temps peut arriver un peu tard. */
  get grace() { return this.state.turn === this.me ? 0 : 1500; }

  expire() { if (!this.dead) this.passTurn(); }

  passTurn() {
    const { turn } = this.state;
    if (this.stage !== 'playing' || turn === null) return;
    this.log.push({ by: turn, q: { t: 'skip' }, a: {} });
    this.publish();
  }

  get canStart() { return this.stage === 'lobby' && this.players.filter((p) => p.on).length >= MIN_PLAYERS; }

  start() {
    if (!this.canStart) return;
    this.players = this.players.filter((p) => p.on);
    for (const p of this.players) delete p.notes;
    this.gameNo++;
    this.reset(Math.floor(Math.random() * this.players.length));
    this.theirs = randomLayout(this.ids);
    this.stage = 'playing';
    this.publish();
  }

  ask(q) { if (this.canAsk(q)) this.play(this.me, q); }

  play(i, q) {
    if (!this.allows(i, q)) return;
    const a = answer(this.theirs, q);
    // La proposition elle-même reste secrète jusqu'à la fin : voir view().
    this.log.push({ by: i, q, a });
    if (q.t === 'solve' && a.ok) this.players[i].score++;
    this.publish();
  }

  /** Un joueur déconnecté ne doit pas bloquer les autres. */
  skip() {
    const { turn } = this.state;
    if (turn !== null && !this.players[turn].on) this.passTurn();
  }

  /** Retour au salon, où l'on peut aussi accueillir de nouveaux joueurs. */
  rematch() {
    this.players = this.players.filter((p) => p.on);
    this.reset();
    this.publish();
  }

  leave() {
    this.room.broadcast({ t: 'bye' });
    super.leave();
    this.room.close();
  }
}

const EVENTS = ['skip', 'quit', 'hidden'];

export class GroupGuest extends GroupSession {
  constructor(data, room) {
    super({ isHost: false, ...data });
    this.room = room;
    room.onmessage = (m) => { if (m.t === 'state') this.apply(m); };
    room.onstatus = () => this.onchange();
  }

  /** Remplace la partie par l'état reçu de l'hôte ; faux s'il est malformé. */
  apply(m) {
    const ext = { clear: m.ext?.clear === true, black: m.ext?.black === true };
    const blitz = m.blitz === true;
    const { players, log } = m;
    const tries = TRIES_CHOICES.includes(m.tries) ? m.tries : TRIES;
    const ids = pieceSet(ext);
    if (!Number.isInteger(m.g) || !Array.isArray(players) || !Array.isArray(log) || !['lobby', 'playing'].includes(m.stage)
      || players.length < 1 || players.length > MAX_PLAYERS) return false;
    const seat = (i) => Number.isInteger(i) && i >= 0 && i < players.length;
    if (!seat(m.me) || !seat(m.first)) return false;
    const fine = log.every((e) => e && seat(e.by) && e.q && (EVENTS.includes(e.q.t) || e.q.t === 'solve'
      || (e.q.t !== 'pass' && validQuestion(e.q, []))) && validAnswer(e.q, e.a)
      && (e.q.t !== 'solve' || e.q.layout === undefined || isLayout(e.q.layout, ids)));
    if (!fine) return false;
    try { groupState(log, m.first, players.length, blitz, tries); } catch { return false; }

    if (m.g !== this.gameNo || m.stage !== this.stage) this.reset();
    // En Blitz, le coup d'un autre peut croiser le nôtre : seul un coup à nous y répond.
    if (movesOf(log, m.me) !== movesOf(this.log, m.me)) this.pending = null;
    // Garde les entrées déjà connues : l'écran s'y réfère.
    const old = this.log;
    this.log = log.map((e, i) => (JSON.stringify(old[i]) === JSON.stringify(e) ? old[i] : e));
    this.players = players.map((p) => ({
      name: cleanName(p?.name), on: p?.on === true, score: Number.isInteger(p?.score) ? p.score : 0, notes: readNotes(ids, p?.notes),
    }));
    Object.assign(this, { ext, blitz, tries, limit: readLimit(m.limit), gameNo: m.g, me: m.me, first: m.first, stage: m.stage });
    this.theirs = isLayout(m.theirs, this.ids) ? m.theirs : null;
    if (this.pending && !this.allows(this.me, this.pending)) this.pending = null;
    this.clock = Number.isFinite(m.left) ? { end: Date.now() + m.left } : null;
    this.changed();
    if (this.over && this.notesSent !== this.gameNo) this.sendNotes();
    return true;
  }

  /** Nos notes ne partent qu'à la fin de la partie, ou quand on la quitte. */
  sendNotes() {
    this.notesSent = this.gameNo;
    this.room.send({ t: 'notes', g: this.gameNo, notes: this.notes });
  }

  /** Le temps est celui de l'hôte, reçu avec l'état de la partie. */
  syncClock() {}

  /** Après une reconnexion : la question en attente a pu se perdre. */
  resume() {
    if (this.pending) this.sendAsk();
    if (this.over) this.sendNotes();
  }

  /** `n` compte nos propres coups : renvoyer une demande déjà traitée est sans effet. */
  sendAsk() { this.room.send({ t: 'ask', g: this.gameNo, n: movesOf(this.log, this.me), q: this.pending }); }

  ask(q) {
    if (!this.canAsk(q)) return;
    this.pending = q;
    this.changed();
    this.sendAsk();
  }

  rename(name) { this.room.send({ t: 'name', name }); }

  leave() {
    if (this.stage === 'playing') this.sendNotes();
    this.room.send({ t: 'bye' });
    super.leave();
    this.room.close();
  }
}
