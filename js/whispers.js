// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The kept whispers: the whisper tabs of one account of one server and their last lines, kept in the browser's
// storage (localStorage) so that they come back when the page is loaded again. Only that account of that server
// reads them: another account on the same browser has a key of its own, and the client forgets them from memory
// when it goes back to the login screen. A tab closed is taken out of the storage with its lines. The Mana client
// keeps no tabs between sessions (it writes chat logs to files, chatlogger.cpp); this is the client's own.
// Without the browser's storage (blocked, private, full) the tabs last for the session and the game goes on.

const KEPT_LINES = 256;          // per tab, as many as a tab shows (the Mana client's chatLogLength)

export class KeptWhispers {
  /** server: what tells one game from another (host and port); account: the account's user name. */
  constructor(server, account) {
    this.key = `whispers:${server}:${account}`;
  }

  /** The tabs kept, in the order they were opened: [{name, lines: [{time, kind, speaker, to, raw, status}]}]. */
  load() {
    try {
      const stored = JSON.parse(localStorage.getItem(this.key) || '[]');
      if (!Array.isArray(stored)) return [];
      return stored.filter((tab) => tab && typeof tab.name === 'string' && tab.name.trim() && Array.isArray(tab.lines))
        .map((tab) => ({ name: tab.name, lines: tab.lines.filter(keptLine).slice(-KEPT_LINES) }));
    } catch {
      return [];                 // storage blocked or damaged: nothing comes back
    }
  }

  /** Keeps these tabs, each with its last lines. When the storage is full, the tabs whose last line is the
   *  oldest are left out until the rest fits. */
  save(tabs) {
    let kept = tabs.map((tab) => ({ name: tab.name, lines: tab.lines.slice(-KEPT_LINES).map((line) => ({
      time: line.time, kind: line.kind, speaker: line.speaker, to: line.to, raw: line.raw, status: line.status })) }));
    for (;;) {
      try {
        if (kept.length) localStorage.setItem(this.key, JSON.stringify(kept));
        else localStorage.removeItem(this.key);
        return;
      } catch {
        if (!kept.length) return;            // storage blocked: the tabs last for the session
        const last = (tab) => (tab.lines.length ? tab.lines[tab.lines.length - 1].time : 0);
        const oldest = kept.reduce((a, b) => (last(b) < last(a) ? b : a));
        kept = kept.filter((tab) => tab !== oldest);
      }
    }
  }
}

function keptLine(line) {
  return line && typeof line.raw === 'string' && ['whisper', 'whisperSent'].includes(line.kind)
    && Number.isFinite(line.time);
}
