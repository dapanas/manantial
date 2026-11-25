// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The kept whispers: the whisper tabs of one account of one server and their last lines, kept in the browser's
// storage (localStorage) so that they come back when the page is loaded again. Only that account of that server
// reads them: another account on the same browser has a key of its own, and the client forgets them from memory
// when it goes back to the login screen. A tab closed is taken out of the storage with its lines. The Mana client
// keeps no tabs between sessions (it writes chat logs to files, chatlogger.cpp); this is the client's own.
// Without the browser's storage (blocked, private, full) the tabs last for the session and the game goes on.
// Only while the settings' "Keep whispers on this device" is on (settings.js, keepWhispers; on unless turned
// off): off, the account's key is deleted.

const KEPT_LINES = 256;          // per tab, as many as a tab shows (the Mana client's chatLogLength)
const SAVE_AFTER_MS = 1000;      // lines that come close together are kept in one write

export class KeptWhispers {
  /** server: what tells one game from another (host and port); account: the account's user name; keep(): whether
   *  the person lets the device keep whispers (the setting "Keep whispers on this device"). */
  constructor(server, account, keep = () => true) {
    this.key = `whispers:${server}:${account}`;
    this.keep = keep;
    this._pending = null;        // the tabs to keep at the next write, and its timer
    this._timer = 0;
  }

  /** The tabs kept, in the order they were opened: [{name, lines: [{time, kind, speaker, to, raw, status}]}].
   *  None while the setting is off. */
  load() {
    if (!this.keep()) return [];
    try {
      const stored = JSON.parse(localStorage.getItem(this.key) || '[]');
      if (!Array.isArray(stored)) return [];
      return stored.filter((tab) => tab && typeof tab.name === 'string' && tab.name.trim() && Array.isArray(tab.lines))
        .map((tab) => ({ name: tab.name, lines: tab.lines.filter(keptLine).slice(-KEPT_LINES) }));
    } catch {
      return [];                 // storage blocked or damaged: nothing comes back
    }
  }

  /** Keeps these tabs, each with its last lines, a moment later: a burst of lines is one write (flush() writes at
   *  once). tabs() is asked at the write, so it gives the tabs as they are then. */
  save(tabs) {
    this._pending = tabs;
    if (!this._timer) this._timer = setTimeout(() => this.flush(), SAVE_AFTER_MS);
  }

  /** Writes what save() was given, if anything waits. When the storage is full, the tabs whose last line is the
   *  oldest are left out until the rest fits; without storage nothing is kept and the game goes on. */
  flush() {
    clearTimeout(this._timer);
    this._timer = 0;
    const pending = this._pending;
    this._pending = null;
    if (!pending) return;
    if (!this.keep()) { this.forget(); return; }
    let kept = pending().map((tab) => ({ name: tab.name, lines: tab.lines.slice(-KEPT_LINES).map((line) => ({
      time: line.time, kind: line.kind, speaker: line.speaker, to: line.to, raw: line.raw, status: line.status })) }));
    const last = (tab) => (tab.lines.length ? tab.lines[tab.lines.length - 1].time : 0);
    kept.sort((a, b) => last(b) - last(a));          // newest first, so the oldest go first when it is full
    const order = new Map(pending().map((tab, i) => [tab.name, i]));
    for (let count = kept.length; count >= 0; count--) {
      const part = kept.slice(0, count).sort((a, b) => order.get(a.name) - order.get(b.name));
      try {
        if (part.length) localStorage.setItem(this.key, JSON.stringify(part));
        else localStorage.removeItem(this.key);
        return;
      } catch { /* full or blocked: one tab fewer */ }
    }
  }

  /** Takes this account's kept whispers off the device (the setting turned off). */
  forget() {
    clearTimeout(this._timer);
    this._timer = 0;
    this._pending = null;
    try { localStorage.removeItem(this.key); } catch { /* storage blocked: nothing was kept */ }
  }
}

function keptLine(line) {
  return line && typeof line.raw === 'string' && ['whisper', 'whisperSent'].includes(line.kind)
    && Number.isFinite(line.time);
}
