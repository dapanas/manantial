// SPDX-License-Identifier: AGPL-3.0-or-later AND GPL-2.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// Translated in part from the Mana client (src/resources/dye.cpp): Copyright (C) 2007-2009 The Mana World
// Development Team, Copyright (C) 2009-2026 The Mana Developers; GPL-2.0-or-later. See CREDITS.md.
// Loads the client data (XML, images), keeps it in memory and applies the dyes of the sprite sheets.
// paletteColor and applyDye translate to JavaScript the dye computation of the Mana client
// (src/resources/dye.cpp), which is distributed under the GNU General Public License, version 2 or later.
// See CREDITS.md.
// The data is served exactly as it is in the client data repo: same paths, same formats.

const CHANNELS = 'RGYBMCWSA';

/** "#rrggbb,rrggbb,…" -> [[r, g, b], …] */
function parsePalette(text) {
  return text.replace(/^#/, '').split(',').map((c) => {
    const n = parseInt(c.trim().slice(0, 6), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  });
}

/** Color of a palette for an intensity from 1 to 255 (same as DyePalette::computeColor in the Mana client). */
function paletteColor(palette, intensity) {
  const last = palette.length;
  const i = Math.floor((intensity * last) / 255);
  const t = (intensity * last) % 255;
  const c2 = palette[t !== 0 ? i : i - 1];
  if (t === 0) return c2;
  const c1 = i > 0 ? palette[i - 1] : [0, 0, 0];
  return [0, 1, 2].map((k) => Math.floor(((255 - t) * c1[k] + t * c2[k]) / 255));
}

/**
 * Matches the channels the sheet declares ("W;B;R") with the palettes its user brings ("#a,b;#c,d;#e").
 * Returns {channel: palette}; a channel without a palette stays undyed.
 */
export function resolveDye(sheetChannels, usePalettes) {
  const dye = {};
  if (!sheetChannels) return dye;
  const palettes = usePalettes ? usePalettes.split(';') : [];
  let next = 0;
  for (const part of sheetChannels.split(';')) {
    if (part.length === 1) {
      if (next < palettes.length && palettes[next]) dye[part] = parsePalette(palettes[next]);
      next++;
    } else if (part[1] === ':') {
      dye[part[0]] = parsePalette(part.slice(2));
    }
  }
  return dye;
}

function applyDye(image, dye) {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  const palettes = CHANNELS.slice(0, 7).split('').map((c) => dye[c] || null);
  if (!palettes.some(Boolean)) return canvas;
  const tables = palettes.map((p) => {
    if (!p) return null;
    const table = new Array(256);
    for (let i = 1; i < 256; i++) table[i] = paletteColor(p, i);
    return table;
  });
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    const r = px[i], g = px[i + 1], b = px[i + 2];
    const max = Math.max(r, g, b);
    if (max === 0) continue;
    const min = Math.min(r, g, b);
    const sum = r + g + b;
    // Only the "pure" colors of a channel are dyed: a grey, or one or two equal components and the rest at zero.
    if (min !== max && (min !== 0 || (sum !== max && sum !== 2 * max))) continue;
    const channel = (r !== 0 ? 1 : 0) | (g !== 0 ? 2 : 0) | (b !== 0 ? 4 : 0);
    const table = tables[channel - 1];
    if (!table) continue;
    const c = table[max];
    px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2];
  }
  ctx.putImageData(data, 0, 0);
  return canvas;
}

export class Resources {
  /** base: address of the data folder, ending in "/". version: the data's version (/config.json's
   *  dataVersion), asked for with every file (?v=), which the file server then lets the browser keep for good;
   *  null: none. */
  constructor(base, version = null) {
    this.base = base;
    this.version = version;
    this.cache = new Map();
  }

  /** The address a file of the data is asked for at. */
  url(path) {
    return this.version ? `${this.base}${path}?v=${encodeURIComponent(this.version)}` : this.base + path;
  }

  _once(key, factory) {
    if (!this.cache.has(key)) {
      const promise = factory();
      promise.catch(() => this.cache.delete(key));
      this.cache.set(key, promise);
    }
    return this.cache.get(key);
  }

  text(path) {
    return this._once('t:' + path, async () => {
      const r = await fetch(this.url(path));
      // The status goes with the error: who asked can tell a file the data does not have from one that did not arrive.
      if (!r.ok) throw Object.assign(new Error(`could not download ${path} (${r.status})`), { status: r.status });
      return r.text();
    });
  }

  xml(path) {
    return this._once('x:' + path, async () => {
      const doc = new DOMParser().parseFromString(await this.text(path), 'application/xml');
      if (doc.querySelector('parsererror')) throw Object.assign(new Error(`${path} is not valid XML`), { invalid: true });
      return doc.documentElement;
    });
  }

  image(path) {
    return this._once('i:' + path, () => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`could not download ${path}`));
      img.src = this.url(path);
    }));
  }

  /** Stops keeping what was read from `path` (its text, XML or image): the next request reads it again. */
  forget(path) {
    for (const kind of ['t:', 'x:', 'i:']) this.cache.delete(kind + path);
  }

  /** Image with its dye applied. source: "graphics/…png" or "graphics/…png|W;B;R"; palettes: "#…;#…" or "". */
  dyedImage(source, palettes) {
    const [path, channels] = source.split('|');
    if (!channels) return this.image(path);
    return this._once(`d:${source}|${palettes}`,
      async () => applyDye(await this.image(path), resolveDye(channels, palettes)));
  }
}
