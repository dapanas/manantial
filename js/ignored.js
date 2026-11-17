// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The players an account ignores, kept on the device for one account of one server. Nothing of it goes to the
// server: tmwAthena has no ignore list (clif_parse_Wis delivers every whisper), and the Mana client keeps its
// own on the client too (playerrelations.cpp). What an ignored player says, whispers or shows over its head
// (speech bubbles, emotes) is dropped by the client. Names are compared without regard to case.

export class IgnoreList {
  /** server: what tells one game from another (host and port); account: the account's user name. */
  constructor(server, account) {
    this.key = `ignored:${server}:${account}`;
    this.names = [];
    try {
      const stored = JSON.parse(localStorage.getItem(this.key) || '[]');
      if (Array.isArray(stored)) this.names = stored.filter((name) => typeof name === 'string' && name.trim());
    } catch { /* storage blocked or damaged: the list starts empty and lasts for the session */ }
  }

  has(name) {
    const lower = String(name || '').toLowerCase();
    return !!lower && this.names.some((n) => n.toLowerCase() === lower);
  }

  /** The names ignored, in the order they were added. */
  list() { return this.names.slice(); }

  /** Ignores a player. Returns false if it was ignored already. */
  add(name) {
    if (!name || this.has(name)) return false;
    this.names.push(name);
    this._save();
    return true;
  }

  /** Stops ignoring a player. Returns false if it was not ignored. */
  remove(name) {
    const lower = String(name || '').toLowerCase();
    const before = this.names.length;
    this.names = this.names.filter((n) => n.toLowerCase() !== lower);
    if (this.names.length === before) return false;
    this._save();
    return true;
  }

  _save() {
    try {
      if (this.names.length) localStorage.setItem(this.key, JSON.stringify(this.names));
      else localStorage.removeItem(this.key);
    } catch { /* storage blocked or full: the list lasts for the session */ }
  }
}
