// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The install card of the login screen: whether this browser has a way to install the game as an app, and which.
// A Chromium browser offers the page its install prompt (beforeinstallprompt) when the deployment can be
// installed; the card shows once it does, and its button asks that prompt. Safari on an iPhone or an iPad has no
// such prompt but a way the client can describe: the install steps (Share, "Add to Home Screen", Add); the other
// browsers there open the page in Safari first, but for Chrome, whose own Share has "Add to Home Screen".
// Everywhere else (Firefox, a Mac's Safari, a Chromium browser that never offers) the card does not show. Nor
// does it in the installed app, nor while "Not now" lasts on the device.
// main.js draws the card and the install steps; this module only knows the browser and keeps "Not now".

export const NOT_NOW_DAYS = 14;           // how long "Not now" puts the card away on the device
const DAY_MS = 24 * 60 * 60 * 1000;
const NOT_NOW_KEY = 'installNotNow';      // in the browser's storage: until when (ms since 1970) it stays away

// Safari says its version and Safari; the browsers built on it there (and the apps that open pages inside
// themselves) add their own name, or leave Safari out.
const SAFARI = /\bVersion\/[\d.]+\b.*\bSafari\//;
const NOT_SAFARI = /\b(CriOS|FxiOS|EdgiOS|OPiOS|OPT|GSA|YaBrowser|DuckDuckGo|Ddg|FBAN|FBAV|FBIOS|Instagram|Line|Snapchat|Twitter|MicroMessenger)\b/;
// The display modes of an installed app (the manifest asks for standalone; a browser may fall back to
// minimal-ui, or draw its own title bar). Not fullscreen: a computer's browser is in it after F11 too.
const INSTALLED_MODES = ['standalone', 'minimal-ui', 'window-controls-overlay'];

/**
 * The install steps for this browser, or null when it has none the client can describe:
 * {device: 'iphone' | 'ipad', browser: 'safari' | 'chrome' | 'other', steps: [{text, icon}]}, each step a text
 * key and the picture drawn beside it ('share', 'addToHomeScreen', 'safari', or null). An iPad's Safari says
 * it is a Mac's, and is told apart by its touch screen.
 */
export function installSteps(nav = globalThis.navigator) {
  const agent = String((nav && nav.userAgent) || '');
  const iphone = /\b(iPhone|iPod)\b/.test(agent);
  const ipad = /\biPad\b/.test(agent) || (/\bMacintosh\b/.test(agent) && Number(nav.maxTouchPoints) > 1);
  if (!iphone && !ipad) return null;
  const device = iphone ? 'iphone' : 'ipad';
  const share = { text: iphone ? 'install.shareIphone' : 'install.shareIpad', icon: 'share' };
  const rest = [{ text: 'install.addToHomeScreen', icon: 'addToHomeScreen' }, { text: 'install.add', icon: null }];
  if (/\bCriOS\//.test(agent)) return { device, browser: 'chrome', steps: [{ text: 'install.shareChrome', icon: 'share' }, ...rest] };
  if (SAFARI.test(agent) && !NOT_SAFARI.test(agent)) return { device, browser: 'safari', steps: [share, ...rest] };
  return { device, browser: 'other', steps: [{ text: 'install.inSafari', icon: 'safari' }, share, ...rest] };
}

/** Whether the page is the installed app: opened from its icon, without the browser's bars. */
export function isInstalledApp(win = globalThis) {
  try {
    if (win.navigator && win.navigator.standalone === true) return true;     // Safari's own sign, on an iPhone
  } catch { /* a browser that refuses the question: not installed */ }
  if (typeof win.matchMedia !== 'function') return false;
  return INSTALLED_MODES.some((mode) => win.matchMedia(`(display-mode: ${mode})`).matches);
}

/** The media queries of the installed app's display modes, to follow a page that becomes it. */
export function installedModeQueries(win = globalThis) {
  return typeof win.matchMedia === 'function' ? INSTALLED_MODES.map((mode) => win.matchMedia(`(display-mode: ${mode})`)) : [];
}

/** "Not now": until when the card stays away on this device. Kept in the browser's storage; where storage is
 *  blocked, for the page only. */
export class InstallNotNow {
  constructor(now = Date.now()) {
    this.until = null;
    try {
      const kept = Number(localStorage.getItem(NOT_NOW_KEY));
      // A time further than NOT_NOW_DAYS ahead (a clock that was ahead then) counts as from now.
      if (Number.isFinite(kept) && kept > 0) this.until = Math.min(kept, now + NOT_NOW_DAYS * DAY_MS);
    } catch { /* storage blocked: nothing kept */ }
  }

  /** Whether the card stays away now. */
  active(now = Date.now()) { return this.until !== null && now < this.until; }

  /** "Not now" chosen: away for NOT_NOW_DAYS from now. */
  choose(now = Date.now()) { this.set(now + NOT_NOW_DAYS * DAY_MS); }

  /** Until when it stays away (ms since 1970), or null to forget it. */
  set(until) {
    this.until = until === null ? null : Number(until);
    try {
      if (this.until === null) localStorage.removeItem(NOT_NOW_KEY);
      else localStorage.setItem(NOT_NOW_KEY, String(this.until));
    } catch { /* storage blocked: for this page only */ }
  }
}

// The install prompt a Chromium browser offers, kept until the card's button asks it: an offer can be asked
// once. The browser's own banner is kept away: the card offers the same, where the person sees it. Listened for
// as this module loads, before anything else of the page, since it may come early.
let offered = null;
let installedHere = false;               // the browser said the app was installed, from this page or another way
let onOffer = () => {};
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    offered = e;
    installedHere = false;               // offered again: the app was removed since
    onOffer();
  });
  window.addEventListener('appinstalled', () => {
    offered = null;
    installedHere = true;
    onOffer();
  });
}

/** The install prompt: whether one is offered now, whether the app was installed, and what to call when either
 *  changes (main.js draws the card again). take() hands the offer over, once. */
export const installPrompt = {
  get offered() { return offered !== null; },
  get installed() { return installedHere; },
  take() { const offer = offered; offered = null; return offer; },
  onChange(callback) { onOffer = callback; },
};
