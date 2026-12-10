// SPDX-License-Identifier: AGPL-3.0-or-later AND GPL-2.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// Translated in part from the Mana client (src/map.cpp, src/resources/mapreader.cpp, src/resources/ambientlayer.cpp and src/simpleanimation.cpp): Copyright (C) 2004-2009 The Mana World
// Development Team, Copyright (C) 2009-2026 The Mana Developers; GPL-2.0-or-later. See CREDITS.md.
// Maps in Tiled format (.tmx) with The Mana World's conventions: tile layers, a "Fringe" layer at the
// height of the beings and a "Collision" layer that is not drawn. The ambient layers follow the Mana client's
// Map::initializeAmbientLayers and AmbientLayer::update and draw; the animated tiles, its readTileAnimation and
// SimpleAnimation::update; the layer masks, Map::setMask.
import { pathSearch } from './path-search.js';

export const TILE = 32;
const CHUNK = 16;                  // tiles per side of each already painted map chunk
export const LIGHT_RADIUS_MOST = 8;   // tiles: the largest radius of a light of the night (night.js)

/** A light's color as a map or the game file writes it ("#rrggbb"), or null. */
export function lightColor(value) {
  return /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toLowerCase() : null;
}

const GID_MASK = 0x1fffffff;       // clears the flip flags
// Gids past the last tileset's first one by more than this are of no tileset (none has that many tiles: 65536 tiles
// of 32 x 32 pixels are an image of 8192 x 8192). What is kept by gid stops there: a damaged map may name gids up to
// GID_MASK, and arrays that long would take from 512 MiB to 4 GiB.
const TILESET_TILES_MOST = 65536;
// Animated tiles whose frame changed at once in a chunk past which the whole chunk is painted again instead of
// each one alone. Measured in a headless Chromium on a Raspberry Pi 5: a tile alone 0.02 to 0.05 ms (a clip and
// every layer's tiles around it), a whole chunk 3 to 6.5 ms; they cost the same at about 100 tiles.
const REPAINT_WHOLE_CHUNK = 96;
// Each chunk kept is a canvas of 512 x 512 pixels, 1 MiB; a large map walked all over would keep over a hundred,
// which a phone's browser may answer by killing the tab. Past CHUNK_BUDGET the least recently drawn are freed,
// except those within NEAR_VIEW tiles of the view: a walk back to where the player just was paints nothing again,
// and at 150 ms a tile 8 tiles are 1.2 s of walking. Painting a chunk again costs 3 to 6.5 ms (see
// REPAINT_WHOLE_CHUNK). The budget follows the view, which the zoom makes larger or smaller: it holds every place of
// chunks within NEAR_VIEW tiles of a view of that size, however it sits on the grid, with those over the beings, and
// CHUNK_SPARE more for those left behind, never under CHUNK_BUDGET. A phone's view at its automatic zoom (12 tiles
// across, 27 down) spans 12 places, 24 chunks: 32, 32 MiB. Zoomed out it grows: the same phone at a zoom of 2 (19 x
// 40 tiles) 48 chunks, at a zoom of 1 (37 x 80) 88; a computer's 1440 x 900 window at 2 (23 x 15) 32. Never over
// CHUNK_BUDGET_MOST (128 MiB), unless the view itself needs more to be drawn at all: past it, only the chunks in
// the view are kept from being freed, and a walk back paints again what it left.
const CHUNK_BUDGET = 32;
const CHUNK_SPARE = 8;
const CHUNK_BUDGET_MOST = 128;
// A view that shrinks (zoomed in) lowers the budget only once it has kept that size for this long: zoomed out
// again meanwhile (a pinch back and forth) nothing is painted again, which would be dozens of chunks in a frame.
const BUDGET_SHRINKS_AFTER_MS = 3000;
const NEAR_VIEW = 8;

function dirOf(path) { return path.slice(0, path.lastIndexOf('/') + 1); }

/** Resolves "../tilesets/x.tsx" against "maps/". */
function joinPath(base, relative) {
  const parts = (base + relative).split('/');
  const out = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.') out.push(p);
  }
  return out.join('/');
}

async function decompress(bytes, format) {
  const decompressor = new DecompressionStream(format === 'gzip' ? 'gzip' : 'deflate');
  const stream = new Blob([bytes]).stream().pipeThrough(decompressor);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The gids of a layer. `met` ({flags: a byte per gid, grown as needed up to limit; past: a set of the gids from
 *  limit on}), if given, gets each gid the layer has: the tilesets a map uses are found from it without another
 *  pass over every tile. */
/** A layer's gids in two bytes each where every one fits (a town of 875 x 806 tiles: 1.4 MB a layer, not 2.8). */
function narrowed(gids) {
  let most = 0;
  for (let i = 0; i < gids.length; i++) if (gids[i] > most) most = gids[i];
  return most < 0x10000 ? Uint16Array.from(gids) : gids;
}

async function readLayer(node, total, met = null) {
  const data = node.querySelector('data');
  const encoding = data.getAttribute('encoding');
  const gids = new Uint32Array(total);
  if (encoding === 'csv') {
    const values = data.textContent.split(',');
    for (let i = 0; i < total; i++) gids[i] = (parseInt(values[i], 10) || 0) & GID_MASK;
  } else if (encoding === 'base64') {
    let bytes = Uint8Array.from(atob(data.textContent.trim()), (c) => c.charCodeAt(0));
    const compression = data.getAttribute('compression');
    if (compression) bytes = await decompress(bytes, compression);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < total; i++) gids[i] = view.getUint32(i * 4, true) & GID_MASK;
  } else {
    throw new Error(`layer "${node.getAttribute('name')}": encoding ${encoding} not supported`);
  }
  if (met) {
    let flags = met.flags, last = 0;
    for (let i = 0; i < total; i++) {
      const gid = gids[i];
      if (gid === last) continue;             // tiles come in runs
      last = gid;
      if (gid >= met.limit) { met.past.add(gid); continue; }
      if (gid >= flags.length) {
        const grown = new Uint8Array(Math.min(met.limit, 2 ** Math.ceil(Math.log2(gid + 1))));
        grown.set(flags);
        flags = grown;
      }
      flags[gid] = 1;
    }
    met.flags = flags;
  }
  return gids;
}

export class GameMap {
  /**
   * Reads a map's files ahead into `resources` (its file and its tilesets' files), without decoding its layers,
   * and tells its tilesets' pictures, to read ahead (resources.image) now or later: a load of it then asks for
   * nothing. At most maxFiles files and pictures in all. Resolves to {files: the paths read, pictures: the
   * pictures' paths}; rejects as a load would.
   */
  static async readAhead(resources, name, maxFiles = Infinity) {
    const path = `maps/${name}.tmx`;
    const root = await resources.xml(path);
    const paths = [path];
    const sources = [...root.querySelectorAll(':scope > tileset')];
    const defs = await Promise.all(sources.map(async (node) => {
      const source = node.getAttribute('source');
      if (!source) return { def: node, base: dirOf(path) };
      const tsxPath = joinPath(dirOf(path), source);
      paths.push(tsxPath);
      return { def: await resources.xml(tsxPath), base: dirOf(tsxPath) };
    }));
    // Past maxFiles, the pictures are not read ahead (the files are small, the pictures are not).
    const pictures = defs.map(({ def }) => def.querySelector('image')?.getAttribute('source'))
      .map((source, i) => (source ? joinPath(defs[i].base, source) : null)).filter(Boolean)
      .slice(0, Math.max(0, maxFiles - paths.length));
    return { files: paths, pictures };
  }

  static async load(resources, name) {
    const path = `maps/${name}.tmx`;
    const root = await resources.xml(path);
    const m = new GameMap();
    m.name = name;
    m.width = parseInt(root.getAttribute('width'), 10);
    m.height = parseInt(root.getAttribute('height'), 10);
    m.title = root.querySelector('properties > property[name="name"]')?.getAttribute('value') || name;
    // The music the map names (a file of the data's music folder), or null.
    m.music = root.querySelector(':scope > properties > property[name="music"]')?.getAttribute('value') || null;
    // A map under a roof or under ground (its property indoor true): no night and no weather there (night.js,
    // weather.js).
    m.indoor = root.querySelector(':scope > properties > property[name="indoor"]')?.getAttribute('value') === 'true';

    m.files = [path];              // the map's files and its tilesets', read through resources
    // Tilesets: each one covers the gids from its firstgid on.
    m.tilesets = [];
    m.animations = new Map();      // gid -> its animation, for the tiles that have one
    m.animationStamp = 0;          // goes up each time an update changes the frame of any animation
    m.tileLights = new Map();      // gid -> {radius, color, flicker}: tiles that are map lights (night.js)
    // The tileset files are asked for all at once: one after another, a town's twenty-odd took as many round
    // trips of the link (seconds over a tunnel). They are taken in the map's order all the same.
    const nodes = [...root.querySelectorAll(':scope > tileset')];
    const sources = nodes.map((node) => node.getAttribute('source'));
    const defs = await Promise.all(nodes.map((node, i) => (sources[i]
      ? resources.xml(joinPath(dirOf(path), sources[i])) : node)));
    for (const [i, node] of nodes.entries()) {
      const def = defs[i];
      let base = dirOf(path);
      if (sources[i]) {
        const tsxPath = joinPath(base, sources[i]);
        m.files.push(tsxPath);
        base = dirOf(tsxPath);
      }
      const image = def.querySelector('image');
      const width = parseInt(def.getAttribute('tilewidth'), 10);
      const height = parseInt(def.getAttribute('tileheight'), 10);
      const tileset = {
        firstGid: parseInt(node.getAttribute('firstgid'), 10),
        name: def.getAttribute('name') || '',
        width, height,
        imagePath: joinPath(base, image.getAttribute('source')),
      };
      m.tilesets.push(tileset);
      // Animated tiles: a <tile> with an <animation> shows other tiles of its tileset in turn, each for its
      // duration in ms (the Mana client's readTileAnimation).
      for (const tile of def.querySelectorAll(':scope > tile')) {
        // A map light (night.js): the tile property light, its radius in tiles; lightColor (#rrggbb, else the
        // theme's --night-light) and lightFlicker (true: a fire's) with it.
        const property = (key) => tile.querySelector(`:scope > properties > property[name="${key}"]`)?.getAttribute('value');
        const light = parseFloat(property('light'));
        if (light > 0) {
          m.tileLights.set(tileset.firstGid + (parseInt(tile.getAttribute('id'), 10) || 0),
            { radius: Math.min(light, LIGHT_RADIUS_MOST), color: lightColor(property('lightColor')), flicker: property('lightFlicker') === 'true' });
        }
        const frames = [...tile.querySelectorAll(':scope > animation > frame')].map((f) => ({
          index: parseInt(f.getAttribute('tileid'), 10) || 0,
          duration: Math.max(0, parseInt(f.getAttribute('duration'), 10) || 0),
        }));
        if (!frames.length) continue;
        const gid = tileset.firstGid + (parseInt(tile.getAttribute('id'), 10) || 0);
        // time: ms into the frame shown; frame: its index; changedAt: the map's animation stamp when it last changed.
        if (!m.animations.has(gid)) m.animations.set(gid, { frames, frame: 0, time: 0, changedAt: 0 });
      }
    }
    m.tilesets.sort((a, b) => a.firstGid - b.firstGid);
    // The gids from here on are of no tileset (TILESET_TILES_MOST).
    m.gidLimit = (m.tilesets.length ? m.tilesets[m.tilesets.length - 1].firstGid : 1) + TILESET_TILES_MOST;

    m.lowerLayers = [];
    m.upperLayers = [];
    m.fringeLayer = null;
    // Each drawn layer's name and mask: it shows while its mask and the map's share a bit (the Mana client's
    // MapLayer mask, from its Mask property, 1 without one); the server changes the map's (setMask).
    m.layerInfo = new Map();       // gids of a drawn layer -> {name, mask}
    m.mask = 1;
    m.blocked = new Uint8Array(m.width * m.height);
    m.chunks = new Map();
    m.kept = 0;                    // chunks kept with a canvas (the others in chunks are null: nothing to paint)
    m.chunkBudget = CHUNK_BUDGET;
    m.nearKept = true;               // the budget holds every chunk near the view (_budgetFor)
    m.smallerSince = null;           // since when the view's budget is smaller than the one kept (page clock)
    m.drawn = 0;                   // how many times the map was drawn: each chunk keeps when it last was
    m.lastView = null;
    // For the test API: chunks painted, freed, most kept at once, and the places painted at least once.
    m.stats = { painted: 0, freed: 0, most: 0, places: new Set() };
    let pastFringe = false;
    const met = { flags: new Uint8Array(Math.min(1024, m.gidLimit)), limit: m.gidLimit, past: new Set() };   // the gids of the layers drawn (readLayer)
    for (const node of root.querySelectorAll(':scope > layer')) {
      const layerName = (node.getAttribute('name') || '').toLowerCase();
      // Narrowed here, before the layer is registered anywhere (layerInfo, lowerLayers…): layerInfo is keyed by the
      // array itself, so a layer narrowed after would no longer be found in it.
      const gids = narrowed(await readLayer(node, m.width * m.height, layerName === 'collision' ? null : met));
      const mask = node.querySelector(':scope > properties > property[name="Mask"]')?.getAttribute('value');
      if (layerName !== 'collision') {
        m.layerInfo.set(gids, { name: node.getAttribute('name') || '', mask: mask == null ? 1 : parseInt(mask, 10) || 0 });
      }
      if (layerName === 'collision') {
        // Free where the server's .wlk is: tmwAthena's tmx_converter.py counts free a gid of 0 and the first
        // gid of any tileset (the collision tileset's tile 0, and, as it does, any other tileset's first tile);
        // every other gid blocks walking (the collision tileset's wall, air and water alike).
        const free = new Set([0, ...m.tilesets.map((tileset) => tileset.firstGid)]);
        for (let i = 0; i < gids.length; i++) m.blocked[i] = free.has(gids[i]) ? 0 : 1;
      } else if (layerName === 'fringe') {
        m.fringeLayer = gids;
        pastFringe = true;
      } else if (pastFringe) {
        m.upperLayers.push(gids);
      } else {
        m.lowerLayers.push(gids);
      }
    }

    m._applyMask();

    // Ambient layers (the Mana client's Map::initializeAmbientLayers): images repeated across the screen over
    // the map (foregroundN or overlayN, N from 0 until one is missing) or under it (backgroundN), each sliding on
    // its own (scrollX, scrollY: pixels per tick of 10 ms) and with the camera (parallax), shown while its mask
    // (1 without one) shares a bit with the map's. Its image is read the first time it shows.
    const properties = new Map();
    for (const node of root.querySelectorAll(':scope > properties > property')) {
      const name = node.getAttribute('name'), value = node.getAttribute('value');
      if (name && value) properties.set(name, value);
    }
    const float = (name) => parseFloat(properties.get(name)) || 0;
    m.resources = resources;
    m.ambientLayers = [];
    m.lastScroll = null;
    const addAmbient = (prefix, kind) => m.ambientLayers.push({
      kind, path: properties.get(`${prefix}image`), parallax: float(`${prefix}parallax`),
      speedX: float(`${prefix}scrollX`) / 10, speedY: float(`${prefix}scrollY`) / 10,
      mask: properties.has(`${prefix}mask`) ? parseInt(properties.get(`${prefix}mask`), 10) || 0 : 1,
      keepRatio: properties.get(`${prefix}keepratio`) === 'true', x: 0, y: 0, image: null, pattern: null, asked: false,
    });
    for (let i = 0; ; i++) {
      if (properties.has(`foreground${i}image`)) addAmbient(`foreground${i}`, 'overlay');
      else if (properties.has(`overlay${i}image`)) addAmbient(`overlay${i}`, 'overlay');
      else break;
    }
    for (let i = 0; properties.has(`background${i}image`); i++) addAmbient(`background${i}`, 'background');

    // The objects the client shows (the Mana client's MapReader::readMap): an effect file played at its place
    // (PARTICLE_EFFECT, the file as its name) and the portals (WARP), which get the portal marker. Each is
    // {file, portal, x, y, width, height} in pixels; an object group's x and y move its objects by whole tiles.
    m.effects = [];
    m.lights = [];                 // map lights of the objects (night.js): {x, y (map pixels), radius, color, flicker, strength}
    const tileWidth = parseInt(root.getAttribute('tilewidth'), 10) || TILE;
    const tileHeight = parseInt(root.getAttribute('tileheight'), 10) || TILE;
    for (const group of root.querySelectorAll(':scope > objectgroup')) {
      const offsetX = (parseInt(group.getAttribute('x'), 10) || 0) * tileWidth;
      const offsetY = (parseInt(group.getAttribute('y'), 10) || 0) * tileHeight;
      for (const object of group.querySelectorAll(':scope > object')) {
        const type = (object.getAttribute('type') || '').toUpperCase();
        const name = object.getAttribute('name') || '';
        const number = (attribute) => parseInt(object.getAttribute(attribute), 10) || 0;
        // A map light (night.js): an object of the type light (class in the maps of Tiled 1.9), lighting from its
        // middle, with its properties radius (tiles, 3 without one), color (#rrggbb, else the theme's
        // --night-light), flicker (true: a fire's) and strength (0 to 1, how much of the night it takes away).
        if ((type || object.getAttribute('class') || '').toUpperCase() === 'LIGHT') {
          const property = (key) => object.querySelector(`:scope > properties > property[name="${key}"]`)?.getAttribute('value');
          const radius = parseFloat(property('radius')), strength = parseFloat(property('strength'));
          // A tile object's place is its bottom left corner; any other's, its top left.
          const top = number('y') + offsetY - (object.hasAttribute('gid') ? number('height') : 0);
          m.lights.push({ x: number('x') + offsetX + number('width') / 2, y: top + number('height') / 2,
            radius: radius > 0 ? Math.min(radius, LIGHT_RADIUS_MOST) : 3, color: lightColor(property('color')),
            flicker: property('flicker') === 'true', strength: strength >= 0 && strength <= 1 ? strength : 1 });
          continue;
        }
        if (type !== 'WARP' && !(type === 'PARTICLE_EFFECT' && name)) continue;
        // A portal's destination, where its object names it (The Mana World's maps write dest_map).
        const dest = type === 'WARP' ? object.querySelector(':scope > properties > property[name="dest_map"]')
          ?.getAttribute('value') || null : null;
        m.effects.push({ file: type === 'WARP' ? null : name, portal: type === 'WARP', x: number('x') + offsetX,
          y: number('y') + offsetY, width: number('width'), height: number('height'), dest });
      }
    }

    // Only the images of the tilesets the map really uses are downloaded.
    const used = new Set();
    for (let gid = 1; gid < met.flags.length; gid++) if (met.flags[gid]) used.add(m._tilesetOf(gid));
    for (const gid of met.past) used.add(m._tilesetOf(gid));
    await Promise.all([...used].filter(Boolean).map(async (c) => {
      c.image = await resources.image(c.imagePath);
      c.columns = Math.max(1, Math.floor(c.image.naturalWidth / c.width));
      c.imageWidth = c.image.naturalWidth;      // its size, counted while a park lets the image go
      c.imageHeight = c.image.naturalHeight;
    }));
    // The largest tile drawn: how far a tile's picture may reach into the tiles beside and above it.
    m.maxTileWidth = Math.max(TILE, ...[...used].filter(Boolean).map((c) => c.width));
    m.maxTileHeight = Math.max(TILE, ...[...used].filter(Boolean).map((c) => c.height));
    return m;
  }

  _shown(gids) { return (this.layerInfo.get(gids).mask & this.mask) !== 0; }

  /**
   * Slides the ambient layers shown: on their own by `ms` and with the camera since the last call (its top
   * left corner in pixels), as AmbientLayer::update; each stays within one repetition of its image.
   */
  updateAmbient(ms, cameraX, cameraY) {
    if (!this.ambientLayers.length) return;
    const last = this.lastScroll || { x: cameraX, y: cameraY };
    const dx = cameraX - last.x, dy = cameraY - last.y;
    this.lastScroll = { x: cameraX, y: cameraY };
    for (const layer of this.ambientLayers) {
      if ((layer.mask & this.mask) === 0) continue;
      if (!layer.asked) {
        layer.asked = true;
        this.resources.image(layer.path).then((image) => { layer.image = image; }).catch(() => {});
      }
      layer.x += dx * layer.parallax - layer.speedX * ms;
      layer.y += dy * layer.parallax - layer.speedY * ms;
      if (layer.image) {
        const w = layer.image.naturalWidth || 1, h = layer.image.naturalHeight || 1;
        layer.x = ((layer.x % w) + w) % w;
        layer.y = ((layer.y % h) + h) % h;
      }
    }
  }

  /**
   * Draws the ambient layers of a kind ('background' or 'overlay') that show, over the whole view (width x
   * height pixels of the art, drawn `zoom` times), as AmbientLayer::draw; one that keeps its ratio is stretched
   * as if the view were 800 x 600. Leaves the context's transform changed.
   */
  drawAmbient(ctx, kind, width, height, zoom) {
    for (const layer of this.ambientLayers) {
      if (layer.kind !== kind || !layer.image || (layer.mask & this.mask) === 0) continue;
      if (!layer.pattern) layer.pattern = ctx.createPattern(layer.image, 'repeat');
      const x = Math.trunc(layer.x), y = Math.trunc(layer.y);
      if (layer.keepRatio) layer.pattern.setTransform(new DOMMatrix([width / 800, 0, 0, height / 600, 0, 0]));
      ctx.setTransform(zoom, 0, 0, zoom, -x * zoom, -y * zoom);
      ctx.fillStyle = layer.pattern;
      ctx.fillRect(0, 0, width + x, height + y);
    }
  }

  /** The layers that show with the map's mask now. */
  _applyMask() {
    this.shownLower = this.lowerLayers.filter((gids) => this._shown(gids));
    this.shownUpper = this.upperLayers.filter((gids) => this._shown(gids));
    this.fringeShown = !!this.fringeLayer && this._shown(this.fringeLayer);
  }

  /**
   * The map's mask, as the server sends it (SMSG_MAP_MASK; the Mana client's Map::setMask): the layers whose
   * mask shares no bit with it are not drawn. Of the chunks kept, only those with a tile of a layer that came
   * or went are painted again (the next time they are drawn); the others stay. A new map starts at 1.
   */
  setMask(mask) {
    if (mask === this.mask) return;
    const before = new Map([...this.layerInfo.keys()].map((gids) => [gids, this._shown(gids)]));
    this.mask = mask;
    this._applyMask();
    const changed = [...before].filter(([gids, shown]) => this._shown(gids) !== shown).map(([gids]) => gids);
    if (!changed.length) return;
    // The minimap image is built again where a layer that came or went paints (where it paints nothing, the
    // image stays as it is).
    if (this._minimap) this._startMinimap(changed);
    for (const [key, chunk] of [...this.chunks]) {
      const [group, cx, cy] = key.split(':');
      const layers = group === 'lower' ? this.lowerLayers : this.upperLayers;
      const { x0, y0, xFrom, x1, y1 } = this._chunkArea(Number(cx), Number(cy));
      const touched = changed.some((gids) => {
        if (!layers.includes(gids)) return false;
        for (let y = y0; y <= y1; y++) {
          for (let x = xFrom; x <= x1; x++) {
            const gid = gids[y * this.width + x];
            if (gid && this._reaches(gid, x, y, x0, y0)) return true;
          }
        }
        return false;
      });
      if (touched) this._freeChunk(key);
      else if (chunk) chunk.layers = group === 'lower' ? this.shownLower : this.shownUpper;
    }
  }

  /** The drawn layers in order, each with its `name`, `mask` and whether it is `shown` now. */
  layers() {
    const all = [...this.lowerLayers, ...(this.fringeLayer ? [this.fringeLayer] : []), ...this.upperLayers];
    return all.map((gids) => ({ ...this.layerInfo.get(gids), shown: this._shown(gids) }));
  }

  _tilesetOf(gid) {
    let chosen = null;
    for (const c of this.tilesets) {
      if (c.firstGid <= gid) chosen = c; else break;
    }
    return chosen;
  }

  /**
   * The whole map in miniature: a canvas with one pixel per tile, of the average color of what is painted on
   * it. The minimap uses it, stretching it without smoothing. It is built by buildMinimap(), a part per frame: the
   * first build shows its rows as they end (the minimap's background where it has not got yet), and while one after
   * a mask change goes on the image still shows the last one.
   */
  minimapImage() {
    if (!this._minimap) this._startMinimap(null);
    return this._minimap.canvas;
  }

  /** Whether the minimap image shows the map as it is now: no build under way. */
  minimapReady() { return !!this._minimap && !this._minimap.job; }

  /**
   * Goes on with the minimap image's build for about `budget` ms (the first call starts it). Each tile's color is
   * worked out in a buffer kept for the map's life, from the average color of each tile of the tilesets, read once
   * for the map; the canvas is given the buffer when the build ends. On a map as large as a whole town (880 x 810
   * tiles, six layers) a whole build is about 150 ms on a Raspberry Pi 5: some fifty frames.
   */
  buildMinimap(budget) {
    if (!this._minimap) this._startMinimap(null);
    const m = this._minimap, job = m.job;
    if (!job) return 0;
    const started = performance.now(), deadline = started + budget;
    const total = this.width * this.height, data = m.image.data;
    const { layers, only } = job;
    let i = job.next, late = false;
    for (; i < total && !late; i++) {
      if ((i & 255) === 0 && performance.now() >= deadline) break;
      if (only) {
        let touched = false;
        for (const layer of only) if (layer[i]) { touched = true; break; }
        if (!touched) continue;
      }
      let r = 29, g = 42, b = 31;                     // the background seen where nothing is painted
      for (const layer of layers) {
        const gid = layer[i];
        if (!gid) continue;
        let known = gid < m.known.length ? m.known[gid] : 0;
        if (known === 0) {
          // A tile not met yet: its color read from its tileset, which takes longer; the slice may end after it.
          known = this._averageColor(gid);
          late = performance.now() >= deadline;
        }
        if (known === 2) continue;
        const cover = m.cover[gid];
        r += (m.r[gid] - r) * cover; g += (m.g[gid] - g) * cover; b += (m.b[gid] - b) * cover;
      }
      const d = i * 4;
      data[d] = r; data[d + 1] = g; data[d + 2] = b; data[d + 3] = 255;
      job.tiles++;
    }
    job.next = i;
    if (i >= total) {
      m.canvas.getContext('2d').putImageData(m.image, 0, 0);
      m.shownRows = this.height;
    } else if (!m.stats.builds) {
      // The first build shows as far as it got: the rows ended since the last slice, a small copy.
      const rows = Math.floor(i / this.width);
      if (rows > m.shownRows) {
        m.canvas.getContext('2d').putImageData(m.image, 0, 0, 0, m.shownRows, this.width, rows - m.shownRows);
        m.shownRows = rows;
      }
    }
    const spent = performance.now() - started;
    m.stats.slices++;
    m.stats.ms += spent;
    m.stats.worstSliceMs = Math.max(m.stats.worstSliceMs, spent);
    if (i >= total) {
      m.stats.tiles = job.tiles;
      m.stats.builds++;
      m.job = null;
    }
    return spent;
  }

  /** Starts a build of the minimap image: of every tile (only null), or of the tiles where one of the layers of
   *  `only` paints. A build under way is started again from the first tile, with its tiles as well. */
  _startMinimap(only) {
    if (!this._minimap) {
      const canvas = document.createElement('canvas');
      canvas.width = this.width;
      canvas.height = this.height;
      const size = 1024;
      this._minimap = { canvas, image: canvas.getContext('2d').createImageData(this.width, this.height), job: null,
        // The average color of each gid: its three channels and how much of the tile it covers, and whether it
        // is worked out (1) or has none (2: nothing painted, or no tileset); where a tile is read from its tileset.
        r: new Float64Array(size), g: new Float64Array(size), b: new Float64Array(size),
        cover: new Float64Array(size), known: new Uint8Array(size), reader: null,
        shownRows: 0,                // rows of the first build already on the canvas
        stats: { builds: 0, slices: 0, ms: 0, worstSliceMs: 0, tiles: 0 } };
    }
    const m = this._minimap;
    if (m.job && (!m.job.only || !only)) only = null;
    else if (m.job) only = [...new Set([...m.job.only, ...only])];
    m.job = { layers: [...this.shownLower, ...(this.fringeShown ? [this.fringeLayer] : []), ...this.shownUpper],
      only, next: 0, tiles: 0 };
    if (!m.stats.builds) m.shownRows = 0;            // a first build started again shows its rows again as they end
    m.stats.slices = 0;
    m.stats.ms = 0;
    m.stats.worstSliceMs = 0;
  }

  /** Works out the average color of the tile `gid` (and how much of it is painted) from its tileset's image: the
   *  tile alone is copied and read, about 0.1 ms (a whole tileset read at once took up to 10 ms of a frame).
   *  Returns 1, or 2 when it has none (a gid of no tileset: nothing is kept for it, and it is asked again). */
  _averageColor(gid) {
    const m = this._minimap;
    if (gid >= this.gidLimit) return 2;               // of no tileset: nothing kept for it
    if (gid >= m.known.length) {
      let size = m.known.length;
      while (size <= gid) size *= 2;
      size = Math.min(size, this.gidLimit);
      for (const name of ['r', 'g', 'b', 'cover']) { const grown = new Float64Array(size); grown.set(m[name]); m[name] = grown; }
      const known = new Uint8Array(size);
      known.set(m.known);
      m.known = known;
    }
    let found = 2;
    const c = this._tilesetOf(gid);
    if (c && c.image) {
      const i = gid - c.firstGid;
      const x0 = (i % c.columns) * c.width;
      // For a tall tile (a tree) what counts is the tile it stands on, which is the bottom one.
      const y0 = Math.floor(i / c.columns) * c.height + Math.max(0, c.height - TILE);
      const width = Math.min(c.width, c.image.naturalWidth - x0), height = Math.min(TILE, c.height, c.image.naturalHeight - y0);
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      if (width > 0 && height > 0) {
        if (!m.reader) m.reader = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        const reader = m.reader;
        if (reader.canvas.width < width || reader.canvas.height < height) {
          reader.canvas.width = Math.max(reader.canvas.width, width);
          reader.canvas.height = Math.max(reader.canvas.height, height);
        }
        reader.clearRect(0, 0, width, height);
        reader.drawImage(c.image, x0, y0, width, height, 0, 0, width, height);
        const data = reader.getImageData(0, 0, width, height).data;
        // Every other pixel of every other row, as the whole tileset was read before.
        for (let y = 0; y < height; y += 2) {
          for (let x = 0; x < width; x += 2) {
            const d = (y * width + x) * 4;
            const alpha = data[d + 3];
            r += data[d] * alpha; g += data[d + 1] * alpha; b += data[d + 2] * alpha;
            a += alpha; n++;
          }
        }
      }
      if (a > 0) {
        m.r[gid] = r / a; m.g[gid] = g / a; m.b[gid] = b / a; m.cover[gid] = a / (255 * n);
        found = 1;
      }
    }
    m.known[gid] = found;
    return found;
  }

  /** The pixels of a tileset's image (for minimapMismatch). */
  static _pixelsOf(c) {
    const canvas = document.createElement('canvas');
    canvas.width = c.image.naturalWidth;
    canvas.height = c.image.naturalHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(c.image, 0, 0);
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  }

  /** For the test API: the minimap image's build ({builds done, and of the last one: slices, ms, worstSliceMs, tiles
   *  worked out}) and whether it is ready. */
  minimapStats() {
    if (!this._minimap) return { ready: false, shownTiles: 0, builds: 0, slices: 0, ms: 0, worstSliceMs: 0, tiles: 0 };
    return { ready: this.minimapReady(), shownTiles: this._minimap.shownRows * this.width, ...this._minimap.stats };
  }

  /**
   * For the test API: how many pixels of the minimap image differ from one built at once, tile by tile, from
   * every layer shown (as the image was built before it was built a part per frame); null while a build goes on.
   */
  minimapMismatch() {
    if (!this.minimapReady()) return null;
    const pixels = new Map(), averages = new Map();
    const average = (gid) => {
      if (averages.has(gid)) return averages.get(gid);
      let color = null;
      const c = this._tilesetOf(gid);
      if (c && c.image) {
        if (!pixels.has(c)) pixels.set(c, GameMap._pixelsOf(c));
        const data = pixels.get(c);
        const i = gid - c.firstGid;
        const x0 = (i % c.columns) * c.width;
        const y0 = Math.floor(i / c.columns) * c.height + Math.max(0, c.height - TILE);
        let r = 0, g = 0, b = 0, a = 0, n = 0;
        for (let y = y0; y < y0 + Math.min(TILE, c.height) && y < data.height; y += 2) {
          for (let x = x0; x < x0 + c.width && x < data.width; x += 2) {
            const d = (y * data.width + x) * 4;
            const alpha = data.data[d + 3];
            r += data.data[d] * alpha; g += data.data[d + 1] * alpha; b += data.data[d + 2] * alpha;
            a += alpha; n++;
          }
        }
        if (a > 0) color = [r / a, g / a, b / a, a / (255 * n)];
      }
      averages.set(gid, color);
      return color;
    };
    const expected = new ImageData(this.width, this.height);
    const layers = [...this.shownLower, ...(this.fringeShown ? [this.fringeLayer] : []), ...this.shownUpper];
    for (let i = 0; i < this.width * this.height; i++) {
      let r = 29, g = 42, b = 31;
      for (const layer of layers) {
        const color = layer[i] ? average(layer[i]) : null;
        if (!color) continue;
        const cover = color[3];
        r += (color[0] - r) * cover; g += (color[1] - g) * cover; b += (color[2] - b) * cover;
      }
      expected.data.set([r, g, b, 255], i * 4);
    }
    const shown = this._minimap.canvas.getContext('2d').getImageData(0, 0, this.width, this.height).data;
    let differ = 0;
    for (let i = 0; i < shown.length; i += 4) {
      if (shown[i] !== expected.data[i] || shown[i + 1] !== expected.data[i + 1] || shown[i + 2] !== expected.data[i + 2]
        || shown[i + 3] !== expected.data[i + 3]) differ++;
    }
    return differ;
  }

  walkable(x, y) {
    return x >= 0 && y >= 0 && x < this.width && y < this.height && this.blocked[y * this.width + x] === 0;
  }

  /**
   * Moves the animated tiles on by `ms`, each on its own clock, as the Mana client's Map::update (a frame of
   * duration 0 holds for good). The chunks that show one catch up when they are next drawn.
   */
  update(ms) {
    if (!this.animations.size) return;
    const stamp = this.animationStamp + 1;
    let changed = false;
    for (const anim of this.animations.values()) {
      const before = anim.frame;
      anim.time += ms;
      for (let f = anim.frames[anim.frame]; f.duration > 0 && anim.time > f.duration; f = anim.frames[anim.frame]) {
        anim.time -= f.duration;
        anim.frame = (anim.frame + 1) % anim.frames.length;
      }
      if (anim.frame !== before) { anim.changedAt = stamp; changed = true; }
    }
    if (changed) this.animationStamp = stamp;
  }

  _drawTile(ctx, gid, x, y) {
    const c = this._tilesetOf(gid);
    if (!c || !c.image) return;
    const anim = this.animations.get(gid);
    const i = anim ? anim.frames[anim.frame].index : gid - c.firstGid;
    // Tiles taller than 32 px rest on the bottom edge of their tile.
    ctx.drawImage(c.image, (i % c.columns) * c.width, Math.floor(i / c.columns) * c.height, c.width, c.height,
      x * TILE, (y + 1) * TILE - c.height, c.width, c.height);
  }

  _drawLayer(ctx, gids, x0, y0, x1, y1) {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const gid = gids[y * this.width + x];
        if (gid) this._drawTile(ctx, gid, x, y);
      }
    }
  }

  /**
   * The layers that do not mix with the beings are painted only once, in chunks of CHUNK x CHUNK tiles, and
   * each frame only copies the chunks in view: a few copies instead of hundreds of tiles. A chunk is
   * {canvas, x0, y0, xFrom, x1, y1, layers, animated, paintedAt, drawnAt}: its first tile, the tiles it paints
   * (xFrom..x1, y0..y1), its animated tiles ({anim, x, y, width, height}), which it paints again, alone, when
   * their frame changes, and when it was last drawn (past CHUNK_BUDGET the least recent are freed).
   */
  /** The tiles a chunk paints: its own, the columns to its left whose wide tiles may reach into it and three rows
   *  below it, whose tall tiles may. {x0, y0, xFrom, x1, y1}, x1 and y1 included. */
  _chunkArea(cx, cy) {
    const x0 = cx * CHUNK, y0 = cy * CHUNK;
    return { x0, y0, xFrom: Math.max(0, x0 - Math.ceil(this.maxTileWidth / TILE) + 1),
      x1: Math.min(this.width - 1, x0 + CHUNK - 1), y1: Math.min(this.height - 1, y0 + CHUNK + 2) };
  }

  /** Whether the picture of the tile `gid` on (x, y) shows inside the chunk whose first tile is (x0, y0). */
  _reaches(gid, x, y, x0, y0) {
    if (x >= x0 && y < y0 + CHUNK) return true;
    const c = this._tilesetOf(gid);
    return !!c && x * TILE + c.width > x0 * TILE && (y + 1) * TILE - c.height < (y0 + CHUNK) * TILE;
  }

  _chunk(group, layers, cx, cy) {
    const key = `${group}:${cx}:${cy}`;
    let chunk = this.chunks.get(key);
    if (chunk === undefined) {
      const { x0, y0, xFrom, x1, y1 } = this._chunkArea(cx, cy);
      let empty = true;
      for (const layer of layers) {
        for (let y = y0; y <= y1 && empty; y++) {
          for (let x = xFrom; x <= x1; x++) {
            const gid = layer[y * this.width + x];
            if (gid && this._reaches(gid, x, y, x0, y0)) { empty = false; break; }
          }
        }
      }
      chunk = null;
      if (!empty) {
        // Room first, so that the budget holds also within the frame that paints several chunks.
        if (this.kept >= this.chunkBudget && this.lastView) this._evict(this.lastView, this.chunkBudget - 1);
        const canvas = document.createElement('canvas');
        canvas.width = CHUNK * TILE;
        canvas.height = CHUNK * TILE;
        const c = canvas.getContext('2d');
        c.translate(-x0 * TILE, -y0 * TILE);
        for (const layer of layers) this._drawLayer(c, layer, xFrom, y0, x1, y1);
        chunk = { canvas, x0, y0, xFrom, x1, y1, layers, animated: [], paintedAt: this.animationStamp };
        this.kept++;
        this.stats.painted++;
        this.stats.places.add(key);
        this.stats.most = Math.max(this.stats.most, this.kept);
        if (this.animations.size) {
          for (const layer of layers) {
            for (let y = y0; y <= y1; y++) {
              for (let x = xFrom; x <= x1; x++) {
                const gid = layer[y * this.width + x];
                const anim = gid && this.animations.get(gid);
                const c = anim && this._tilesetOf(gid);
                // Only those that show inside the chunk: a tile of the extra rows or columns that is not tall or
                // wide enough does not.
                if (c && this._reaches(gid, x, y, x0, y0)) chunk.animated.push({ anim, x, y, width: c.width, height: c.height });
              }
            }
          }
        }
      }
      this.chunks.set(key, chunk);
    }
    return chunk;
  }

  /** Forgets a kept chunk and gives its canvas's memory back at once (a canvas of no size holds none, in browsers
   *  that would otherwise wait for the garbage collector). */
  _freeChunk(key) {
    const chunk = this.chunks.get(key);
    this.chunks.delete(key);
    if (!chunk) return;
    chunk.canvas.width = 0;
    chunk.canvas.height = 0;
    this.kept--;
    this.stats.freed++;
  }

  /**
   * Brings a chunk's animated tiles up to date: each one whose frame changed since it was painted is painted
   * again, with whatever every layer of the chunk has over and under it there (inside a clip of its own
   * rectangle); when that is a large part of the chunk, the whole chunk is painted again instead, which then
   * costs less.
   */
  _repaintAnimated(chunk) {
    const changed = chunk.animated.filter((a) => a.anim.changedAt > chunk.paintedAt);
    chunk.paintedAt = this.animationStamp;
    if (!changed.length) return;
    const c = chunk.canvas.getContext('2d');
    if (changed.length > REPAINT_WHOLE_CHUNK) {
      c.clearRect(chunk.x0 * TILE, chunk.y0 * TILE, CHUNK * TILE, CHUNK * TILE);
      for (const layer of chunk.layers) this._drawLayer(c, layer, chunk.xFrom, chunk.y0, chunk.x1, chunk.y1);
      return;
    }
    for (const a of changed) {
      const left = a.x * TILE, top = (a.y + 1) * TILE - a.height;
      // The tiles whose picture may reach this rectangle: wide ones from the left, tall ones from below.
      const tx0 = Math.max(chunk.xFrom, a.x - Math.ceil(this.maxTileWidth / TILE) + 1);
      const tx1 = Math.min(chunk.x1, Math.floor((left + a.width - 1) / TILE));
      const ty0 = Math.max(chunk.y0, Math.floor(top / TILE));
      const ty1 = Math.min(chunk.y1, a.y + Math.ceil(this.maxTileHeight / TILE) - 1);
      c.save();
      c.beginPath();
      c.rect(left, top, a.width, a.height);
      c.clip();
      c.clearRect(left, top, a.width, a.height);
      for (const layer of chunk.layers) this._drawLayer(c, layer, tx0, ty0, tx1, ty1);
      c.restore();
    }
  }

  _drawChunks(ctx, group, layers, view) {
    if (!layers.length) return;
    for (let cy = Math.floor(view.y0 / CHUNK); cy <= Math.floor(view.y1 / CHUNK); cy++) {
      for (let cx = Math.floor(view.x0 / CHUNK); cx <= Math.floor(view.x1 / CHUNK); cx++) {
        const chunk = this._chunk(group, layers, cx, cy);
        if (!chunk) continue;
        if (chunk.animated.length && chunk.paintedAt !== this.animationStamp) this._repaintAnimated(chunk);
        chunk.drawnAt = this.drawn;
        ctx.drawImage(chunk.canvas, cx * CHUNK * TILE, cy * CHUNK * TILE);
      }
    }
  }

  /**
   * For the test API: how many pixels of the area of tiles x0..x1, y0..y1 the kept chunks show differently from
   * every tile of the layers shown painted there one by one, wide and tall ones from beside and below included:
   * {lower, upper}, for the layers under and over the beings. Paints the chunks it needs, as drawing them would.
   */
  chunkMismatch(x0, y0, x1, y1) {
    const width = (x1 - x0 + 1) * TILE, height = (y1 - y0 + 1) * TILE;
    const surface = () => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const c = canvas.getContext('2d', { willReadFrequently: true });
      c.translate(-x0 * TILE, -y0 * TILE);
      return c;
    };
    const result = {};
    for (const [group, layers] of [['lower', this.shownLower], ['upper', this.shownUpper]]) {
      const kept = surface(), direct = surface();
      for (let cy = Math.floor(y0 / CHUNK); cy <= Math.floor(y1 / CHUNK); cy++) {
        for (let cx = Math.floor(x0 / CHUNK); cx <= Math.floor(x1 / CHUNK); cx++) {
          const chunk = layers.length ? this._chunk(group, layers, cx, cy) : null;
          if (!chunk) continue;
          if (chunk.animated.length && chunk.paintedAt !== this.animationStamp) this._repaintAnimated(chunk);
          kept.drawImage(chunk.canvas, cx * CHUNK * TILE, cy * CHUNK * TILE);
        }
      }
      const xFrom = Math.max(0, x0 - Math.ceil(this.maxTileWidth / TILE) + 1);
      const yTo = Math.min(this.height - 1, y1 + Math.ceil(this.maxTileHeight / TILE) - 1);
      for (const layer of layers) this._drawLayer(direct, layer, xFrom, y0, x1, yTo);
      const a = kept.getImageData(0, 0, width, height).data, b = direct.getImageData(0, 0, width, height).data;
      let differ = 0;
      for (let i = 0; i < a.length; i += 4) {
        if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) differ++;
      }
      result[group] = differ;
    }
    return result;
  }

  /** view: {x0, y0, x1, y1} in tiles, already clipped to the map. drawRow(y) paints the beings of that row. */
  draw(ctx, view, drawRow) {
    const { x0, y0, x1, y1 } = view;
    this.drawn++;
    this.lastView = view;            // before the chunks: those painted now make room away from it
    // The budget of this view's size: at once when it grows; when it shrinks (zoomed in), once it stayed smaller
    // for BUDGET_SHRINKS_AFTER_MS, and then what it no longer covers is freed.
    const budget = this._budgetFor(view), now = performance.now();
    if (budget >= this.chunkBudget) {
      this.chunkBudget = budget;
      this.smallerSince = null;
    } else if (this.smallerSince === null) {
      this.smallerSince = now;
    } else if (now - this.smallerSince >= BUDGET_SHRINKS_AFTER_MS) {
      this.chunkBudget = budget;
      this.smallerSince = null;
      if (this.kept > this.chunkBudget) this._evict(view, this.chunkBudget);
    }
    this._drawChunks(ctx, 'lower', this.shownLower, view);
    // The beings are painted row by row, down to a few tiles below the view: sprites are taller
    // than a tile.
    // A wide fringe tile just left of the view reaches into it.
    const fringeFrom = Math.max(0, x0 - Math.ceil(this.maxTileWidth / TILE) + 1);
    for (let y = y0; y <= Math.min(this.height - 1, y1 + 3); y++) {
      // So do tall ones of the rows just below it, where the beings are painted too.
      if (this.fringeShown) this._drawLayer(ctx, this.fringeLayer, fringeFrom, y, x1, y);
      drawRow(y);
    }
    this._drawChunks(ctx, 'upper', this.shownUpper, view);
  }

  /** Whether anything of this map, as it shows now, can be drawn over a being: a layer over the fringe layer,
   *  or a fringe tile taller than a tile, which reaches up from the rows below. */
  canCover() {
    return this.shownUpper.length > 0 || (this.fringeShown && this.maxTileHeight > TILE);
  }

  /**
   * What is drawn over a being whose sprites take the rectangle (left, top, width, height) of map pixels and
   * that is drawn with the row `row` of the fringe layer: the tiles of the layers over the fringe layer that show,
   * and the fringe tiles of the rows below `row`, which are drawn after it (tall ones reach up into its
   * rectangle: a trunk, a wall). Each one's picture, cut to the rectangle, is added to `out` as four numbers (x,
   * y, width, height), once however many layers have a tile there. Returns how many were added, and says in
   * `coversWhole` whether they take the whole rectangle (told only of tiles no larger than a tile, which never
   * overlap; with a larger one it says no). It asks tile by tile, not pixel by pixel: a tile's picture counts
   * whole, its transparent parts too.
   */
  covering(left, top, width, height, row, out) {
    const start = out.length;
    let area = 0, large = false;
    const right = left + width, bottom = top + height;
    const x0 = Math.max(0, Math.floor(left / TILE) - Math.ceil(this.maxTileWidth / TILE) + 1);
    const x1 = Math.min(this.width - 1, Math.floor((right - 1) / TILE));
    const y0 = Math.max(0, Math.floor(top / TILE));
    const y1 = Math.min(this.height - 1, Math.floor((bottom - 1) / TILE) + Math.ceil(this.maxTileHeight / TILE) - 1);
    const layers = this.shownUpper.length + (this.fringeShown ? 1 : 0);
    for (let l = 0; l < layers; l++) {
      const fringe = l === this.shownUpper.length;
      const gids = fringe ? this.fringeLayer : this.shownUpper[l];
      for (let y = fringe ? Math.max(y0, row + 1) : y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const gid = gids[y * this.width + x];
          if (!gid) continue;
          const c = this._tilesetOf(gid);
          if (!c) continue;
          // The picture of the tile, which rests on the bottom edge of its tile, cut to the rectangle.
          const px0 = Math.max(left, x * TILE), px1 = Math.min(right, x * TILE + c.width);
          const py0 = Math.max(top, (y + 1) * TILE - c.height), py1 = Math.min(bottom, (y + 1) * TILE);
          if (px1 <= px0 || py1 <= py0) continue;
          let known = false;
          for (let i = start; i < out.length && !known; i += 4) {
            known = out[i] === px0 && out[i + 1] === py0 && out[i + 2] === px1 - px0 && out[i + 3] === py1 - py0;
          }
          if (known) continue;
          out.push(px0, py0, px1 - px0, py1 - py0);
          area += (px1 - px0) * (py1 - py0);
          if (c.width > TILE || c.height > TILE) large = true;
        }
      }
    }
    this.coversWhole = !large && area > width * height - 0.5;
    return (out.length - start) / 4;
  }

  /** The chunks the budget keeps for a view of its size (see CHUNK_BUDGET): its `across` and `down` tiles where it
   *  gives them (the screen's, also where the map ends), else those it shows. Sets nearKept: whether the budget
   *  holds every chunk near the view, or only those in it. */
  _budgetFor(view) {
    const across = view.across || view.x1 - view.x0 + 1, down = view.down || view.y1 - view.y0 + 1;
    const places = (tiles, margin) => Math.ceil((tiles + 2 * margin) / CHUNK) + 1;
    const near = 2 * places(across, NEAR_VIEW) * places(down, NEAR_VIEW) + CHUNK_SPARE;
    const inView = 2 * places(across, 0) * places(down, 0);
    this.nearKept = near <= CHUNK_BUDGET_MOST;
    return Math.max(inView, Math.min(CHUNK_BUDGET_MOST, Math.max(CHUNK_BUDGET, near)));
  }

  /** The places of chunks (cx0..cx1, cy0..cy1) within NEAR_VIEW tiles of a view (within the view where the budget
   *  cannot hold those near it). */
  _nearView(view) {
    if (this.nearKept === false) {
      return { cx0: Math.floor(view.x0 / CHUNK), cy0: Math.floor(view.y0 / CHUNK), cx1: Math.floor(view.x1 / CHUNK), cy1: Math.floor(view.y1 / CHUNK) };
    }
    return { cx0: Math.floor(Math.max(0, view.x0 - NEAR_VIEW) / CHUNK), cy0: Math.floor(Math.max(0, view.y0 - NEAR_VIEW) / CHUNK),
      cx1: Math.floor((view.x1 + NEAR_VIEW) / CHUNK), cy1: Math.floor((view.y1 + NEAR_VIEW) / CHUNK) };
  }

  _isNear(chunk, near) {
    const cx = chunk.x0 / CHUNK, cy = chunk.y0 / CHUNK;
    return cx >= near.cx0 && cx <= near.cx1 && cy >= near.cy0 && cy <= near.cy1;
  }

  /** How many chunks kept are near the last view drawn: those the budget never frees (for the test API). */
  chunksNear() {
    if (!this.lastView) return 0;
    const near = this._nearView(this.lastView);
    return [...this.chunks.values()].filter((chunk) => chunk && this._isNear(chunk, near)).length;
  }

  /** Frees the least recently drawn chunks that are not near the view until no more than `most` are kept, if
   *  it can be. */
  _evict(view, most) {
    const near = this._nearView(view);
    const far = [...this.chunks].filter(([, chunk]) => chunk && !this._isNear(chunk, near));
    far.sort((a, b) => a[1].drawnAt - b[1].drawnAt);
    for (const [key] of far) {
      if (this.kept <= most) break;
      this._freeChunk(key);
    }
  }

  /** Bytes the map holds once parked, as kept beside `next` (null: alone): its layers, its collision, and its
   *  tileset and ambient pictures that `next` does not use, decoded (four bytes a pixel; on a town some 40 MB);
   *  `images`: those pictures alone, `allImages`: all its pictures, as beside a map that shares none. */
  keptBytes(next = null) {
    // `held`: what it holds now (once parked with its layers only, its layers and collision and the pictures it
    // kept).
    const layers = [...this.lowerLayers, ...this.upperLayers, ...(this.fringeLayer ? [this.fringeLayer] : [])];
    const decoded = layers.reduce((sum, l) => sum + l.byteLength, 0) + this.blocked.byteLength;
    const shared = new Set(next ? next.picturePaths() : []);
    const pictures = new Map();
    const dropped = new Set();
    for (const t of this.tilesets) {
      if (t.image) pictures.set(t.imagePath, t.image);
      else if (t.dropped) { pictures.set(t.imagePath, { width: t.imageWidth, height: t.imageHeight }); dropped.add(t.imagePath); }
    }
    for (const l of this.ambientLayers) if (l.image) pictures.set(l.path, l.image);
    let images = 0, allImages = 0, held = decoded;
    for (const [path, image] of pictures) {
      const bytes = (image.naturalWidth || image.width || 0) * (image.naturalHeight || image.height || 0) * 4;
      allImages += bytes;
      if (!shared.has(path)) images += bytes;
      if (!dropped.has(path)) held += bytes;
    }
    return { bytes: decoded + images, images, allImages, held };
  }

  /** The paths of the pictures the map draws: its tilesets' and its ambient layers'. */
  picturePaths() {
    return [...this.tilesets.map((t) => t.imagePath), ...this.ambientLayers.map((l) => l.path)];
  }

  /**
   * Left for a smaller map, `next`, and kept to come back to: its chunks and its minimap image freed (they are
   * painted and built again), all else kept, its files too. With `layersOnly`, its pictures that `next` does not
   * use are let go as well (its tilesets keep their sizes, not their images; `resources` forgets them, so the
   * browser can free them): unpark() asks for them again, which the browser's cache answers.
   */
  park(next = null, layersOnly = false) {
    for (const key of [...this.chunks.keys()]) this._freeChunk(key);
    this._freeMinimap();
    this.lastView = null;
    this.parked = layersOnly ? 'layers' : 'whole';
    if (!layersOnly) return;
    const shared = new Set(next ? next.picturePaths() : []);
    for (const t of this.tilesets) {
      if (!t.image || shared.has(t.imagePath)) continue;
      t.image = null;
      t.dropped = true;
      this.resources.forget(t.imagePath);
    }
    for (const l of this.ambientLayers) {
      if (shared.has(l.path)) continue;
      l.image = null;
      l.pattern = null;
      l.asked = false;              // asked for again once drawn
      this.resources.forget(l.path);
    }
  }

  /** Made ready to be played again: the pictures park() let go read again (resources.image: from the browser's
   *  cache, where the data is kept for good). Rejects as a load would. */
  async unpark() {
    await Promise.all(this.tilesets.filter((t) => t.dropped).map(async (t) => {
      t.image = await this.resources.image(t.imagePath);
      t.dropped = false;
    }));
    this.parked = null;
  }

  /** The paths it holds now: its files and the pictures it has (not those a park with its layers only let go). */
  heldPaths() {
    return [...this.files, ...this.tilesets.filter((t) => !t.dropped).map((t) => t.imagePath),
      ...this.ambientLayers.filter((l) => l.image || !this.parked).map((l) => l.path)];
  }

  /** Whether the minimap image is held (for the test API: a parked map holds none). */
  holdsMinimap() { return !!this._minimap; }

  _freeMinimap() {
    if (this._minimap) { this._minimap.canvas.width = 0; this._minimap.canvas.height = 0; }
    this._minimap = null;
  }

  /**
   * Gives back what only this map held, once it is left for `next` (null: for none): its chunks and minimap at
   * once, its ambient layers' images, and, from what `resources` keeps for the life of the page, the files and
   * images of the map, its tilesets and its ambient layers that `next` does not use (those it uses are not read
   * again). The map is not drawn after this.
   */
  release(next) {
    for (const key of [...this.chunks.keys()]) this._freeChunk(key);
    this._freeMinimap();
    for (const layer of this.ambientLayers) { layer.image = null; layer.pattern = null; }
    const own = (map) => [...map.files, ...map.tilesets.map((t) => t.imagePath), ...map.ambientLayers.map((l) => l.path)];
    const kept = new Set(next ? own(next) : []);
    for (const path of own(this)) if (!kept.has(path)) this.resources.forget(path);
  }

  /**
   * The path the server walks a being along from origin to destination (origin not included): its own search,
   * translated in path-search.js. [] on the same tile; null where the server finds none (farther than its 48
   * steps, or round more than its search looks at).
   */
  serverPath(origin, destination) {
    return pathSearch((x, y) => this.walkable(x, y), origin.x, origin.y, destination.x, destination.y);
  }

  /**
   * How many steps of `path` (from origin, origin not included) a leg takes: up to `most`, the longest whose last
   * tile the server's own search finds its way to from origin (serverPath), looked for down by 8 and then up
   * within those 8 (the lengths it takes need not be all those below one it takes: this finds a long one, in
   * some ten searches at most); 0 when it finds none. The same leg asked again is answered from the last time.
   */
  legOf(origin, path, most) {
    const longest = Math.min(most, path.length);
    const end = path[path.length - 1];
    const key = `${origin.x},${origin.y}>${end.x},${end.y}|${longest}`;
    if (this._legKey === key) return this._legSteps;     // the same leg asked again (a finger that guides)
    const takes = (steps) => this.serverPath(origin, path[steps - 1]) !== null;
    let steps = 0;
    if (takes(longest)) steps = longest;
    else {
      // Down by 8 until a length the server takes, then up again within those 8: some ten searches, not forty.
      let found = 0;
      for (let k = longest - 8; k > 0 && !found; k -= 8) if (takes(k)) found = k;
      if (!found) for (let k = Math.min(7, longest - 1); k > 0 && !found; k--) if (takes(k)) found = k;
      steps = found;
      for (let k = Math.min(found + 7, longest - 1); found && k > found; k--) if (takes(k)) { steps = k; break; }
    }
    this._legKey = key;
    this._legSteps = steps;
    return steps;
  }

  /**
   * Path of tiles from origin (not included) to destination, or until within `near` tiles of it
   * (to approach a being that stands on a blocked tile). 8 neighbours, without cutting corners, like the
   * server's search. Returns null if there is no path within the radius.
   */
  findPath(origin, destination, near = 0, radius = 48) {
    const arrives = (x, y) => Math.max(Math.abs(x - destination.x), Math.abs(y - destination.y)) <= near;
    if (arrives(origin.x, origin.y)) return [];
    const width = this.width;
    const key = (x, y) => y * width + x;
    const previous = new Map([[key(origin.x, origin.y), -1]]);
    const queue = [[origin.x, origin.y]];
    let goal = -1;
    for (let i = 0; i < queue.length && goal < 0; i++) {
      const [x, y] = queue[i];
      // First the four sides and then the diagonals: the paths come out straighter.
      for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (Math.abs(nx - origin.x) > radius || Math.abs(ny - origin.y) > radius) continue;
        const k = key(nx, ny);
        if (previous.has(k) || !this.walkable(nx, ny)) continue;
        if (dx && dy && !(this.walkable(x + dx, y) && this.walkable(x, y + dy))) continue;
        previous.set(k, key(x, y));
        if (arrives(nx, ny)) { goal = k; break; }
        queue.push([nx, ny]);
      }
    }
    if (goal < 0) return null;
    const steps = [];
    for (let k = goal; previous.get(k) !== -1; k = previous.get(k)) steps.push({ x: k % width, y: Math.floor(k / width) });
    return steps.reverse();
  }

  /** Walkable tile nearest to `destination` (itself if walkable), searching up to `radius` tiles away. */
  nearestWalkable(destination, radius = 3) {
    if (this.walkable(destination.x, destination.y)) return destination;
    let best = null;
    let bestD = Infinity;
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const x = destination.x + dx, y = destination.y + dy;
        const d = dx * dx + dy * dy;
        if (d < bestD && this.walkable(x, y)) { best = { x, y }; bestD = d; }
      }
    }
    return best;
  }
}
