// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The shortcut bar's memory: which item each of its numbered places holds, kept on the device for one
// character of one server. Nothing of it goes to the server. As in the Mana client (itemshortcut.cpp), a
// shortcut is set to an item id, not to an inventory slot, so it stays set while the character has none of
// that item; and it belongs to its place, so removing one leaves that place empty and moves no other. A place
// may also hold a spell shortcut: {spell: the line it sends, skill: the id of the skill of skills.xml that gave
// it, or null for one the player wrote}.

export const SHORTCUTS = 12;     // places of the bar, as the Mana client's (itemshortcut.cpp, SHORTCUT_ITEMS)
export const PHONE_SHORTCUTS = 5;   // the first places, the only ones a narrow phone shows: what fits in a row there
// The key of each place, as the Mana client's (keyboardconfig.cpp, Shortcut1 to Shortcut12).
export const SHORTCUT_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '='];
export const SPELL_LINE_MAX = 200;   // letters of a spell's line, as of any chat line (the chat field's)

/** Whether a line is a chat command (it starts with /): the chat field runs it, a spell shortcut never sends it,
 *  since it would go out as a line for everyone around. */
export function isChatCommand(line) { return line.trimStart().startsWith('/'); }

/** A spell shortcut as stored, or null when it is not one. */
function spellOf(value) {
  if (!value || typeof value !== 'object' || typeof value.spell !== 'string') return null;
  const spell = value.spell.replace(/\s+/g, ' ').trim().slice(0, SPELL_LINE_MAX);
  return spell && !isChatCommand(spell) ? { spell, skill: Number.isInteger(value.skill) ? value.skill : null } : null;
}

/** Whether two shortcuts are the same: one item, or one spell's line. */
function same(a, b) {
  return a === b || (!!a && !!b && typeof a === 'object' && typeof b === 'object' && a.spell === b.spell);
}

export class ShortcutBar {
  /** server: what tells one game from another (host and port); character: the character's id on that server. */
  constructor(server, character) {
    this.key = `shortcuts:${server}:${character}`;
    this.places = new Array(SHORTCUTS).fill(null);     // per place an item id, a spell, or null while it is empty; no repeats
    try {
      // Stored as the list of places, null for an empty one. A bar stored before the places were fixed is a
      // plain list of item ids, which reads the same way: the first item in the first place, and so on.
      const stored = JSON.parse(localStorage.getItem(this.key) || '[]');
      if (Array.isArray(stored)) {
        stored.slice(0, SHORTCUTS).forEach((id, place) => {
          const shortcut = Number.isInteger(id) && id > 0 ? id : spellOf(id);
          if (shortcut && !this.has(shortcut)) this.places[place] = shortcut;
        });
      }
    } catch { /* storage blocked or damaged: the bar starts empty and lasts for the session */ }
  }

  /** Whether an item (its id) or a spell ({spell}) is on the bar. */
  has(shortcut) { return this.places.some((place) => same(place, shortcut)); }

  /** The spell shortcuts, in the order of their places. */
  get spells() { return this.places.filter((place) => place && typeof place === 'object'); }

  /** How many places are drawn: up to the last shortcut, so an empty place shows only before a shortcut. */
  get length() {
    let length = SHORTCUTS;
    while (length && this.places[length - 1] === null) length--;
    return length;
  }

  /** Puts an item (its id), or a spell ({spell, skill}), on the place the player chose, in place of whatever it
   *  held; one that was on another place leaves it, empty. Returns false for a place out of the bar, or a spell
   *  without a line. */
  put(item, place) {
    const shortcut = item && typeof item === 'object' ? spellOf(item) : item;
    if (!shortcut || !Number.isInteger(place) || place < 0 || place >= SHORTCUTS) return false;
    const was = this.places.findIndex((held) => same(held, shortcut));
    if (was >= 0) this.places[was] = null;
    this.places[place] = shortcut;
    this._save();
    return true;
  }

  /** Removes an item or a spell; its place stays empty and the other shortcuts keep theirs. */
  remove(item) {
    const place = this.places.findIndex((held) => same(held, item));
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
