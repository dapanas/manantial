// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The settings of the client on this device (the settings window): sound, the volume of the music and of the
// sound effects, whether names and speech bubbles show over the map, whether the camera is smooth, whether the
// night, the weather, the ambient life and the lively floor items show, whether
// whisper tabs are kept on the device, the zoom step, where the action ring opens, the thumb button's side,
// whether to keep fighting and when the key badges show. They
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
  night: true,                     // the map darkens at night, where the game has a night (night.js)
  weather: true,                   // rain and fog, where the game has weather (weather.js)
  ambientLife: true,               // butterflies, where the game has ambient life (ambient-life.js)
  livelyItems: true,               // the drop arc, the item sparkle and the pick-up flight, where the game has them
  keepWhispers: true,              // the whisper tabs and their lines kept on the device, per account (whispers.js)
  zoomStep: 0,                     // whole steps of zoom over (in) or under (out) the automatic zoom
  actionPlacement: 'ring',         // a target's ring buttons: around it ('ring') or beside the thumb button ('fan')
  thumbSide: 'right',              // the bottom corner of the thumb button: 'right' or 'left'
  keepFighting: true,              // the monster attacked dead, the nearest monster attacking the player is attacked
  keyBadges: 'hover',              // the key badges: 'never', 'hover' (the mouse HUD's keys window, pointer and Tab) or 'always'
};

// The settings that take one of a few words: the words each takes. Until the person chooses, the game file's
// word (setGameDefaults), else the client's.
const CHOICES = { actionPlacement: ['ring', 'fan'], thumbSide: ['right', 'left'], keyBadges: ['never', 'hover', 'always'] };

// The whole numbers a number setting takes: what is asked for or found stored is rounded and kept within them.
// The zoom step's are wider than any screen allows (main.js keeps the zoom within the screen's own limits), so
// a step kept on one screen survives another that allows less.
export const ZOOM_STEPS_IN = 2;
const RANGES = { music: [0, 100], effects: [0, 100], zoomStep: [-10, ZOOM_STEPS_IN] };

function inRange(name, value) {
  const [least, most] = RANGES[name];
  return Math.max(least, Math.min(most, Math.round(Number(value)))) || 0;
}

// Settings that follow the device until the person chooses: what each is worth meanwhile. Asked on every read,
// so a device that changes its mind (the system's "reduce motion" switched) is followed at once.
const reducedMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
const stillDevice = () => !!(reducedMotion && reducedMotion.matches);
const DEVICE_DEFAULTS = {
  smoothCamera: () => !stillDevice(),
  ambientLife: () => !stillDevice(),
  livelyItems: () => !stillDevice(),
};

export class Settings {
  constructor() {
    this.values = { ...DEFAULT_SETTINGS };
    this.chosen = new Set();       // the settings of DEVICE_DEFAULTS and CHOICES the person chose: only those are kept
    this.gameDefaults = {};        // the game file's words for the settings of CHOICES
    try {
      const stored = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (stored && typeof stored === 'object') {
        for (const [name, value] of Object.entries(DEFAULT_SETTINGS)) {
          if (typeof stored[name] !== typeof value) continue;
          if (Object.hasOwn(CHOICES, name) && !CHOICES[name].includes(stored[name])) continue;
          this.values[name] = stored[name];
          this.chosen.add(name);
        }
      }
    } catch { /* storage blocked or damaged: the defaults */ }
    for (const name of Object.keys(RANGES)) this.values[name] = inRange(name, this.values[name]);
  }

  get(name) {
    if (Object.hasOwn(CHOICES, name) && !this.chosen.has(name)) return this.gameDefaults[name] ?? DEFAULT_SETTINGS[name];
    return Object.hasOwn(DEVICE_DEFAULTS, name) && !this.chosen.has(name) ? DEVICE_DEFAULTS[name]() : this.values[name];
  }

  /** The game file's words for the settings of CHOICES (one it does not give, or gives wrong, keeps the client's):
   *  what they are worth until the person chooses. Returns the ones taken. */
  setGameDefaults(words) {
    this.gameDefaults = {};
    for (const [name, allowed] of Object.entries(CHOICES)) {
      if (words && allowed.includes(words[name])) this.gameDefaults[name] = words[name];
    }
    return { ...this.gameDefaults };
  }

  /** Changes one setting and keeps them all. Returns the value kept (a number is a whole one within its range). */
  set(name, value) {
    if (!Object.hasOwn(DEFAULT_SETTINGS, name)) return undefined;
    if (typeof DEFAULT_SETTINGS[name] === 'number') value = inRange(name, value);
    else if (Object.hasOwn(CHOICES, name)) {
      if (!CHOICES[name].includes(value)) return undefined;
    } else value = !!value;
    this.values[name] = value;
    this.chosen.add(name);
    this._keep();
    return value;
  }

  /** Forgets that a setting which follows the device (or the game file) was chosen: it follows it again. */
  forget(name) {
    if (!Object.hasOwn(DEVICE_DEFAULTS, name) && !Object.hasOwn(CHOICES, name)) return;
    this.chosen.delete(name);
    this._keep();
  }

  _keep() {
    const kept = Object.fromEntries(Object.entries(this.values)
      .filter(([name]) => !(Object.hasOwn(DEVICE_DEFAULTS, name) || Object.hasOwn(CHOICES, name)) || this.chosen.has(name)));
    try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch { /* storage blocked: for this page only */ }
  }

  all() { return Object.fromEntries(Object.keys(this.values).map((name) => [name, this.get(name)])); }
}
