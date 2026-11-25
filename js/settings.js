// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The settings of the client on this device (the settings window): sound, the volume of the music and of the
// sound effects, whether names and speech bubbles show over the map, whether the camera is smooth, and whether
// whisper tabs are kept on the device. They
// belong to whoever uses the browser, not to an account, and are kept in its storage; where storage is blocked
// they last for the page.

import { DEFAULT_VOLUMES } from './audio.js';

const KEY = 'settings';

export const DEFAULT_SETTINGS = {
  sound: DEFAULT_VOLUMES.on,       // false: no music and no sound effects
  music: DEFAULT_VOLUMES.music,    // 0 to 100
  effects: DEFAULT_VOLUMES.effects,
  names: true,                     // the names of players and NPCs over the map (the target's always shows)
  bubbles: true,                   // speech bubbles over whoever speaks (the chat keeps the lines anyway)
  smoothCamera: true,              // the camera follows with a soft delay and shakes on death (false: glued)
  keepWhispers: true,              // the whisper tabs and their lines kept on the device, per account (whispers.js)
};

// Settings that follow the device until the person chooses: what each is worth meanwhile. Asked on every read,
// so a device that changes its mind (the system's "reduce motion" switched) is followed at once.
const reducedMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
const DEVICE_DEFAULTS = {
  smoothCamera: () => !(reducedMotion && reducedMotion.matches),
};

export class Settings {
  constructor() {
    this.values = { ...DEFAULT_SETTINGS };
    this.chosen = new Set();       // the settings of DEVICE_DEFAULTS the person chose: only those are kept
    try {
      const stored = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (stored && typeof stored === 'object') {
        for (const [name, value] of Object.entries(DEFAULT_SETTINGS)) {
          if (typeof stored[name] !== typeof value) continue;
          this.values[name] = stored[name];
          this.chosen.add(name);
        }
      }
    } catch { /* storage blocked or damaged: the defaults */ }
    for (const name of ['music', 'effects']) {
      this.values[name] = Math.max(0, Math.min(100, Math.round(this.values[name]))) || 0;
    }
  }

  get(name) {
    return Object.hasOwn(DEVICE_DEFAULTS, name) && !this.chosen.has(name) ? DEVICE_DEFAULTS[name]() : this.values[name];
  }

  /** Changes one setting and keeps them all. Returns the value kept (a volume is a whole number 0 to 100). */
  set(name, value) {
    if (!Object.hasOwn(DEFAULT_SETTINGS, name)) return undefined;
    if (typeof DEFAULT_SETTINGS[name] === 'number') value = Math.max(0, Math.min(100, Math.round(Number(value)))) || 0;
    else value = !!value;
    this.values[name] = value;
    this.chosen.add(name);
    this._keep();
    return value;
  }

  /** Forgets that a setting which follows the device was chosen: it follows the device again. */
  forget(name) {
    if (!Object.hasOwn(DEVICE_DEFAULTS, name)) return;
    this.chosen.delete(name);
    this._keep();
  }

  _keep() {
    const kept = Object.fromEntries(Object.entries(this.values)
      .filter(([name]) => !Object.hasOwn(DEVICE_DEFAULTS, name) || this.chosen.has(name)));
    try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch { /* storage blocked: for this page only */ }
  }

  all() { return Object.fromEntries(Object.keys(this.values).map((name) => [name, this.get(name)])); }
}
