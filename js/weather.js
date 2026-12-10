// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The weather: rain and fog over an outdoor map, drawn by the client alone while the weather bits of the map's
// mask say so (game.json: weather). The server has no weather: a script of the game's sets the map's mask
// (tmwAthena's mapmask), the bits of the layers and the weather bits side by side, and the client reads the
// weather out of it. Rain falls across the screen as thin streaks that leave a tiny splash where they land, with
// the light a little darker; heavy rain has twice the streaks and darker light. Fog is a few banks of pale haze
// drifting slowly over parts of the map, clear ground between them. Both ease in and out over a few seconds.
// Nothing of it reaches the server. Under reduced motion no rain falls and the fog does not drift: the darker
// light and the still banks stay. An indoor map never has weather. Every color is a theme variable.

// The weather bits when the game file names none: well clear of the bits The Mana World's maps give their layers
// (1 to 512).
export const WEATHER_BITS = { rain: 4096, heavyRain: 8192, fog: 16384 };
const RAIN_LIGHT = 0.5;            // how much of the rain the rain bit brings; the heavy rain bit brings all of it

/** game.json's weather read, or null (no weather): true for the default bits, or {rain, heavyRain, fog}, each a
 *  single bit of the map's mask. A wrong one is warned about and left at its default. */
export function readWeather(value) {
  if (value === undefined || value === false || value === null) return null;
  if (value === true) value = {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    console.warn('game.json: weather must be true or an object of mask bits');
    return null;
  }
  const bits = { ...WEATHER_BITS };
  for (const name of Object.keys(WEATHER_BITS)) {
    if (value[name] === undefined) continue;
    const n = Number(value[name]);
    // One bit of a 32-bit mask, as tmwAthena sends it, not the first (every layer shows with it by default).
    if (Number.isInteger(n) && n > 1 && n <= 0x40000000 && (n & (n - 1)) === 0) bits[name] = n;
    else console.warn(`game.json: weather.${name} must be one bit of the map's mask (2, 4, 8 … 1073741824)`);
  }
  return { bits };
}

/** ?weather= in an address -> {rain, fog} (0 to 1), or null: words among rain, heavyRain and fog joined by
 *  commas, or none. A word that is none of them makes the whole value ignored. */
export function weatherFromAddress(search) {
  const value = new URLSearchParams(search).get('weather');
  return value == null ? null : weatherOfWords(value);
}

/** "rain,fog", "heavyRain", "none"… -> {rain, fog}, or null. */
export function weatherOfWords(text) {
  const words = String(text).toLowerCase().split(',').map((w) => w.trim().replace(/[-_ ]/g, '')).filter(Boolean);
  if (!words.length) return null;
  const w = { rain: 0, fog: 0 };
  for (const word of words) {
    if (word === 'rain') w.rain = Math.max(w.rain, RAIN_LIGHT);
    else if (word === 'heavyrain') w.rain = 1;
    else if (word === 'fog') w.fog = 1;
    else if (word !== 'none') return null;
  }
  return w;
}

/** The weather a mask asks for, by the game's bits: {rain, fog}, 0 to 1. */
export function weatherOfMask(config, mask) {
  const { bits } = config;
  return { rain: mask & bits.heavyRain ? 1 : mask & bits.rain ? RAIN_LIGHT : 0, fog: mask & bits.fog ? 1 : 0 };
}

// The rain falls in screen space (a drop never needs to know the map); each streak and splash is a copy of a
// small picture made once. The fog is a soft noise of a few banks on a square that repeats, drawn into a canvas
// eight times smaller than the screen in two layers that drift apart, and stretched once over the screen with
// the rain's darker light: one copy of the screen's size a frame, however much weather.

const RAIN_AREA_PER_DROP = 2600;   // pixels of the art per drop at full rain
const RAIN_MOST = 360;            // at most, on the widest screens
const SPLASH_MOST = 48;
const SPLASH_MS = 200;
const EASE_PER_MS = 1 / 2500;      // how fast the weather comes and goes: from nothing to full in 2.5 s
const FOG_SIZE = 96;               // the fog's noise, a square that repeats
const FOG_DOWNSCALE = 8;           // how much smaller than the screen the fog is drawn before it is stretched over it

export class Weather {
  constructor() {
    this.rain = 0;                 // the rain and fog drawn now, eased towards the wanted ones
    this.fog = 0;
    this.drops = { x: new Float32Array(RAIN_MOST), y: new Float32Array(RAIN_MOST), speed: new Float32Array(RAIN_MOST),
      length: new Float32Array(RAIN_MOST), land: new Float32Array(RAIN_MOST) };
    this.count = 0;                // drops falling
    this.splashes = [];            // {x, y, age}
    this.fogCanvas = null;
    this.fogColor = null;
    this.fogPatterns = null;
    this.fogSmall = null;
    this.spritesFor = null;
    this.drift = 0;                // ms the fog has drifted
    this.width = 0;
    this.height = 0;
  }

  /** Moves the weather on by `ms` towards `wanted` ({rain, fog}), in a view of width x height pixels of the art.
   *  moving: whether the rain falls and the fog drifts (not under reduced motion). */
  update(ms, wanted, width, height, moving) {
    const step = ms * EASE_PER_MS;
    const ease = (now, goal) => (now < goal ? Math.min(goal, now + step) : Math.max(goal, now - step));
    this.rain = ease(this.rain, wanted.rain);
    this.fog = ease(this.fog, wanted.fog);
    this.width = width;
    this.height = height;
    if (moving) this.drift += ms;
    const d = this.drops;
    const count = moving ? Math.min(RAIN_MOST, Math.round(this.rain * width * height / RAIN_AREA_PER_DROP)) : 0;
    while (this.count < count) this._spawn(this.count++, true);
    if (this.count > count) this.count = count;
    for (let i = 0; i < this.count; i++) {
      d.y[i] += d.speed[i] * ms;
      d.x[i] += d.speed[i] * 0.18 * ms;
      if (d.y[i] >= d.land[i]) {
        if (this.splashes.length < SPLASH_MOST) this.splashes.push({ x: d.x[i], y: d.land[i], age: 0 });
        this._spawn(i, false);
      }
    }
    for (let i = this.splashes.length - 1; i >= 0; i--) {
      this.splashes[i].age += ms;
      if (this.splashes[i].age >= SPLASH_MS || !moving) this.splashes.splice(i, 1);
    }
  }

  /** Nothing at once: another map, a held weather. */
  clear() {
    this.rain = 0;
    this.fog = 0;
    this.count = 0;
    this.splashes.length = 0;
  }

  _spawn(i, anywhere) {
    const d = this.drops;
    d.x[i] = Math.random() * (this.width + 40) - 40;
    d.length[i] = 8 + Math.random() * 5;
    d.speed[i] = 0.42 + Math.random() * 0.18;
    d.land[i] = this.height * (0.15 + Math.random() * 0.85);
    d.y[i] = anywhere ? Math.random() * d.land[i] : -d.length[i] - Math.random() * 40;
  }

  /** The darker light, the fog and the rain over the whole canvas: colors {rain, shade, fog} from the theme;
   *  camera: the view's top left corner in map pixels. Leaves the context as it was. */
  draw(ctx, zoom, camera, colors) {
    if (this.rain <= 0.001 && this.fog <= 0.001) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // One layer of the screen's size, whatever the weather: a plain fill for rain alone, the fog's canvas otherwise.
    if (this.fog > 0.001) this._drawFog(ctx, zoom, camera, colors.fog, colors.shade);
    else {
      ctx.globalAlpha = this.rain;
      ctx.fillStyle = colors.shade;
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    }
    if (this.count || this.splashes.length) {
      const sprites = this._sprites(colors.rain, zoom);
      const d = this.drops;
      ctx.globalAlpha = Math.min(1, 0.55 + this.rain * 0.45);
      const streak = sprites.streak;
      for (let i = 0; i < this.count; i++) {
        // The picture's bottom end at the drop, whose length is between 8 and 13 pixels of the art.
        const scale = d.length[i] / 13;
        const w = streak.width * scale, h = streak.height * scale;
        ctx.drawImage(streak, d.x[i] * zoom - w + sprites.foot * scale, d.y[i] * zoom - h, w, h);
      }
      for (const sp of this.splashes) {
        const f = sp.age / SPLASH_MS;
        const frame = sprites.splash[Math.min(sprites.splash.length - 1, Math.floor(f * sprites.splash.length))];
        ctx.globalAlpha = (1 - f) * 0.75;
        ctx.drawImage(frame, sp.x * zoom - frame.width / 2, sp.y * zoom - frame.height);
      }
    }
    ctx.restore();
  }

  /** The pictures of a drop (a thin slanted streak) and of a splash (three frames of a widening crown), in the
   *  rain's color, at this zoom: made again only when either changes. */
  _sprites(color, zoom) {
    if (this.spritesFor && this.spritesFor.color === color && this.spritesFor.zoom === zoom) return this.spritesFor;
    const streak = document.createElement('canvas');
    const length = 13 * zoom, slant = length * 0.18, width = Math.max(1, zoom * 0.5);
    streak.width = Math.ceil(slant + width * 2);
    streak.height = Math.ceil(length + width);
    let g = streak.getContext('2d');
    g.strokeStyle = color;
    g.lineWidth = width;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(streak.width - width, streak.height - width / 2);
    g.lineTo(streak.width - width - slant, width / 2);
    g.stroke();
    const splash = [0, 1, 2].map((n) => {
      const c = document.createElement('canvas');
      const r = (1 + 1.1 * n) * zoom;
      c.width = Math.ceil(r * 2 + zoom * 2);
      c.height = Math.ceil(r * 0.6 + zoom * 2);
      g = c.getContext('2d');
      g.strokeStyle = color;
      g.lineWidth = Math.max(1, zoom * 0.35);
      g.lineCap = 'round';
      const x = c.width / 2, y = c.height - zoom * 0.5;
      g.beginPath();
      g.moveTo(x - r * 0.5, y); g.lineTo(x - r, y - r * 0.6);
      g.moveTo(x + r * 0.5, y); g.lineTo(x + r, y - r * 0.6);
      g.stroke();
      return c;
    });
    const made = { color, zoom, streak, foot: streak.width - width, splash };
    this.spritesFor = made;
    // A canvas this small is kept by the browser in memory, not by the graphics card, and copying it onto the
    // screen's canvas sends it there again each time: as bitmaps they are sent once.
    if (typeof createImageBitmap === 'function') {
      Promise.all([streak, ...splash].map((c) => createImageBitmap(c))).then(([s0, ...s1]) => {
        if (this.spritesFor === made) { made.streak = s0; made.splash = s1; }
      }).catch(() => {});
    }
    return made;
  }

  /** Banks of fog: a few large soft blobs on a square that repeats, with clear space between them, each thick in
   *  the middle and fading to nothing at its edge. Made once per color. */
  _makeFog(color) {
    const canvas = document.createElement('canvas');
    canvas.width = FOG_SIZE;
    canvas.height = FOG_SIZE;
    const g = canvas.getContext('2d');
    g.fillStyle = color;
    let seed = 11;
    const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 5; i++) {
      const x = random() * FOG_SIZE, y = random() * FOG_SIZE;
      const rx = 12 + random() * 12, ry = rx * (0.55 + random() * 0.3);
      for (let ring = 0; ring < 10; ring++) {
        const k = 1 - ring / 10;
        g.globalAlpha = 0.2;
        g.beginPath();
        for (const dx of [-FOG_SIZE, 0, FOG_SIZE]) {
          for (const dy of [-FOG_SIZE, 0, FOG_SIZE]) {
            g.moveTo(x + dx + rx * k, y + dy);
            g.ellipse(x + dx, y + dy, rx * k, ry * k, 0, 0, Math.PI * 2);
          }
        }
        g.fill();
      }
    }
    return canvas;
  }

  /** The fog with the rain's darker light under it, drawn small and stretched smoothly over the whole canvas. */
  _drawFog(ctx, zoom, camera, color, shade) {
    if (this.fogColor !== color) {
      this.fogColor = color;
      this.fogCanvas = this._makeFog(color);
      this.fogPatterns = null;
    }
    const width = Math.ceil(ctx.canvas.width / FOG_DOWNSCALE) + 1, height = Math.ceil(ctx.canvas.height / FOG_DOWNSCALE) + 1;
    if (!this.fogSmall) this.fogSmall = document.createElement('canvas');
    const small = this.fogSmall;
    if (small.width !== width || small.height !== height) { small.width = width; small.height = height; }
    const g = small.getContext('2d');
    if (!this.fogPatterns) this.fogPatterns = [g.createPattern(this.fogCanvas, 'repeat'), g.createPattern(this.fogCanvas, 'repeat')];
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, width, height);
    g.imageSmoothingEnabled = true;
    // The layer is copied at the opacity `total`: each part is drawn here at its own share of it.
    const total = Math.min(1, this.fog + this.rain);
    if (this.rain > 0.001) {
      g.globalAlpha = Math.min(1, this.rain / total);
      g.fillStyle = shade;
      g.fillRect(0, 0, width, height);
    }
    const share = Math.min(1, this.fog / total);
    const z = zoom / FOG_DOWNSCALE;          // pixels of the small canvas per pixel of the art
    // Banks of three to seven tiles across, on squares of 27 and 18 tiles that repeat, drifting at different
    // speeds, so they pass over each other and the clear ground between them changes.
    const layers = [[9, 0.009, 0.0025, 0.9], [6, 0.005, -0.002, 0.6]];
    layers.forEach(([scale, vx, vy, alpha], i) => {
      const k = scale * z;
      const x = (-camera.x * z + this.drift * vx * z) % (FOG_SIZE * k);
      const y = (-camera.y * z + this.drift * vy * z) % (FOG_SIZE * k);
      this.fogPatterns[i].setTransform(new DOMMatrix([k, 0, 0, k, x, y]));
      g.globalAlpha = alpha * share;
      g.fillStyle = this.fogPatterns[i];
      g.fillRect(0, 0, width, height);
    });
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = total;
    ctx.drawImage(small, 0, 0, width * FOG_DOWNSCALE, height * FOG_DOWNSCALE);
  }

  state() {
    return { rain: this.rain, fog: this.fog, drops: this.count, drift: this.drift };
  }
}
