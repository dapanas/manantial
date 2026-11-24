// SPDX-License-Identifier: AGPL-3.0-or-later AND GPL-2.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// Translated in part from the Mana client (src/gui/widgets/browserbox.cpp and src/utils/stringutils.cpp):
// Copyright (C) 2004-2009 The Mana World Development Team, Copyright (C) 2009-2026 The Mana Developers;
// GPL-2.0-or-later. See CREDITS.md.
// The text codes of a script's text, read as the Mana client's BrowserBox reads a row (addRow, replaceKeys and
// layoutTextRow), in its order: links first, then the names of keys, then the codes that start with "##".
//   @@link|label@@   a link, shown by its label; without one, by the name the link stands for (an item's by its
//                    id, a monster's by "m" and its id). One without its "|" or its end stays as text.
//   ###name;         the name of the key of an action (the Mana client's names: keyTalk, keyMoveUp…).
//   ##0 to ##9       a color, until the next one; any other character after "##" ends the color.
//   ##B and ##b      bold, and back.
//   ---              at the start of a row: a separator instead of the row.
// Every row starts plain again. "##" with nothing after it is text. The Mana client's chat colors (##H, ##C,
// ##G and its other letters) are not painted: each ends the color, as any unknown code does. This file only
// reads: what is done with the runs (elements, never markup) is the page's.

/**
 * A text as runs: {separator, runs: [{text, color, bold}]}, color a digit 0 to 9 or null (the text's own).
 * Runs side by side that look the same are one. names: {link(target), key(name)}, each giving the words to show
 * or '' (optional: without `link` a link without a label shows its target; without `key` no key is read).
 */
export function parseTextCodes(text, names = {}) {
  if (text.startsWith('---')) return { separator: true, runs: [] };
  // Links: "@@link|label@@" becomes "##<label##>", the closing mark only when something follows.
  let row = '';
  let rest = text;
  for (let start = rest.indexOf('@@'); start >= 0; start = rest.indexOf('@@')) {
    const bar = rest.indexOf('|', start);
    const end = bar < 0 ? -1 : rest.indexOf('@@', bar);
    if (end < 0) break;
    const target = rest.slice(start + 2, bar);
    const label = rest.slice(bar + 1, end) || (names.link && names.link(target)) || target;
    row += `${rest.slice(0, start)}##<${label}`;
    rest = rest.slice(end + 2);
    if (rest) row += '##>';
  }
  row += rest;
  // Keys: "###keyTalk;" becomes the key's name. The Mana client leaves one it does not know as it is, which then
  // shows as "keyTalk;"; here it shows the action's name alone, without the marks.
  // Only where keys are named (a dialog, as the Mana client's setEnableKeys): elsewhere the row goes on as it is.
  if (names.key) {
    row = row.replace(/###([^;#]*);/g, (whole, name) => {
      const action = name.startsWith('key') && name.length > 3 ? name.slice(3) : name;
      return names.key(action) || action;
    });
  }
  const runs = [];
  let color = null, bold = false, from = 0;
  const push = (to) => {
    if (to <= from) return;
    const last = runs[runs.length - 1];
    const piece = row.slice(from, to);
    if (last && last.color === color && last.bold === bold) last.text += piece;
    else runs.push({ text: piece, color, bold });
  };
  for (let i = row.indexOf('##'); i >= 0 && i + 2 < row.length; i = row.indexOf('##', from)) {
    push(i);
    const code = row[i + 2];
    from = i + 3;
    if (code === 'B') bold = true;
    else if (code === 'b') bold = false;
    else if (code >= '0' && code <= '9') color = Number(code);
    else if (code !== '<' && code !== '>') color = null;     // a link's label keeps the color around it
  }
  push(row.length);
  return { separator: false, runs };
}

/** A text without its text codes: what its runs say, one after another (a separator stays as written). */
export function plainText(text, names) {
  const parsed = parseTextCodes(text, names);
  return parsed.separator ? text : parsed.runs.map((run) => run.text).join('');
}
