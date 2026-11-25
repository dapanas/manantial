// SPDX-License-Identifier: AGPL-3.0-or-later AND GPL-2.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// Translated in part from the Mana client (src/gui/widgets/chattab.cpp, ChatTab::chatInput): Copyright (C)
// 2008-2009 The Mana World Development Team, Copyright (C) 2009-2026 The Mana Developers; GPL-2.0-or-later.
// See CREDITS.md.
// An item named between square brackets in a line the player sends, "[Name]", becomes a link to that item,
// "[@@id|Name@@]", as the Mana client makes it before the line goes: the brackets stay, the label is the name as
// typed, and a name no item has stays as written. In its order and with its rules: the first "[" whose next
// character is "@" ends the search (a link already there), "[]" is skipped, and of brackets inside brackets the
// innermost one is taken.

/**
 * The line with its item names turned into links. itemByName(name): the id of the item of that name, 0 for
 * none (data.js, itemByName).
 */
export function linkItemNames(line, itemByName) {
  let msg = line;
  let start = msg.indexOf('[');
  while (start !== -1 && msg[start + 1] !== '@') {
    const end = msg.indexOf(']', start);
    if (start + 1 !== end && end !== -1) {
      // Brackets inside brackets: the innermost.
      for (let inner = msg.indexOf('[', start + 1); inner !== -1 && inner < end; inner = msg.indexOf('[', start + 1)) {
        start = inner;
      }
      const name = msg.slice(start + 1, end);
      const id = itemByName(name);
      if (id) msg = `${msg.slice(0, start + 1)}@@${id}|${name}@@${msg.slice(end)}`;
    }
    start = msg.indexOf('[', start + 1);
  }
  return msg;
}
