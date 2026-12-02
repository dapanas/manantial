// SPDX-License-Identifier: AGPL-3.0-or-later AND GPL-2.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// Translated in part from the Mana client (src/particle.cpp, src/particleengine.cpp, src/rotationalparticle.cpp, src/resources/particleeffectdef.cpp and Being::fireMissile of src/being.cpp): Copyright (C) 2006-2009 The Mana World
// Development Team, Copyright (C) 2009-2026 The Mana Developers; GPL-2.0-or-later. See CREDITS.md.
// Particle engine. It reads the same effect files as the Mana client (graphics/particles/*.xml) and moves them
// by the same rules: it is a JavaScript translation of src/particle.cpp, src/particleengine.cpp,
// src/rotationalparticle.cpp and src/resources/particleeffectdef.cpp of the Mana client, which is distributed
// under the GNU General Public License, version 2 or later. See CREDITS.md.
//
// An effect is a list of root particles. Each particle may carry emitters, which every tick spawn new
// particles with position, direction, power, gravity, lifetime and transparency taken from ranges (and which in
// turn may carry emitters). The space is the map's: x to the right, y downwards, z upwards; on screen a
// particle is drawn at (x, y - z).
//
// A particle may chase a target particle: it accelerates towards it (acceleration) and dies on reaching it
// (die-distance), as the particles an emitter spawns do towards their parent, and a missile towards the target
// its victim carries (setDestination). A rotation particle shows the frame of its animation that points where
// it flies.

const TICK_MS = 10;                    // the Mana client advances the logic 100 times per second
const SIN45 = 0.7071067811865476;
const DEG_RAD_FACTOR = Math.PI / 180;
const PARTICLE_SKY = 800;              // height at which a particle is given up as lost
const MAX_PARTICLES = 500;             // particles alive at once; past the limit the emitters spawn no more
// Root particles of what each blow starts (its missile and target, its hit effect) alive at once: past it, a
// blow starts none. Frames stop in a tab in the background while the connection still delivers every blow, and
// they would pile up; so none starts either once the engine has not run for STALLED_MS.
const MAX_FLEETING_ROOTS = 200;
// What a blow starts lives this many ticks at most (5 s): an effect file whose root particle has no lifetime would
// otherwise last for ever on the being it was started on, and take the room of every blow after it. A missile
// keeps its own 9 s (addMissile).
const FLEETING_LIFETIME = 500;
const STALLED_MS = 1000;
const ALIVE = 0, DEAD_TIMEOUT = 1, DEAD_FLOOR = 2, DEAD_SKY = 4, DEAD_IMPACT = 8, DEAD_OTHER = 16, DEAD_LONG_AGO = 128;
const NO_DEF = { image: null, animation: null, rotation: null, deathEffect: null, emitters: [] };

/** An emitter property: a random value between min and max, plus an optional oscillation over time. */
class ParticleEmitterProp {
  constructor(min, max = min) {
    this.minVal = min;
    this.maxVal = max;
    this.changeFunc = null;
    this.changeAmplitude = 0;
    this.changePeriod = 0;
    this.changePhase = 0;
  }

  copy() { return Object.assign(new ParticleEmitterProp(0), this); }

  scale(factor) {
    this.minVal *= factor;
    this.maxVal *= factor;
    this.changeAmplitude *= factor;
    return this;
  }

  value(tick, integer = false) {
    let v = this.minVal + (this.maxVal - this.minVal) * Math.random();
    if (this.changeFunc && this.changePeriod > 0) {
      const f = ((tick + this.changePhase) % this.changePeriod) / this.changePeriod;
      if (this.changeFunc === 'sine') v += Math.sin(Math.PI * 2 * f) * this.changeAmplitude;
      else if (this.changeFunc === 'saw') v += this.changeAmplitude * f * 2 - this.changeAmplitude;
      else if (this.changeFunc === 'triangle') v += f < 0.5 ? this.changeAmplitude - f * this.changeAmplitude * 4 : this.changeAmplitude * -3 + f * this.changeAmplitude * 4;
      else if (this.changeFunc === 'square') v += f < 0.5 ? this.changeAmplitude : -this.changeAmplitude;
    }
    return integer ? Math.trunc(v) : v;
  }
}

const CHANGE_FUNCS = { saw: 'saw', sawtooth: 'saw', sine: 'sine', sinewave: 'sine', triangle: 'triangle', square: 'square' };

function readFloat(node, name, fallback) {
  const text = node.getAttribute(name);
  const n = text === null ? NaN : parseFloat(text);
  return Number.isNaN(n) ? fallback : n;
}

function readParticleEmitterProp(node, fallback) {
  const base = readFloat(node, 'value', fallback);
  const p = new ParticleEmitterProp(readFloat(node, 'min', base), readFloat(node, 'max', base));
  p.changeFunc = CHANGE_FUNCS[node.getAttribute('change-func')] || null;
  p.changeAmplitude = readFloat(node, 'change-amplitude', 0);
  p.changePeriod = Math.trunc(readFloat(node, 'change-period', 0));
  p.changePhase = Math.trunc(readFloat(node, 'change-phase', 0));
  return p;
}

function readDeathEffect(node) {
  const flag = (name, fallback) => {
    const v = node.getAttribute(name);
    return v === null ? fallback : v !== 'false' && v !== '0';
  };
  return {
    effect: node.textContent.trim(),
    conditions: (flag('on-floor', true) ? DEAD_FLOOR : 0) | (flag('on-sky', true) ? DEAD_SKY : 0)
      | (flag('on-other', false) ? DEAD_OTHER : 0) | (flag('on-impact', true) ? DEAD_IMPACT : 0)
      | (flag('on-timeout', true) ? DEAD_TIMEOUT : 0),
  };
}

/** A particle's animation: {image, width, height, frames: [{index, delay}], total}. Times are in ms. */
function readAnimation(node, loadImage) {
  const animation = { image: null, width: Math.trunc(readFloat(node, 'width', 0)), height: Math.trunc(readFloat(node, 'height', 0)), frames: [], total: 0 };
  loadImage(node.getAttribute('imageset'), (img) => { animation.image = img; });
  for (const child of node.children) {
    const delay = Math.max(1, readFloat(child, 'delay', 100));
    if (child.tagName === 'frame') {
      animation.frames.push({ index: Math.trunc(readFloat(child, 'index', 0)), delay });
    } else if (child.tagName === 'sequence') {
      const start = Math.trunc(readFloat(child, 'start', 0)), end = Math.trunc(readFloat(child, 'end', start));
      for (let i = start; start <= end ? i <= end : i >= end; i += start <= end ? 1 : -1) animation.frames.push({ index: i, delay });
    }
  }
  animation.total = animation.frames.reduce((sum, f) => sum + f.delay, 0);
  return animation.frames.length && animation.width && animation.height ? animation : null;
}

function readEmitter(node, loadImage, onRootParticle) {
  const def = {
    image: null, animation: null, rotation: null, deathEffect: null, emitters: [],
    posX: new ParticleEmitterProp(0), posY: new ParticleEmitterProp(0), posZ: new ParticleEmitterProp(0),
    angleHorizontal: new ParticleEmitterProp(0), angleVertical: new ParticleEmitterProp(0),
    power: new ParticleEmitterProp(0), gravity: new ParticleEmitterProp(0), randomness: new ParticleEmitterProp(0),
    bounce: new ParticleEmitterProp(0), follow: false, momentum: new ParticleEmitterProp(1),
    lifetime: new ParticleEmitterProp(-1), fadeOut: new ParticleEmitterProp(0), fadeIn: new ParticleEmitterProp(0),
    output: new ParticleEmitterProp(1), outputPause: new ParticleEmitterProp(0),
    startDelay: new ParticleEmitterProp(0), alpha: new ParticleEmitterProp(1),
    acceleration: new ParticleEmitterProp(0), dieDistance: new ParticleEmitterProp(0),
  };
  let hasStartDelay = false;
  for (const child of node.children) {
    if (child.tagName === 'property') {
      const name = child.getAttribute('name');
      if (name === 'position-x') def.posX = readParticleEmitterProp(child, 0);
      else if (name === 'position-y') def.posY = readParticleEmitterProp(child, 0).scale(SIN45);
      else if (name === 'position-z') def.posZ = readParticleEmitterProp(child, 0).scale(SIN45);
      else if (name === 'image') { if (!def.image) { def.image = { img: null }; loadImage(child.getAttribute('value'), (img) => { def.image.img = img; }); } }
      else if (name === 'horizontal-angle') def.angleHorizontal = readParticleEmitterProp(child, 0).scale(DEG_RAD_FACTOR);
      else if (name === 'vertical-angle') def.angleVertical = readParticleEmitterProp(child, 0).scale(DEG_RAD_FACTOR);
      else if (name === 'power') def.power = readParticleEmitterProp(child, 0);
      else if (name === 'gravity') def.gravity = readParticleEmitterProp(child, 0);
      else if (name === 'randomnes' || name === 'randomness') def.randomness = readParticleEmitterProp(child, 0);
      else if (name === 'bounce') def.bounce = readParticleEmitterProp(child, 0);
      else if (name === 'lifetime') { def.lifetime = readParticleEmitterProp(child, 0); def.lifetime.minVal += 1; }
      else if (name === 'output') { def.output = readParticleEmitterProp(child, 0); def.output.maxVal += 1; }   // the max is included
      else if (name === 'output-pause') def.outputPause = readParticleEmitterProp(child, 0);
      else if (name === 'start-delay') { def.startDelay = readParticleEmitterProp(child, 0); hasStartDelay = true; }
      else if (name === 'momentum') def.momentum = readParticleEmitterProp(child, 1);
      else if (name === 'acceleration') def.acceleration = readParticleEmitterProp(child, 0);
      else if (name === 'die-distance') def.dieDistance = readParticleEmitterProp(child, 0);
      else if (name === 'fade-out') def.fadeOut = readParticleEmitterProp(child, 0);
      else if (name === 'fade-in') def.fadeIn = readParticleEmitterProp(child, 0);
      else if (name === 'alpha') def.alpha = readParticleEmitterProp(child, 1);
      else if (name === 'follow-parent') def.follow = child.getAttribute('value') !== 'false' && child.getAttribute('value') !== '0';
    } else if (child.tagName === 'emitter') {
      def.emitters.push(readEmitter(child, loadImage, false));
    } else if (child.tagName === 'animation') {
      def.animation = def.animation || readAnimation(child, loadImage);
    } else if (child.tagName === 'rotation') {
      def.rotation = def.rotation || readAnimation(child, loadImage);
    } else if (child.tagName === 'deatheffect') {
      def.deathEffect = readDeathEffect(child);
    }
  }
  // The emitters of a root particle wait out a pause before starting; nested ones start right away.
  if (!hasStartDelay && onRootParticle) def.startDelay = def.outputPause;
  return def;
}

class ParticleEmitter {
  /** target: the particle what it spawns chases, if they accelerate (the Mana client's ParticleEmitter mTarget).
   *  rotation: degrees added to the horizontal angle of what it spawns, and handed down to their emitters (an
   *  effect turned to where a being faces, ParticleEmitter mRotation). */
  constructor(def, target, rotation = 0) {
    this.def = def;
    this.target = target;
    this.rotation = rotation;
    this.outputPauseLeft = def.startDelay.value(0, true);
    // Its own area and output, which a map object may change (adjustSize); the rest is the definition's.
    this.posX = def.posX;
    this.posY = def.posY;
    this.output = def.output;
  }

  /**
   * Spreads what it spawns over a w x h area of pixels, with as many particles per area as before
   * (ParticleEmitter::adjustSize); an emitter of no area keeps its own. The Mana client keeps the output in whole
   * numbers, so a portal of one tile ends up spawning nothing there; here it keeps its fraction, and so its density.
   */
  adjustSize(w, h) {
    if (!w || !h) return;
    const oldArea = Math.trunc(this.posX.maxVal - this.posX.minVal) * Math.trunc(this.posY.maxVal - this.posY.minVal);
    if (!oldArea) return;
    this.posX = Object.assign(this.posX.copy(), { minVal: 0, maxVal: w });
    this.posY = Object.assign(this.posY.copy(), { minVal: 0, maxVal: h });
    const factor = (w * h) / oldArea;
    this.output = Object.assign(this.output.copy(), { minVal: this.output.minVal * factor, maxVal: this.output.maxVal * factor });
  }

  createParticles(tick, engine) {
    if (this.outputPauseLeft > 0) { this.outputPauseLeft--; return []; }
    const d = this.def;
    this.outputPauseLeft = d.outputPause.value(tick, true);
    const created = [];
    for (let i = this.output.value(tick, true); i > 0; i--) {
      if (engine.particleCount >= MAX_PARTICLES) break;
      const p = new Particle(d, engine, this.target, this.rotation);
      p.x = this.posX.value(tick); p.y = this.posY.value(tick); p.z = d.posZ.value(tick);
      const h = d.angleHorizontal.value(tick) + this.rotation * DEG_RAD_FACTOR;
      const v = d.angleVertical.value(tick), power = d.power.value(tick);
      p.vx = Math.cos(h) * Math.cos(v) * power;
      p.vy = Math.sin(h) * Math.cos(v) * power;
      p.vz = Math.sin(v) * power;
      p.randomness = d.randomness.value(tick, true);
      p.gravity = d.gravity.value(tick);
      p.bounce = d.bounce.value(tick);
      p.follow = d.follow;
      p.setDestination(this.target, d.acceleration.value(tick), d.momentum.value(tick));
      p.setDieDistance(d.dieDistance.value(tick));
      p.lifetimeLeft = d.lifetime.value(tick, true);
      p.fadeOut = d.fadeOut.value(tick, true);
      p.fadeIn = d.fadeIn.value(tick, true);
      p.alpha = d.alpha.value(tick);
      created.push(p);
    }
    return created;
  }
}

class Particle {
  /**
   * def: what a root particle and one spawned by an emitter share (image, animation, emitters, death effect).
   * target: the particle that what its emitters spawn chases; without one, the particle itself (Particle::create).
   * rotation: the degrees its emitters turn what they spawn by (ParticleEmitter).
   */
  constructor(def, engine, target = null, rotation = 0) {
    this.def = def;
    this.x = 0; this.y = 0; this.z = 0;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.lifetimeLeft = -1;        // ticks it has left; -1 = forever
    this.lifetimePast = 0;
    this.fadeOut = 0; this.fadeIn = 0; this.alpha = 1;
    this.gravity = 0; this.bounce = 0; this.randomness = 0; this.momentum = 1;
    this.follow = false;
    this.target = null;            // the particle it chases, and how fast it turns towards it
    this.acceleration = 0;
    this.invDieDistance = -1;      // 1 / the distance to the target at which it dies (-1: never)
    this.alive = ALIVE;
    this.diedOf = ALIVE;           // what ended it (DEAD_IMPACT: it reached its target), once it is dead
    this.autoDelete = true;        // false on a root that someone controls (for example, attached to a character)
    this.paused = false;           // true: its emitters spawn nothing for now (a map's effect far off screen)
    this.allowSizeAdjust = false;  // its effect file lets a map object give its emitters an area (size-adjustable)
    this.childEmitters = def.emitters.map((e) => new ParticleEmitter(e, target || this, rotation));
    this.childParticles = [];
    engine.particleCount++;
  }

  isAlive() { return this.alive === ALIVE; }

  /** Makes it chase a target: accel, pixels per tick added towards it each tick; momentum, what is kept of its speed. */
  setDestination(target, accel, momentum) {
    this.target = target;
    this.acceleration = accel;
    this.momentum = momentum;
  }

  /** It dies once that close to its target (0: never, as 1 / 0 never compares smaller). */
  setDieDistance(distance) { this.invDieDistance = 1 / distance; }

  /** Advances one tick. Returns false when nothing is left of it or of its children. */
  update(engine) {
    if (this.lifetimeLeft === 0 && this.alive === ALIVE) this.alive = DEAD_TIMEOUT;
    const x0 = this.x, y0 = this.y, z0 = this.z;
    if (this.alive === ALIVE) {
      if (this.momentum !== 1) { this.vx *= this.momentum; this.vy *= this.momentum; this.vz *= this.momentum; }
      if (this.target && this.acceleration !== 0) {
        // Towards the target, with x measured as the screen shows it (Particle::update).
        const dx = (this.x - this.target.x) * SIN45, dy = this.y - this.target.y, dz = this.z - this.target.z;
        const inverse = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (this.invDieDistance > 0 && inverse > this.invDieDistance) this.alive = DEAD_IMPACT;
        if (Number.isFinite(inverse)) {
          const factor = inverse * this.acceleration;
          this.vx -= dx * factor; this.vy -= dy * factor; this.vz -= dz * factor;
        }
      }
      if (this.randomness > 0) {
        const rand2 = this.randomness * 2;
        this.vx += (Math.floor(Math.random() * rand2) - this.randomness) / 1000;
        this.vy += (Math.floor(Math.random() * rand2) - this.randomness) / 1000;
        this.vz += (Math.floor(Math.random() * rand2) - this.randomness) / 1000;
      }
      this.vz -= this.gravity;
      this.x += this.vx;
      this.y += this.vy * SIN45;
      this.z += this.vz * SIN45;
      if (this.lifetimeLeft > 0) this.lifetimeLeft--;
      this.lifetimePast++;
      if (this.z < 0) {
        if (this.bounce > 0) {
          this.z *= -this.bounce;
          this.vx *= this.bounce; this.vy *= this.bounce; this.vz *= -this.bounce;
        } else {
          this.alive = DEAD_FLOOR;
        }
      } else if (this.z > PARTICLE_SKY) {
        this.alive = DEAD_SKY;
      }
      for (const emitter of this.paused ? [] : this.childEmitters) {
        for (const created of emitter.createParticles(this.lifetimePast, engine)) {
          created.x += this.x; created.y += this.y; created.z += this.z;
          this.childParticles.push(created);
        }
      }
    }
    if (this.alive !== ALIVE && this.alive !== DEAD_LONG_AGO) {
      const deathEffect = this.def.deathEffect;
      if (deathEffect && deathEffect.effect && (this.alive & deathEffect.conditions)) engine.addEffect(deathEffect.effect, this.x, this.y, this.z);
      this.diedOf = this.alive;
      this.alive = DEAD_LONG_AGO;
      engine.particleCount--;
    }
    const dx = this.x - x0, dy = this.y - y0, dz = this.z - z0;
    for (let i = this.childParticles.length - 1; i >= 0; i--) {
      const child = this.childParticles[i];
      if (child.follow) { child.x += dx; child.y += dy; child.z += dz; }
      if (!child.update(engine)) this.childParticles.splice(i, 1);
    }
    return this.alive === ALIVE || this.childParticles.length > 0 || !this.autoDelete;
  }

  /** Moves the particle (and the children that follow it): so an effect goes along with a walking character. */
  moveTo(x, y) {
    const dx = x - this.x, dy = y - this.y;
    if (!dx && !dy) return;
    this.x = x; this.y = y;
    for (const child of this.childParticles) if (child.follow) child.moveBy(dx, dy);
  }

  moveBy(dx, dy) {
    this.x += dx; this.y += dy;
    for (const child of this.childParticles) if (child.follow) child.moveBy(dx, dy);
  }

  /**
   * Of a rotation particle, the frame that points where it flies: the turn is cut into as many equal parts as
   * frames, the first centred on straight down the screen (RotationalParticle::update).
   */
  _rotationIndex(animation) {
    let angle = Math.atan2(this.vx, this.vy);
    if (angle < 0) angle += 2 * Math.PI;
    return Math.round(angle / (2 * Math.PI / animation.frames.length)) % animation.frames.length;
  }

  /** The picture a rotation particle shows now, as its index in the image sheet; null for any other. */
  rotationFrame() {
    const rotation = this.def.rotation;
    return rotation && !this.def.image ? rotation.frames[this._rotationIndex(rotation)].index : null;
  }

  /** A map object's area for its emitters, if its effect file allows it (Particle::adjustEmitterSize). */
  adjustEmitterSize(w, h) {
    if (!this.allowSizeAdjust) return;
    for (const emitter of this.childEmitters) emitter.adjustSize(w, h);
  }

  /** How many particles of it and its children are alive. */
  liveCount() {
    let n = this.alive === DEAD_LONG_AGO ? 0 : 1;
    for (const child of this.childParticles) n += child.liveCount();
    return n;
  }

  /** Lets it die: it spawns no more particles and disappears once the remaining ones fade out. */
  kill() {
    if (this.alive === ALIVE) this.alive = DEAD_OTHER;
    this.autoDelete = true;
  }

  draw(ctx, ms) {
    if (this.alive === ALIVE) {
      let alpha = this.alpha;
      if (this.lifetimeLeft > -1 && this.lifetimeLeft < this.fadeOut) alpha *= this.lifetimeLeft / this.fadeOut;
      if (this.lifetimePast < this.fadeIn) alpha *= this.lifetimePast / this.fadeIn;
      const image = this.def.image && this.def.image.img;
      const rotation = !image && this.def.rotation && this.def.rotation.image ? this.def.rotation : null;
      const animation = rotation || this.def.animation;
      if (alpha > 0.01 && (image || (animation && animation.image))) {
        ctx.globalAlpha = Math.min(1, alpha);
        if (image) {
          const width = image.naturalWidth || image.width, height = image.naturalHeight || image.height;
          ctx.drawImage(image, Math.trunc(this.x) - (width >> 1), Math.trunc(this.y) - Math.trunc(this.z) - (height >> 1));
        } else {
          let frame = animation.frames[0];
          if (rotation) {
            frame = animation.frames[this._rotationIndex(animation)];
          } else {
            let t = (this.lifetimePast * TICK_MS) % animation.total;
            for (const f of animation.frames) { if (t < f.delay) { frame = f; break; } t -= f.delay; }
          }
          const sheet = animation.image;
          const columns = Math.max(1, Math.floor((sheet.naturalWidth || sheet.width) / animation.width));
          ctx.drawImage(sheet, (frame.index % columns) * animation.width, Math.floor(frame.index / columns) * animation.height,
            animation.width, animation.height, Math.trunc(this.x) - (animation.width >> 1),
            Math.trunc(this.y) - Math.trunc(this.z) - (animation.height >> 1), animation.width, animation.height);
        }
      }
    }
    for (const child of this.childParticles) child.draw(ctx, ms);
  }
}

export class Particles {
  /** resources: the client's loader (XML and dyed images). */
  constructor(resources) {
    this.resources = resources;
    this.particles = [];           // root particles
    this.particleCount = 0;
    this.effects = new Map();      // file -> promise of [{dx, dy, dz, lifetime, def}]
    this.tickRemainder = 0;
    this.fleeting = new Set();     // the roots started by blows (addEffect's fleeting, addMissile)
    this.lastUpdate = performance.now();
  }

  /** Whether `count` more fleeting roots may start now: under the cap, and the engine ran within STALLED_MS. */
  roomForFleeting(count) {
    return performance.now() - this.lastUpdate <= STALLED_MS && this.fleeting.size + count <= MAX_FLEETING_ROOTS;
  }

  /** Reads an effect file (and its images) only once. */
  load(file) {
    if (!this.effects.has(file)) {
      const promise = (async () => {
        const [path, dyePalettes] = file.split('|');
        const root = await this.resources.xml(path);
        const pending = [];
        // An image may ask for a dye ("path.png|W:#ff0000,ffffff"); the effect's applies if the image has none.
        const loadImage = (source, onLoad) => {
          if (!source) return;
          pending.push(this.resources.dyedImage(source, dyePalettes || '').then(onLoad).catch(() => {}));
        };
        const particles = [];
        for (const node of root.children) {
          if (node.tagName !== 'particle') continue;
          const def = { image: null, animation: null, rotation: null, deathEffect: null, emitters: [] };
          for (const child of node.children) {
            if (child.tagName === 'image') { def.image = { img: null }; loadImage(child.textContent.trim(), (img) => { def.image.img = img; }); }
            else if (child.tagName === 'animation') def.animation = def.animation || readAnimation(child, loadImage);
            else if (child.tagName === 'rotation') def.rotation = def.rotation || readAnimation(child, loadImage);
            else if (child.tagName === 'emitter') def.emitters.push(readEmitter(child, loadImage, true));
            else if (child.tagName === 'deatheffect') def.deathEffect = readDeathEffect(child);
          }
          particles.push({ dx: readFloat(node, 'position-x', 0), dy: readFloat(node, 'position-y', 0),
            dz: readFloat(node, 'position-z', 0), lifetime: Math.trunc(readFloat(node, 'lifetime', -1)), def,
            sizeAdjustable: (node.getAttribute('size-adjustable') ?? 'false') !== 'false' });
        }
        await Promise.all(pending);
        return particles;
      })();
      promise.catch(() => this.effects.delete(file));
      this.effects.set(file, promise);
    }
    return this.effects.get(file);
  }

  /**
   * Starts an effect at a point of the map (in pixels). Returns a promise of its root particles: they can be
   * moved with moveTo(x, y) and switched off with kill(). An effect without a lifetime of its own lasts until
   * it is killed. fleeting: what a blow starts, refused (no roots) without room (roomForFleeting), and ended
   * after FLEETING_LIFETIME ticks at most. rotation:
   * degrees the effect is turned by, as the Mana client turns a monster's attack effect to where it faces
   * (ParticleEngine::addEffect): every emitter's horizontal angle, down to the emitters of what they spawn.
   */
  async addEffect(file, x, y, z = 0, fleeting = false, extra = 0, rotation = 0) {
    // Judged when the blow comes, and again once the file is read (frames run meanwhile).
    if (fleeting && !this.roomForFleeting(1 + extra)) return [];
    let defs;
    try { defs = await this.load(file); } catch { return []; }
    if (fleeting && (!defs.length || !this.roomForFleeting(defs.length + extra))) return [];
    const roots = defs.map((p) => {
      const root = new Particle(p.def, this, null, rotation);
      root.x = x + p.dx; root.y = y + p.dy; root.z = z + p.dz;
      root.lifetimeLeft = fleeting && (p.lifetime < 0 || p.lifetime > FLEETING_LIFETIME) ? FLEETING_LIFETIME : p.lifetime;
      root.allowSizeAdjust = p.sizeAdjustable;
      return root;
    });
    this.particles.push(...roots);
    if (fleeting) for (const root of roots) this.fleeting.add(root);
    return roots;
  }

  /**
   * A particle that only marks a place, drawn as nothing: what a missile chases (being.cpp fireMissile). It lasts
   * `lifetime` ticks; whoever carries it moves it.
   */
  addTarget(x, y, z, lifetime) {
    const target = new Particle(NO_DEF, this);
    target.x = x; target.y = y; target.z = z;
    target.lifetimeLeft = lifetime;
    this.particles.push(target);
    return target;
  }

  /**
   * A missile, as the Mana client fires one (being.cpp, fireMissile): the effect starts at the attacker and its
   * last root particle chases a target particle 32 pixels above the victim (moved with the victim by whoever
   * carries it, for up to 10 s), at 7 pixels a tick with no momentum, dying 8 pixels from it or after 9 s. The
   * other roots of the file, if any, play where it starts, on their own, as there. Returns {missile, target,
   * roots: every root it started}, or null when the file has no particle or there is no room (roomForFleeting).
   */
  async addMissile(file, from, to) {
    const roots = await this.addEffect(file, from.x, from.y, 0, true, 1);
    if (!roots.length) return null;
    // Other blows' particles may have taken the room meanwhile (each await lets them in): checked again.
    if (!this.roomForFleeting(1)) { this.remove(roots); return null; }
    const missile = roots[roots.length - 1];
    const target = this.addTarget(to.x, to.y, 32, 1000);
    this.fleeting.add(target);
    missile.setDestination(target, 7, 0);
    missile.setDieDistance(8);
    missile.lifetimeLeft = 900;
    return { missile, target, roots: [...roots, target] };
  }

  update(ms) {
    // The logic runs in fixed ticks, as in the Mana client; if the tab was asleep it does not try to catch up.
    // At most 10 ticks a frame: back from a background tab nothing runs a burst of catch-up ticks.
    this.lastUpdate = performance.now();
    this.tickRemainder = Math.min(this.tickRemainder + ms, 10 * TICK_MS);
    while (this.tickRemainder >= TICK_MS) {
      this.tickRemainder -= TICK_MS;
      for (let i = this.particles.length - 1; i >= 0; i--) {
        if (this.particles[i].update(this)) continue;
        this.fleeting.delete(this.particles[i]);
        this.particles.splice(i, 1);
      }
    }
  }

  draw(ctx) {
    if (!this.particles.length) return;
    for (const root of this.particles) root.draw(ctx);
    ctx.globalAlpha = 1;
  }

  /** Takes root particles away at once, with everything they spawned (a map's effects on leaving it). A root
   *  taken away counts as dead (DEAD_OTHER), so whoever watches it (a missile in flight) sees it gone. */
  remove(roots) {
    for (const root of roots) {
      const i = this.particles.indexOf(root);
      if (i < 0) continue;
      this._drop(root);
      this.particles.splice(i, 1);
    }
  }

  /** Takes away at once every root particle but those of `kept` (a Set): what was on the map left behind. */
  keepOnly(kept) {
    this.particles = this.particles.filter((root) => kept.has(root) || (this._drop(root), false));
  }

  _drop(root) {
    this.particleCount -= root.liveCount();
    this.fleeting.delete(root);
    if (root.alive === ALIVE) root.diedOf = DEAD_OTHER;
    root.alive = DEAD_LONG_AGO;
  }

  clear() {
    this.particles.length = 0;
    this.particleCount = 0;
    this.fleeting.clear();
  }
}
