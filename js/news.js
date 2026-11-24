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
//   The server chooses that address and the player's browser asks for it: hostNewsFile() says which addresses
//   are asked at all, and whoever serves it sees the player's own address, which the game server behind its
//   bridge does not. A deployment can turn this source off.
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

/** Whether a host name is of the machine itself or of a network of its own, which the public Internet does
 *  not reach: localhost, a name without a dot or under .local, .localhost, .internal, .lan or .home.arpa, and
 *  an address written out that is loopback, private, shared, link-local or unspecified. hostname: as URL gives
 *  it (an IPv4 address in any spelling comes out dotted; an IPv6 one in brackets). A public name that resolves
 *  to such an address is not caught here: a page cannot know what a name resolves to. */
export function isLocalHost(hostname) {
  const name = hostname.toLowerCase().replace(/\.$/, '');
  if (name.startsWith('[')) {
    const address = name.slice(1, -1);
    // Everything but global unicast (2000::/3) is local or special; so is an IPv4 address carried inside one.
    return !/^[23]/.test(address) || /^(2002|64:ff9b):/.test(address) || address.includes('.');
  }
  const ip = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(name);
  if (ip) {
    const [a, b] = [Number(ip[1]), Number(ip[2])];
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
  }
  return !name.includes('.') || /(^|\.)(localhost|local|internal|lan|home\.arpa)$/.test(name);
}

/**
 * The address of news.txt at an update host, as the Mana client builds it (the host without its last slashes,
 * then "/news.txt"); null when the host is not one this client asks. The login server chooses that address, and
 * the browser asks for it from the player's own network, so it must be no more than a place on the public web:
 * an http or https address (https when the page is served so) with no user, password, query or fragment, and
 * no host of the machine itself or of a private network (isLocalHost), unless the page itself is served from
 * such a host (a development machine, a game played inside a home network).
 * page: where the page is served from ({protocol, hostname}), location by default.
 */
export function hostNewsFile(host, page = location) {
  if (typeof host !== 'string' || !/^https?:\/\//i.test(host.trim()) || /[?#\s\\]/.test(host.trim())) return null;
  let url;
  try {
    url = new URL(host.trim());
  } catch {
    return null;
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.hostname) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  if (page.protocol === 'https:' && url.protocol !== 'https:') return null;
  if (isLocalHost(url.hostname) && !isLocalHost(page.hostname)) return null;
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/news.txt`;
  return url.href;
}

/**
 * What a link of the news leads to, when it may be opened: {href, site}, the whole address as the browser will
 * ask for it (not as it was written, and never its label) and the name of its site alone. Only an absolute
 * http or https address, written so (as the Mana client asks, gui/widgets/itemlinkhandler.cpp) and without a
 * user or a password in it; anything else (an item's id, javascript:, data:, ftp:, a path) gives null.
 */
export function linkAddress(target) {
  if (typeof target !== 'string' || !/^https?:\/\//i.test(target.trim())) return null;
  try {
    const url = new URL(target.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    // No user before the site's name: "https://bank.example@other.example/" reads as the first and leads to
    // the second.
    if (!url.hostname || url.username || url.password) return null;
    return { href: url.href, site: url.hostname };
  } catch {
    return null;
  }
}

/**
 * Reads a news file: resolves to its text, or to null when there is none to show (see the top of this file).
 * It never rejects. signal: an AbortSignal that gives up at once (the player went on); it gives up by itself
 * after `wait` ms. No credential and no referrer travel with the request. redirects: false for a file that
 * must be where it was asked for (an update host's: the address asked is the one that was checked).
 */
export async function fetchNews(url, signal = null, { wait = NEWS_WAIT_MS, redirects = true } = {}) {
  const control = new AbortController();
  const stop = () => control.abort();
  const timer = setTimeout(stop, wait);
  if (signal) {
    if (signal.aborted) control.abort();
    else signal.addEventListener('abort', stop, { once: true });
  }
  try {
    const response = await fetch(url, {
      cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: redirects ? 'follow' : 'error',
      signal: control.signal,
    });
    if (!response.ok || !response.body) return null;
    // A page answered in the file's place (a server that answers every path with its front page) is no news.
    // So is a file sent without saying what it is.
    const kind = (response.headers.get('Content-Type') || '').trim().toLowerCase();
    if (!/^text\/plain(\s*;|$)/.test(kind)) return null;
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
  constructor() { this.own = new Map(); }       // what this page set: it holds for the page, whatever the storage keeps

  _stored() {
    try {
      const stored = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
        return Object.fromEntries(Object.entries(stored).filter(([, mark]) => typeof mark === 'string'));
      }
    } catch { /* storage blocked or damaged: nothing kept */ }
    return {};
  }

  /** The mark kept for a server, or null: what this page set, else what the storage holds (another tab's, an
   *  earlier visit's). */
  get(server) {
    if (this.own.has(server)) return this.own.get(server);
    const stored = this._stored();
    return Object.hasOwn(stored, server) ? stored[server] : null;
  }

  /** Keeps a mark for a server (null: none). A storage that is blocked or full keeps it for this page only. */
  set(server, mark) {
    this.own.set(server, mark);
    const stored = this._stored();
    if (mark === null) delete stored[server]; else stored[server] = mark;
    try { localStorage.setItem(KEY, JSON.stringify(stored)); } catch { /* for this page only */ }
  }
}
