// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The theme as the canvas reads it: the theme variables (style.css, its first rule; a game's theme redefines
// them) that the map, the minimap and the texts over them are drawn with. The page takes them through CSS by
// itself; the drawing reads them here, once at start and again when a game's style sheet has loaded
// (readTheme), never per frame. Every default lives in style.css: this file declares only which variables the
// drawing uses, and the one color the code makes itself, the rainbow of a critical hit.

/** The drawing's names for the theme variables it reads. tools/validate.py checks that style.css declares each. */
const VARIABLES = {
  mapBackground: '--map-background',
  namePlayer: '--name-player', nameNpc: '--name-npc', nameMonster: '--name-monster',
  nameAdministrator: '--name-administrator', nameParty: '--name-party', nameOutline: '--name-outline', barBackdrop: '--bar-backdrop',
  hp: '--hp', questNew: '--quest-new', questActive: '--quest-active', questMark: '--quest-mark',
  speechBubble: '--speech-bubble', speechText: '--speech-text',
  targetRing: '--target-ring', targetRingAttacking: '--target-ring-attacking', walkMarker: '--walk-marker',
  walkMarkerRefused: '--walk-marker-refused',
  floorItem: '--floor-item', beingPlaceholder: '--being-placeholder',
  // The night and the weather (night.js, weather.js), where the game has them.
  night: '--night', nightLight: '--night-light', rain: '--rain', rainShade: '--rain-shade', fog: '--fog',
  // The lively floor items and the ambient life (main.js, ambient-life.js), where the game has them.
  itemSparkle: '--item-sparkle', butterfly: '--butterfly', butterflyOther: '--butterfly-other', butterflyBody: '--butterfly-body',
  beingPlaceholderMonster: '--being-placeholder-monster',
  minimapNpc: '--minimap-npc', minimapMonster: '--minimap-monster', minimapPlayer: '--minimap-player',
  minimapSelf: '--minimap-self', minimapParty: '--minimap-party',
  minimapPortal: '--minimap-portal', minimapLandmark: '--minimap-landmark', minimapName: '--minimap-name',
  // The floating text of a blow, by its kind (world.js, damageKind): a color, or "rainbow".
  hitByLocalPlayer: '--damage-hit-by-local-player',    // the local player's hit on a monster
  hitByOther: '--damage-hit-by-other',                  // another player's hit on a monster
  hitOnPlayer: '--damage-hit-on-player',                // a hit on a player (by a monster, or by anyone)
  critical: '--damage-critical',
  dodge: '--damage-dodge',                              // drawn like a critical, with its own word
  missByLocalPlayer: '--damage-miss-by-local-player',   // the local player's miss
  miss: '--damage-miss',                                // anyone else's miss
};
const FONTS = { fontUi: '--font-ui' };

/** The values the drawing uses now, by the names of VARIABLES and FONTS: colors as "#rrggbb" when opaque or
 *  "rgb(r g b / a)", the damage kinds possibly "rainbow", fonts as the font-family list. */
export const theme = {};

const channel = (n) => Math.max(0, Math.min(255, Math.round(n)));

/** A computed CSS color as the canvas takes it everywhere: "#rrggbb", or "rgb(r g b / a)" when translucent.
 *  Anything this does not read (a color space other than sRGB) is passed on as the browser gave it. */
function canvasColor(text) {
  let m = text.match(/^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/);
  let rgb, alpha;
  if (m) {
    rgb = [m[1], m[2], m[3]].map(Number);
    alpha = m[4] === undefined ? 1 : Number(m[4]);
  } else {
    m = text.match(/^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.]+))?\)$/);
    if (!m) return text;
    rgb = [m[1], m[2], m[3]].map((v) => Number(v) * 255);
    alpha = m[4] === undefined ? 1 : Number(m[4]);
  }
  const [r, g, b] = rgb.map(channel);
  if (alpha >= 1) return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  return `rgb(${r} ${g} ${b} / ${Math.round(alpha * 1000) / 1000})`;
}

/** Reads the theme variables again into `theme`. A variable may be written as any CSS color, color-mix() and
 *  var() included: the browser resolves it on a hidden element. */
export function readTheme() {
  const root = getComputedStyle(document.documentElement);
  const probe = document.createElement('span');
  probe.style.display = 'none';
  document.body.append(probe);
  const computed = getComputedStyle(probe);
  for (const [name, variable] of Object.entries(VARIABLES)) {
    const written = root.getPropertyValue(variable).trim();
    if (written === 'rainbow') { theme[name] = 'rainbow'; continue; }
    probe.style.color = `var(${variable})`;
    theme[name] = canvasColor(computed.color);
  }
  probe.remove();
  for (const [name, variable] of Object.entries(FONTS)) theme[name] = root.getPropertyValue(variable).trim();
  return theme;
}

/** The theme variables that hold a picture (a texture, a border picture): `none`, or url() of a file. */
export const PICTURES = ['--surface-texture', '--surface-raised-texture', '--panel-border-picture', '--hud-texture',
  '--hud-border-picture'];

/** A picture variable's url() as the page applies it: the first address it names, made whole, or null. */
export function pictureAddress(variable) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(variable);
  const m = value.match(/url\(\s*(['"]?)(.*?)\1\s*\)/);
  return m ? new URL(m[2], document.baseURI).href : null;
}

/** Makes the addresses of a theme's pictures whole, from the address of the sheet that wrote them. A url() in a
 *  variable is not read where it was written but where the variable is used (style.css, which the client may
 *  serve from another folder), and browsers differ on which base they take: written whole on the page, the
 *  address is the same everywhere. */
export function placePictures(sheetAddress) {
  const root = document.documentElement;
  for (const variable of PICTURES) {
    const value = getComputedStyle(root).getPropertyValue(variable).trim();
    if (!value.includes('url(')) continue;
    const whole = value.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/g, (_, quote, address) =>
      `url(${JSON.stringify(new URL(address, sheetAddress).href)})`);
    root.style.setProperty(variable, whole);
  }
}

/** The rainbow of a critical hit or a dodge, as the Mana client's: it goes through the hues while it rises
 *  (`age` in ms). */
export function rainbow(age) {
  return `hsl(${Math.round(age * 0.6) % 360} 100% 55%)`;
}
