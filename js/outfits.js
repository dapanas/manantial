// SPDX-License-Identifier: AGPL-3.0-or-later AND GPL-2.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// Translated in part from the Mana client (src/gui/outfitwindow.cpp: OUTFITS_COUNT, insertItem, removeItem,
// wearOutfit, itemsToEquip, unequip, equipCapacity): Copyright (C) 2007-2009 The Mana World Development Team,
// Copyright (C) 2009-2026 The Mana Developers; GPL-2.0-or-later. See CREDITS.md.
// Outfits: sets of equipment saved under a number, 1 to 15, each a list of item ids (no repeats) and whether
// putting it on unequips first what is not in it (on unless turned off). As the Mana client keeps them in its
// configuration, they are the device's: here in the browser's storage (localStorage) for one account of one
// server, as the kept whispers are; an outfit with no items is not kept, as there. Without the browser's
// storage they last for the session.

export const OUTFITS = 15;

export class Outfits {
  /** server: what tells one game from another (host and port); account: the account's user name. */
  constructor(server, account) {
    this.key = `outfits:${server}:${account}`;
    this.outfits = Array.from({ length: OUTFITS }, () => ({ items: [], unequipFirst: true }));
    try {
      const stored = JSON.parse(localStorage.getItem(this.key) || '[]');
      for (const kept of Array.isArray(stored) ? stored : []) {
        const n = kept && kept.number;
        if (!Number.isInteger(n) || n < 1 || n > OUTFITS || !Array.isArray(kept.items)) continue;
        const items = [...new Set(kept.items.filter((id) => Number.isInteger(id) && id > 0))];
        this.outfits[n - 1] = { items, unequipFirst: kept.unequipFirst !== false };
      }
    } catch { /* storage blocked or damaged: the outfits start empty and last for the session */ }
  }

  /** The outfit with that number (1 to 15): {items, unequipFirst}. */
  get(number) { return this.outfits[number - 1]; }

  /** The outfits that have items, as kept: [{number, items, unequipFirst}]. */
  list() {
    return this.outfits.map((outfit, i) => ({ number: i + 1, items: [...outfit.items], unequipFirst: outfit.unequipFirst }))
      .filter((outfit) => outfit.items.length);
  }

  /** Adds an item at the end of an outfit, if it is not in it yet. */
  add(number, item) {
    const outfit = this.get(number);
    if (!(item > 0) || outfit.items.includes(item)) return false;
    outfit.items.push(item);
    this._save();
    return true;
  }

  remove(number, item) {
    const outfit = this.get(number);
    const at = outfit.items.indexOf(item);
    if (at < 0) return false;
    outfit.items.splice(at, 1);
    this._save();
    return true;
  }

  /** Makes an outfit these items, in this order. */
  set(number, items) {
    this.get(number).items = [...new Set(items.filter((id) => id > 0))];
    this._save();
  }

  setUnequipFirst(number, on) {
    this.get(number).unequipFirst = !!on;
    this._save();
  }

  /** Takes every outfit of this account off the device. */
  forget() {
    this.outfits = Array.from({ length: OUTFITS }, () => ({ items: [], unequipFirst: true }));
    try { localStorage.removeItem(this.key); } catch { /* storage blocked: nothing was kept */ }
  }

  _save() {
    try {
      const kept = this.list();
      if (kept.length) localStorage.setItem(this.key, JSON.stringify(kept));
      else localStorage.removeItem(this.key);
    } catch { /* storage blocked or full: the outfits last for the session */ }
  }
}

/** How many items of one type of the client data can be worn at once: two rings, one of anything else. */
function capacity(type) { return type === 'equip-ring' ? 2 : 1; }

/**
 * The items of an outfit to wear, as the Mana client's itemsToEquip: for each type of item (the client data's
 * type), those of that type, or, when the outfit has more of a type than can be worn at once, as many as can,
 * starting after the last of them worn now, so that putting the outfit on again wears the next ones in line.
 * typeOf(id): the item's type; carried(id): the inventory entry of that item ({amount, equipped}) or null;
 * canWear(id): whether it is equipment or ammunition. Items that cannot be worn are left out.
 */
export function itemsToWear(items, typeOf, carried, canWear) {
  const result = [];
  const handled = new Set();
  items.forEach((id, i) => {
    const type = typeOf(id);
    if (!canWear(id) || handled.has(type)) return;
    handled.add(type);
    const same = items.slice(i).filter((other) => typeOf(other) === type);
    const most = capacity(type);
    if (same.length <= most) { result.push(...same); return; }
    let first = 0;
    same.forEach((other, k) => { if (carried(other)?.equipped) first = (k + 1) % same.length; });
    for (let k = 0, found = 0; k < same.length && found < most; k++) {
      const other = same[(first + k) % same.length];
      if (carried(other)?.amount > 0) { result.push(other); found++; }
    }
  });
  return result;
}
