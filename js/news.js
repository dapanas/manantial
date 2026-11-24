// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The news: the text a game, or a server, has for whoever logs in. The Mana client downloads news.txt from the
// server's update host and shows it in its updater window before the character selection
// (gui/updaterwindow.cpp); this client has nothing to update, and reads only the news:
//
// - from the news file the game file names ("news", a path inside the game's folder), served with the game's
//   own files; a server of the server list may name its own in /config.json ("news", a path of the page's
//   server);
// - or else, when neither names one, from news.txt at the update host the login server announces
//   (SMSG_UPDATE_HOST), as the Mana client. That is another site's file: it arrives only when that site allows
//   the page to read it (Access-Control-Allow-Origin) and, for a page served over https, is served over https.
//
// Whatever goes wrong (no file, a refusal, another kind of file, too large, too slow) there is no news, and
// nothing is said: the login goes on. The text is never trusted: this file only reads and cuts it, and the page
// shows it through text nodes (text-codes.js), never as markup.

export const NEWS_MAX_BYTES = 64 * 1024;   // a larger file is no news
export const NEWS_MAX_ROWS = 400;          // rows shown: the rest is left out
export const NEWS_ROW_MAX = 2000;          // characters of a row shown: the rest is left out
export const NEWS_WAIT_MS = 4000;          // how long the file has to arrive whole

/** The address of a game's news file: a path inside the game's folder, as its game file names it; null when it
 *  names none, or something else than a plain path. */
export function gameNewsFile(path) {
  if (typeof path !== 'string' || !/^[\w./-]+$/.test(path) || path.includes('..') || path.startsWith('/')) return null;
  return new URL(`game/${path}`, document.baseURI).href;
}

/** The address of a news file a server of /config.json names: one of the page's own server, or null. */
export function ownNewsFile(path) {
  if (typeof path !== 'string' || !path.trim()) return null;
  try {
    const url = new URL(path.trim(), document.baseURI);
    return url.origin === location.origin && /^https?:$/.test(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** The address of news.txt at an update host, as the Mana client builds it (the host without its last
 *  slashes, then "/news.txt"); null when the host is no http or https address. */
export function hostNewsFile(host) {
  if (typeof host !== 'string') return null;
  const address = linkAddress(`${host.trim().replace(/\/+$/, '')}/news.txt`);
  return address && address.href;
}

/**
 * What a link of the news leads to, when it may be opened: {href, site}, the whole address as the browser will
 * ask for it (not as it was written, and never its label) and the name of its site alone. Only an absolute
 * http or https address, written so (as the Mana client asks, gui/widgets/itemlinkhandler.cpp); anything else
 * (an item's id, javascript:, data:, ftp:, a path) gives null.
 */
export function linkAddress(target) {
  if (typeof target !== 'string' || !/^https?:\/\//i.test(target.trim())) return null;
  try {
    const url = new URL(target.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname) return null;
    return { href: url.href, site: url.hostname };
  } catch {
    return null;
  }
}

/**
 * Reads a news file: resolves to its text, or to null when there is none to show (see the top of this file).
 * It never rejects. signal: an AbortSignal that gives up at once (the player went on); it gives up by itself
 * after NEWS_WAIT_MS. No credential and no referrer travel with the request.
 */
export async function fetchNews(url, signal = null, wait = NEWS_WAIT_MS) {
  const control = new AbortController();
  const stop = () => control.abort();
  const timer = setTimeout(stop, wait);
  if (signal) {
    if (signal.aborted) control.abort();
    else signal.addEventListener('abort', stop, { once: true });
  }
  try {
    const response = await fetch(url, {
      cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'follow', signal: control.signal,
    });
    if (!response.ok || !response.body) return null;
    // A page answered in the file's place (a server that answers every path with its front page) is no news.
    const kind = (response.headers.get('Content-Type') || '').toLowerCase();
    if (kind && !kind.startsWith('text/plain')) return null;
    if (Number(response.headers.get('Content-Length')) > NEWS_MAX_BYTES) { control.abort(); return null; }
    const reader = response.body.getReader();
    const parts = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > NEWS_MAX_BYTES) { control.abort(); return null; }
      parts.push(value);
    }
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const part of parts) { bytes.set(part, at); at += part.length; }
    const text = new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '');
    return text.trim() ? text : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', stop);
  }
}

/** The rows of a news text, as the Mana client's updater window takes them: one per line, a line that holds
 *  nothing but spaces being an empty row. No more than NEWS_MAX_ROWS, none longer than NEWS_ROW_MAX. */
export function newsRows(text) {
  const rows = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n', NEWS_MAX_ROWS);
  return rows.map((row) => (row.trim() ? [...row].slice(0, NEWS_ROW_MAX).join('') : ''));
}

/** A mark of a news text, short enough to keep: two texts with the same mark are taken for the same news. */
export function newsMark(text) {
  let a = 0x811c9dc5, b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    a = Math.imul(a ^ unit, 0x01000193);
    b = Math.imul(b + unit, 0x85ebca6b) ^ (b >>> 13);
  }
  return `${text.length}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}

const KEY = 'news';

/** The news each server's players read on this browser: the mark of the last text they went on from, by the
 *  server's name. Kept in the browser's storage; where that is blocked, for the page. */
export class NewsRead {
  constructor() { this.marks = {}; }

  /** What the storage holds now (another tab may have gone on from the news meanwhile), or else what this
   *  page remembers. */
  _load() {
    try {
      const stored = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
        this.marks = Object.fromEntries(Object.entries(stored).filter(([, mark]) => typeof mark === 'string'));
      }
    } catch { /* storage blocked or damaged: what this page remembers */ }
  }

  get(server) {
    this._load();
    return Object.hasOwn(this.marks, server) ? this.marks[server] : null;
  }

  set(server, mark) {
    this._load();
    if (mark === null) delete this.marks[server]; else this.marks[server] = mark;
    try { localStorage.setItem(KEY, JSON.stringify(this.marks)); } catch { /* storage blocked: for this page only */ }
  }
}
