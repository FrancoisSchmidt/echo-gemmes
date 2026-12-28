// Voie de secours quand la liaison directe est bloquée : les messages passent par
// un serveur public MQTT, en WebSocket sécurisé. Ils sont chiffrés avec une clé
// tirée du code de la partie. MQTT 3.1.1, réduit au strict nécessaire.

export const RELAYS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];

const KEEPALIVE = 60;
const OPEN_TIMEOUT = 8000;
const MAX_MESSAGE = 16384;
const GAP = 100; // les relais gratuits jettent les rafales
const RESEND = 2000;
const utf8 = new TextEncoder();

const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => b.toString(16).padStart(2, '0')).join('');
const text = (s) => { const b = utf8.encode(s); return [b.length >> 8, b.length & 255, ...b]; };

function packet(type, body = []) {
  const size = [];
  let n = body.length;
  do { size.push((n % 128) | (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n);
  return new Uint8Array([type, ...size, ...body]);
}

/**
 * Même interface que les connexions de PeerJS : on(), send(), close(), open.
 * Le relais peut perdre un message : chacun porte un rang `n`, l'autre côté
 * accuse réception avec `k`, et ce qui reste sans réponse est renvoyé.
 */
class RelayConn {
  constructor(relay, id, topic) {
    Object.assign(this, { relay, id, topic, open: true, handlers: {}, sent: 0, got: 0, unacked: [] });
    this.timer = setInterval(() => this.resend(), RESEND);
  }

  on(event, fn) { (this.handlers[event] ??= []).push(fn); }

  emit(event, value) { for (const fn of this.handlers[event] ?? []) fn(value); }

  send(m) {
    if (!this.open) return;
    if (m.t === 'ping') { this.relay.publish(this.topic, { c: this.id, m }); return; }
    const body = { c: this.id, m, n: ++this.sent };
    this.unacked.push({ body, at: Date.now() });
    this.relay.publish(this.topic, body);
  }

  resend() {
    if (!this.unacked.length || Date.now() - this.unacked[0].at < RESEND) return;
    for (const e of this.unacked.slice(0, 5)) {
      e.at = Date.now();
      this.relay.publish(this.topic, e.body);
    }
  }

  receive({ m, n, k }) {
    if (k !== undefined) { this.unacked = this.unacked.filter((e) => e.body.n > k); return; }
    if (n !== undefined) {
      const next = n === this.got + 1;
      if (next) this.got = n;
      this.relay.publish(this.topic, { c: this.id, k: this.got });
      if (!next) return; // doublon, ou message précédent encore manquant
    }
    this.emit('data', m);
  }

  close() {
    if (!this.open) return;
    this.relay.publish(this.topic, { c: this.id, x: 1 });
    this.end();
  }

  end() {
    if (!this.open) return;
    this.open = false;
    clearInterval(this.timer);
    this.relay.conns.delete(this.id);
    this.emit('close');
  }
}

export class Relay {
  /** L'hôte écoute l'adresse commune de la partie, l'invité la sienne. */
  constructor(url, code, role) {
    Object.assign(this, { url, code, role });
    this.conns = new Map();
    this.onconnection = () => {};
    this.onclose = () => {};
    this.ready = false;
    this.count = 0;
    this.outgoing = Promise.resolve();
    this.incoming = Promise.resolve();
  }

  async open() {
    const digest = async (label) => new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(`echo-gemmes:${label}:${this.code}`)));
    this.key = await crypto.subtle.importKey('raw', await digest('cle'), 'AES-GCM', false, ['encrypt', 'decrypt']);
    const room = [...(await digest('salon')).slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
    this.base = `echo-gemmes/${room}`;
    this.id = randomId();
    if (this.closed) throw new Error('fermé');
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url, 'mqtt');
      this.ws = ws;
      ws.binaryType = 'arraybuffer';
      const timer = setTimeout(() => { reject(new Error('relais muet')); this.close(); }, OPEN_TIMEOUT);
      this.onready = () => { clearTimeout(timer); this.ready = true; resolve(); };
      ws.onopen = () => ws.send(packet(0x10, [...text('MQTT'), 4, 2, 0, KEEPALIVE, ...text(`eg${this.id}`)]));
      ws.onmessage = (e) => this.read(new Uint8Array(e.data));
      ws.onclose = () => { clearTimeout(timer); reject(new Error('relais injoignable')); this.ended(); };
    });
    this.beat = setInterval(() => this.write(packet(0xc0)), KEEPALIVE * 400);
  }

  /** Invité : ouvre une connexion vers l'hôte. */
  connect() {
    const conn = new RelayConn(this, `${this.id}-${++this.count}`, `${this.base}/h`);
    this.conns.set(conn.id, conn);
    return conn;
  }

  write(bytes) { if (this.ws?.readyState === 1) this.ws.send(bytes); }

  publish(topic, body) {
    this.outgoing = this.outgoing.then(async () => {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, utf8.encode(JSON.stringify(body)));
      this.write(packet(0x30, [...text(topic), ...iv, ...new Uint8Array(data)]));
      await new Promise((done) => setTimeout(done, GAP));
    }).catch(() => {});
  }

  /** Découpe le flux en paquets : un message WebSocket peut en contenir plusieurs, ou un morceau. */
  read(bytes) {
    let buf = this.rest?.length ? new Uint8Array([...this.rest, ...bytes]) : bytes;
    for (;;) {
      let size = 0;
      let at = 1;
      let done = false;
      while (at < buf.length && at < 5 && !done) {
        size += (buf[at] & 127) * 128 ** (at - 1);
        done = buf[at] < 128;
        at++;
      }
      if (size > MAX_MESSAGE) { this.close(); return; }
      if (!done || buf.length < at + size) break;
      this.handle(buf[0], buf.slice(at, at + size));
      buf = buf.slice(at + size);
    }
    this.rest = buf;
  }

  handle(head, body) {
    const type = head >> 4;
    if (type === 2) {
      if (body[1] !== 0) { this.close(); return; }
      this.write(packet(0x82, [0, 1, ...text(`${this.base}/${this.role === 'host' ? 'h' : this.id}`), 0]));
    } else if (type === 9) {
      if (body[2] === 0x80) this.close(); else this.onready();
    } else if (type === 3) {
      const start = 2 + body[0] * 256 + body[1] + (head & 6 ? 2 : 0);
      this.incoming = this.incoming.then(() => this.decode(body.slice(start))).catch(() => {});
    }
  }

  /** Déchiffre un message ; ce qui ne vient pas d'un joueur de la partie est rejeté. */
  async decode(data) {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, this.key, data.slice(12));
    const body = JSON.parse(new TextDecoder().decode(plain));
    const { c, m, x } = body;
    let conn = this.conns.get(c);
    if (x) { conn?.end(); return; }
    if (!conn) {
      if (this.role !== 'host' || typeof c !== 'string' || !/^[0-9a-f]{20}-\d{1,6}$/.test(c)) return;
      const topic = `${this.base}/${c.slice(0, 20)}`;
      // Connexion d'avant un rechargement de l'hôte : l'invité doit se présenter à nouveau.
      if (m?.t !== 'hello') { this.publish(topic, { c, x: 1 }); return; }
      conn = new RelayConn(this, c, topic);
      this.conns.set(c, conn);
      this.onconnection(conn);
    }
    conn.receive(body);
  }

  ended() {
    if (this.gone) return;
    this.gone = true;
    this.ready = false;
    clearInterval(this.beat);
    for (const conn of [...this.conns.values()]) conn.end();
    this.onclose();
  }

  close() {
    this.closed = true;
    this.ws?.close();
    this.ended();
  }
}
