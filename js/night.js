// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The night: an outdoor map darkens by the game clock, the device's clock read in the game's time zone, between
// the game's dusk and dawn (game.json: dayNight). Neither tmwAthena nor the Mana client has a time of day: the
// client decides it alone, so every player of a game sees the same night wherever they are. There are two states,
// day and night, and a twilight after the dusk and before the dawn during which the night eases in or out. The
// night is one layer, in the theme's --night (a translucent color), over the map, its beings, particles, weather
// and ambient layers and under the names, bars and the interface; another over the minimap's map, under its dots.
// An indoor map (its property indoor true) never darkens.
//
// Lights take the night away around them, with a faint warm tint at their middle (the theme's --night-light, or a
// light's own color): the map lights (tiles whose tileset gives them the tile property light, objects of the type
// light; map.js reads both) and the light items the game file names, around every player that wears one. With
// lights in view the night is drawn into a layer of half the art's pixels, the lights are cut out of it and it is
// stretched once over the screen; without, it is one rectangle. Both are plain source-over copies: a multiply
// blend costs a phone far more.

import { TILE, LIGHT_RADIUS_MOST, lightColor } from './map.js';

const DEFAULTS = { dusk: '18:00', dawn: '06:00', twilight: 20 };
// Art pixels per pixel of the night's layer, stretched without smoothing: a light's soft edge shows no steps at
// the night's opacity, and a stretch with smoothing cost four times more than one without in a software renderer
// at a phone's size. Two cuts the cost of cutting the lights by four.
const LAYER_SCALE = 2;
const BUCKET = 16 * TILE;          // map pixels per side of the squares the map lights are sorted into
const HOLE = [255, 255, 255];      // what the lights' cut is drawn with: only its opacity counts
const reducedMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

/** "HH:MM" -> the minute of the day, or null. */
export function minuteOf(text) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(text).trim());
  if (!m || +m[1] > 23 || +m[2] > 59) return null;
  return +m[1] * 60 + +m[2];
}

/** The time of day an address forces, as a minute of the day, or null: ?time=HH:MM, so that a night can be seen
 *  on a device without waiting for it. A value that is not a time is ignored. */
export function clockFromAddress(search) {
  const value = new URLSearchParams(search).get('time');
  return value == null ? null : minuteOf(value);
}

/** game.json's dayNight read, or null (no night). Wrong values are warned about and left at their default. */
export function readDayNight(value) {
  if (value === undefined || value === false || value === null) return null;
  if (value === true) value = {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    console.warn('game.json: dayNight must be true or an object');
    return null;
  }
  const c = { timeZone: null, ...DEFAULTS, lightItems: new Map() };
  if (value.timeZone !== undefined) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: value.timeZone });
      c.timeZone = String(value.timeZone);
    } catch { console.warn('game.json: dayNight.timeZone is not a time zone this browser knows; using the device\'s'); }
  }
  for (const name of ['dusk', 'dawn']) {
    if (value[name] === undefined) continue;
    if (minuteOf(value[name]) == null) console.warn(`game.json: dayNight.${name} must be a time, HH:MM`);
    else c[name] = String(value[name]).trim();
  }
  if (value.twilight !== undefined) {
    const n = Number(value.twilight);
    if (Number.isFinite(n) && n >= 1 && n <= 240) c.twilight = n;
    else console.warn('game.json: dayNight.twilight must be a number of minutes from 1 to 240');
  }
  // lightItems: {item id: radius} or {item id: {radius, color}}.
  if (value.lightItems !== undefined) {
    const entries = value.lightItems && typeof value.lightItems === 'object' ? Object.entries(value.lightItems) : [];
    if (!entries.length) console.warn('game.json: dayNight.lightItems must be an object of item ids');
    for (const [id, entry] of entries) {
      const e = typeof entry === 'number' ? { radius: entry } : entry && typeof entry === 'object' ? entry : {};
      const radius = Number(e.radius);
      if (!/^\d+$/.test(id) || !(radius > 0 && radius <= LIGHT_RADIUS_MOST)) {
        console.warn(`game.json: dayNight.lightItems.${id} must be an item id with a radius in tiles, more than 0 and at most ${LIGHT_RADIUS_MOST}`);
        continue;
      }
      if (e.color !== undefined && !lightColor(e.color)) console.warn(`game.json: dayNight.lightItems.${id}.color must be #rrggbb`);
      c.lightItems.set(Number(id), { radius, color: lightColor(e.color) });
    }
  }
  c.duskMinute = minuteOf(c.dusk);
  c.dawnMinute = minuteOf(c.dawn);
  return c;
}

/** A theme color as the canvas reads it ("#rrggbb" or "rgb(r g b / a)") -> {rgb, alpha}. */
function colorParts(text) {
  const m = String(text || '').match(/^#([0-9a-f]{6})$/i);
  const n = String(text || '').match(/^rgb\((\d+) (\d+) (\d+)(?: \/ ([\d.]+))?\)$/);
  if (m) return { rgb: [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)), alpha: 1 };
  if (n) return { rgb: [n[1], n[2], n[3]].map(Number), alpha: n[4] !== undefined ? Number(n[4]) : 1 };
  return { rgb: [0, 0, 0], alpha: 0 };
}

const hex = (rgb) => '#' + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

/** A round soft spot, `rgb` at its middle fading out to its edge, on a small canvas made once per color. */
function spot(rgb) {
  const size = 64, c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const gradient = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [at, alpha] of [[0, 1], [0.35, 0.85], [0.7, 0.35], [1, 0]]) gradient.addColorStop(at, hex([...rgb, alpha * 255]));
  g.fillStyle = gradient;
  g.fillRect(0, 0, size, size);
  return c;
}

const smooth = (x) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

export class DayNight {
  constructor(config) {
    this.config = config;
    this.format = config ? new Intl.DateTimeFormat('en-GB', {
      timeZone: config.timeZone || undefined, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }) : null;
    this.forced = null;            // a minute of the day (0 to 1440) read instead of the clock, or null
    this.forcedBy = null;          // 'address' (?time=) or 'test' (the test API), with forced
    this.checkedAt = -Infinity;    // when the clock was last read (performance.now())
    this.minute = 0;               // the minute of the day it read, with its fraction
    this.themeRead = null;         // the theme's night color last read, and its parts
    this.rgb = [0, 0, 0];
    this.alpha = 0;
    this.mapLights = new WeakMap();  // map -> {mask, lights, buckets, most}: its lights, gathered once per mask
    this.layer = null;             // the night's layer, when lights show
    this.spots = new Map();        // color -> its soft spot; 'hole' -> the one the lights cut with
    this.lastLit = [];             // the lights the last frame drew, for the test API
  }

  /** Every map light of a map, for the map's mask now: [{x, y (map pixels), radius (tiles), color, flicker,
   *  strength, kind ('tile' or 'object'), phase}]. A tile on a layer the mask hides gives none. */
  lightsOf(map) {
    const kept = this.mapLights.get(map);
    if (kept && kept.mask === map.mask) return kept;
    const lights = [];
    for (const l of map.lights || []) lights.push({ ...l, kind: 'object' });
    if (map.tileLights && map.tileLights.size) {
      const layers = [...map.lowerLayers, ...(map.fringeLayer ? [map.fringeLayer] : []), ...map.upperLayers];
      for (const layer of layers) {
        const info = map.layerInfo && map.layerInfo.get(layer);
        if (info && (info.mask & map.mask) === 0) continue;
        for (let i = 0; i < layer.length; i++) {
          const light = layer[i] && map.tileLights.get(layer[i]);
          if (light) {
            lights.push({ x: (i % map.width + 0.5) * TILE, y: (Math.floor(i / map.width) + 0.5) * TILE,
              radius: light.radius, color: light.color, flicker: light.flicker, strength: 1, kind: 'tile' });
          }
        }
      }
    }
    lights.forEach((l, i) => { l.phase = (i * 2.399) % (2 * Math.PI); });   // each fire flickers in its own time
    // Sorted into squares of the map, so a frame looks only at those near the view.
    const buckets = new Map();
    let most = 0;
    for (const l of lights) {
      const key = `${Math.floor(l.x / BUCKET)},${Math.floor(l.y / BUCKET)}`;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(l);
      most = Math.max(most, l.radius);
    }
    const gathered = { mask: map.mask, lights, buckets, most };
    this.mapLights.set(map, gathered);
    return gathered;
  }

  /** The light items' lights: one around each player that wears one (the largest, if several). */
  itemLights(beings) {
    const lights = [];
    if (!this.config.lightItems.size) return lights;
    for (const being of beings) {
      if (being.type !== 'player' || !being.look) continue;
      let best = null;
      for (const item of Object.values(being.look)) {
        const light = item && this.config.lightItems.get(item);
        if (light && (!best || light.radius > best.radius)) best = light;
      }
      if (best) {
        lights.push({ x: being.px, y: being.py - TILE / 2, radius: best.radius, color: best.color, flicker: false,
          strength: 1, kind: 'item', being: being.id, phase: 0 });
      }
    }
    return lights;
  }

  /** The minute of the day in the game's time zone, read at most once a second (it changes slowly). */
  minuteOfDay(now) {
    if (this.forced != null) return this.forced;
    if (now - this.checkedAt >= 1000) {
      this.checkedAt = now;
      const parts = Object.fromEntries(this.format.formatToParts(new Date()).map((p) => [p.type, p.value]));
      this.minute = (+parts.hour % 24) * 60 + +parts.minute + +parts.second / 60;
    }
    return this.minute;
  }

  /** How far into the night a minute of the day is, 0 (day) to 1 (full night): night from the dusk to the dawn,
   *  easing in over the twilight after the dusk and out over the one before the dawn. */
  nightAt(minute) {
    const c = this.config;
    const span = (c.dawnMinute - c.duskMinute + 1440) % 1440 || 1440;   // the night's length
    const since = ((minute - c.duskMinute) % 1440 + 1440) % 1440;
    if (since >= span) return 0;
    return Math.min(smooth(since / c.twilight), smooth((span - since) / c.twilight));
  }

  /** Whether a map darkens at all. */
  darkens(map) { return !!this.config && !!map && !map.indoor; }

  /** How far into the night the map is now, 0 (day, an indoor map, the setting off) to 1. */
  amount(map, now, enabled) {
    if (!enabled || !this.darkens(map)) return 0;
    return this.nightAt(this.minuteOfDay(now));
  }

  _readNight(night) {
    if (night === this.themeRead) return;
    this.themeRead = night;
    ({ rgb: this.rgb, alpha: this.alpha } = colorParts(night));
  }

  /** Darkens a whole canvas `amount` of the way to full night: the theme's --night as it was read. Leaves the
   *  context as it was. */
  draw(ctx, amount, night) {
    if (amount <= 0) return;
    this._readNight(night);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = amount * this.alpha;
    ctx.fillStyle = hex(this.rgb);
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.restore();
  }

  /**
   * The night over the map with its lights: `view` is {map, camera ({x, y}: the view's top left corner in map
   * pixels), zoom, beings, now (ms)}. Without lights in view it is draw()'s rectangle. Leaves the context as it was.
   */
  drawLit(ctx, amount, night, warm, view) {
    this.lastLit = [];
    if (amount <= 0) return;
    const { map, camera, zoom, now } = view;
    const width = ctx.canvas.width / zoom, height = ctx.canvas.height / zoom;   // the view, in art pixels
    const inView = (l) => {
      const r = l.radius * TILE;
      return l.x + r >= camera.x && l.x - r <= camera.x + width && l.y + r >= camera.y && l.y - r <= camera.y + height;
    };
    const lights = [];
    const gathered = this.lightsOf(map);
    if (gathered.lights.length) {
      const reach = gathered.most * TILE;
      const bx0 = Math.floor((camera.x - reach) / BUCKET), bx1 = Math.floor((camera.x + width + reach) / BUCKET);
      const by0 = Math.floor((camera.y - reach) / BUCKET), by1 = Math.floor((camera.y + height + reach) / BUCKET);
      for (let by = by0; by <= by1; by++) {
        for (let bx = bx0; bx <= bx1; bx++) {
          for (const l of gathered.buckets.get(`${bx},${by}`) || []) if (inView(l)) lights.push(l);
        }
      }
    }
    for (const l of this.itemLights(view.beings)) if (inView(l)) lights.push(l);
    if (!lights.length) { this.draw(ctx, amount, night); return; }
    this._readNight(night);
    const w = Math.ceil(width / LAYER_SCALE) + 1, h = Math.ceil(height / LAYER_SCALE) + 1;
    if (!this.layer) this.layer = document.createElement('canvas');
    if (this.layer.width !== w || this.layer.height !== h) { this.layer.width = w; this.layer.height = h; }
    const d = this.layer.getContext('2d');
    d.globalCompositeOperation = 'copy';
    d.globalAlpha = amount * this.alpha;
    d.fillStyle = hex(this.rgb);
    d.fillRect(0, 0, w, h);
    if (!this.spots.has('hole')) this.spots.set('hole', spot(HOLE));
    const hole = this.spots.get('hole');
    const warmParts = colorParts(warm);
    const still = reducedMotion && reducedMotion.matches;
    const t = now / 1000;
    const placed = lights.map((l) => {
      // A fire's flicker: its light a little weaker and smaller now and then, slowly, never off.
      const flick = l.flicker && !still
        ? (0.5 + 0.5 * Math.sin(t * 7.3 + l.phase)) * (0.5 + 0.5 * Math.sin(t * 11.9 + l.phase * 1.7)) : 0;
      return { l, x: (l.x - camera.x) / LAYER_SCALE, y: (l.y - camera.y) / LAYER_SCALE,
        r: (l.radius * TILE * (1 - 0.04 * flick)) / LAYER_SCALE, power: l.strength * (1 - 0.15 * flick) };
    });
    d.globalCompositeOperation = 'destination-out';
    for (const p of placed) { d.globalAlpha = p.power; d.drawImage(hole, p.x - p.r, p.y - p.r, p.r * 2, p.r * 2); }
    // The warm tint at the middle of each light, as strong as the night is deep.
    d.globalCompositeOperation = 'source-over';
    for (const p of placed) {
      const parts = p.l.color ? { rgb: colorParts(p.l.color).rgb, alpha: warmParts.alpha } : warmParts;
      if (parts.alpha <= 0) continue;
      const key = hex(parts.rgb);
      if (!this.spots.has(key)) this.spots.set(key, spot(parts.rgb));
      d.globalAlpha = Math.min(1, parts.alpha * amount * p.power);
      d.drawImage(this.spots.get(key), p.x - p.r * 0.8, p.y - p.r * 0.8, p.r * 1.6, p.r * 1.6);
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = false;
    const scale = zoom * LAYER_SCALE;
    ctx.drawImage(this.layer, 0, 0, w * scale, h * scale);
    ctx.restore();
    this.lastLit = placed.map((p) => ({ x: p.l.x, y: p.l.y, radius: (p.r * LAYER_SCALE) / TILE, power: p.power,
      flicker: p.l.flicker, kind: p.l.kind, being: p.l.being ?? null, color: p.l.color }));
  }
}
