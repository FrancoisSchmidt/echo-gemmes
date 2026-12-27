import { VERSION } from './protocol.js';

// Liaison directe entre deux téléphones (WebRTC, via PeerJS). L'hôte porte un
// identifiant dérivé du code ; l'invité s'y connecte et insiste en cas de coupure.
//
// Pour passer à un autre service, il suffit de remplacer cette classe en gardant
// send(), close(), status, onmessage, onstatus, onhello et onopen.

const PREFIX = 'echo-gemmes-1-';
const BEAT = 3000;
const LOST_AFTER = 10000;
const RETRY = 3000;
const OPEN_TIMEOUT = 15000;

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
    this.beat = setInterval(() => this.pulse(), BEAT);
    this.wake = () => { if (document.visibilityState === 'visible') this.pulse(true); };
    document.addEventListener('visibilitychange', this.wake);
    window.addEventListener('online', this.wake);
    this.start();
  }

  set(status) {
    if (this.status === status || this.closed) return;
    this.status = status;
    this.onstatus(status);
  }

  async start() {
    if (this.starting || this.closed) return;
    this.starting = true;
    try {
      const Peer = await loadPeerJS();
      if (this.closed) return;
      this.peer?.destroy();
      const peer = this.role === 'host' ? new Peer(PREFIX + this.code) : new Peer();
      this.peer = peer;
      peer.on('open', () => {
        if (peer !== this.peer) return;
        if (this.role === 'guest') this.dial();
        else if (this.status !== 'open') this.set(this.status === 'lost' ? 'lost' : 'waiting');
      });
      peer.on('connection', (conn) => this.accept(conn));
      peer.on('error', (err) => { if (peer === this.peer) this.fail(err); });
    } catch {
      this.set('offline');
      this.later(() => this.start());
    } finally {
      this.starting = false;
    }
  }

  later(fn) {
    clearTimeout(this.retry);
    this.retry = setTimeout(() => { if (!this.closed) fn(); }, RETRY);
  }

  fail(err) {
    if (this.closed) return;
    if (err.type === 'peer-unavailable') {
      if (this.status !== 'lost') this.set('notfound');
      this.later(() => this.dial());
    } else if (err.type === 'webrtc') {
      this.later(() => (this.role === 'guest' ? this.dial() : null));
    } else {
      // Service injoignable, ou identifiant pas encore libéré après un rechargement.
      if (this.status !== 'open' && this.status !== 'lost' && err.type !== 'unavailable-id') this.set('offline');
      this.later(() => { if (this.peer.destroyed || this.peer.disconnected) this.start(); });
    }
  }

  /** Invité : appelle l'hôte. */
  dial() {
    if (this.closed || this.status === 'open' || this.status === 'full') return;
    if (!this.peer || this.peer.destroyed || this.peer.disconnected) { this.start(); return; }
    this.trying?.close();
    const conn = this.peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json' });
    if (!conn) return;
    this.trying = conn;
    clearTimeout(this.openTimer);
    this.openTimer = setTimeout(() => {
      if (this.closed || this.status === 'open' || conn !== this.trying) return;
      if (this.status !== 'lost') this.set('blocked');
      this.dial();
    }, OPEN_TIMEOUT);
    conn.on('open', () => conn.send({ t: 'hello', v: VERSION, token: this.token, ...this.onhello() }));
    conn.on('data', (m) => {
      if (conn !== this.trying || !m || typeof m !== 'object') return;
      if (m.t === 'full') { this.set('full'); return; }
      if (m.t === 'welcome') {
        clearTimeout(this.openTimer);
        this.adopt(conn);
        this.onopen(m);
        return;
      }
      this.incoming(conn, m);
    });
    this.watch(conn);
  }

  /** Hôte : une seule place, réservée au premier invité. */
  accept(conn) {
    conn.on('data', (m) => {
      if (!m || typeof m !== 'object') return;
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

  adopt(conn) {
    if (this.conn && this.conn !== conn) this.conn.close();
    this.conn = conn;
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
    if (this.role === 'guest') this.later(() => this.dial());
  }

  pulse(now = false) {
    if (this.closed || this.status === 'left' || this.status === 'full') return;
    if (this.conn) {
      if (Date.now() - this.heard > LOST_AFTER) {
        const old = this.conn;
        this.lose();
        old.close();
      } else this.send({ t: 'ping' });
    }
    // L'hôte doit rester joignable auprès du service de mise en relation.
    if (this.peer && !this.starting && (this.peer.destroyed || this.peer.disconnected) && (now || this.status !== 'open' || this.role === 'host')) {
      if (this.peer.destroyed) this.start(); else this.peer.reconnect();
    }
  }

  send(m) {
    if (this.conn?.open) this.conn.send(m);
  }

  close() {
    this.closed = true;
    clearInterval(this.beat);
    clearTimeout(this.retry);
    clearTimeout(this.openTimer);
    document.removeEventListener('visibilitychange', this.wake);
    window.removeEventListener('online', this.wake);
    setTimeout(() => this.peer?.destroy(), 400); // laisse partir le dernier message
  }
}
