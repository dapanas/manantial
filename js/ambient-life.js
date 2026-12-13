// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// Ambient life: small things a game's game file lets loose over a map for the look only (game.json: ambientLife).
// Today butterflies. They live in the map's coordinates, so they stay where they are while the camera moves, and
// only near the view: one that strays from it comes back at an edge, and nothing is kept for the rest of the map
// nor for another map. Drawn into the map's canvas, a few pixels each, so nothing of it takes a tap, nothing can
// be targeted and nothing reaches the server. A few at most (LIFE_MOST): what they cost a frame does not grow
// with the map.

export const LIFE_KINDS = ['butterflies'];
export const LIFE_MOST = 12;       // the most a map shows at once, whatever its entries ask for
const LIFE_MARGIN = 48;            // map pixels around the view where life is kept
const ANY_MAP = '*';

/** game.json's ambientLife read: null (none), or a Map from a map's name (or "*": every outdoor map without an
 *  entry of its own) to its entries, [{kind, count}]. What is wrong is warned about and left out. */
export function readAmbientLife(value) {
  if (value === undefined || value === null || value === false) return null;
  if (typeof value !== 'object' || Array.isArray(value)) {
    console.warn('game.json: ambientLife must be an object of map names');
    return null;
  }
  const maps = new Map();
  for (const [name, list] of Object.entries(value)) {
    if (!Array.isArray(list)) { console.warn(`game.json: ambientLife.${name} must be a list`); continue; }
    const entries = [];
    for (const entry of list) {
      if (!entry || typeof entry !== 'object' || !LIFE_KINDS.includes(entry.kind)) {
        console.warn(`game.json: ambientLife.${name}: an entry's kind must be one of ${LIFE_KINDS.join(', ')}`);
        continue;
      }
      const count = entry.count === undefined ? 3 : Number(entry.count);
      if (!Number.isInteger(count) || count < 1) {
        console.warn(`game.json: ambientLife.${name}: a count must be a whole number from 1`);
        continue;
      }
      entries.push({ kind: entry.kind, count: Math.min(LIFE_MOST, count) });
    }
    maps.set(name, entries);
  }
  return maps.size ? maps : null;
}

/** The entries of a map: its own, else those of "*" unless it is indoors. [] for none. */
export function ambientLifeOf(config, mapName, indoor) {
  if (!config) return [];
  return config.get(mapName) || (indoor ? [] : config.get(ANY_MAP) || []);
}

export class AmbientLife {
  constructor() {
    this.map = null;
    this.entries = [];
    this.butterflies = [];            // {kind: 'butterfly', x, y, homeX, homeY, vx, vy, age, phase, tone}
    this.shown = 0;                // how many the last frame drew
    this.fresh = true;             // none made yet for this map: the first ones start anywhere in the view
  }

  /** Starts the life of a map (its entries), dropping the old map's. */
  setMap(map, entries) {
    this.map = map;
    this.entries = entries || [];
    this.butterflies = [];
    this.fresh = true;
  }

  clear() {
    this.butterflies.length = 0;
    this.shown = 0;
    this.fresh = true;
  }

  /** Moves the life on by ms. view: {x, y, width, height} in map pixels. */
  update(ms, view) {
    const all = this.butterflies;
    let wanted = 0;
    for (const entry of this.entries) wanted += entry.count;
    wanted = Math.min(LIFE_MOST, wanted);
    // The first ones of a map start anywhere in the view; later ones come in from an edge.
    while (all.length < wanted) all.push(this._make(view, this.fresh));
    if (all.length > wanted) all.length = wanted;
    this.fresh = false;
    const left = view.x - LIFE_MARGIN * 2, right = view.x + view.width + LIFE_MARGIN * 2;
    const top = view.y - LIFE_MARGIN * 2, bottom = view.y + view.height + LIFE_MARGIN * 2;
    for (let i = 0; i < all.length; i++) {
      const c = all[i];
      c.age += ms;
      // A butterfly flutters round a spot that wanders slowly, and changes its mind now and then.
      c.homeX += c.vx * ms;
      c.homeY += c.vy * ms;
      if (Math.random() < ms / 2500) { c.vx = (Math.random() - 0.5) * 0.02; c.vy = (Math.random() - 0.5) * 0.012; }
      c.x = c.homeX + Math.sin(c.age / 410 + c.phase) * 10;
      c.y = c.homeY + Math.sin(c.age / 290 + c.phase * 2) * 5;
      if (c.x < left || c.x > right || c.y < top || c.y > bottom) all[i] = this._make(view, false);
    }
  }

  /** A butterfly: anywhere in the view (the first ones of a map), else beside an edge of the view, so that it
   *  seems to come in from outside and none appears in the middle of the screen. */
  _make(view, anywhere) {
    let x, y;
    if (anywhere) {
      x = view.x + Math.random() * view.width;
      y = view.y + Math.random() * view.height;
    } else {
      const side = Math.floor(Math.random() * 4);
      x = side === 0 ? view.x - 16 : side === 1 ? view.x + view.width + 16 : view.x + Math.random() * view.width;
      y = side === 2 ? view.y - 16 : side === 3 ? view.y + view.height + 16 : view.y + Math.random() * view.height;
    }
    return { kind: 'butterfly', x, y, homeX: x, homeY: y, vx: 0, vy: 0, age: 0, phase: Math.random() * Math.PI * 2,
      tone: Math.random() < 0.5 ? 0 : 1 };
  }

  /** Draws the life in the context's map transform, `calm` of it (0 to 1: none in the rain nor at night).
   *  colors: {butterfly, butterflyOther, butterflyBody}. */
  draw(ctx, colors, calm) {
    this.shown = 0;
    if (calm <= 0.02 || !this.butterflies.length) return;
    for (const c of this.butterflies) {
      // Wings that open and close quickly on both sides of a body a pixel wide, the upper pair larger than the
      // lower: five small rectangles.
      const open = 0.3 + 0.7 * Math.abs(Math.sin(c.age / 70 + c.phase));
      const upper = 3 * open, lower = 2 * open;
      ctx.globalAlpha = 0.95 * calm;
      ctx.fillStyle = c.tone ? colors.butterflyOther : colors.butterfly;
      ctx.fillRect(c.x - 0.5 - upper, c.y - 2, upper, 2);
      ctx.fillRect(c.x + 0.5, c.y - 2, upper, 2);
      ctx.fillRect(c.x - 0.5 - lower, c.y, lower, 1.5);
      ctx.fillRect(c.x + 0.5, c.y, lower, 1.5);
      ctx.fillStyle = colors.butterflyBody;
      ctx.fillRect(c.x - 0.5, c.y - 1.5, 1, 3);
      this.shown++;
    }
    ctx.globalAlpha = 1;
  }
}
