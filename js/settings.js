// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The settings of the client on this device (the settings window): sound, the volume of the music and of the
// sound effects, and whether names and speech bubbles show over the map. They belong to whoever uses the
// browser, not to an account, and are kept in its storage; where storage is blocked they last for the page.

import { DEFAULT_VOLUMES } from './audio.js';

const KEY = 'settings';

export const DEFAULT_SETTINGS = {
  sound: DEFAULT_VOLUMES.on,       // false: no music and no sound effects
  music: DEFAULT_VOLUMES.music,    // 0 to 100
  effects: DEFAULT_VOLUMES.effects,
  names: true,                     // the names of players and NPCs over the map (the target's always shows)
  bubbles: true,                   // speech bubbles over whoever speaks (the chat keeps the lines anyway)
};

export class Settings {
  constructor() {
    this.values = { ...DEFAULT_SETTINGS };
    try {
      const stored = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (stored && typeof stored === 'object') {
        for (const [name, value] of Object.entries(DEFAULT_SETTINGS)) {
          if (typeof stored[name] === typeof value) this.values[name] = stored[name];
        }
      }
    } catch { /* storage blocked or damaged: the defaults */ }
    for (const name of ['music', 'effects']) {
      this.values[name] = Math.max(0, Math.min(100, Math.round(this.values[name]))) || 0;
    }
  }

  get(name) { return this.values[name]; }

  /** Changes one setting and keeps them all. Returns the value kept (a volume is a whole number 0 to 100). */
  set(name, value) {
    if (!Object.hasOwn(DEFAULT_SETTINGS, name)) return undefined;
    if (typeof DEFAULT_SETTINGS[name] === 'number') value = Math.max(0, Math.min(100, Math.round(Number(value)))) || 0;
    else value = !!value;
    this.values[name] = value;
    try { localStorage.setItem(KEY, JSON.stringify(this.values)); } catch { /* storage blocked: for this page only */ }
    return value;
  }

  all() { return { ...this.values }; }
}
