import { VERSION } from './protocol.js';
import { Room } from './room.js';

// Hôte d'une partie à plusieurs : mêmes voies d'écoute que Room, mais une place
// par invité, reconnue à son jeton. status : connecting, ready, offline.
export class GroupRoom extends Room {
  constructor({ code, token }) {
    super({ role: 'host', code, token });
    this.seats = new Map(); // jeton → { conn, heard }
    this.admit = () => false;
    this.onlink = () => {};
    this.onleave = () => {};
  }

  listening() {
    if (this.peer?.open || this.relays.some((r) => r?.ready)) this.set('ready');
    else if (this.status === 'ready' || this.failed) this.set('offline');
  }

  accept(conn) {
    let token = null;
    const seated = () => token !== null && this.seats.get(token)?.conn === conn;
    const drop = () => {
      if (!seated()) return;
      this.seats.delete(token);
      if (!this.closed) this.onlink(token, false);
    };
    conn.on('close', drop);
    conn.on('error', drop);
    conn.on('data', (m) => {
      if (this.closed || !m || typeof m !== 'object') return;
      if (m.t === 'hello') {
        if (typeof m.token !== 'string' || !m.token || m.token.length > 40 || m.token === this.token || m.v !== VERSION || !this.admit(m.token)) {
          conn.send({ t: 'full' });
          setTimeout(() => conn.close(), 1000);
          return;
        }
        token = m.token;
        const old = this.seats.get(token)?.conn;
        this.seats.set(token, { conn, heard: Date.now() });
        if (old && old !== conn) old.close();
        this.onopen(token, m);
        return;
      }
      if (!seated()) return;
      this.seats.get(token).heard = Date.now();
      if (m.t === 'ping') return;
      if (m.t === 'bye') {
        this.seats.delete(token);
        this.onleave(token);
        setTimeout(() => conn.close(), 500);
      } else this.onmessage(token, m);
    });
  }

  pulse() {
    if (this.closed) return;
    for (const [token, seat] of this.seats) {
      if (this.silent(seat.heard)) {
        this.seats.delete(token);
        seat.conn.close();
        this.onlink(token, false);
      } else seat.conn.send({ t: 'ping' });
    }
    super.pulse();
  }

  sendTo(token, m) {
    const conn = this.seats.get(token)?.conn;
    if (conn?.open) conn.send(m);
  }

  broadcast(m) { for (const token of this.seats.keys()) this.sendTo(token, m); }
}
