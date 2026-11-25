// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The client version and the version check. The file server (tools/serve.py) writes the version of the client
// files it serves into the page (<meta name="client-version">) and serves the client's code, style sheet and
// languages under versioned addresses (v/<version>/js/main.js…), so a new version is loaded at new addresses that
// no browser has kept. A page that stays open asks the file server, now and then, which version it serves now
// (`version`, never kept by the browser); when it is another, the caller decides what to do (main.js: reload by
// itself outside the game, the new version card in it).
// A page served by another web server, without that meta, has no version and never asks.

export const VERSION_CHECK_MS = 5 * 60 * 1000;   // between two checks while the page shows
const VERSION_FORM = /^[0-9a-f]{6,40}$/;

/** The client version the page was served with, or null. */
export function pageVersion(doc = globalThis.document) {
  const meta = doc && doc.querySelector('meta[name="client-version"]');
  const value = meta ? (meta.getAttribute('content') || '').trim() : '';
  return VERSION_FORM.test(value) ? value : null;
}

/**
 * Asks the file server which client version it serves: at start(), whenever the page shows again (visibility,
 * a page brought back from the browser's memory), and every `every` ms while it shows. onOther(version) is
 * called after each check whose answer is not the page's own version. One question at a time; a server that
 * does not know `version` (a 404) ends the checks.
 */
export class VersionCheck {
  constructor(own, { onOther, every = VERSION_CHECK_MS, fetcher = (...a) => fetch(...a), address = 'version' } = {}) {
    this.own = own;
    this.onOther = onOther;
    this.every = every;
    this.fetcher = fetcher;
    this.address = address;
    this.served = own;          // the version the last answer gave
    this.checks = 0;            // answers received, for the test API
    this.asking = false;
    this.stopped = !own;
    this.timer = null;
    this.onShown = () => { if (!globalThis.document || globalThis.document.visibilityState !== 'hidden') this.check(); };
  }

  start() {
    if (this.stopped) return;
    globalThis.document.addEventListener('visibilitychange', this.onShown);
    globalThis.addEventListener('pageshow', (e) => { if (e.persisted) this.onShown(); });
    this.check();
    this.schedule();
  }

  /** A new time between checks (the test API's, to see one sooner); the next comes after it. */
  setEvery(ms) {
    this.every = ms;
    this.schedule();
  }

  schedule() {
    clearInterval(this.timer);
    if (this.stopped) return;
    this.timer = setInterval(() => {
      if (!globalThis.document || globalThis.document.visibilityState !== 'hidden') this.check();
    }, this.every);
  }

  async check() {
    if (this.stopped || this.asking) return;
    this.asking = true;
    let text = null;
    try {
      const response = await this.fetcher(this.address, { cache: 'no-store' });
      if (response.status === 404) { this.stop(); return; }
      if (response.ok) text = (await response.text()).trim();
    } catch { /* offline, or the server restarting: the next check asks again */ } finally {
      this.asking = false;
    }
    if (!text || !VERSION_FORM.test(text)) return;
    this.checks++;
    this.served = text;
    if (text !== this.own && this.onOther) this.onOther(text);
  }

  stop() {
    this.stopped = true;
    clearInterval(this.timer);
  }
}
