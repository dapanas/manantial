// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// Network layer: one connection to the game server over WebSocket (through the WebSocket-TCP bridge), with
// packets built and read by field name. The table comes from packets.js (generated from the server).
import { PACKETS } from './packets.js';
import { t } from './texts.js';

const BY_ID = new Map();
for (const [name, p] of Object.entries(PACKETS)) BY_ID.set(p.id, { name, ...p });

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8');
const OPEN_TIMEOUT = 12000;   // ms in all for a connection to open before it is given up as lost
const HELD_OPEN = 3500;       // ms a connection may stay opening before it is taken as held and opened again, once
// Those two, as they are now. Tests shorten them (setConnectionWaits).
const WAITS = { open: OPEN_TIMEOUT, heldOpen: HELD_OPEN };
let waits = { ...WAITS };

/** For tests: other waits than the connections' own ({open, heldOpen}, ms); with nothing, their own again. */
export function setConnectionWaits(other) { waits = { ...WAITS, ...(other || {}) }; }

/** The connections' waits as they are now ({open, heldOpen}, ms). */
export function connectionWaits() { return { ...waits }; }

// The held connections of this page, newest last (at most HELD_KEPT): {connection, after, at}, for the test API.
const HELD_KEPT = 20;
export const heldConnections = [];
let onHeld = null;

/** Who is told, in a line of words, of each held connection opened again (the diagnostics log); null: nobody. */
export function tellHeldConnections(tell) { onHeld = tell; }

/** 3-byte position: 10 bits of x, 10 of y, 4 of direction. */
export function buildPos1(x, y, dir = 0) {
  return [(x >> 2) & 0xff, ((x << 6) | ((y >> 4) & 0x3f)) & 0xff, ((y << 4) | (dir & 0xf)) & 0xff];
}

/** Received packet: read by field name. */
export class Packet {
  constructor(def, bytes) {
    this.def = def;
    this.name = def.name;
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  _field(name, fields = this.def.fields, base = 0) {
    const f = fields[name];
    if (!f) throw new Error(`${this.name}: has no field "${name}"`);
    return [base + f[0], f[1]];
  }

  _int(offset, size) {
    if (size === 1) return this.view.getUint8(offset);
    if (size === 2) return this.view.getUint16(offset, true);
    if (size === 4) return this.view.getUint32(offset, true);
    throw new Error(`${this.name}: a ${size}-byte field is not an integer`);
  }

  /** Unsigned little-endian integer of the field's size. */
  n(name) { return this._int(...this._field(name)); }

  /** UTF-8 text up to the first null byte. */
  text(name) { const [o, s] = this._field(name); return this._text(o, s); }

  _text(offset, size) {
    let end = offset;
    while (end < offset + size && this.bytes[end] !== 0) end++;
    return decoder.decode(this.bytes.subarray(offset, end));
  }

  /** 3-byte position -> {x, y, dir}. */
  pos1(name) { const [o] = this._field(name); return this._pos1(o); }

  _pos1(d) {
    const b = this.bytes;
    return { x: (b[d] << 2) | (b[d + 1] >> 6), y: ((b[d + 1] & 0x3f) << 4) | (b[d + 2] >> 4), dir: b[d + 2] & 0xf };
  }

  /** Pair of positions in 5 bytes -> {x0, y0, x1, y1}. */
  pos2(name) {
    const [d] = this._field(name);
    const b = this.bytes;
    return {
      x0: (b[d] << 2) | (b[d + 1] >> 6), y0: ((b[d + 1] & 0x3f) << 4) | (b[d + 2] >> 4),
      x1: ((b[d + 2] & 0x0f) << 6) | (b[d + 3] >> 2), y1: ((b[d + 3] & 0x03) << 8) | b[d + 4],
    };
  }

  ip(name, base = 0) {
    const [d] = this._field(name, base ? this.def.repeatFields : this.def.fields, base);
    return Array.from(this.bytes.subarray(d, d + 4)).join('.');
  }

  /** Text that fills the whole repeated part of a variable-length packet (messages, choices). */
  tail() { return this._text(this.def.headLength, this.bytes.length - this.def.headLength); }

  /** Records of the repeated part: each one with n(), text(), ip() and sub() relative to its start. */
  records() {
    const list = [];
    const { headLength, repeatLength, repeatFields: fields } = this.def;
    for (let base = headLength; base + repeatLength <= this.bytes.length; base += repeatLength) {
      list.push({
        n: (name) => this._int(...this._field(name, fields, base)),
        text: (name) => this._text(...this._field(name, fields, base)),
        ip: (name) => this.ip(name, base),
        base,
      });
    }
    return list;
  }
}

/** Builds an outgoing packet. values: {field: number | text | bytes}; tail: text or bytes of the variable part. */
export function build(name, values = {}, tail = null) {
  const def = PACKETS[name];
  if (!def) throw new Error(`unknown packet: ${name}`);
  const extra = tail == null ? new Uint8Array(0) : (typeof tail === 'string' ? encoder.encode(tail) : tail);
  const length = def.length === -1 ? def.headLength + extra.length : def.length;
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, def.id, true);
  if (def.length === -1) {
    view.setUint16(2, length, true);
    bytes.set(extra, def.headLength);
  }
  for (const [field, value] of Object.entries(values)) {
    const f = def.fields[field];
    if (!f) throw new Error(`${name}: has no field "${field}"`);
    const [offset, size] = f;
    if (typeof value === 'string') {
      const text = encoder.encode(value);
      if (text.length > size) throw new Error(`${name}: "${field}" does not fit in ${size} bytes`);
      bytes.set(text, offset);
    } else if (typeof value === 'number') {
      if (size === 1) view.setUint8(offset, value);
      else if (size === 2) view.setUint16(offset, value, true);
      else if (size === 4) view.setUint32(offset, value >>> 0, true);
      else throw new Error(`${name}: "${field}" is ${size} bytes long; pass bytes`);
    } else {
      if (value.length > size) throw new Error(`${name}: "${field}" does not fit in ${size} bytes`);
      bytes.set(value, offset);
    }
  }
  return bytes;
}

/** Connection to one of the three servers (login, char or map) through the bridge. */
export class Connection {
  /** bridge: "ws://host:port/"; the destination goes in the path, as ws-tcp-proxy expects it. */
  constructor(bridge, host, port, label) {
    this.label = label;
    this.url = `${bridge.replace(/\/$/, '')}/${host}/${port}`;
    this.pending = new Uint8Array(0);
    this.queue = [];           // packets received and not yet delivered
    this.waiters = [];         // {names, resolve, reject, timer}
    this.onPacket = null;      // (packet) => void; if set, gets everything nobody is waiting for
    this.onClose = null;
    this.closed = false;
    this.sent = {};            // how many packets of each name were sent
    this.sentTimes = {};       // when the last few packets of each name were sent (the spells' pace, and tests)
    this.lastReceived = 0;     // performance.now() of the last bytes that arrived
    this.silent = false;       // see goSilent()
    this.lost = { sent: [], received: [] };   // for tests: names of packets lost on the way, each way
    this.delayed = { names: [], ms: 0 };       // for tests: packets received that come this much later
  }

  /**
   * Opens the connection. A destination that does not answer can leave the browser waiting for over a minute
   * without a word, so it is given up after OPEN_TIMEOUT. Within that time, a connection still opening after
   * heldAfter ms (HELD_OPEN unless told otherwise) is a held connection: its handshake held somewhere on the way
   * (seen from a phone now and then: it reached the bridge only when the client gave the connection up, while the
   * servers answered at once whatever reached them). It is closed and one fresh connection opened in its place,
   * once, with all the time that is left; so a handshake that is only slow still has most of the time. With
   * heldAfter null nothing is opened again (a server check: one connection, and a time of its own). Nothing
   * travels before a connection opens, so whatever the caller sends next (the login ids) is the same for the
   * fresh one.
   */
  open({ heldAfter = waits.heldOpen } = {}) {
    return new Promise((resolve, reject) => {
      const started = performance.now();
      const where = () => t(`connection.${this.label}`);
      const attempt = (last) => {
        const ws = new WebSocket(this.url);
        ws.binaryType = 'arraybuffer';
        this.ws = ws;
        const left = waits.open - (performance.now() - started);
        const timer = setTimeout(() => {
          if (this.closed || this.ws !== ws) return;
          if (last) {
            reject(new Error(t('error.noResponse', { where: where() })));
            try { ws.close(); } catch { /* already closed */ }
            return;
          }
          // Given up quietly: whatever it does from now on is nobody's business.
          ws.onopen = ws.onerror = ws.onclose = ws.onmessage = null;
          try { ws.close(); } catch { /* already closed */ }
          const after = Math.round(performance.now() - started);
          heldConnections.push({ connection: this.label, after, at: Math.round(performance.now()) });
          if (heldConnections.length > HELD_KEPT) heldConnections.shift();
          const line = `${this.label}: open held ${after} ms, opening again`;
          console.warn(line);
          if (onHeld) { try { onHeld(line); } catch { /* telling must never break the connection */ } }
          // A socket that cannot even be made (a page going away) must still settle the promise.
          try { attempt(true); } catch (error) { reject(error); }
        }, last ? left : heldAfter);
        ws.onopen = () => { clearTimeout(timer); this.lastReceived = performance.now(); resolve(this); };
        ws.onerror = () => {
          clearTimeout(timer);
          reject(new Error(t('error.cannotConnect', { where: where() })));
        };
        this._listen(ws);
      };
      attempt(heldAfter === null || heldAfter >= waits.open);
    });
  }

  /** What an open socket does with what arrives and with its close. */
  _listen(ws) {
    ws.onmessage = (e) => this._received(new Uint8Array(e.data));
    ws.onclose = (event) => {
      if (this.silent) return;     // its close is lost on the way like everything else
      this.closeInfo = { code: event.code, clean: event.wasClean, byClient: this.closed };
      this.closed = true;
      for (const w of this.waiters.splice(0)) {
        clearTimeout(w.timer);
        w.reject(new Error(t('error.closed', { where: t(`connection.${this.label}`) })));
      }
      if (this.onClose) this.onClose();
    };
  }

  send(name, values, tail) {
    if (this.closed || this.silent) return;
    const bytes = build(name, values, tail);
    if (!this.lost.sent.includes(name)) this.ws.send(bytes);
    this.sent[name] = (this.sent[name] || 0) + 1;
    (this.sentTimes[name] = this.sentTimes[name] || []).push(performance.now());
    if (this.sentTimes[name].length > 16) this.sentTimes[name].shift();
  }

  close() {
    this.closed = true;
    // A silent connection is lost somewhere on the way: closing it would reach nobody.
    if (this.silent) return;
    try { this.ws.close(); } catch { /* already closed */ }
  }

  /**
   * For tests: the connection goes silent as when a phone loses the network without the browser noticing.
   * Nothing more arrives or leaves, and the socket stays open underneath, so the server keeps the session
   * until it gives up on it or the account enters again.
   */
  goSilent() { this.silent = true; }

  /** For tests: bytes taken as if they had come from the server. */
  receive(bytes) { this._received(bytes); }

  /** For tests: closes the socket underneath, as the network would, without the client's own way out. */
  dropUnderneath() { try { this.ws.close(); } catch { /* already closed */ } }

  /** Drops the packets with those names that arrived and nobody took yet: an answer that is no longer awaited. */
  discard(names) { this.queue = this.queue.filter((packet) => !names.includes(packet.name)); }

  /**
   * Promise of the first packet with one of those names; the others go to onPacket or are queued. Rejected,
   * with words for the person, when none comes within ms or the connection closes first.
   */
  waitFor(names, ms = 10000) {
    for (let i = 0; i < this.queue.length; i++) {
      if (names.includes(this.queue[i].name)) return Promise.resolve(this.queue.splice(i, 1)[0]);
    }
    return new Promise((resolve, reject) => {
      const waiter = { names, resolve, reject };
      waiter.timer = setTimeout(() => {
        this.waiters.splice(this.waiters.indexOf(waiter), 1);
        console.warn(`${this.label}: no ${names.join(' or ')} within ${ms} ms`);
        reject(new Error(t('error.noResponse', { where: t(`connection.${this.label}`) })));
      }, ms);
      this.waiters.push(waiter);
    });
  }

  _received(data) {
    if (this.closed || this.silent) return;
    this.lastReceived = performance.now();
    const joined = new Uint8Array(this.pending.length + data.length);
    joined.set(this.pending);
    joined.set(data, this.pending.length);
    let from = 0;
    while (joined.length - from >= 2) {
      const id = joined[from] | (joined[from + 1] << 8);
      const def = BY_ID.get(id);
      if (!def) {
        console.error(`${this.label}: unknown packet 0x${id.toString(16)}; closing the connection`);
        this.close();
        return;
      }
      let length = def.length;
      if (length === -1) {
        if (joined.length - from < 4) break;
        length = joined[from + 2] | (joined[from + 3] << 8);
        if (length < 4) { this.close(); return; }
      }
      if (joined.length - from < length) break;
      // A packet that could not be handled must not lose track of where the next one starts.
      try {
        this._deliver(new Packet(def, joined.slice(from, from + length)));
      } catch (error) {
        console.error(`${this.label}: ${def.name}: ${error.message}`);
      }
      from += length;
    }
    this.pending = joined.slice(from);
  }

  _deliver(packet) {
    if (this.lost.received.includes(packet.name)) return;
    // Held back for a test, in order: a packet of a name that still has one held waits behind it, also once the
    // delay is over, as one stream would deliver them.
    const heldUntil = this._heldUntil || (this._heldUntil = new Map());
    const now = performance.now();
    const behind = heldUntil.get(packet.name) || 0;
    if (!packet.delayed && (this.delayed.names.includes(packet.name) || behind > now)) {
      packet.delayed = true;
      const at = Math.max(now + (this.delayed.names.includes(packet.name) ? this.delayed.ms : 0), behind);
      heldUntil.set(packet.name, at);
      setTimeout(() => { if (!this.closed) this._deliver(packet); }, at - now);
      return;
    }
    for (let i = 0; i < this.waiters.length; i++) {
      const w = this.waiters[i];
      if (w.names.includes(packet.name)) {
        this.waiters.splice(i, 1);
        clearTimeout(w.timer);
        w.resolve(packet);
        return;
      }
    }
    if (this.onPacket) this.onPacket(packet);
    else this.queue.push(packet);
  }
}
