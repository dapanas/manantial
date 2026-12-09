// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// Diagnostics for tests on devices: sends to the development file server what happens in the browser (errors,
// connection closes, key moments), because a phone or a tablet has no console in sight. It only sends if
// /config.json carries "log"; on a server that does not offer it, it does nothing.
// It never logs passwords.
import { pageVersion } from './version.js';

const sessionTag = Math.random().toString(36).slice(2, 6);
const pending = [];
let target;                       // undefined: not known yet; null: off; text: address

function send(line) {
  try {
    if (!(navigator.sendBeacon && navigator.sendBeacon(target, line))) {
      fetch(target, { method: 'POST', body: line, keepalive: true }).catch(() => {});
    }
  } catch { /* diagnostics must never break the game */ }
}

const RECENT_KEPT = 100;
const recent = [];               // the last lines, for the test API

/** The last lines logged (at most RECENT_KEPT), whether or not they are sent. */
export function recentLines() { return [...recent]; }

export function log(text) {
  const line = `${sessionTag} ${Math.round(performance.now())}ms ${String(text).slice(0, 600)}`;
  recent.push(line);
  if (recent.length > RECENT_KEPT) recent.shift();
  if (target === undefined) { if (pending.length < 50) pending.push(line); } else if (target) send(line);
}

/** Called once the configuration has been read: turns sending on (or off) and flushes what was held. */
export function enable(address) {
  target = address || null;
  if (target) for (const line of pending.splice(0)) send(line);
  pending.length = 0;
}

window.addEventListener('error', (e) => {
  log(`error: ${e.message} @${(e.filename || '').split('/').pop()}:${e.lineno}:${e.colno}`);
});
window.addEventListener('unhandledrejection', (e) => {
  log(`unhandled rejection: ${(e.reason && (e.reason.stack || e.reason.message)) || e.reason}`);
});
window.addEventListener('pagehide', (e) => log(`page leaving (persisted: ${e.persisted})`));
document.addEventListener('visibilitychange', () => log(`visibility: ${document.visibilityState}`));
log(`start ${location.origin}${location.pathname} | ${navigator.userAgent} | screen ${screen.width}x${screen.height} dpr ${window.devicePixelRatio}`
  + ` window ${window.innerWidth}x${window.innerHeight} touch ${navigator.maxTouchPoints}`
  + ` | client version ${pageVersion() || 'none'}`);
