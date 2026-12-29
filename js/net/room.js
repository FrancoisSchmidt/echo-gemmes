import { VERSION } from './protocol.js';
import { Relay, RELAYS } from './relay.js';

// Liaison entre deux téléphones. Deux voies : directe (WebRTC, via PeerJS), puis
// par relais (relay.js) quand le réseau bloque la première. L'hôte écoute sur
// toutes à la fois ; l'invité les essaie l'une après l'autre et insiste.
//
// Pour passer à un autre service, il suffit de remplacer cette classe en gardant
// send(), close(), status, onmessage, onstatus, onhello et onopen.

const PREFIX = 'echo-gemmes-1-';
const BEAT = 3000;
const LOST_AFTER = 10000;
const RETRY = 3000;
const DIRECT_TIMEOUT = 6000;
const WELCOME_TIMEOUT = 5000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Échec d'une tentative ; `status` est l'état à afficher. */
const failure = (status) => Object.assign(new Error(status), { status });

let loading = null;
function loadPeerJS() {
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('../../vendor/peerjs.min.js', import.meta.url);
    s.onload = () => resolve(window.Peer);
    s.onerror = () => { loading = null; reject(new Error('PeerJS introuvable')); };
    document.head.append(s);
  });
  return loading;
}

export class Room {
  /** status : connecting, waiting, open, lost, notfound, blocked, offline, full, left */
  constructor({ role, code, token }) {
    Object.assign(this, { role, code, token });
    this.status = 'connecting';
    this.onmessage = () => {};
    this.onstatus = () => {};
    this.onopen = () => {};
    this.onhello = () => ({});
    this.closed = false;
    this.relays = [];
    this.way = 0; // voie qui a marché en dernier (invité)
    this.beat = setInterval(() => this.pulse(), BEAT);
    this.wake = () => { if (document.visibilityState === 'visible') this.pulse(); };
    document.addEventListener('visibilitychange', this.wake);
    window.addEventListener('online', this.wake);
    if (role === 'host') {
      this.listenDirect();
      RELAYS.forEach((_, i) => this.listenRelay(i));
    } else this.seek();
  }

  set(status) {
    if (this.status === status || this.closed) return;
    this.status = status;
    this.onstatus(status);
  }

  // --- Hôte : écoute sur toutes les voies ----------------------------------

  /** Une voie d'écoute vient de s'ouvrir ou de se fermer. */
  listening() {
    if (this.status === 'open' || this.status === 'lost' || this.status === 'left') return;
    const up = (this.peer?.open) || this.relays.some((r) => r?.ready);
    if (up) this.set('waiting');
    else if (this.status === 'waiting' || this.failed) this.set('offline');
  }

  async listenDirect() {
    if (this.starting || this.closed) return;
    this.starting = true;
    try {
      const Peer = await loadPeerJS();
      if (this.closed) return;
      this.peer?.destroy();
      const peer = new Peer(PREFIX + this.code);
      this.peer = peer;
      peer.on('open', () => this.listening());
      peer.on('connection', (conn) => this.accept(conn));
      // Service injoignable, ou identifiant pas encore libéré après un rechargement :
      // pulse() relance.
      peer.on('error', () => { if (peer === this.peer) { this.failed = true; this.listening(); } });
    } catch {
      this.failed = true;
      this.listening();
    } finally {
      this.starting = false;
    }
  }

  async listenRelay(i) {
    if (this.closed) return;
    const relay = new Relay(RELAYS[i], this.code, 'host');
    this.relays[i] = relay;
    relay.onconnection = (conn) => this.accept(conn);
    relay.onclose = () => {
      if (this.closed) return;
      this.failed = true;
      this.listening();
      setTimeout(() => this.listenRelay(i), RETRY);
    };
    try {
      await relay.open();
      this.listening();
    } catch { relay.close(); }
  }

  /** Une seule place, réservée au premier invité. */
  accept(conn) {
    conn.on('data', (m) => {
      if (this.closed || !m || typeof m !== 'object') return;
      if (m.t !== 'hello') { this.incoming(conn, m); return; }
      if (typeof m.token !== 'string' || m.v !== VERSION || (this.guest && this.guest !== m.token)) {
        conn.send({ t: 'full' });
        setTimeout(() => conn.close(), 1000);
        return;
      }
      this.guest = m.token;
      this.adopt(conn);
      this.onopen(m);
    });
    this.watch(conn);
  }

  // --- Invité : essaie chaque voie jusqu'à trouver l'hôte -------------------

  async seek() {
    if (this.seeking) return;
    this.seeking = true;
    const done = () => this.closed || ['open', 'full', 'left'].includes(this.status);
    const ways = [() => this.dialDirect(), ...RELAYS.map((_, i) => () => this.dialRelay(i))];
    while (!done()) {
      const seen = [];
      const order = [this.way, ...ways.keys()].filter((w, i, all) => all.indexOf(w) === i);
      for (const w of order) {
        try {
          await this.greet(await ways[w]());
          this.way = w;
          break;
        } catch (e) { seen.push(e.status ?? 'offline'); }
        if (done()) break;
      }
      if (done()) break;
      if (this.status !== 'lost') this.set(['notfound', 'blocked', 'offline'].find((s) => seen.includes(s)));
      await sleep(RETRY);
    }
    this.seeking = false;
    // Coupure survenue juste après l'accueil : on repart.
    if (this.status === 'lost' && !this.closed) this.seek();
  }

  async guestPeer() {
    if (this.peer?.open) return this.peer;
    const Peer = await loadPeerJS();
    if (this.closed) throw failure('offline');
    this.peer?.destroy();
    const peer = new Peer();
    this.peer = peer;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(failure('offline')), DIRECT_TIMEOUT);
      peer.on('open', () => { clearTimeout(timer); resolve(); });
      peer.on('error', () => { clearTimeout(timer); reject(failure('offline')); });
    });
    return peer;
  }

  async dialDirect() {
    const peer = await this.guestPeer();
    const conn = peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json' });
    if (!conn) throw failure('offline');
    let onerror;
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(failure('blocked')), DIRECT_TIMEOUT);
        const fail = (status) => { clearTimeout(timer); reject(failure(status)); };
        onerror = (e) => fail(e.type === 'peer-unavailable' ? 'notfound' : 'blocked');
        peer.on('error', onerror);
        conn.on('open', () => { clearTimeout(timer); resolve(); });
        conn.on('error', () => fail('blocked'));
        conn.on('close', () => fail('blocked'));
      });
    } catch (e) {
      conn.close();
      throw e;
    } finally {
      peer.off('error', onerror);
    }
    return conn;
  }

  async dialRelay(i) {
    let relay = this.relays[i];
    if (!relay?.ready) {
      relay = new Relay(RELAYS[i], this.code, 'guest');
      this.relays[i] = relay;
      try { await relay.open(); } catch { relay.close(); throw failure('offline'); }
    }
    return relay.connect();
  }

  /** Se présente à l'hôte et attend son accueil. */
  greet(conn) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { reject(failure('notfound')); conn.close(); }, WELCOME_TIMEOUT);
      const end = (fn, value) => { clearTimeout(timer); fn(value); };
      conn.on('data', (m) => {
        if (this.closed || !m || typeof m !== 'object') return;
        if (m.t === 'full') { this.set('full'); end(resolve); } else if (m.t === 'welcome') {
          end(resolve);
          this.adopt(conn);
          this.onopen(m);
        } else this.incoming(conn, m);
      });
      conn.on('close', () => end(reject, failure('blocked')));
      this.watch(conn);
      if (this.closed) { conn.close(); return; }
      conn.send({ t: 'hello', v: VERSION, token: this.token, ...this.onhello() });
    });
  }

  // --- Commun ----------------------------------------------------------------

  adopt(conn) {
    const old = this.conn;
    this.conn = conn;
    if (old && old !== conn) old.close();
    this.heard = Date.now();
    this.set('open');
  }

  watch(conn) {
    const drop = () => { if (conn === this.conn) this.lose(); };
    conn.on('close', drop);
    conn.on('error', drop);
  }

  incoming(conn, m) {
    if (conn !== this.conn) return;
    this.heard = Date.now();
    if (m.t === 'ping') return;
    if (m.t === 'bye') { this.set('left'); return; }
    this.onmessage(m);
  }

  lose() {
    this.conn = null;
    if (this.status === 'left' || this.closed) return;
    this.set('lost');
    if (this.role === 'guest') this.seek();
  }

  silent(heard) { return Date.now() - heard > LOST_AFTER; }

  pulse() {
    if (this.closed || this.status === 'left' || this.status === 'full') return;
    if (this.conn) {
      if (this.silent(this.heard)) {
        const old = this.conn;
        this.lose();
        old.close();
      } else this.send({ t: 'ping' });
    }
    // L'hôte doit rester joignable auprès du service de mise en relation.
    if (this.role === 'host' && !this.starting) {
      if (!this.peer || this.peer.destroyed) this.listenDirect();
      else if (this.peer.disconnected) this.peer.reconnect();
    }
  }

  send(m) {
    if (this.conn?.open) this.conn.send(m);
  }

  close() {
    this.closed = true;
    clearInterval(this.beat);
    document.removeEventListener('visibilitychange', this.wake);
    window.removeEventListener('online', this.wake);
    setTimeout(() => { // laisse partir le dernier message
      this.peer?.destroy();
      for (const relay of this.relays) relay?.close();
    }, 400);
  }
}
