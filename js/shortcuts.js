// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The shortcut bar's memory: which item each of its numbered places holds, kept on the device for one
// character of one server. Nothing of it goes to the server. As in the Mana client (itemshortcut.cpp), a
// shortcut is set to an item id, not to an inventory slot, so it stays set while the character has none of
// that item; and it belongs to its place, so removing one leaves that place empty and moves no other.

export const SHORTCUTS = 5;      // how many fit in a row on a phone held upright without covering the buttons

export class ShortcutBar {
  /** server: what tells one game from another (host and port); character: the character's id on that server. */
  constructor(server, character) {
    this.key = `shortcuts:${server}:${character}`;
    this.places = new Array(SHORTCUTS).fill(null);     // per place an item id, or null while it is empty; no repeats
    try {
      // Stored as the list of places, null for an empty one. A bar stored before the places were fixed is a
      // plain list of item ids, which reads the same way: the first item in the first place, and so on.
      const stored = JSON.parse(localStorage.getItem(this.key) || '[]');
      if (Array.isArray(stored)) {
        stored.slice(0, SHORTCUTS).forEach((id, place) => {
          if (Number.isInteger(id) && id > 0 && !this.has(id)) this.places[place] = id;
        });
      }
    } catch { /* storage blocked or damaged: the bar starts empty and lasts for the session */ }
  }

  has(item) { return this.places.includes(item); }

  /** How many places are drawn: up to the last shortcut, so an empty place shows only before a shortcut. */
  get length() {
    let length = SHORTCUTS;
    while (length && this.places[length - 1] === null) length--;
    return length;
  }

  /** Puts an item on the first empty place. Returns false if it was there already or no place is empty. */
  add(item) {
    const place = this.places.indexOf(null);
    if (this.has(item) || place < 0) return false;
    this.places[place] = item;
    this._save();
    return true;
  }

  /** Removes an item; its place stays empty and the other shortcuts keep theirs. */
  remove(item) {
    const place = this.places.indexOf(item);
    if (place < 0) return false;
    this.places[place] = null;
    this._save();
    return true;
  }

  _save() {
    try {
      if (this.length) localStorage.setItem(this.key, JSON.stringify(this.places.slice(0, this.length)));
      else localStorage.removeItem(this.key);
    } catch { /* storage blocked or full: the bar lasts for the session */ }
  }
}
