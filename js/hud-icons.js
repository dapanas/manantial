// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The client's own HUD icons: plain line drawings, one for each thing a ring button or the thumb button does, for
// the combat items button, and for the coins, the shop's tabs, the weight and a shop answer, drawn in the color of the text around them. A game
// gives its own pictures in its game file (hud.icons), which take their place; these stay for whatever it leaves
// out.

/** Each icon's drawing: the inside of an SVG of 24 x 24, strokes only (the element sets the stroke). */
const DRAWINGS = {
  attack: '<path d="M19 3 9 13M19 3h-4M19 3v4M9 13l-3 3M6 16l2 2M4 18l2 2M7 11l6 6"/>',
  talk: '<path d="M4 5h16v11H10l-4 4v-4H4z"/><path d="M8 9h8M8 12h5"/>',
  pickUp: '<path d="M12 3v10M8 9l4 4 4-4"/><path d="M5 15v4h14v-4"/>',
  look: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  whisper: '<path d="M4 6h16v10H9l-4 3v-3H4z"/><path d="M9 11h.01M12 11h.01M15 11h.01"/>',
  trade: '<path d="M4 8h14l-3-3M20 16H6l3 3"/>',
  partyInvite: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-4 3-6 6-6s6 2 6 6M18 8v6M15 11h6"/>',
  ignore: '<circle cx="12" cy="12" r="8"/><path d="M6.5 6.5l11 11"/>',
  sit: '<path d="M7 4v9h9v7M7 13v7M16 13h-9"/>',
  stand: '<path d="M12 20V6M7 11l5-5 5 5"/>',
  emotes: '<circle cx="12" cy="12" r="8"/><path d="M9 10h.01M15 10h.01M8.5 14c1 1.5 2 2 3.5 2s2.5-.5 3.5-2"/>',
  bag: '<path d="M6 8h12l1 12H5z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  equipment: '<path d="M8 4h8l4 4-3 2v10H7V10L4 8z"/>',
  skills: '<path d="M12 3l2.5 5.5 6 .5-4.5 4 1.5 6L12 16l-5.5 3 1.5-6-4.5-4 6-.5z"/>',
  status: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>',
  quests: '<path d="M7 3h10v18H7z"/><path d="M10 8h4M10 12h4M10 16h2"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
  me: '<circle cx="12" cy="9" r="4"/><path d="M5 21c0-4 3-7 7-7s7 3 7 7"/>',
  keys: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  send: '<path d="M3 11 21 3l-8 18-2.5-7.5z"/><path d="M10.5 13.5 21 3"/>',
  // The combat items button: a flask, whatever a game's usable items are.
  combatItems: '<path d="M9.5 3h5M10.5 3v5.5L6.3 16.2A3 3 0 0 0 9 20.5h6a3 3 0 0 0 2.7-4.3L13.5 8.5V3"/><path d="M8 14.5h8"/>',
  party: '<circle cx="8" cy="9" r="3"/><circle cx="16" cy="9" r="3"/><path d="M2 20c0-3 3-5 6-5s6 2 6 5M12 15.5c1-.3 2.5-.5 4-.5 3 0 6 2 6 5"/>',
  // The coins and the shop: one coin (a price, a coin that flies), a pile of them (the coins), the tabs, the
  // weight, and a shop answer done or refused.
  coin: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/>',
  coins: '<ellipse cx="12" cy="6" rx="7" ry="2.5"/><path d="M5 6v4c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6M5 10v4c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-4M5 14v4c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-4"/>',
  buy: '<path d="M3 5h3l2 10h10l2-7H7"/><circle cx="9" cy="19" r="1.5"/><circle cx="17" cy="19" r="1.5"/>',
  sell: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
  weight: '<path d="M12 4v15M7 19h10M5 7h14"/><path d="M5 7l-3 6a3 3 0 0 0 6 0zM19 7l-3 6a3 3 0 0 0 6 0z"/>',
  success: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  failure: '<path d="M6 6l12 12M18 6L6 18"/>',
};

/** The names of the client's icons: what a game may give a picture for. */
export const HUD_ICON_NAMES = Object.keys(DRAWINGS);

/** An element that shows the client's icon `name`: an inline SVG that takes the text's color. */
export function plainIcon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('hud-icon');
  svg.innerHTML = DRAWINGS[name] || DRAWINGS.look;
  return svg;
}
