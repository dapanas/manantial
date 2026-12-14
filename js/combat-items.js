// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The combat items: which usable items the strip of the combat items button shows and in what order, and where
// its buttons go. Only the choosing lives here; main.js draws the button and the strip and uses the item pressed.
// The order is the player's own: the item used last first, kept on the device for one character of one server,
// as the shortcut bar's places are. Nothing of it goes to the server.

const REMEMBERED = 24;            // how many items used are remembered, the last one first

export class LastUsedItems {
  /** server: what tells one game from another (host and port); character: the character's id on that server. */
  constructor(server, character) {
    this.key = `usedItems:${server}:${character}`;
    this.items = [];              // item ids, the one used last first, no repeats
    try {
      const stored = JSON.parse(localStorage.getItem(this.key) || '[]');
      if (Array.isArray(stored)) {
        for (const id of stored) {
          if (Number.isInteger(id) && id > 0 && !this.items.includes(id) && this.items.length < REMEMBERED) this.items.push(id);
        }
      }
    } catch { /* storage blocked or damaged: the order starts empty and lasts for the session */ }
  }

  /** An item's use was asked for: it is the first from now on. */
  used(item) {
    if (!Number.isInteger(item) || item <= 0 || this.items[0] === item) return;
    this.items = [item, ...this.items.filter((id) => id !== item)].slice(0, REMEMBERED);
    try { localStorage.setItem(this.key, JSON.stringify(this.items)); } catch { /* storage blocked or full */ }
  }
}

/**
 * The combat items, in their order: one entry per usable item carried, {item, slot, amount}, with the amount of
 * every slot that holds it and the first of those slots (the one a press uses). The item used last comes first,
 * then the others used before it, then those never used, in the inventory's order.
 * inventory: the inventory's entries, [slot, {item, amount}]; usable(slot): whether what that slot holds is used.
 */
export function combatItemsOf(inventory, usable, lastUsed = []) {
  const carried = new Map();
  for (const [slot, entry] of [...inventory].sort(([a], [b]) => a - b)) {
    if (!usable(slot)) continue;
    const held = carried.get(entry.item);
    if (held) held.amount += entry.amount;
    else carried.set(entry.item, { item: entry.item, slot, amount: entry.amount });
  }
  const rank = (item) => { const at = lastUsed.indexOf(item); return at < 0 ? Infinity : at; };
  return [...carried.values()].map((entry, index) => ({ entry, index }))
    .sort((a, b) => (rank(a.entry.item) - rank(b.entry.item)) || a.index - b.index).map(({ entry }) => entry);
}

function meet(a, b, gap) {
  return a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap;
}

/**
 * Where the strip's buttons go, nearest the combat items button first: a column over the button, from it up,
 * then a second one beside it (on the side given first, else on the other), each of `rows` at most. A place that
 * would leave the screen or meet an obstacle is left out: under a column it lifts the column, over one of its
 * places it ends it, so that no column has a gap. Boxes in screen px.
 * button: the combat items button's box; cell: a button's side; gap: between two; margin: kept from the screen's
 * edges; screen: {width, height}; obstacles: the boxes of the rest of the HUD; outward: 1 when the second column
 * is tried on the right first, -1 on the left.
 */
export function stripPlaces({ button, cell, gap, margin, rows, columns, screen, obstacles, outward }) {
  const middle = button.x + button.width / 2;
  const places = [];
  let filled = 0;
  for (const side of [0, outward, -outward]) {
    if (filled >= columns) break;
    const x = middle - cell / 2 + side * (cell + gap);
    const column = [];
    for (let row = 0; row < rows; row++) {
      const box = { x, y: button.y - (row + 1) * (cell + gap), width: cell, height: cell };
      const free = box.x >= margin && box.y >= margin && box.x + cell <= screen.width - margin && box.y + cell <= screen.height - margin
        && !obstacles.some((other) => meet(box, other, gap - 2));
      // What stands in the way under a column lifts it; what stands over one of its places ends it there.
      if (!free && column.length) break;
      if (!free) continue;
      column.push(box);
    }
    if (!column.length) continue;
    places.push(...column);
    filled++;
  }
  return places;
}
