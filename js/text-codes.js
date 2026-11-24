// SPDX-License-Identifier: AGPL-3.0-or-later AND GPL-2.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// Translated in part from the Mana client (src/gui/widgets/browserbox.cpp): Copyright (C) 2004-2009 The Mana
// World Development Team, Copyright (C) 2009-2026 The Mana Developers, Copyright (C) 2009 Aethyra Development
// Team; GPL-2.0-or-later. See CREDITS.md.
// The text codes of a script's text, read as the Mana client's BrowserBox reads a row (addRow, replaceKeys and
// layoutTextRow), in its order: links first, then the names of keys, then the codes that start with "##".
//   @@link|label@@   a link, shown by its label; without one, by the name the link stands for (an item's by its
//                    id, a monster's by "m" and its id). One without its "|" or its end stays as text.
//   ###name;         the name of the key of an action (the Mana client's names: keyTalk, keyMoveUp…), where
//                    keys are named (a dialog; not a quest's text, as there).
//   ##0 to ##9       a color, until the next one; any other character after "##" ends the color.
//   ##B and ##b      bold, and back.
//   ---              at the start of a row: a separator instead of the row.
// Every row starts plain again. "##" with nothing after it is text. A link's label starts in the color around
// it, and what follows the link has that color again, whatever the label set. The Mana client's chat colors
// (##H, ##C, ##G and its other letters) are not painted: each ends the color, as any unknown code does. This
// file only reads: what is done with the runs (elements, never markup) is the page's.

/**
 * The runs of a row: [{text, color, bold}], color a digit 0 to 9 or null (the text's own). Runs side by side
 * that look the same are one. names: {link(target), key(name)}, each giving the words to show or '' (optional:
 * without `link` a link without a label shows its target; without `key` no key is read).
 */
function readRuns(text, names) {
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
  if (names.key) {
    row = row.replace(/###([^;#]*);/g, (whole, name) => {
      const action = name.startsWith('key') && name.length > 3 ? name.slice(3) : name;
      return names.key(action) || action;
    });
  }
  const runs = [];
  let color = null, bold = false, from = 0;
  let before = null;               // the color a link's label started in, which comes back after the link
  const push = (to) => {
    if (to <= from) return;
    const last = runs[runs.length - 1];
    const piece = row.slice(from, to);
    if (last && last.color === color && last.bold === bold) last.text += piece;
    else runs.push({ text: piece, color, bold });
  };
  for (let i = row.indexOf('##'); i >= 0 && i + 2 < row.length; i = row.indexOf('##', from)) {
    push(i);
    // The code is one character whole, also one of two units (an emoji), which is never left cut in half.
    const code = String.fromCodePoint(row.codePointAt(i + 2));
    from = i + 2 + code.length;
    if (code === 'B') bold = true;
    else if (code === 'b') bold = false;
    else if (code >= '0' && code <= '9') color = Number(code);
    else if (code === '<') before = color;
    else if (code === '>') color = before;
    else color = null;
  }
  push(row.length);
  return runs;
}

/**
 * A text as runs: {separator, runs: [{text, color, bold}]} (see readRuns). A row that starts with "---" is a
 * separator and has no runs.
 */
export function parseTextCodes(text, names = {}) {
  return text.startsWith('---') ? { separator: true, runs: [] } : { separator: false, runs: readRuns(text, names) };
}

/** A text without its text codes: what its runs say, one after another. Where codes are only taken out there
 *  are no separators: a text that starts with "---" loses its codes as any other. */
export function plainText(text, names = {}) {
  return readRuns(text, names).map((run) => run.text).join('');
}
