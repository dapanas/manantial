// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The night: an outdoor map darkens by the game clock, the device's clock read in the game's time zone, between
// the game's dusk and dawn (game.json: dayNight). Neither tmwAthena nor the Mana client has a time of day: the
// client decides it alone, so every player of a game sees the same night wherever they are. There are two states,
// day and night, and a twilight after the dusk and before the dawn during which the night eases in or out. The
// night is one layer, in the theme's --night (a translucent color), over the map, its beings, particles, weather
// and ambient layers and under the names, bars and the interface; another over the minimap's map, under its dots.
// An indoor map (its property indoor true, or a map the game file's indoorMaps names) never darkens.
//
// Lights take the night away around them, with a faint warm tint at their middle (the theme's --night-light, or a
// light's own color): the map lights (tiles whose tileset gives them the tile property light, objects of the type
// light; map.js reads both) and the light items the game file names, around every player that wears one.
//
// The sky: the night and the weather's darker light and fog (weather.js) are drawn over the screen as ONE copy a
// frame. Without lights in view and without fog, the rain's darker light and the night are one rectangle of the
// color the two make together; otherwise they go into a layer of half the art's pixels (the night with the
// lights cut out of it, then the rain's darker light and the fog's banks over it, so the weather stays over a
// lamp), and it is stretched once over the screen.
// Plain source-over copies only: a multiply blend costs a phone far more.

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

/** game.json's indoorMaps read: the names of the maps that are indoors though they lack the property indoor
 *  (The Mana World's maps have none), each a map's name or a pattern with * for any part of one. Returns a
 *  regular expression, or null. */
export function readIndoorMaps(value) {
  if (value === undefined || value === null) return null;
  const names = Array.isArray(value) ? value.filter((v) => typeof v === 'string' && /^[\w.*-]+$/.test(v)) : [];
  if (!Array.isArray(value) || names.length !== value.length) console.warn('game.json: indoorMaps must be a list of map names (* for any part of one)');
  if (!names.length) return null;
  const pattern = names.map((n) => n.split('*').map((part) => part.replace(/[.\-]/g, '\\$&')).join('.*')).join('|');
  return new RegExp(`^(?:${pattern})$`);
}

/** Whether a map is indoors: its property indoor, or the game file's list. */
export function isIndoor(map, indoorMaps) {
  return !!map && (map.indoor || (!!indoorMaps && indoorMaps.test(map.name)));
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
  if (c.duskMinute === c.dawnMinute) console.warn(`game.json: dayNight.dusk and dayNight.dawn are both ${c.dusk}: the night lasts all day`);
  return c;
}

/** A theme color as the canvas reads it ("#rrggbb" or "rgb(r g b / a)") -> {rgb, alpha}. One it cannot read
 *  (a color space other than sRGB) is warned about once and drawn as nothing. */
const unreadable = new Set();
function colorParts(text, name) {
  const m = String(text || '').match(/^#([0-9a-f]{6})$/i);
  const n = String(text || '').match(/^rgb\((\d+) (\d+) (\d+)(?: \/ ([\d.]+))?\)$/);
  if (m) return { rgb: [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)), alpha: 1 };
  if (n) return { rgb: [n[1], n[2], n[3]].map(Number), alpha: n[4] !== undefined ? Number(n[4]) : 1 };
  if (!unreadable.has(`${name}:${text}`)) {
    unreadable.add(`${name}:${text}`);
    console.warn(`theme: ${name} is ${text}, a color the drawing cannot read (only sRGB colors): it is drawn as nothing`);
  }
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
const bucketOf = (bx, by) => (bx + 32768) * 65536 + (by + 32768);

export class DayNight {
  constructor(config) {
    this.config = config;
    this.format = config ? new Intl.DateTimeFormat('en-GB', {
      timeZone: config.timeZone || undefined, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }) : null;
    this.indoorMaps = null;        // the game file's indoorMaps (readIndoorMaps)
    this.forced = null;            // a minute of the day (0 to 1440) read instead of the clock, or null
    this.forcedBy = null;          // 'address' (?time=) or 'test' (the test API), with forced
    this.checkedAt = -Infinity;    // when the clock was last read (performance.now())
    this.minute = 0;               // the minute of the day it read, with its fraction
    this.colorsRead = {};          // theme color -> its parts, as last read
    this.mapLights = new WeakMap();  // map -> {mask, lights, buckets, most}: its lights, gathered once per mask
    this.beingLights = new WeakMap();  // being -> {key, light}: the light of what it wears, until that changes
    this.layer = null;             // the sky's layer, when lights or fog show
    this.spots = new Map();        // color -> its soft spot; 'hole' -> the one the lights cut with
    this.fill = { key: null, style: null, alpha: 0 };   // the one rectangle of the rain's light and the night
    this.placed = [];              // the lights of the last frame, objects reused from frame to frame
    this.litCount = 0;             // how many of them it drew
    this.drawn = 'none';           // what the last frame drew: 'none', 'fill' (one rectangle) or 'layer'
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
      const key = bucketOf(Math.floor(l.x / BUCKET), Math.floor(l.y / BUCKET));
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(l);
      most = Math.max(most, l.radius);
    }
    const gathered = { mask: map.mask, lights, buckets, most };
    this.mapLights.set(map, gathered);
    return gathered;
  }

  /** The light a player's equipment gives ({radius, color} of the game file's lightItems; the largest if
   *  several), or null: worked out again only when what it wears changes (world.js keeps signatureInputs). */
  lightOfBeing(being) {
    if (being.type !== 'player' || !being.look) return null;
    const key = being.signatureInputs;
    const kept = this.beingLights.get(being);
    if (kept && key !== undefined && kept.key === key) return kept.light;
    let best = null;
    for (const slot in being.look) {
      const light = being.look[slot] && this.config.lightItems.get(being.look[slot]);
      if (light && (!best || light.radius > best.radius)) best = light;
    }
    this.beingLights.set(being, { key, light: best });
    return best;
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
  darkens(map) { return !!this.config && !!map && !isIndoor(map, this.indoorMaps); }

  /** How far into the night the map is now, 0 (day, an indoor map, the setting off) to 1. */
  amount(map, now, enabled) {
    if (!enabled || !this.darkens(map)) return 0;
    return this.nightAt(this.minuteOfDay(now));
  }

  _parts(text, name) {
    const kept = this.colorsRead[name];
    if (kept && kept.text === text) return kept;
    this.colorsRead[name] = { text, ...colorParts(text, name) };
    return this.colorsRead[name];
  }

  /** Darkens a whole canvas `amount` of the way to full night (the minimap): the theme's --night as it was
   *  read. Leaves the context as it was. */
  draw(ctx, amount, night) {
    if (amount <= 0) return;
    const n = this._parts(night, '--night');
    if (n.alpha <= 0) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = amount * n.alpha;
    ctx.fillStyle = hex(n.rgb);
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.restore();
  }

  /** A pooled entry of this frame's lights. */
  _place(x, y, radius, color, flicker, strength, phase, kind, being) {
    let p = this.placed[this.litCount];
    if (!p) { p = {}; this.placed.push(p); }
    this.litCount++;
    Object.assign(p, { x, y, radius, color, flicker, strength, phase, kind, being });
    return p;
  }

  /**
   * The sky over the map, in one copy of the screen's size: the weather's darker light and fog and the night with
   * its lights. sky: {amount (the night, 0 to 1), night, warm, shade, fog (theme colors), weather (weather.js),
   * map, camera ({x, y}: the view's top left corner in map pixels), zoom, beings, now (ms)}. Leaves the context
   * as it was.
   */
  drawSky(ctx, sky) {
    const { amount, weather, camera, zoom } = sky;
    const rain = weather.rain, fog = weather.fog;
    this.litCount = 0;
    this.drawn = 'none';
    if (amount <= 0 && rain <= 0.001 && fog <= 0.001) return;
    const width = ctx.canvas.width / zoom, height = ctx.canvas.height / zoom;   // the view, in art pixels
    const night = this._parts(sky.night, '--night'), shade = this._parts(sky.shade, '--rain-shade');
    // Lights only where there is a night to take away (a theme may have none).
    const dark = amount > 0 && night.alpha > 0;
    if (dark) this._gatherLights(sky, width, height);
    if (!this.litCount && fog <= 0.001) {
      // One rectangle: the night and the rain's darker light over it, as the one color the two make together.
      const key = `${amount}|${rain}|${sky.night}|${sky.shade}`;
      if (this.fill.key !== key) {
        const below = amount * night.alpha, over = rain * shade.alpha;
        const alpha = over + below * (1 - over);
        const rgb = alpha > 0 ? shade.rgb.map((v, i) => (v * over + night.rgb[i] * below * (1 - over)) / alpha) : [0, 0, 0];
        this.fill = { key, style: hex(rgb), alpha };
      }
      if (this.fill.alpha <= 0) return;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = this.fill.alpha;
      ctx.fillStyle = this.fill.style;
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.restore();
      this.drawn = 'fill';
      return;
    }
    // The layer, LAYER_SCALE art pixels per pixel of it.
    const w = Math.ceil(width / LAYER_SCALE) + 1, h = Math.ceil(height / LAYER_SCALE) + 1;
    if (!this.layer) this.layer = document.createElement('canvas');
    if (this.layer.width !== w || this.layer.height !== h) { this.layer.width = w; this.layer.height = h; }
    const d = this.layer.getContext('2d');
    d.setTransform(1, 0, 0, 1, 0, 0);
    d.globalCompositeOperation = 'source-over';
    d.globalAlpha = 1;
    d.clearRect(0, 0, w, h);
    // The night with its lights cut out and their tint, then the weather over all of it: the lights take the
    // night away, not the rain's darker light nor the fog, which stay over a lamp as they do over the rest.
    if (dark) {
      d.globalAlpha = amount * night.alpha;
      d.fillStyle = hex(night.rgb);
      d.fillRect(0, 0, w, h);
      if (this.litCount) this._cutLights(d, sky);
    }
    d.globalCompositeOperation = 'source-over';
    if (rain > 0.001 && shade.alpha > 0) {
      d.globalAlpha = rain * shade.alpha;
      d.fillStyle = hex(shade.rgb);
      d.fillRect(0, 0, w, h);
    }
    if (fog > 0.001) weather.paintFog(d, 1 / LAYER_SCALE, camera, sky.fog, w, h);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = false;
    const scale = zoom * LAYER_SCALE;
    ctx.drawImage(this.layer, 0, 0, w * scale, h * scale);
    ctx.restore();
    this.drawn = 'layer';
    this.layerCamera = { x: camera.x, y: camera.y };
  }

  /** This frame's lights in view, into the pool: the map's (only the squares near the view are looked at) and
   *  the light items' of the players. */
  _gatherLights(sky, width, height) {
    const { camera } = sky;
    const inView = (x, y, radius) => {
      const r = radius * TILE;
      return x + r >= camera.x && x - r <= camera.x + width && y + r >= camera.y && y - r <= camera.y + height;
    };
    const gathered = this.lightsOf(sky.map);
    if (gathered.lights.length) {
      const reach = gathered.most * TILE;
      const bx0 = Math.floor((camera.x - reach) / BUCKET), bx1 = Math.floor((camera.x + width + reach) / BUCKET);
      const by0 = Math.floor((camera.y - reach) / BUCKET), by1 = Math.floor((camera.y + height + reach) / BUCKET);
      for (let by = by0; by <= by1; by++) {
        for (let bx = bx0; bx <= bx1; bx++) {
          const bucket = gathered.buckets.get(bucketOf(bx, by));
          if (!bucket) continue;
          for (const l of bucket) {
            if (inView(l.x, l.y, l.radius)) this._place(l.x, l.y, l.radius, l.color, l.flicker, l.strength, l.phase, l.kind, null);
          }
        }
      }
    }
    if (this.config.lightItems.size) {
      for (const being of sky.beings) {
        const light = this.lightOfBeing(being);
        const y = being.py - TILE / 2;
        if (light && inView(being.px, y, light.radius)) {
          this._place(being.px, y, light.radius, light.color, false, 1, 0, 'item', being.id);
        }
      }
    }
  }

  /** Cuts this frame's lights out of the layer, each with a faint tint at its middle, as strong as the night is
   *  deep. A fire's light is a little weaker and smaller now and then, slowly, never off; not under reduced motion. */
  _cutLights(d, sky) {
    const { camera, amount } = sky;
    if (!this.spots.has('hole')) this.spots.set('hole', spot(HOLE));
    const hole = this.spots.get('hole');
    const warm = this._parts(sky.warm, '--night-light');
    const still = reducedMotion && reducedMotion.matches;
    const t = sky.now / 1000;
    for (let i = 0; i < this.litCount; i++) {
      const p = this.placed[i];
      const flick = p.flicker && !still
        ? (0.5 + 0.5 * Math.sin(t * 7.3 + p.phase)) * (0.5 + 0.5 * Math.sin(t * 11.9 + p.phase * 1.7)) : 0;
      p.sx = (p.x - camera.x) / LAYER_SCALE;
      p.sy = (p.y - camera.y) / LAYER_SCALE;
      p.r = (p.radius * TILE * (1 - 0.04 * flick)) / LAYER_SCALE;
      p.power = p.strength * (1 - 0.15 * flick);
    }
    d.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < this.litCount; i++) {
      const p = this.placed[i];
      d.globalAlpha = p.power;
      d.drawImage(hole, p.sx - p.r, p.sy - p.r, p.r * 2, p.r * 2);
    }
    d.globalCompositeOperation = 'source-over';
    if (warm.alpha <= 0) return;
    for (let i = 0; i < this.litCount; i++) {
      const p = this.placed[i];
      const rgb = p.color ? this._parts(p.color, 'a light').rgb : warm.rgb;
      const key = hex(rgb);
      if (!this.spots.has(key)) this.spots.set(key, spot(rgb));
      d.globalAlpha = Math.min(1, warm.alpha * amount * p.power);
      d.drawImage(this.spots.get(key), p.sx - p.r * 0.8, p.sy - p.r * 0.8, p.r * 1.6, p.r * 1.6);
    }
  }

  /** The sky's layer at a point of the map as the last frame drew it, [r, g, b, a], or null: for the test API. */
  layerPixel(x, y) {
    if (this.drawn !== 'layer' || !this.layerCamera) return null;
    const px = Math.floor((x - this.layerCamera.x) / LAYER_SCALE), py = Math.floor((y - this.layerCamera.y) / LAYER_SCALE);
    if (px < 0 || py < 0 || px >= this.layer.width || py >= this.layer.height) return null;
    return [...this.layer.getContext('2d').getImageData(px, py, 1, 1).data];
  }

  /** The lights the last frame drew, for the test API. */
  lit() {
    return this.placed.slice(0, this.litCount).map((p) => ({ x: p.x, y: p.y, radius: ((p.r ?? 0) * LAYER_SCALE) / TILE,
      power: p.power ?? p.strength, flicker: p.flicker, kind: p.kind, being: p.being, color: p.color }));
  }
}
