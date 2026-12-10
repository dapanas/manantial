// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// Animated sprites in the XML format of the Mana ecosystem (graphics/sprites/**.xml): imagesets,
// actions (stand, walk, attack, dead…) and one animation per direction.

import { log } from './diagnostics.js';

const SPRITE_DIR = 'graphics/sprites/';
const TILE = 32;

class SpriteDef {
  constructor() {
    this.imagesets = new Map();   // name -> {image, width, height, columns, dx, dy, source}
    this.actions = new Map();     // name -> Map(direction -> {frames: [...], repeats: bool})
  }

  /** The name of the action drawn when `action` is asked: an attack this sprite does not have (attack_bow on a
   *  shirt, for example, or any action a monster's attack names) is drawn as the plain attack; anything else it
   *  lacks, as standing. attack: `action` is a being's attack action, whatever its name (an action whose name
   *  starts with "attack" counts as one too). null: no action. */
  actionShown(action, attack = false) {
    const asAttack = attack || action.startsWith('attack');
    for (const name of [action, asAttack ? 'attack' : null, 'stand', 'default']) {
      if (name !== null && this.actions.has(name)) return name;
    }
    return this.actions.keys().next().value ?? null;
  }

  animation(action, dir, attack = false) {
    const shown = this.actionShown(action, attack);
    const a = shown === null ? null : this.actions.get(shown);
    if (!a) return null;
    return a.get(dir) || a.get('default') || a.get('down') || a.values().next().value || null;
  }
}

async function loadInto(def, resources, file, palettes, variant, visited) {
  if (visited.has(file)) return;
  visited.add(file);
  const root = await resources.xml(SPRITE_DIR + file);
  // A file that holds several variants of one drawing (variants, variant_offset) shifts every frame by the
  // variant asked for.
  const variants = parseInt(root.getAttribute('variants') || '0', 10);
  const shift = variant < variants ? variant * (parseInt(root.getAttribute('variant_offset') || '0', 10) || 0) : 0;
  // First the file's own imagesets and actions; those of an included file only fill in what is missing.
  for (const node of root.children) {
    if (node.tagName === 'imageset') {
      const name = node.getAttribute('name');
      if (def.imagesets.has(name)) continue;
      const width = parseInt(node.getAttribute('width'), 10);
      const height = parseInt(node.getAttribute('height'), 10);
      const image = await resources.dyedImage(node.getAttribute('src'), palettes);
      const imageWidth = image.naturalWidth || image.width;
      def.imagesets.set(name, {
        image, width, height, columns: Math.max(1, Math.floor(imageWidth / width)), source: node.getAttribute('src'),
        dx: parseInt(node.getAttribute('offsetX') || '0', 10), dy: parseInt(node.getAttribute('offsetY') || '0', 10),
      });
    } else if (node.tagName === 'action') {
      const name = node.getAttribute('name');
      if (def.actions.has(name)) continue;
      const imageset = node.getAttribute('imageset');
      const byDirection = new Map();
      for (const anim of node.children) {
        if (anim.tagName !== 'animation') continue;
        const frames = [];
        let repeats = true;
        for (const step of anim.children) {
          const dx = parseInt(step.getAttribute('offsetX') || '0', 10);
          const dy = parseInt(step.getAttribute('offsetY') || '0', 10);
          const ms = parseInt(step.getAttribute('delay') || '0', 10);
          if (step.tagName === 'frame') {
            frames.push({ imageset, index: parseInt(step.getAttribute('index'), 10) + shift, dx, dy, ms });
          } else if (step.tagName === 'sequence') {
            const start = parseInt(step.getAttribute('start'), 10);
            const end = parseInt(step.getAttribute('end'), 10);
            if (!Number.isInteger(start) || !Number.isInteger(end) || Math.abs(end - start) > 1000) continue;
            const sense = end >= start ? 1 : -1;
            for (let i = start; i !== end + sense; i += sense) frames.push({ imageset, index: i + shift, dx, dy, ms });
          } else if (step.tagName === 'end') {
            repeats = false;
          }
        }
        if (frames.length) byDirection.set(anim.getAttribute('direction') || 'default', { frames, repeats });
      }
      if (byDirection.size) def.actions.set(name, byDirection);
    }
  }
  for (const node of root.children) {
    // As in the Mana client, an included file is read without a variant.
    if (node.tagName === 'include') await loadInto(def, resources, node.getAttribute('file'), palettes, 0, visited);
  }
}

const definitions = new Map();

/**
 * reference: "npcs/my-game/shopkeeper.xml" or "model/male.xml|#palette;#palette". variant: which of the
 * drawings of a file that holds several (the variant attribute of <sprite> in the client data).
 */
export function loadSprite(resources, reference, variant = 0) {
  const key = variant ? `${reference}@${variant}` : reference;
  if (!definitions.has(key)) {
    const [file, palettes = ''] = reference.split('|');
    const def = new SpriteDef();
    definitions.set(key, loadInto(def, resources, file, palettes, variant, new Set()).then(() => def));
  }
  return definitions.get(key);
}

/** An instance that animates: it carries the action, the direction and the elapsed time. */
export class Sprite {
  constructor(definition) {
    this.def = definition;
    this.action = 'stand';
    this.dir = 'down';
    this.attack = false;          // the action is an attack action (drawn as the plain attack if it lacks it)
    this._reset();
  }

  _reset() {
    this.shown = this.def.actionShown(this.action, this.attack);   // the action whose animation is drawn
    this.anim = this.def.animation(this.action, this.dir, this.attack);
    this.frame = 0;
    this.time = 0;
    this.finished = false;
  }

  /** Changes action and direction; restarts the animation only if something changed. attack: as restart's. */
  play(action, dir, attack = false) {
    if (action === this.action && dir === this.dir && attack === this.attack) return;
    this.action = action;
    this.dir = dir;
    this.attack = attack;
    this._reset();
  }

  /** Starts the current action over (a new hit, for example). attack: the action is an attack action. */
  restart(action, dir, attack = false) {
    this.action = action;
    this.dir = dir;
    this.attack = attack;
    this._reset();
  }

  /** How long one pass of the animation drawn lasts, in ms (0: it never moves on by itself). */
  passMs() {
    return this.anim ? this.anim.frames.reduce((sum, f) => sum + Math.max(0, f.ms), 0) : 0;
  }

  /** Takes the same action, direction and point of the animation as another sprite (the body). */
  syncWith(other) {
    this.play(other.action, other.dir, other.attack);
    if (this.anim && other.anim && this.anim.frames.length === other.anim.frames.length) {
      this.frame = other.frame;
      this.time = other.time;
      this.finished = other.finished;
    }
  }

  update(ms) {
    const a = this.anim;
    if (!a || a.frames.length < 2 || this.finished) return;
    this.time += ms;
    for (;;) {
      const wait = a.frames[this.frame].ms;
      if (wait <= 0 || this.time < wait) return;
      this.time -= wait;
      if (this.frame + 1 < a.frames.length) this.frame++;
      else if (a.repeats) this.frame = 0;
      else { this.finished = true; return; }
    }
  }

  /** Draws with the centre of the tile at x and the bottom edge of the tile at y (map pixels). */
  draw(ctx, x, y) {
    const a = this.anim;
    if (!a) return;
    const f = a.frames[this.frame];
    const set = this.def.imagesets.get(f.imageset);
    if (!set) return;
    const sx = (f.index % set.columns) * set.width;
    const sy = Math.floor(f.index / set.columns) * set.height;
    ctx.drawImage(set.image, sx, sy, set.width, set.height,
      Math.round(x - set.width / 2 + f.dx + set.dx), Math.round(y - set.height + f.dy + set.dy),
      set.width, set.height);
  }

  /** Box the current frame takes up, relative to the same point as draw(): {x, y, width, height}. */
  bounds() { return this.boundsInto({}); }

  /** The same box written into `out`, which it returns: for what asks every frame and keeps no object. */
  boundsInto(out) {
    const a = this.anim;
    const set = a && this.def.imagesets.get(a.frames[this.frame].imageset);
    if (!set) {
      out.x = -TILE / 2; out.y = -TILE; out.width = TILE; out.height = TILE;
      return out;
    }
    const f = a.frames[this.frame];
    out.x = -set.width / 2 + f.dx + set.dx; out.y = -set.height + f.dy + set.dy;
    out.width = set.width; out.height = set.height;
    return out;
  }

  /** How far sideways from the point of draw() any frame of any of its actions but dead reaches (map pixels): one
   *  value for the whole sprite, as drawingTop. null when the sprite draws nothing now. */
  drawingHalfWidth() {
    if (!this.anim) return null;
    if (this.def.drawingHalfWidth === undefined) this.def.drawingHalfWidth = definitionHalfWidth(this.def);
    return this.def.drawingHalfWidth;
  }

  /** How high above the point of draw() the highest pixel this sprite paints reaches, in any frame of any of its
   *  actions but dead (map pixels, negative upwards): the empty rows a frame has over its drawing do not count.
   *  One value for the whole sprite, so that what sits on it holds still while the being stands, walks, attacks
   *  or turns, as the Mana client keeps its sprite top still (spritedef.cpp, updateMinOffsetY, which looks at the
   *  stand action's offsets only). null when the sprite draws nothing now. */
  drawingTop() {
    if (!this.anim) return null;
    if (this.def.drawingTop === undefined) this.def.drawingTop = definitionTop(this.def);
    return this.def.drawingTop;
  }

  /** The box the painted pixels of every frame of these actions take up, in every direction, relative to the point
   *  of draw() (map pixels): {left, top, right, bottom}, right and bottom just past the last painted pixel. An
   *  action the sprite lacks counts as the one it draws instead (actionShown). One value for the whole sprite, so
   *  that a preview's enlargement stays while it walks or turns; null when it paints nothing in them. */
  paintedBox(actions) {
    const key = actions.join();
    if (!this.def.paintedBoxes) this.def.paintedBoxes = new Map();
    if (!this.def.paintedBoxes.has(key)) this.def.paintedBoxes.set(key, definitionBox(this.def, actions));
    return this.def.paintedBoxes.get(key);
  }
}

/** The box the painted pixels of some actions' frames take up, as Sprite.paintedBox says it; null without frames. */
function definitionBox(def, actions) {
  let box = null;
  const shown = new Set(actions.map((action) => def.actionShown(action)).filter((name) => name !== null));
  for (const action of shown) {
    for (const a of def.actions.get(action).values()) {
      for (const f of a.frames) {
        const set = def.imagesets.get(f.imageset);
        if (!set) continue;
        const left = -set.width / 2 + f.dx + set.dx, top = -set.height + f.dy + set.dy;
        const painted = paintedBox(set, f.index);
        if (!painted) continue;
        const b = { left: left + painted.left, top: top + painted.top, right: left + painted.right, bottom: top + painted.bottom };
        box = box ? { left: Math.min(box.left, b.left), top: Math.min(box.top, b.top), right: Math.max(box.right, b.right),
          bottom: Math.max(box.bottom, b.bottom) } : b;
      }
    }
  }
  return box;
}

/** How far from the point of draw() a sprite definition's frames reach sideways, at most, in any frame of any of its
 *  actions but dead (map pixels): one value for the whole sprite, as definitionTop. A tile's half without frames. */
function definitionHalfWidth(def) {
  let half = null;
  for (const [action, byDirection] of def.actions) {
    if (action === 'dead') continue;
    for (const a of byDirection.values()) {
      for (const f of a.frames) {
        const set = def.imagesets.get(f.imageset);
        if (!set) continue;
        const left = -set.width / 2 + f.dx + set.dx;
        half = Math.max(half ?? 0, -left, left + set.width);
      }
    }
  }
  return half ?? TILE / 2;
}

/** The highest painted pixel of a sprite definition's frames, as Sprite.drawingTop says it. One none of whose
 *  frames paints anything (or whose images cannot be read) counts its frames' tops; one without frames, a tile. */
function definitionTop(def) {
  let top = null, boxTop = null;
  for (const [action, byDirection] of def.actions) {
    if (action === 'dead') continue;                // a dead being carries nothing over it
    for (const a of byDirection.values()) {
      for (const f of a.frames) {
        const set = def.imagesets.get(f.imageset);
        if (!set) continue;
        const frameTop = -set.height + f.dy + set.dy;
        boxTop = boxTop === null ? frameTop : Math.min(boxTop, frameTop);
        const row = paintedBox(set, f.index)?.top ?? null;
        if (row !== null) top = top === null ? frameTop + row : Math.min(top, frameTop + row);
      }
    }
  }
  return top ?? boxTop ?? -TILE;
}

let paintedCanvas = null;        // where a frame is drawn alone to find its painted pixels

/** The box of an imageset's frame that holds its pixels that are not fully transparent, in the frame's own pixels
 *  ({left, top, right, bottom}, right and bottom just past the last painted column and row), kept with the
 *  imageset; null for an empty frame, the whole frame when its image cannot be read (another origin that does not
 *  allow it, said once per imageset in the diagnostics log). */
function paintedBox(set, index) {
  if (!set.paintedBoxes) set.paintedBoxes = new Map();
  if (set.paintedBoxes.has(index)) return set.paintedBoxes.get(index);
  let box = { left: 0, top: 0, right: set.width, bottom: set.height };
  if (!set.unreadable) {
    try {
      if (!paintedCanvas) paintedCanvas = document.createElement('canvas');
      if (paintedCanvas.width < set.width) paintedCanvas.width = set.width;
      if (paintedCanvas.height < set.height) paintedCanvas.height = set.height;
      const c = paintedCanvas.getContext('2d', { willReadFrequently: true });
      c.clearRect(0, 0, set.width, set.height);
      c.drawImage(set.image, (index % set.columns) * set.width, Math.floor(index / set.columns) * set.height,
        set.width, set.height, 0, 0, set.width, set.height);
      const pixels = c.getImageData(0, 0, set.width, set.height).data;
      box = null;
      for (let i = 3; i < pixels.length; i += 4) {
        if (!pixels[i]) continue;
        const x = (i >> 2) % set.width, y = Math.floor((i >> 2) / set.width);
        if (!box) box = { left: x, top: y, right: x + 1, bottom: y + 1 };
        else {
          if (x < box.left) box.left = x;
          if (x + 1 > box.right) box.right = x + 1;
          box.bottom = y + 1;
        }
      }
    } catch (e) {
      // An image of another origin taints the canvas for good: the next frame is read on a fresh one.
      paintedCanvas = null;
      set.unreadable = true;
      log(`sprites: the pixels of ${set.source} cannot be read (${e.name}): its whole frames are counted`);
    }
  }
  set.paintedBoxes.set(index, box);
  return box;
}
