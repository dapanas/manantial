// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The enlarged minimap's view: which part of the map it shows and at what minimap zoom (CSS pixels a tile), kept
// inside the map, gliding from one zoom to the next around a point that stays put; and where the landmarks' names
// go so that none covers another. Only numbers here: main.js draws, and takes the touches, the wheel and the keys.

export const MINIMAP_OPENING = 3;      // CSS pixels a tile when it opens: a town's streets can be told apart
export const MINIMAP_CLOSEST = 8;      // the closest view: a few tiles of each building
export const MINIMAP_STEP = 1.5;       // what a button, a key or a notch of the wheel multiplies the zoom by
export const MINIMAP_GLIDE_MS = 220;   // as the zoom of the map played

/** A view of a map of mapWidth x mapHeight tiles in a canvas of width x height CSS pixels. x and y: the point of
 *  the map (in tiles, fractions included) at the canvas's middle; scale: CSS pixels a tile. */
export class MinimapView {
  constructor() {
    this.width = 1;
    this.height = 1;
    this.mapWidth = 1;
    this.mapHeight = 1;
    this.scale = 1;
    this.x = 0;
    this.y = 0;
    this.glide = null;     // {from, to, start, focus: {sx, sy, tx, ty}}: the zoom on its way, a point kept put
    this.goal = 1;         // the zoom it ends on
  }

  /** The whole map in the canvas. */
  get least() { return Math.min(this.width / this.mapWidth, this.height / this.mapHeight); }
  /** The closest view; a small map whose whole is closer than that still comes two steps closer. */
  get most() { return Math.max(MINIMAP_CLOSEST, this.least * MINIMAP_STEP ** 2); }
  /** Where it opens: legible, or the whole map where that is as close or closer. */
  get opening() { return Math.min(this.most, Math.max(this.least, MINIMAP_OPENING)); }

  /** The canvas or the map changed size: the zoom stays within the new limits, the view inside the map. */
  resize(width, height, mapWidth, mapHeight) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.mapWidth = Math.max(1, mapWidth);
    this.mapHeight = Math.max(1, mapHeight);
    this.goal = this._within(this.goal);
    if (!this.glide) this.scale = this.goal;
    this._clamp();
  }

  /** Opens on a point of the map (the local player) at the opening zoom. */
  open(x, y) {
    this.glide = null;
    this.scale = this.goal = this.opening;
    this.x = x;
    this.y = y;
    this._clamp();
  }

  /** The limits of the middle point at the zoom shown: {xLeast, xMost, yLeast, yMost} (equal on an axis the map
   *  does not fill, where it is centred). */
  limits() {
    const axis = (size, view) => {
      const half = view / 2 / this.scale;
      return size <= 2 * half ? [size / 2, size / 2] : [half, size - half];
    };
    const [xLeast, xMost] = axis(this.mapWidth, this.width);
    const [yLeast, yMost] = axis(this.mapHeight, this.height);
    return { xLeast, xMost, yLeast, yMost };
  }

  _clamp() {
    const { xLeast, xMost, yLeast, yMost } = this.limits();
    this.x = Math.min(xMost, Math.max(xLeast, this.x));
    this.y = Math.min(yMost, Math.max(yLeast, this.y));
  }

  _within(scale) { return Math.min(this.most, Math.max(this.least, scale)); }

  /** Moves the view by a drag of dx, dy CSS pixels: the map follows the finger. */
  panBy(dx, dy) {
    this.x -= dx / this.scale;
    this.y -= dy / this.scale;
    this._clamp();
  }

  /** Puts a point of the map in the middle, as far as the map allows. */
  centreOn(x, y) {
    this.x = x;
    this.y = y;
    this._clamp();
  }

  /** Zooms to `wanted` (held within the limits) around a point of the canvas (sx, sy; its middle by default),
   *  which keeps showing the same point of the map. glide: whether to glide there (not with reduced motion). */
  zoomTo(wanted, glide, sx = this.width / 2, sy = this.height / 2, now = performance.now()) {
    const to = this._within(wanted);
    const focus = { sx, sy, ...this.toMap(sx, sy) };
    this.goal = to;
    if (!glide || Math.abs(to - this.scale) < 1e-6) {
      this.glide = null;
      this._setScale(to, focus);
      return;
    }
    this.glide = { from: this.scale, to, start: now, focus };
  }

  /** A step in (way 1) or out (way -1), from where the zoom is going. */
  step(way, glide, sx, sy) {
    this.zoomTo(this.goal * MINIMAP_STEP ** way, glide, sx, sy);
  }

  _setScale(scale, focus) {
    this.scale = scale;
    // The point under the focus stays under it.
    this.x = focus.tx - (focus.sx - this.width / 2) / scale;
    this.y = focus.ty - (focus.sy - this.height / 2) / scale;
    this._clamp();
  }

  /** Called every frame while it shows: moves a glide on. Returns whether the view changed. */
  update(now = performance.now()) {
    if (!this.glide) return false;
    const { from, to, start, focus } = this.glide;
    const done = Math.max(0, Math.min(1, (now - start) / MINIMAP_GLIDE_MS));
    // Eased as the map's zoom, and by ratio, so that each part of the glide zooms alike.
    this._setScale(from * (to / from) ** (1 - (1 - done) ** 3), focus);
    if (done >= 1) { this.glide = null; this._setScale(to, focus); }
    return true;
  }

  /** The point of the canvas (CSS pixels) where a point of the map (tiles) shows. */
  toCanvas(x, y) {
    return { sx: (x - this.x) * this.scale + this.width / 2, sy: (y - this.y) * this.scale + this.height / 2 };
  }

  /** The point of the map (tiles) under a point of the canvas (CSS pixels). */
  toMap(sx, sy) {
    return { tx: this.x + (sx - this.width / 2) / this.scale, ty: this.y + (sy - this.height / 2) / this.scale };
  }
}

/**
 * Where the names of the landmarks go, relative to their signs, at a zoom: each to the right of its sign, else to
 * its left, under it or over it, wherever it covers neither another name nor another sign; a name that finds no
 * room is left out (its sign stays, and a touch on it says it). Landmarks come in the game file's order, which
 * decides who keeps its room. Depends only on the zoom and the names' sizes, not on where the view is: it is laid
 * out again only when those change.
 * places: [{x, y, width, height}] (x, y in tiles; width and height of the name in CSS pixels); sign: the sign's
 * size in CSS pixels. Returns, per landmark, {dx, dy} (the name's top left from the sign's middle, CSS pixels) or
 * null.
 */
export function layOutNames(places, scale, sign) {
  const placed = [];
  const signs = places.map((p) => ({ x: p.x * scale - sign / 2, y: p.y * scale - sign / 2, width: sign, height: sign }));
  const covers = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  const gap = 3;
  return places.map((p, i) => {
    const cx = p.x * scale, cy = p.y * scale;
    const ways = [
      { dx: sign / 2 + gap, dy: -p.height / 2 },
      { dx: -sign / 2 - gap - p.width, dy: -p.height / 2 },
      { dx: -p.width / 2, dy: sign / 2 + gap },
      { dx: -p.width / 2, dy: -sign / 2 - gap - p.height },
    ];
    for (const way of ways) {
      const box = { x: cx + way.dx, y: cy + way.dy, width: p.width, height: p.height };
      if (placed.some((other) => covers(box, other)) || signs.some((s, j) => j !== i && covers(box, s))) continue;
      placed.push(box);
      return way;
    }
    return null;
  });
}
