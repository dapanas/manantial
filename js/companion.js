// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// Companion pages: pages of the game's own, served under the same address as the client, that the client shows
// in the companion panel without leaving the game. The Mana client has nothing like them: a link of a text
// there is an item's, or an address its handler gives the system's browser (gui/widgets/itemlinkhandler.cpp).
//
// - The game file declares its companion prefixes ("companionPages": ["/board/"]): a game that declares none has
//   no companion pages.
// - A companion link is a link of an NPC's text whose target is a path under one of them, with its query and
//   its fragment if any: "@@/board/write?topic=3#r=123-456-789|the notice board@@". Anything else that is not
//   an item's or a monster's link shows its label alone, as before.
// - The page is shown in a frame that may run scripts and send forms and nothing else: it gets an origin of its
//   own, so it reads neither what the client keeps in the browser nor the page around it. The client tells it
//   nothing; what it must know comes in its address.
//
// This file only reads: which prefixes a game file declares, and whether a link's target is a companion page's
// address. The panel is the page's (js/main.js).

// A companion prefix: whole names of letters, digits, ".", "-" and "_", none starting with a dot, between
// slashes (the same in tools/serve.py and tools/validate.py).
const COMPANION_PREFIX = /^\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)+$/;
const PREFIX_LENGTH = 100;       // characters of a companion prefix
const ADDRESS_LENGTH = 2000;     // characters of a companion page's address

/**
 * The companion prefixes a game file declares: {prefixes, problems}. `value` is its "companionPages"; what is
 * no companion prefix is left out and named in `problems`, for the console.
 */
export function companionPrefixes(value) {
  if (value === undefined || value === null) return { prefixes: [], problems: [] };
  if (!Array.isArray(value)) return { prefixes: [], problems: ['companionPages must be a list of paths like "/board/"'] };
  const prefixes = [], problems = [];
  for (const entry of value) {
    if (typeof entry === 'string' && entry.length <= PREFIX_LENGTH && COMPANION_PREFIX.test(entry)) {
      if (!prefixes.includes(entry)) prefixes.push(entry);
    } else {
      problems.push(`a companion prefix starts and ends with "/" and is made of names of letters, digits, ".", "-" and "_" ("/board/"): ${JSON.stringify(entry)}`);
    }
  }
  return { prefixes, problems };
}

/**
 * The address of the companion page a link's target leads to, as the frame is given it (its path, query and
 * fragment, as written), or null when the target is no companion page's: not a path of this site that starts
 * with one "/", not under one of `prefixes`, or not a plain one. Plain: printable ASCII without a backslash,
 * and every segment of its path, decoded once, a name: not empty (but the last), not "." or "..", and without
 * a slash, a backslash, a percent sign or a control character, so that nothing ever leaves the prefix, however
 * a server reads it (tools/serve.py refuses the same). The query and the fragment are the page's business.
 */
export function companionAddress(target, prefixes) {
  if (typeof target !== 'string' || !prefixes || !prefixes.length) return null;
  if (target.length > ADDRESS_LENGTH || !/^\/[^/]/.test(target) || !/^[\x21-\x7e]+$/.test(target) || target.includes('\\')) return null;
  const path = target.split('#', 1)[0].split('?', 1)[0];
  if (!prefixes.some((prefix) => path.startsWith(prefix))) return null;
  const segments = path.split('/').slice(1);
  for (let at = 0; at < segments.length; at++) {
    let name;
    try { name = decodeURIComponent(segments[at]); } catch { return null; }
    if (name === '.' || name === '..' || (name === '' && at < segments.length - 1)) return null;
    if (/[/\\%\x00-\x1f\x7f]/.test(name)) return null;
  }
  // The browser must read it as written: the same path, on this site.
  try {
    const url = new URL(target, 'http://companion.invalid');
    if (url.origin !== 'http://companion.invalid' || url.pathname !== path) return null;
  } catch {
    return null;
  }
  return target;
}
