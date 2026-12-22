// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// Entry point: the login and character creation screens, the drawing loop, touches and the interface over the map.
import { log, enable, recentLines } from './diagnostics.js';
import { t, applyTexts, configureTexts, currentLanguage, useLanguage } from './texts.js';
import {
  login, backToCharacters, startingStats, isRefusal, isCancelled, isNewPassword, MAX_CHARACTERS, NEW_PASSWORD_MIN,
  checkServer, feedGameWorlds, feedUpdateHost, isNameLetter, NAME_MIN, NAME_MAX,
  setSessionWaits, sessionWaits,
} from './session.js';
import { Reconnection } from './reconnection.js';
import { Resources } from './resources.js';
import { GameData, NEUTRAL } from './data.js';
import { GameMap, TILE } from './map.js';
import { World, Being, dressBeing, shownLook, STATS, cleanText, EMOTE_MS, TYPED_KINDS, whisperTab, CHAT_MAX_LINE, INVENTORY_SLOTS, MAX_STACK, setWorldWaits, worldWaits } from './world.js';
import { parseTextCodes, chatRuns } from './text-codes.js';
import { linkItemNames } from './item-links.js';
import { KeptWhispers } from './whispers.js';
import { companionPrefixes, companionAddress } from './companion.js';
import { NewsRead, fetchNews, gameNewsFile, ownNewsFile, hostNewsFile, linkAddress, newsRows, newsMark } from './news.js';
import { build, heldConnections, tellHeldConnections, setConnectionWaits, connectionWaits } from './net.js';
import { Particles } from './particles.js';
import { loadSprite, Sprite } from './sprites.js';
import { ShortcutBar, SHORTCUTS, PHONE_SHORTCUTS, SHORTCUT_KEYS, isChatCommand } from './shortcuts.js';
import { differences, equipmentBoxes, factNumber, fitting, takenOff, wearable } from './equipment.js';
import { Outfits, OUTFITS, itemsToWear } from './outfits.js';
import { IgnoreList } from './ignored.js';
import { Sound } from './audio.js';
import { Settings, ZOOM_STEPS_IN } from './settings.js';
import { theme, readTheme, rainbow, PICTURES, pictureAddress, placePictures } from './theme.js';
import { ringButtons, thumbChoice } from './hud-actions.js';
import { plainIcon, HUD_ICON_NAMES } from './hud-icons.js';
import { LastUsedItems, combatItemsOf, stripPlaces } from './combat-items.js';
import { MinimapView, layOutNames } from './minimap-view.js';
import { VersionCheck, pageVersion } from './version.js';
import { DayNight, readDayNight, readIndoorMaps, isIndoor, clockFromAddress, minuteOf } from './night.js';
import { Weather, readWeather, weatherFromAddress, weatherOfMask, weatherOfWords } from './weather.js';
import { AmbientLife, readAmbientLife, ambientLifeOf, LIFE_MOST } from './ambient-life.js';
import { installSteps, isInstalledApp, installedModeQueries, InstallNotNow, installPrompt } from './install.js';

tellHeldConnections(log);      // a held connection opened again goes to the diagnostics log

const $ = (id) => document.getElementById(id);
const TILES_ON_SHORT_SIDE = 11;  // how many tiles should be visible along the short side of the screen
const MIN_TOUCH_SIZE = 44;       // minimum side, in screen points, of anything that can be tapped
// A wide screen: a computer's, a tablet's, a phone held sideways; narrower is a phone held upright. The same
// width style.css lays the page out by (its min-width: 700px). What cannot be placed well on a narrow phone is
// left to wide screens: the shortcut bar's places beyond the fifth, the bag beside the equipment window.
const WIDE_SCREEN = matchMedia('(min-width: 700px)');
// Room for the bag beside the equipment or outfits window: a wide screen that is not a phone held sideways (too
// low: taller than 500 px, style.css's other threshold) or that has a mouse. The same as style.css's rule.
const BESIDE_ROOM = matchMedia('(min-width: 700px) and (min-height: 501px), (min-width: 700px) and (pointer: fine)');

// What /config.json says of the deployment: its server list (one server, unless it lists several) and where
// the diagnostics go. `config` is the server chosen, the one everything after the login screen belongs to:
// {name, description, gameHost, gamePort, bridge, data, itemIndex, trade}.
let deployment = { log: null, servers: [] };
let config = null;
let resources = null;
let data = null;
let world = null;
let particles = null;            // particle engine (effects on beings)
let viewedMap = null;            // while the test API's viewMap draws another map: {map, x, y}, the one played
// {being, roots: [{root, dx, dy}], lasting}: effects that travel with a being. A lasting one (a status effect's)
// has no end of its own: it is switched off when its being leaves the world.
const attachedEffects = [];
const testEffectsStarted = [];    // for the test API: the last effects started on beings, {n, being, file, rotation}
let testEffectsCount = 0;         // how many were started: the n of the next one
const testAttackOriginals = new Map();   // for the test API: what setMonsterAttack changed, as the data had it
const testMonsterOriginals = new Map();  // for the test API: class -> {own: what setMonsterData wrote over, or null; written}
const testSpriteOrders = new Map();       // for the test API: the sprites of the monster classes setMonsterSpriteOrder changed
let canvas = null;
let ctx = null;
let zoom = 2;                    // real pixels per art pixel
let camera = { x: 0, y: 0 };     // the camera drawn: the map pixel at the top left of the screen (updateCamera)
let walkMarker = null;           // the walk marker: {x, y, age, refused: crossed out where no path leads}
let selectedSlot = null;         // bag slot being looked at (inventory index)
let shortcutBar = null;          // the items of the shortcut bar, for the character being played
let lastUsedItems = null;        // the usable items used, the last one first, for the character being played
let ignored = null;              // the players the account ignores (ignored.js)
let lastFrameTime = 0;
let configReady = null;          // promise of the configuration
let serversReady = null;         // promise of the server choice built (or not needed): the login waits for it
let chatMaxLine = CHAT_MAX_LINE;   // the server's chat_maxline, as the game file says it (world.js, chatBytes)
let newCharacterStats = startingStats(null);   // the stats a new character starts with (the game file may set them)
// The account of the session, {user, password}, to log in again after a lost connection. Only in memory: never
// in the browser's storage nor in the address, and forgotten on going back to the login screen.
let account = null;
// Aborts when the player goes back to the login screen (forgetAccount): every login of the session under way
// (the login form's, a reconnection's, a change of character's, the character selection's) stops sending and
// its waits end at once (session.js, Cancelled). A new one is made for the next session.
let leaving = new AbortController();
let looping = false;             // the drawing loop is running (it is started once per page)
const settings = new Settings(); // the settings of this device (settings window)
let sound = new Sound();         // music and sound effects; made again once the game file is read
// Where this client's source is published: what the license notice links to when the game file names no
// address of its own (a game that changes the client must name where its changed source is).
const CLIENT_SOURCE = 'https://github.com/dapanas/manantial';
let gameLicense = { sourceUrl: CLIENT_SOURCE, credits: [] };   // what the game file says for the license notice
let gameLandmarks = new Map();  // the game file's landmarks: map name -> [{x, y, name, icon}] (readLandmarks)
let gameReady = Promise.resolve();   // the game file read (or given up): set by init()

// --- configuration ---------------------------------------------------------------------------------------

/** A bridge's address as /config.json gives it: a ws:// or wss:// address, or a path of the page's own server
 *  (which passes WebSocket connections on to the bridge), resolved against the page. */
function bridgeAddress(text) {
  try {
    return new URL(text, location.href).href.replace(/^http/, 'ws');
  } catch {
    return text;
  }
}

/**
 * /config.json: the deployment's server list. Without "servers" it describes one server, as it always did
 * (gameHost, gamePort, bridge or bridgeHere or bridgePort, data, trade, news), and the login screen shows no
 * server choice. "servers" is a list of objects with those same keys plus "name" and "description" (and
 * "itemIndex", where the item index of a data folder of its own is served); what an entry leaves out is taken from the keys
 * outside the list. Every address is one the page itself can reach; a data folder is a path of the page's
 * server.
 */
/** A server's viewRange in config.json: a whole number from VIEW_RANGE_LEAST to VIEW_RANGE_MOST, or null (the
 *  game's), with a warning for anything else. */
function serverViewRange(value) {
  if (value === undefined) return null;
  const range = Number(value);
  if (Number.isInteger(range) && range >= VIEW_RANGE_LEAST && range <= VIEW_RANGE_MOST) return range;
  console.warn(`config.json: viewRange must be the server's area_size, a whole number from ${VIEW_RANGE_LEAST} to ${VIEW_RANGE_MOST}; using the game's`);
  return null;
}

async function loadConfig() {
  let c = {};
  try {
    const r = await fetch('config.json', { cache: 'no-store' });
    if (r.ok) c = await r.json();
  } catch { /* no file: the defaults apply */ }
  if (!c || typeof c !== 'object') c = {};
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const server = (e) => {
    const gameHost = e.gameHost || location.hostname;
    const gamePort = e.gamePort || 6901;
    return {
      name: typeof e.name === 'string' && e.name.trim() ? e.name.trim() : `${gameHost}:${gamePort}`,
      description: typeof e.description === 'string' ? e.description.trim() : '',
      gameHost,
      gamePort,
      // bridgeHere: the page's server passes WebSocket connections on to the bridge, so everything goes through
      // one port. Otherwise the bridge is looked for on its own port of the same machine.
      bridge: e.bridge ? bridgeAddress(e.bridge) : (e.bridgeHere ? `${scheme}://${location.host}/`
        : `${scheme}://${location.hostname}:${e.bridgePort || 8092}/`),
      data: e.data || 'data/',
      // The data's version (serve.py's), asked for with every data file so the browser keeps them for good.
      dataVersion: typeof e.dataVersion === 'string' && /^[\w-]{1,64}$/.test(e.dataVersion) ? e.dataVersion : null,
      itemIndex: e.itemIndex || 'index/items.json',
      // Trading between players, on unless the server's configuration turns it off ("trade": false): then the
      // player menu offers no trade and requests are declined.
      trade: e.trade !== false,
      // A news file of its own (a path of the page's server), read in place of the game's.
      news: typeof e.news === 'string' ? e.news : null,
      // "updateHostNews": false: the news is never read from the update host this server announces.
      updateHostNews: e.updateHostNews !== false,
      // The server's area_size (viewRange), when it is not the game's (the game file's viewRange, or 14).
      viewRange: serverViewRange(e.viewRange),
    };
  };
  const { servers: listed, ...common } = c;
  const several = Array.isArray(listed) ? listed.filter((e) => e && typeof e === 'object') : [];
  const servers = several.length ? several.map((e) => server({ ...common, ...e })) : [server(common)];
  // The browser remembers the chosen server by its name: a name given twice gets a number, so each is its own.
  const seen = new Map();
  for (const one of servers) {
    const times = (seen.get(one.name) || 0) + 1;
    seen.set(one.name, times);
    if (times > 1) one.name = `${one.name} (${times})`;
  }
  return { log: c.log || null, servers };
}

// --- server list -----------------------------------------------------------------------------------------
// The servers the deployment offers. With one there is nothing to choose, nothing is shown and no server check
// goes out. With several, the login screen carries the server choice: each server's name and server state, the
// description of the chosen one, and "check again". The browser remembers the last one chosen, by its name.

const SERVER_KEY = 'server';       // where the browser keeps the name of the server last chosen
const SERVER_CHECKS_AT_ONCE = 4;   // server checks out at the same time, however long the list
const serverStates = new Map();    // server -> 'checking' | 'online' | 'notAnswering', once it was checked
let serverChecks = 0;              // server checks sent since the page loaded (for the test API)

/** Everything from here on belongs to this server: its bridge, its data folder, its trade switch. */
function useServer(server) {
  const otherData = !config || config.data !== server.data || config.itemIndex !== server.itemIndex
    || config.dataVersion !== server.dataVersion;
  config = server;
  faceBeing = null;               // drawn with another server's data, if it has its own
  if (!otherData) return;
  // Another data folder: nothing read from the previous one is kept.
  resources = new Resources(server.data, server.dataVersion);
  data = null;
  particles = null;
  emotesDrawn = false;
  sound.useData(server.data);
}

/** The server the browser remembers, or the first of the list when it remembers none or it is gone. */
function rememberedServer() {
  let name = null;
  try { name = localStorage.getItem(SERVER_KEY); } catch { /* storage blocked */ }
  return deployment.servers.find((server) => server.name === name) || deployment.servers[0];
}

/** The person picked a server in the server choice (which only the login screen has). */
function chooseServer(server) {
  if ($('login-screen').hidden || $('server-choice').disabled || !deployment.servers.includes(server)) return;
  useServer(server);
  try { localStorage.setItem(SERVER_KEY, server.name); } catch { /* storage blocked: for this page only */ }
  log(`server chosen: ${server.name}`);
  drawServerChoice();
}

/** Builds the server choice: one option per server. Nothing shows with a single server. */
function buildServerChoice() {
  const { servers } = deployment;
  $('server-choice').hidden = servers.length < 2;
  if (servers.length < 2) return;
  $('server-list').replaceChildren(...servers.map((server, i) => {
    const option = document.createElement('label');
    option.className = 'server-option';
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'server';
    input.value = String(i);
    input.addEventListener('change', () => { if (input.checked) chooseServer(server); });
    const name = document.createElement('span');
    name.className = 'server-name';
    name.textContent = server.name;
    const state = document.createElement('span');
    state.className = 'server-state';
    option.append(input, name, state);
    return option;
  }));
  drawServerChoice();
}

/** Puts the server choice in line with the server chosen and with what the server checks found. */
function drawServerChoice() {
  const { servers } = deployment;
  if (servers.length < 2) return;
  [...$('server-list').children].forEach((option, i) => {
    const server = servers[i];
    const state = serverStates.get(server) || null;
    option.querySelector('input').checked = server === config;
    const sign = option.querySelector('.server-state');
    sign.textContent = state ? t(`servers.state.${state}`) : '';
    if (state) sign.dataset.state = state; else delete sign.dataset.state;
  });
  $('server-description').textContent = config ? config.description : '';
  $('server-check').disabled = [...serverStates.values()].includes('checking');
}

/**
 * One server check per server: when the login screen appears and when the person asks again, never on a timer.
 * A few at a time; while a round is out, another one is not started. With one server, none.
 */
function checkServers() {
  const { servers } = deployment;
  if (servers.length < 2 || [...serverStates.values()].includes('checking')) return;
  const waiting = servers.slice();
  for (const server of servers) serverStates.set(server, 'checking');
  const next = async () => {
    for (let server = waiting.shift(); server; server = waiting.shift()) {
      serverChecks++;
      const answers = await checkServer(server);
      serverStates.set(server, answers ? 'online' : 'notAnswering');
      log(`server check: ${server.name} ${answers ? 'online' : 'not answering'}`);
      drawServerChoice();
    }
  };
  for (let i = 0; i < SERVER_CHECKS_AT_ONCE; i++) next();
  drawServerChoice();
}

function setUpServerChoice() {
  $('server-check').addEventListener('click', checkServers);
}

const LANDMARK_ICON = /^[\w./-]+\.(png|webp|gif|svg)$/;
// A game's fonts (game.json, "fonts"): files of the game's folder, loaded before the first screen shows (at most
// FONTS_WAIT_MS: a font slower than that is used once it arrives), each under a family name a theme gives to a
// font role (--font-body, --font-title, --font-button, --font-display).
const FONT_FILE = /^[\w./-]+\.(woff2|woff|ttf|otf)$/;
const FONT_WEIGHT = /^([1-9]\d{0,2}|1000)( ([1-9]\d{0,2}|1000))?$/;
const FONTS_WAIT_MS = 3000;
let gameFonts = [];              // what the game file names: {family, file, status: loading | loaded | error | refused}

/**
 * Loads the game's fonts: [{"family": "Pixel Sans", "file": "fonts/PixelSans.ttf", "weight": "400 700",
 * "style": "normal"}], weight and style optional (a variable font: its range of weights). A family is a name of
 * up to 64 letters (of any alphabet), digits, spaces, hyphens and underscores; a file a path inside the game's folder. An entry
 * that is not is left out, with a warning; a file that does not load only leaves its family's texts in the next
 * font of their role's list. Resolves once all are in, or after FONTS_WAIT_MS.
 */
async function loadGameFonts(value) {
  gameFonts = [];
  if (value === undefined) return;
  if (!Array.isArray(value) || typeof FontFace !== 'function') {
    if (!Array.isArray(value)) console.warn('game.json: fonts must be a list of {"family", "file", "weight", "style"}');
    return;
  }
  const loads = [];
  for (const entry of value) {
    const family = entry && typeof entry.family === 'string' ? entry.family.trim() : '';
    const file = entry && typeof entry.file === 'string' ? entry.file : '';
    const weight = entry && entry.weight !== undefined ? String(entry.weight) : '400';
    const style = entry && entry.style !== undefined ? String(entry.style) : 'normal';
    const font = { family, file, status: 'refused' };
    gameFonts.push(font);
    if (!/^[\p{L}\p{N}_ -]{1,64}$/u.test(family) || !FONT_FILE.test(file) || file.includes('..') || !FONT_WEIGHT.test(weight)
      || !['normal', 'italic', 'oblique'].includes(style)) {
      console.warn(`game.json: a font needs a family (letters, digits, spaces), a file of the game's folder (.woff2, .woff, .ttf, .otf), and a weight and style if any: ${JSON.stringify(entry)}`);
      continue;
    }
    font.status = 'loading';
    const face = new FontFace(family, `url("game/${file}")`, { weight, style, display: 'swap' });
    document.fonts.add(face);
    loads.push(face.load().then(() => { font.status = 'loaded'; }, () => {
      font.status = 'error';
      console.warn(`game.json: the font ${family} (${file}) did not load`);
    }));
  }
  await Promise.race([Promise.allSettled(loads), new Promise((done) => setTimeout(done, FONTS_WAIT_MS))]);
}

/**
 * The game file's landmarks: {"map name": [{"x": 12, "y": 30, "name": "Fountain", "icon": "icons/fountain.png"}]},
 * x and y a tile of that map, the name shown, and an icon (optional; a picture inside the game's folder). An entry
 * without a name or without whole x and y is left out, an icon that is no such path too, each with a warning; one
 * outside its map is left out when the map is played (its size is known then).
 */
function readLandmarks(value) {
  const landmarks = new Map();
  if (value === undefined) return landmarks;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    console.warn('game.json: landmarks must be {"map name": [{"x", "y", "name", "icon"}]}');
    return landmarks;
  }
  for (const [mapName, list] of Object.entries(value)) {
    if (!Array.isArray(list)) { console.warn(`game.json: landmarks of ${mapName} must be a list`); continue; }
    const kept = [];
    for (const entry of list) {
      const name = entry && typeof entry.name === 'string' ? entry.name.trim() : '';
      if (!name || !Number.isInteger(entry.x) || !Number.isInteger(entry.y) || entry.x < 0 || entry.y < 0) {
        console.warn(`game.json: a landmark of ${mapName} needs a name and whole x and y: ${JSON.stringify(entry)}`);
        continue;
      }
      let icon = null;
      if (entry.icon !== undefined) {
        if (typeof entry.icon === 'string' && LANDMARK_ICON.test(entry.icon) && !entry.icon.includes('..')) icon = `game/${entry.icon}`;
        else console.warn(`game.json: the icon of the landmark ${name} must be a picture inside the game's folder`);
      }
      kept.push({ x: entry.x, y: entry.y, name, icon });
    }
    landmarks.set(mapName, kept);
  }
  return landmarks;
}

/**
 * What belongs to the game that uses this client (game.json, optional): name, language, the texts it changes,
 * its theme's style sheet and the stats its new characters start with. Without that file the client works with
 * its default texts and its neutral look. ?theme=none in the address leaves the theme out, for testing.
 */
async function loadGame() {
  let game = {};
  try {
    const r = await fetch('game.json', { cache: 'no-store' });
    if (r.ok) game = await r.json();
  } catch { /* no file */ }
  configureTexts({ language: game.language, texts: game.texts });
  readSky(game);
  readLively(game);
  if (game.startingStats !== undefined) {
    newCharacterStats = startingStats(game.startingStats);
    if (String(newCharacterStats) !== String(game.startingStats)) {
      console.warn('game.json: startingStats must be six whole numbers from 1 to 9 that add up to 30; using the default');
    }
  }
  if (game.name) {
    document.title = game.name;
    $('game-name').textContent = game.name;
    document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', game.shortName || game.name);
  }
  if (game.chatMaxLine !== undefined) {
    const line = Number(game.chatMaxLine);
    if (Number.isInteger(line) && line >= 30 && line <= 512) chatMaxLine = line;
    else console.warn('game.json: chatMaxLine must be the server\'s chat_maxline, a whole number from 30 to 512; using 255');
  }
  if (game.viewRange !== undefined) {
    const range = Number(game.viewRange);
    if (Number.isInteger(range) && range >= VIEW_RANGE_LEAST && range <= VIEW_RANGE_MOST) gameViewRange = range;
    else console.warn(`game.json: viewRange must be the server's area_size, a whole number from ${VIEW_RANGE_LEAST} to ${VIEW_RANGE_MOST}; using ${VIEW_RANGE}`);
  }
  if (typeof game.soundFallback === 'string') {
    sound = new Sound({ fallback: game.soundFallback.toLowerCase(), dataUrl: config ? config.data : undefined });
  }
  applySoundSettings();
  $('settings-sound-note').hidden = sound.supported;
  gameLicense = readGameLicense(game);
  gameLandmarks = readLandmarks(game.landmarks);
  // The fonts load while the theme's sheet does: the first screen waits for both together.
  const fontsLoaded = loadGameFonts(game.fonts);
  readHud(game.hud);
  news.gameFile = gameNewsFile(game.news);
  news.fromUpdateHost = game.updateHostNews !== false;
  if (game.news !== undefined && !news.gameFile) console.warn('game.json: news must be a path inside the game\'s folder');
  const declared = companionPrefixes(game.companionPages);
  companion.prefixes = declared.prefixes;
  for (const problem of declared.problems) console.warn(`game.json: ${problem}`);
  const withTheme = new URLSearchParams(location.search).get('theme') !== 'none';
  if (withTheme && game.style && /^[\w./-]+\.css$/.test(game.style) && !game.style.includes('..')) {
    const sheet = document.createElement('link');
    sheet.rel = 'stylesheet';
    sheet.href = `game/${game.style}`;
    // The login screen waits for the theme (it stays hidden while the body is "loading"), so that it never shows
    // the neutral look for an instant; the drawing reads the theme again once it is there.
    await new Promise((resolve) => {
      sheet.addEventListener('load', () => { placePictures(sheet.href); resolve(); });
      sheet.addEventListener('error', () => { console.warn(`game.json: the style sheet ${game.style} did not load`); resolve(); });
      document.head.append(sheet);
    });
    readTheme();
  }
  gameThemeColor = typeof game.themeColor === 'string' ? game.themeColor : '';
  placeThemeColor();
  await fontsLoaded;
}

let gameThemeColor = '';         // the game file's themeColor, or ''
// What a themeColor may not be: what the probe would resolve against the page's text rather than give as a color.
const THEME_COLOR_REFUSED = /var\(|currentcolor|^\s*(inherit|initial|unset|revert|revert-layer)\s*$/i;

/** The browser's bars (the theme color): the game file's color, or else the page's own background as the theme
 *  leaves it, so they look part of the page; as #rrggbb, whatever the theme wrote (a var(), a color-mix()). */
function placeThemeColor() {
  const probe = document.createElement('i');
  // A game file's color that is no color would leave the probe the text's color: the page's background instead.
  // A var() passes CSS.supports whatever it names, and one the page lacks resolves to the text's color: none is taken;
  // nor currentcolor (the text's color itself), nor a CSS-wide keyword (inherit, initial, unset, revert…).
  const usable = gameThemeColor && !THEME_COLOR_REFUSED.test(gameThemeColor) && CSS.supports('color', gameThemeColor);
  probe.style.color = usable ? gameThemeColor : 'var(--page-background)';
  document.body.append(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  g.fillStyle = computed;
  g.fillRect(0, 0, 1, 1);
  const hex = `#${[...g.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', hex);
}

// --- login -----------------------------------------------------------------------------------------------

function setLoginStatus(text, isError = false) {
  const e = $('login-status');
  e.textContent = text;
  e.classList.toggle('error', isError);
}

function setUpLogin() {
  // The password is never read from the address; if it got there (an old link), it is removed from the bar
  // and from the history. The form has method="post" so that, if this code failed to load, the browser does
  // not put it in the address either.
  const params = new URLSearchParams(location.search);
  if (params.has('password')) {
    params.delete('password');
    const rest = params.toString();
    history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : ''));
  }
  let remembered = '';
  try { remembered = localStorage.getItem('user') || ''; } catch { /* storage blocked */ }
  $('user').value = params.get('user') || remembered;
  $('new-account').addEventListener('change', () => {
    $('login-button').textContent = t($('new-account').checked ? 'login.next' : 'login.enter');
    $('password').autocomplete = $('new-account').checked ? 'new-password' : 'current-password';
  });
  $('login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const user = $('user').value.trim();
    const isNew = $('new-account').checked;
    $('login-button').disabled = true;
    $('server-choice').disabled = true;      // the server is the session's from here on
    const password = $('password').value;
    // What the login tells goes on the login screen and, once it shows, on the game world choice.
    const say = (text) => { setLoginStatus(text); setGameWorldStatus(text); };
    loggingIn = true;
    try {
      log(`login attempt: ${user}${isNew ? ' (new account)' : ''}`);
      // The server is the one the server choice shows: a form sent before the choice was built waits for it.
      await serversReady;
      log(`connecting through ${config.bridge} to ${config.gameHost}:${config.gamePort}`);
      const form = { user, password, isNew };
      // The news of the server, read while the login goes on and shown, when it is new, before the characters.
      const unseen = newsUnseen;
      newsUnseen = false;
      const signal = leaving.signal;
      startNews();
      const result = await login(config, form, (text) => { log(`step: ${text}`); say(text); },
        { signal: leaving.signal, chooseGameWorld: askGameWorld,
          beforeCharacters: (accepted) => newsBeforeCharacters(accepted, signal, unseen) });
      if (result.characters) {
        log(`login: ${user} has ${result.characters.list.length} characters`);
        say('');
        await openCharacters(result.characters, user);
      } else {
        log(`login ok: ${user} on ${result.mapName} (${result.x}, ${result.y})`);
        account = { user, password, world: form.world };
        await startGame(result, user, say);
      }
    } catch (error) {
      log(`login failed: ${error.stack || error.message}`);
      if (!isCancelled(error)) {
        if (!$('game-world-screen').hidden) showScreen('login-screen');
        setLoginStatus(error.message, true);
      }
    } finally {
      loggingIn = false;
      $('login-button').disabled = false;
      $('server-choice').disabled = false;
      gameWorldChoice.worlds = [];
      if (news.mode === 'new') closeNews();        // the login ended some other way: its notice goes with it
    }
  });
}

// --- news ------------------------------------------------------------------------------------------------
// The news of the server played (news.js): read at every login from the login screen, while the login goes on,
// and shown in the news notice before the characters are asked for, where the Mana client shows its updater
// window (gui/updaterwindow.cpp), when its text is not the one this browser's player last went on from. The
// notice has one button, "Continue"; Enter and Escape press it. A news file of the game that takes longer than
// NEWS_QUIET_MS shows the notice meanwhile, so that its button gives the read up; one that never comes is given
// up by itself (NEWS_WAIT_MS) and the login goes on.
// The update host's news is another matter: its address is the server's choice, and how long the login takes to
// go on would tell that server what the address did in the player's network (refused at once, silent, answered
// with something else). So a login waits for it NEWS_HOST_WAIT_MS at most, and exactly that long whenever no
// news came of it, whatever the reason; the browser then remembers that the server's update host gave nothing,
// and the next logins do not wait at all: the file is asked for behind the login, and if it gives news after
// all, the "News" link shows it and the login after that waits for it again. Once read in a session, the news can be read again from the character
// selection and from the settings; a reconnection and a change of character never show it.
// A link of the news that leads to an http or https address is a button: it asks first, showing the whole address
// it leads to (never its label, which may say anything) and its site, and opens it in a new tab that knows
// nothing of this page. Any other link is shown as its label or the name it stands for, as in a dialog.

const NEWS_QUIET_MS = 400;         // a news file that arrives within this is never seen loading
const NEWS_HOST_WAIT_MS = 1500;    // how long a login waits for an update host's news, and for its failure
const NO_HOST_NEWS = '-';          // kept in place of a mark: the server's update host gave no news last time
const NEWS_TAPS_AFTER_MS = 500;    // "Continue" and "Open" take no tap for this long after they come under the finger
const newsRead = new NewsRead();
const news = {
  gameFile: null,                  // the address of the news file the game file names
  fromUpdateHost: true,            // false: the game file says never to read an update host's news
  waited: 0,                       // for the test API: how long the last login waited for the news, in ms
  override: undefined,             // for the test API: the game file's "news" as a test gives it (null: none)
  early: null,                     // {url, promise, stop}: the read started with the login
  source: null,                    // {kind: 'game' | 'updateHost', url}: where this session's news is read from
  updateHost: null,                // the update host the login server announced, as it wrote it
  text: null,                      // the news read in this session
  mode: null,                      // why the notice shows: 'new' (a login waits for it) or 'again' (asked for)
  reading: null,                   // the read the notice waits for
  shown: null,                     // the text the notice shows
  done: null,                      // what the login waits for: called when the notice closes
  asking: null,                    // the link question: {href, site}
  deafSince: -Infinity,
  opener: null,
  reads: 0,                        // for the test API: reads started, and what the last one ended gave
  lastRead: null,
};
let newsUnseen = false;            // for the test API: its next login goes on from news as if it had been read

function newsDeaf() { return performance.now() - news.deafSince < NEWS_TAPS_AFTER_MS; }

/** Where the news of the server chosen is read from, given the update host its login server announced: its
 *  own news file, else the game's, else news.txt at the update host; null when there is none. */
function newsSource(updateHost) {
  const named = news.override === undefined ? ownNewsFile(config.news) || news.gameFile : gameNewsFile(news.override);
  if (named) return { kind: 'game', url: named };
  const hosted = news.fromUpdateHost && config.updateHostNews ? hostNewsFile(updateHost) : null;
  return hosted ? { kind: 'updateHost', url: hosted } : null;
}

/** Starts reading a news file: {url, promise (its text or null), stop()}. An update host's must be where it was
 *  asked for: the address checked is the one read. */
function readNews(url, kind = 'game') {
  const control = new AbortController();
  const read = ++news.reads;
  const promise = fetchNews(url, control.signal, { redirects: kind !== 'updateHost' }).then((text) => {
    if (read === news.reads) news.lastRead = text === null ? 'none' : 'text';
    log(`news: ${text === null ? 'none' : `${text.length} characters`}`);
    return text;
  });
  return { url, promise, stop: () => control.abort() };
}

/** A login starts: the news file the game or the deployment names is asked for at once, so that it is there by
 *  the time the login server has answered. The update host's is only known then. */
function startNews() {
  if (news.early) news.early.stop();
  const source = newsSource(null);
  news.early = source ? readNews(source.url) : null;
}

/** The "News" links show once the session has news to read again. */
function drawNewsLinks() {
  for (const id of ['selection-news', 'settings-news']) $(id).hidden = news.text === null;
}

/**
 * The login server accepted the account: the login goes on once this resolves. With no news, or news this
 * browser's player went on from already, at once; with new news, when the player presses "Continue".
 * signal: the login's; once it aborts (the player left) nothing more is shown.
 * unseen: for the test API, a login that goes on from whatever news there is without the notice.
 */
async function newsBeforeCharacters(accepted, signal, unseen = false) {
  const started = performance.now();
  const gone = () => signal.aborted;
  news.updateHost = accepted.toldUpdateHost || null;
  news.source = newsSource(accepted.updateHost);
  news.text = null;
  news.waited = 0;
  drawNewsLinks();
  const early = news.early;
  news.early = null;
  if (!news.source) { if (early) early.stop(); return; }
  const { kind, url } = news.source;
  const server = config.name;
  let reading = early;
  if (!reading || reading.url !== url) {
    if (early) early.stop();
    reading = readNews(url, kind);
  }
  const within = (ms) => Promise.race([reading.promise.then((text) => ({ text })),
    new Promise((resolve) => { setTimeout(resolve, Math.max(0, ms), null); })]);
  let first;
  if (kind === 'updateHost') {
    if (newsRead.get(server) === NO_HOST_NEWS) {
      // It gave nothing last time: the login does not wait for it. If it gives news now, the session has it,
      // and the next login waits again.
      reading.promise.then((text) => {
        if (gone() || text === null) return;
        if (newsRead.get(server) === NO_HOST_NEWS) newsRead.set(server, null);
        if (news.source && news.source.url === url) takeNews(text);
      });
      return;
    }
    first = await within(NEWS_HOST_WAIT_MS);
    if (!first || first.text === null) {
      // No news, for whatever reason: the login goes on at the same moment in every case.
      reading.stop();
      await new Promise((resolve) => { setTimeout(resolve, Math.max(0, NEWS_HOST_WAIT_MS - (performance.now() - started))); });
      if (!gone()) newsRead.set(server, NO_HOST_NEWS);
      news.waited = performance.now() - started;
      return;
    }
  } else if (unseen) first = { text: await reading.promise };
  else first = await within(NEWS_QUIET_MS);
  if (gone()) { reading.stop(); return; }
  if (first) {
    takeNews(first.text);
    if (unseen || first.text === null || newsMark(first.text) === newsRead.get(server)) {
      news.waited = performance.now() - started;
      return;
    }
  }
  await new Promise((resolve) => { openNews('new', reading, null, resolve); });
  news.waited = performance.now() - started;
}

/** The news read in this session, for the "News" links. */
function takeNews(text) {
  if (text !== null) news.text = text;
  drawNewsLinks();
}

/** The nodes of a row of the news: text, spans for what a text code colors or makes bold, and a button for the
 *  label of a link that may be opened. What the file says is only ever put in text nodes. */
function newsRowNodes(row) {
  const { separator, runs } = parseTextCodes(row, { link: codeNames.link, links: true });
  if (separator) return null;
  return runs.map((run) => {
    const address = run.link === null ? null : linkAddress(run.link);
    const classes = [run.color === null ? '' : `text-code-${run.color}`, run.bold ? 'text-bold' : ''].filter(Boolean);
    if (!address && !classes.length) return document.createTextNode(run.text);
    const node = document.createElement(address ? 'button' : 'span');
    if (address) {
      node.type = 'button';
      classes.push('news-link');
      node.addEventListener('click', () => askNewsLink(address));
    }
    node.className = classes.join(' ');
    node.textContent = run.text;
    return node;
  });
}

/** Puts a text in the notice, or what is said in its place (loading, nothing to read). */
function drawNews(text, status = '') {
  news.shown = text;
  $('news-status').textContent = status;
  $('news-status').hidden = !status;
  $('news-body').replaceChildren(...(text === null ? [] : newsRows(text).map((row) => {
    const nodes = row ? newsRowNodes(row) : [];
    if (nodes === null) return document.createElement('hr');
    const line = document.createElement('p');
    if (!row) line.className = 'blank';
    line.append(...nodes);
    return line;
  })));
  $('news-body').hidden = text === null;
  $('news-body').scrollTop = 0;
}

/** A text arrived for the notice: shown, once the names its links may stand for are known (a link to an item
 *  without a label shows the item's name, which the client data gives). */
async function showNewsText(text, reading) {
  if (!data && /@@[^|@]*\|@@/.test(text)) {
    try { await loadData(); } catch { /* the names stay unknown: the links show what they were written as */ }
    if (news.reading !== reading) return;
  }
  drawNews(text);
  if (news.mode === 'new') news.deafSince = performance.now();    // it came under the finger just now
}

/**
 * Opens the news notice. mode 'new': a login waits; the read's text is shown when it comes, and the notice
 * closes by itself when there is none or it is what the player went on from already. mode 'again': the
 * session's news at once, and whatever the file says now when that comes.
 */
function openNews(mode, reading, opener = null, done = null) {
  if ($('news').open) closeNews();
  Object.assign(news, { mode, reading, opener, done, asking: null, deafSince: performance.now() });
  $('news-continue').textContent = t(mode === 'new' ? 'news.continue' : 'news.close');
  drawNewsQuestion();
  if (mode === 'again') drawNews(news.text); else drawNews(null, t('news.loading'));
  $('news').showModal();
  giveFocus($('news-continue'));
  reading.promise.then((text) => {
    if (news.reading !== reading) return;
    takeNews(text);
    if (mode === 'new' && (text === null || newsMark(text) === newsRead.get(config.name))) { closeNews(); return; }
    if (text !== null && text !== news.shown) showNewsText(text, reading);
  });
}

/** Closes the notice, however it was asked: the read it waited for is given up, the text it showed is the one
 *  this browser's player went on from, and the login that waited goes on. */
function closeNews() {
  const { reading, shown, done, opener } = news;
  Object.assign(news, { mode: null, reading: null, shown: null, done: null, asking: null, opener: null });
  if (reading) reading.stop();
  if (shown !== null && config) newsRead.set(config.name, newsMark(shown));
  if ($('news').open) $('news').close();
  $('news-body').replaceChildren();
  if (opener && opener.isConnected && !opener.closest('[hidden]')) giveFocus(opener);
  if (done) done();
}

/** Reads the news again, from one of its links. */
function readNewsAgain(opener) {
  if ($('news').open || news.text === null || !news.source) return;
  openNews('again', readNews(news.source.url, news.source.kind), opener);
}

function drawNewsQuestion() {
  const asking = news.asking;
  $('news-question').hidden = !asking;
  $('news-buttons').hidden = !!asking;
  $('news-address').textContent = asking ? asking.href : '';
  $('news-site').textContent = asking ? t('news.linkSite', { site: asking.site }) : '';
}

/** The link question: the whole address a link leads to, before anything is opened. */
function askNewsLink(address) {
  if (newsDeaf()) return;
  news.asking = address;
  news.deafSince = performance.now();
  drawNewsQuestion();
  giveFocus($('news-cancel'));
}

function answerNewsLink(open) {
  const asking = news.asking;
  if (!asking) return;
  news.asking = null;
  drawNewsQuestion();
  giveFocus($('news-continue'));
  // A new tab that cannot reach this page nor learn where it came from.
  if (open) window.open(asking.href, '_blank', 'noopener,noreferrer');
}

function setUpNews() {
  // A tap is held back for a moment after the button comes under the finger. So is a key on the notice that
  // came by itself, between the login and the characters: the Enter that sent the login, pressed again, must
  // not go on from news nobody saw. On what the player opened, a key is not held back (its click has no detail).
  const held = (e) => newsDeaf() && (e.detail > 0 || (news.mode === 'new' && !news.asking));
  $('news-continue').addEventListener('click', (e) => { if (!held(e)) closeNews(); });
  $('news-open').addEventListener('click', (e) => { if (!(e.detail > 0 && newsDeaf())) answerNewsLink(true); });
  $('news-cancel').addEventListener('click', () => answerNewsLink(false));
  // Escape: the browser's own "cancel" of a dialog. It takes the link question back first.
  $('news').addEventListener('cancel', (e) => {
    e.preventDefault();
    if (news.asking) answerNewsLink(false);
    else if (!(news.mode === 'new' && newsDeaf())) closeNews();
  });
  $('news').addEventListener('close', () => { if (news.mode) closeNews(); });
  // Enter goes on, wherever the focus is, unless it is on a link or on a button of the link question (which it
  // presses, as the browser has it).
  $('news').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || news.asking) return;
    const button = e.target.closest('button');
    if (button && button !== $('news-continue')) return;
    e.preventDefault();
    if (!e.repeat && !(news.mode === 'new' && newsDeaf())) closeNews();
  });
  $('selection-news').addEventListener('click', () => readNewsAgain($('selection-news')));
  $('settings-news').addEventListener('click', () => readNewsAgain($('settings-news')));
}

// --- game world choice -----------------------------------------------------------------------------------
// The screen a login gets when the login server lists several game worlds: their names and how many players
// are on each. One is picked by a tap, or with the arrows and Enter; "Back" returns to the login screen. A
// session asks once: its reconnections and changes of character go to the same one (session.js).

const gameWorldChoice = { worlds: [], busy: false };

function setGameWorldStatus(text) { $('game-world-status').textContent = text; }

/** Shows the game world choice and resolves to the one picked. Going back to the login screen ends the login
 *  that waits on it (session.js, Cancelled). */
function askGameWorld(worlds) {
  return new Promise((resolve) => {
    gameWorldChoice.worlds = worlds;
    gameWorldChoice.busy = false;
    $('game-world-account').textContent = deployment.servers.length > 1 ? config.name : '';
    $('game-world-list').replaceChildren(...worlds.map((world) => {
      const button = createButton('', () => {
        if (gameWorldChoice.busy) return;
        gameWorldChoice.busy = true;
        for (const other of $('game-world-list').children) other.disabled = true;
        button.setAttribute('aria-pressed', 'true');
        log(`game world chosen: ${world.name}`);
        resolve(world);
      }, 'game-world');
      const name = document.createElement('strong');
      name.textContent = world.name;
      const players = document.createElement('small');
      players.textContent = t('gameWorlds.players', { n: world.players });
      button.append(name, players);
      return button;
    }));
    setGameWorldStatus('');
    showScreen('game-world-screen');
    $('game-world-list').firstElementChild?.focus();
  });
}

function setUpGameWorldChoice() {
  $('game-world-back').addEventListener('click', () => backToLogin(''));
  $('game-world-form').addEventListener('submit', (event) => event.preventDefault());
  // The arrows go from one game world to the next; Escape is the way back.
  $('game-world-form').addEventListener('keydown', (event) => {
    const options = [...$('game-world-list').children];
    const at = options.indexOf(document.activeElement);
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (step && options.length) {
      event.preventDefault();
      options[at < 0 ? 0 : (at + step + options.length) % options.length].focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      backToLogin('');
    }
  });
}

// --- character creation ----------------------------------------------------------------------------------
// The screen an account without a character gets after the login: a name, a hair style and a hair color, with
// a preview made of beings like those of the map, dressed and drawn by the same code: the big view and the four
// direction views. No gender is asked: the server creates every character neutral, and the preview has the
// neutral body the game will draw for it. Each hair style is offered as a sample in the hair color chosen, each
// hair color as a swatch of its tones, both named as the client data names them (in the page's language where the
// language files carry the name).

const PREVIEW_SIZE = 64;           // what a preview holds: 64 x 64 map pixels, more where a being is drawn taller
const PREVIEW_FOOT_ROOM = 6;       // map pixels under a previewed being's feet
const PREVIEW_TOP_ROOM = 2;        // and over the highest pixel it paints
const FIGURE_ACTIONS = ['stand', 'walk', 'sit'];   // what the equipment window's figure is sized for
const FIGURE_ROOM = 2;             // map pixels left around what the equipment window's figure paints in them
let equipmentFigure = null;        // how the equipment window's figure was last drawn: {scale, box, room}
const PREVIEW_CONTEXT = { willReadFrequently: true };   // a small canvas kept in memory: reading it back is cheap
const CREATION_DIRECTIONS = ['down', 'left', 'up', 'right'];   // the direction views, in their order
const CREATION_ACTIONS = ['stand', 'walk'];   // what the preview plays: the box a figure is drawn in holds both
const CREATION_MARGIN = 1;         // map pixels left clear around a figure in a view
const SAMPLE_PART = 0.55;          // how much of a figure's height a hair style sample shows, from the top
const SAMPLE_BATCH = 6;            // hair style samples dressed together, between two pauses
// The box a figure is drawn in when nothing of the look paints (map pixels from its feet): two tiles high.
const DEFAULT_FIGURE_BOX = { left: -TILE / 2, top: -2 * TILE, right: TILE / 2, bottom: CREATION_MARGIN };
const NAME_SAY_PAUSE_MS = 900;     // a name hint of the same kind is told to a screen reader after this pause in the typing
const creation = {
  pending: null,                 // session.js's Characters while the screen shows
  user: '',
  fromSelection: false,          // it was opened from the character selection, where "Back" returns
  choices: null,                 // {hairStyles, hairStyleNames, hairColors: [{id, swatch, tones, name}]} (data.js)
  look: { hairStyle: 0, hairColor: 0 },
  views: [],                     // the big view first, then the direction views: {being, canvas, button, direction}
  being: null,                   // the big view's being
  bigDirection: 'down',          // where the big view faces
  walking: false,                // Walk: the previews walk in place
  samples: [],                   // a hair style sample each: {hairStyle, being, canvas, button, version (of its
                                 // dressing), drawnAs (the version drawn)}
  samplesReady: false,           // every sample is drawn in the hair color chosen
  figureBox: null,               // the box every hair style's figure fits in (map pixels from its feet), once known
  figureBoxes: new Map(),        // that box by the hair styles offered (their numbers joined), kept for the next time
  growingBox: null,              // the box of the samples measured so far, while the first ones are dressed
  measured: new Map(),           // the hair styles whose samples were measured into it, with each one's own box
  batchesStarted: 0,             // batches of samples begun since the page loaded (for the test API)
  opening: 0,                    // counts the openings of the screen (and its closings): a pass of an earlier one stops
  dressing: null,                // the views being dressed in the look chosen (a promise)
  sampleLayout: '',              // the size the samples were laid out at when they were last drawn
  saidKind: 'info',              // the kind of name hint a screen reader was last told
  sayTimer: null,                // tells it the hint after a pause in the typing
  ready: false,                  // the views show the look chosen (their sprites have loaded)
  ticket: 0,                     // counts the looks asked for: only the last one to load marks the views ready
  sampleTicket: 0,               // the same for the hair colors the samples were dressed in
  nameLeft: false,               // the name field was left with something in it: a name too short is told as wrong
  busy: false,
  lastFrame: 0,
};

function setCreationStatus(text, isError = false) {
  const e = $('creation-status');
  e.textContent = text;
  e.classList.toggle('error', isError);
}

async function loadData() {
  if (!data) {
    const loading = new GameData(resources, config.itemIndex);
    await loading.load();
    data = loading;
  }
}

function showScreen(id) {
  for (const screen of ['login-screen', 'game-world-screen', 'selection-screen', 'creation-screen', 'game-screen']) {
    $(screen).hidden = screen !== id;
  }
  if (id === 'login-screen') loginFilled = loginFields();    // as the page leaves it: what a reload would not lose
  if (id !== 'game-screen') closeCompanion();                // a companion page is the game's: it goes with it
  drawNewVersion();
}

// --- the client version ----------------------------------------------------------------------------------
// The file server writes the version of the client files into the page (version.js); a version check asks it
// which one it serves now: at the start, when the page shows again and every few minutes. Another one means an
// update landed while the page was open. The page reloads by itself only on the login screen with no session,
// as the page filled it (a field changed, a status line such as the reason of a lost connection, a dialog of
// the screen or a login under way keep it, and it tries again later); never on the game world choice, the
// characters or in the game. In the game the new version card offers the reload, and "Later" puts it away until
// yet another version comes. When the file server serves the page's own version again, the card goes.
// A reload that brought back the page it left (a browser that keeps the page itself) is not tried again for
// the same version, so the page never reloads in a loop.

const RELOADED_FOR = 'reloadedForVersion';   // sessionStorage: the version the last reload by itself was for
const RELOAD_RETRY_MS = 10000;               // a reload put off for something under way is tried again after
const NEW_VERSION_TAPS_AFTER_MS = 500;       // the card's buttons take no tap for this long after it shows
const ownVersion = pageVersion();
let versionCheck = null;
let otherVersion = null;                     // the version served, when it is not the page's own
let versionLater = null;                     // the version whose card "Later" put away
let newVersionShownAt = -Infinity;
let overlayShiftedAt = -Infinity;           // when the new version card last went into the overlay or out of it
let reloadRetry = null;
let dataServed = null;                       // the data's version the last version check found served
let dataVersionSet = null;                   // the test API's own data version, or null
let loggingIn = false;                       // a login sent from the login screen that has not ended
let loginFilled = null;                      // the login form's fields as the page filled them

/** The login form's fields: the user, the password and "I'm new". */
function loginFields() {
  return JSON.stringify([$('user').value, $('password').value, $('new-account').checked]);
}

function onVersionAnswer(version) {
  if (version === ownVersion) {
    if (otherVersion) log(`client version ${version} served again, this page's own`);
    otherVersion = null;
    clearTimeout(reloadRetry);
    drawNewVersion();
    return;
  }
  if (version !== otherVersion) log(`client version ${version} served; this page runs ${ownVersion}`);
  otherVersion = version;
  drawNewVersion();
  if ($('login-screen').hidden) return;      // the next check, or the next login screen
  if (reloadWaits()) {
    clearTimeout(reloadRetry);
    reloadRetry = setTimeout(() => { if (otherVersion) onVersionAnswer(otherVersion); }, RELOAD_RETRY_MS);
    return;
  }
  let reloaded = null;
  try {
    reloaded = sessionStorage.getItem(RELOADED_FOR);
    if (reloaded !== version) sessionStorage.setItem(RELOADED_FOR, version);
  } catch {
    return;                                  // storage blocked: no way to tell a reload from a loop
  }
  if (reloaded === version) return;
  log(`reloading by itself for client version ${version}`);
  location.reload();
}

/**
 * The client version answered, joined with the data's when the file server serves the page's data under another
 * version than the one it was read with (the data changed while the page was open: the files it kept for good
 * would mix with new ones), so that it is told as another version: a reload on the login screen, the new version
 * card in the game. The data's version is read from /config.json, the entry of the server played (its data folder).
 */
async function withDataVersion(version) {
  const own = ownDataVersion();
  if (!own) return version;
  try {
    const r = await fetch('config.json', { cache: 'no-store' });
    const c = r.ok ? await r.json() : null;
    const entries = c && Array.isArray(c.servers) ? c.servers : [c];
    const entry = entries.find((e) => e && typeof e === 'object' && (e.data || 'data/') === config.data);
    const served = entry && typeof entry.dataVersion === 'string' ? entry.dataVersion : null;
    if (served) dataServed = served;
    if (served && served !== own) return `${version}+${served}`;
  } catch { /* offline, or the server restarting: the next check asks again */ }
  return version;
}

/** The data's version the page reads its data with (the test API may say another), or null. */
function ownDataVersion() {
  return dataVersionSet ?? (resources ? resources.version : null);
}

/** Whether the login screen holds something a reload would lose: a login under way, a field that is not as the
 *  page filled it, a line on its status (a refusal, the reason of a lost connection), the news, the license,
 *  the install steps or the browser's install prompt. */
function reloadWaits() {
  return loggingIn || loginFilled === null || loginFields() !== loginFilled
    || $('login-status').textContent !== '' || $('news').open || $('license').open
    || $('install-steps').open || install.asking;
}

/** The new version card: while playing, when another version is served and "Later" did not put it away. Its
 *  buttons take no tap for a moment after it shows: it comes without the player's doing, under a finger. */
function drawNewVersion() {
  const hidden = !otherVersion || otherVersion === versionLater || $('game-screen').hidden;
  if (!hidden && $('new-version').hidden) newVersionShownAt = performance.now();
  $('new-version').hidden = hidden;
  placeNewVersion();
}

function newVersionDeaf() { return performance.now() - newVersionShownAt < NEW_VERSION_TAPS_AFTER_MS; }

/** The new version card goes into the overlay, as its first part, while both show, and back among the cards
 *  otherwise: the overlay covers the cards, but not this one (a page back from the background may find another
 *  version and the connection lost at once; its Reload mends both). The other cards stay under the overlay, and
 *  the overlay's lines make room for the card. Whatever the move shifts under a finger takes no tap for a
 *  moment: the card, and the overlay's buttons. */
function placeNewVersion() {
  const card = $('new-version');
  const inOverlay = !card.hidden && !$('overlay').hidden;
  if ((card.parentElement === $('overlay')) === inOverlay) return;
  const focused = card.contains(document.activeElement) ? document.activeElement : null;
  if (inOverlay) $('overlay').prepend(card); else $('cards').append(card);
  if (focused) focused.focus({ preventScroll: true });   // a move takes the focus away: a keyboard keeps its place
  if (!$('overlay').hidden) overlayShiftedAt = performance.now();
  if (!card.hidden) newVersionShownAt = performance.now();
}

function overlayDeaf() { return performance.now() - overlayShiftedAt < NEW_VERSION_TAPS_AFTER_MS; }

function setUpVersion() {
  $('new-version-reload').addEventListener('click', () => {
    if (newVersionDeaf()) return;
    log(`reload for client version ${otherVersion}, asked from the game`);
    location.reload();
  });
  $('new-version-later').addEventListener('click', () => {
    if (newVersionDeaf()) return;
    versionLater = otherVersion;
    drawNewVersion();
  });
  // The overlay shows and goes from many places: the card follows it.
  new MutationObserver(placeNewVersion).observe($('overlay'), { attributes: true, attributeFilter: ['hidden'] });
  versionCheck = new VersionCheck(ownVersion, { onAnswer: (version) => withDataVersion(version).then(onVersionAnswer) });
  versionCheck.start();
}

/** What login() returned for an account it did not enter with: the character creation when it has no
 *  character, the character selection otherwise. */
async function openCharacters(pending, user) {
  if (pending.list.length) await openSelection(pending, user);
  else await openCreation(pending, user);
}

/** Shows the character creation screen: for an account without a character, or from the character selection. */
async function openCreation(pending, user, fromSelection = false) {
  creation.pending = pending;
  creation.user = user;
  creation.fromSelection = fromSelection;
  creation.choices = null;
  creation.ready = false;
  creation.views = [];
  creation.being = null;
  creation.samples = [];
  creation.samplesReady = false;
  creation.figureBox = null;
  creation.growingBox = null;
  creation.measured = new Map();
  endSamplePasses();
  creation.sampleLayout = '';
  creation.saidKind = 'info';
  clearTimeout(creation.sayTimer);
  $('creation-name-said').textContent = '';
  const big = $('creation-preview');
  big.width = big.width;                       // empty until the box of every hair style is known
  creation.bigDirection = 'down';
  creation.walking = !reducedMotion.matches;     // it walks from the start, unless the device asks for reduced motion
  creation.nameLeft = false;
  $('creation-name').value = '';
  $('creation-name').maxLength = NAME_MAX;
  for (const id of ['creation-styles', 'creation-colors', 'creation-directions']) $(id).replaceChildren();
  showScreen('creation-screen');
  $('creation-screen').scrollTop = 0;
  drawCreation();
  setCreationStatus(t('creation.loading'));
  try {
    await loadData();
    creation.choices = await data.creationChoices();
  } catch (error) {
    log(`character creation: ${error.stack || error.message}`);
    setCreationStatus(t('creation.unavailable', { detail: error.message }), true);
    return;
  }
  const { hairStyles, hairStyleNames, hairColors } = creation.choices;
  creation.figureBox = creation.figureBoxes.get(hairStyles.join()) || null;
  // Like the Mana client, the screen opens on a hair style and a hair color picked at random.
  const any = (list) => list[Math.floor(Math.random() * list.length)];
  creation.look = { hairStyle: any(hairStyles) ?? 0, hairColor: any(hairColors)?.id ?? 0 };
  const previewBeing = (direction) => {
    const being = new Being(0, 'player', 0, 0, 0);
    being.gender = NEUTRAL;                    // as the server creates every character
    being.dir = direction;
    return being;
  };
  creation.views = [{ being: previewBeing('down'), canvas: $('creation-preview'), button: null, direction: null },
    ...CREATION_DIRECTIONS.map((direction) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'creation-direction';
      const view = document.createElement('div');
      view.className = 'creation-direction-view';
      const canvas = document.createElement('canvas');
      view.append(canvas);
      const name = document.createElement('span');
      name.textContent = t(`creation.facing.${direction}`);
      button.append(view, name);
      button.addEventListener('click', () => turnBigView(direction));
      return { being: previewBeing(direction), canvas, button, direction };
    })];
  creation.being = creation.views[0].being;
  $('creation-directions').replaceChildren(...creation.views.slice(1).map((view) => view.button));
  creation.samples = hairStyles.map((hairStyle, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'creation-sample';
    button.setAttribute('role', 'radio');
    const name = hairStyleName(hairStyle);
    button.setAttribute('aria-label', t('creation.styleLabel', { name, n: index + 1, total: hairStyles.length }));
    button.title = name;
    const canvas = document.createElement('canvas');
    const number = document.createElement('span');
    number.setAttribute('aria-hidden', 'true');
    number.textContent = String(index + 1);
    button.append(canvas, number);
    button.addEventListener('click', () => { changeLook({ hairStyle }); showChosenSample(); });
    const being = previewBeing('down');
    being.hairStyle = hairStyle;
    return { hairStyle, being, canvas, button, version: 0, drawnAs: -1 };
  });
  $('creation-styles').replaceChildren(...creation.samples.map((sample) => sample.button));
  $('creation-colors').replaceChildren(...hairColors.map((color, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'creation-swatch';
    button.setAttribute('role', 'radio');
    const name = hairColorName(color, index);
    button.setAttribute('aria-label', name);
    button.title = name;
    for (const tone of color.tones) {
      const band = document.createElement('i');
      band.style.background = tone;
      button.append(band);
    }
    button.addEventListener('click', () => changeLook({ hairColor: color.id }));
    return button;
  }));
  setCreationStatus('');
  changeLook({}, true);
  showChosenSample(false);
  creation.lastFrame = performance.now();
  requestAnimationFrame(drawPreview);
}

/** Stops the samples' passes under way: the screen opened again, or was left. */
function endSamplePasses() {
  creation.opening++;
  creation.sampleTicket++;
}

/** A hair style's name as the page shows it: the data's, in the page's language where it has it. */
function hairStyleName(hairStyle) {
  const styles = creation.choices ? creation.choices.hairStyles : [];
  return dataName('hairStyleName', creation.choices?.hairStyleNames?.[hairStyle] || '')
    || t('creation.hairStyleNumber', { n: styles.indexOf(hairStyle) + 1 });
}

/** A hair color's name as the page shows it, the same way; index: its place among those offered. */
function hairColorName(color, index) {
  return dataName('hairColorName', color.name || '') || t('creation.hairColorNumber', { n: index + 1 });
}

/** A name of the client data in the page's language: the language files carry it under `${kind}.${its words in
 *  camel case}` ('hairStyleName.longAndCurly' for "Long and curly"); without that, the name as the data writes it,
 *  with a capital first letter. */
function dataName(kind, name) {
  const words = name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return name;
  const key = `${kind}.${words.map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w)).join('')}`;
  const text = t(key);
  return text === key ? name.charAt(0).toLocaleUpperCase() + name.slice(1) : text;
}

/** Changes part of the look and dresses the views again; a new hair color dresses the samples too (all: every
 *  sample, as when the screen opens). */
function changeLook(change, all = false) {
  if (creation.busy || !creation.choices) return;
  const newColor = all || (change.hairColor !== undefined && change.hairColor !== creation.look.hairColor);
  Object.assign(creation.look, change);
  creation.ready = false;
  const ticket = ++creation.ticket;
  creation.dressing = Promise.all(creation.views.map((view) => {
    Object.assign(view.being, creation.look);
    return dressBeing(view.being, data, resources);
  })).then(() => { if (ticket === creation.ticket) creation.ready = true; });
  if (newColor) dressSamples();
  drawCreation();
}

/** Dresses every hair style sample in the hair color chosen, SAMPLE_BATCH at a time with a pause between (the screen
 *  keeps answering whatever the number of hair styles), the one chosen first, then those not measured yet. A new hair color starts them over;
 *  leaving the screen, or opening it again, stops them (a pass checks its opening and its ticket after every
 *  pause). The first time, the box every figure fits in is worked out from them as they come, each hair style
 *  measured once whatever the hair color it was dressed in (also by a pass cut short, but only once its dressing
 *  really gave it its sprites), and fixed as soon as every
 *  one is: the views are drawn only then, so that they never change their enlargement whatever the hair style. It is
 *  kept for the next time the screen opens. Where the samples paint nothing (broken data), the box is the look
 *  chosen's own. */
async function dressSamples() {
  creation.samplesReady = false;
  const ticket = ++creation.sampleTicket;
  const opening = creation.opening;
  const styles = creation.choices.hairStyles.slice();
  const samples = creation.samples;
  const color = creation.look.hairColor;
  // The one chosen first; then, while the box is worked out, those not measured yet, so that passes cut short one
  // after another still get to the end of them.
  const rank = (sample) => (sample.hairStyle === creation.look.hairStyle ? 0 : creation.measured.has(sample.hairStyle) ? 2 : 1);
  const order = samples.map((sample, index) => ({ sample, index }))
    .sort((a, b) => rank(a.sample) - rank(b.sample) || a.index - b.index).map(({ sample }) => sample);
  for (let i = 0; i < order.length; i += SAMPLE_BATCH) {
    const current = () => opening === creation.opening && ticket === creation.sampleTicket;
    await creationPause(current);
    if (!current()) return;
    const batch = order.slice(i, i + SAMPLE_BATCH);
    creation.batchesStarted++;
    const dressed = await Promise.all(batch.map(async (sample) => {
      sample.being.hairColor = color;
      const given = await dressBeing(sample.being, data, resources);
      sample.version++;
      return given;
    }));
    if (opening !== creation.opening) return;
    // Measured: the samples this pass really dressed, also when a new hair color cut it short (the hair styles are
    // the same); one whose dressing a later one took over is measured by that one.
    measureSamples(batch.filter((_, index) => dressed[index]), styles);
    if (ticket !== creation.sampleTicket) return;
  }
  if (!creation.figureBox) {
    await creation.dressing;                 // the look chosen, whose own box stands in where the samples gave none
    if (opening !== creation.opening || ticket !== creation.sampleTicket) return;
    creation.figureBox = figureBox([creation.being]) || DEFAULT_FIGURE_BOX;
  }
  creation.samplesReady = true;
}

/** Joins the boxes of samples just dressed into the one being worked out, once for each hair style, and fixes it
 *  (and keeps it for the next opening) once every hair style offered was measured. */
function measureSamples(batch, styles) {
  if (creation.figureBox) return;
  for (const sample of batch) {
    if (creation.measured.has(sample.hairStyle)) continue;
    creation.measured.set(sample.hairStyle, sample.being.sprite ? sample.being.paintedBox(CREATION_ACTIONS) : null);
    if (!creationPaintsNothing) creation.growingBox = figureBox([sample.being], creation.growingBox);
  }
  if (creation.growingBox && styles.every((id) => creation.measured.has(id))) {
    creation.figureBox = creation.growingBox;
    creation.figureBoxes.set(styles.join(), creation.figureBox);
  }
}

let creationLetThrough = Infinity;   // how many more batches of samples the test API lets be dressed
let creationPaintsNothing = false;   // the test API has the samples count as painting nothing

/** A pause between two batches of samples: until the browser is idle (a short while at most), and for as long as
 *  the test API holds them; none for a pass that is no longer current(). */
function creationPause(current) {
  return new Promise((resolve) => {
    const go = () => {
      if (!current()) { resolve(); return; }      // a pass that stopped meanwhile lets no batch through
      if (creationLetThrough <= 0) { setTimeout(go, 50); return; }
      creationLetThrough--;
      if (window.requestIdleCallback) requestIdleCallback(() => resolve(), { timeout: 50 });
      else setTimeout(resolve, 0);
    };
    go();
  });
}

/** The box the painted pixels of some beings take up in every frame of what the preview plays, from their feet, in
 *  whole map pixels with CREATION_MARGIN around it, joined with a box given: {left, top, right, bottom}; null
 *  while none is drawn. */
function figureBox(beings, joined = null) {
  let box = joined && { left: joined.left + CREATION_MARGIN, top: joined.top + CREATION_MARGIN,
    right: joined.right - CREATION_MARGIN, bottom: joined.bottom - CREATION_MARGIN };
  for (const being of beings) {
    const b = being.sprite ? being.paintedBox(CREATION_ACTIONS) : null;
    if (!b) continue;
    box = box ? { left: Math.min(box.left, b.left), top: Math.min(box.top, b.top), right: Math.max(box.right, b.right),
      bottom: Math.max(box.bottom, b.bottom) } : { ...b };
  }
  return box && { left: Math.floor(box.left) - CREATION_MARGIN, top: Math.floor(box.top) - CREATION_MARGIN,
    right: Math.ceil(box.right) + CREATION_MARGIN, bottom: Math.ceil(box.bottom) + CREATION_MARGIN };
}

/** The part of a figure's box a hair style sample shows: a square from its top, SAMPLE_PART of its height. */
function sampleBox(box) {
  const side = Math.max(8, Math.round((box.bottom - box.top) * SAMPLE_PART));
  const left = Math.round((box.left + box.right - side) / 2);
  return { left, top: box.top, right: left + side, bottom: box.top + side };
}

/** Turns the big view to face a direction. */
function turnBigView(direction) {
  creation.bigDirection = direction;
  drawCreation();
}

/** Another hair style and another hair color, at random. */
function surpriseLook() {
  if (creation.busy || !creation.choices) return;
  const other = (list, now) => {
    const rest = list.filter((value) => value !== now);
    return rest.length ? rest[Math.floor(Math.random() * rest.length)] : now;
  };
  changeLook({ hairStyle: other(creation.choices.hairStyles, creation.look.hairStyle),
    hairColor: other(creation.choices.hairColors.map((color) => color.id), creation.look.hairColor) });
  showChosenSample();
}

/** Scrolls the samples sideways (never the screen) so that the one chosen shows, where they scroll. */
function showChosenSample(smooth = true) {
  const strip = $('creation-styles');
  const sample = creation.samples.find((s) => s.hairStyle === creation.look.hairStyle);
  if (!sample || strip.scrollWidth <= strip.clientWidth + 1) return;
  const left = sample.button.offsetLeft - strip.offsetLeft, right = left + sample.button.offsetWidth;
  if (left >= strip.scrollLeft && right <= strip.scrollLeft + strip.clientWidth) return;
  strip.scrollTo({ left: Math.max(0, left - (strip.clientWidth - sample.button.offsetWidth) / 2),
    behavior: smooth && !reducedMotion.matches ? 'smooth' : 'auto' });
}

/** What the name hint says of a name as it is typed (trimmed, its spaces joined, as it is sent): {kind: 'info',
 *  'short', 'bad' or 'good', text, length, ok: the server can take it (but for one already taken)}. */
function nameHint(typed) {
  const letters = [...typed.trim().replace(/\s+/g, ' ')];
  const length = letters.length;
  if (!length) return { kind: 'info', text: t('creation.nameRule', { min: NAME_MIN, max: NAME_MAX }), length, ok: false };
  const refused = letters.find((letter) => !isNameLetter(letter));
  if (refused) {
    // An accented letter: the plain one, when the server takes that.
    const plain = refused.normalize('NFD').replace(/\p{M}+/gu, '');
    const text = plain && plain !== refused && [...plain].every(isNameLetter)
      ? t('creation.nameAccent', { letter: refused, plain }) : t('creation.nameLetter', { letter: refused });
    return { kind: 'bad', text, length, ok: false };
  }
  if (length < NAME_MIN) {
    return { kind: 'short', text: t('creation.nameShort', { n: NAME_MIN - length, min: NAME_MIN }), length, ok: false };
  }
  if (length > NAME_MAX) return { kind: 'bad', text: t('creation.nameLong', { max: NAME_MAX }), length, ok: false };
  return { kind: 'good', text: t('creation.nameGood'), length, ok: true };
}

/** The name hint, the count of letters and whether the field is marked wrong. A name too short is told plainly
 *  while it is typed, and as wrong once the field was left with it. */
function drawNameHint() {
  const hint = nameHint($('creation-name').value);
  const kind = hint.kind === 'short' ? (creation.nameLeft ? 'bad' : 'info') : hint.kind;
  const e = $('creation-name-hint');
  e.textContent = hint.text;
  e.dataset.kind = kind;
  $('creation-name').setAttribute('aria-invalid', String(kind === 'bad'));
  $('creation-name-count').textContent = `${hint.length}/${NAME_MAX}`;
  // A screen reader is told the hint at once when its kind changes, and otherwise after a pause in the typing,
  // never at every key; the hint on the screen follows every key.
  clearTimeout(creation.sayTimer);
  const say = () => {
    const now = nameHint($('creation-name').value);
    creation.saidKind = now.kind;
    $('creation-name-said').textContent = now.text;
  };
  if (hint.kind !== creation.saidKind) say();
  else if ($('creation-name-said').textContent !== hint.text) creation.sayTimer = setTimeout(say, NAME_SAY_PAUSE_MS);
  return hint;
}

/** Puts the controls in line with the look chosen. */
function drawCreation() {
  const choices = creation.choices;
  const styles = choices ? choices.hairStyles : [];
  const colors = choices ? choices.hairColors : [];
  const { hairStyle, hairColor } = creation.look;
  const shown = (output, name, rest) => {
    const strong = document.createElement('strong');
    strong.textContent = name;
    output.replaceChildren(...(name ? [strong] : []), ...(rest ? [name ? ` · ${rest}` : rest] : []));
  };
  const styleIndex = styles.indexOf(hairStyle);
  shown($('creation-style-count'), styleIndex >= 0 ? hairStyleName(hairStyle) : '',
    styleIndex >= 0 ? t('creation.styleCount', { n: styleIndex + 1, total: styles.length }) : '');
  const colorIndex = colors.findIndex((color) => color.id === hairColor);
  shown($('creation-color-name'), colorIndex >= 0 ? hairColorName(colors[colorIndex], colorIndex) : '', '');
  // Each group of choices is reached by Tab at the one chosen; the arrows go along it (moveAlong).
  creation.samples.forEach((sample) => {
    const checked = sample.hairStyle === hairStyle;
    sample.button.setAttribute('aria-checked', String(checked));
    sample.button.tabIndex = checked ? 0 : -1;
    sample.button.disabled = creation.busy;
  });
  [...$('creation-colors').children].forEach((button, index) => {
    const checked = colors[index].id === hairColor;
    button.setAttribute('aria-checked', String(checked));
    button.tabIndex = checked ? 0 : -1;
    button.disabled = creation.busy;
  });
  for (const view of creation.views.slice(1)) view.button.setAttribute('aria-pressed', String(view.direction === creation.bigDirection));
  $('creation-walk').setAttribute('aria-pressed', String(creation.walking));
  $('creation-surprise').disabled = creation.busy || !choices || (styles.length < 2 && colors.length < 2);
  $('creation-preview').setAttribute('aria-label', styleIndex >= 0 && colorIndex >= 0
    ? t('creation.previewLook', { style: hairStyleName(hairStyle), color: hairColorName(colors[colorIndex], colorIndex),
      facing: t(`creation.facing.${creation.bigDirection}`) }) : t('creation.preview'));
  const hint = drawNameHint();
  $('creation-create').disabled = creation.busy || !choices || !hint.ok;
  $('creation-back').disabled = creation.busy;
}

/** The keys in a group of choices (the samples, the swatches, the direction views): the arrows move the focus to the
 *  next one that way on the screen, and choose it among the samples and the swatches (radio buttons); left and
 *  right go on to the one before or after where none is that way (the end of a row). Home and End go to the first
 *  and the last; Enter or Space chooses (or turns the big view, on a direction view). */
function moveAlong(event) {
  const group = event.currentTarget;
  const items = [...group.children].filter((item) => item instanceof HTMLElement);
  const at = items.indexOf(document.activeElement);
  if (at < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
  // Enter and Space choose the one with the focus, once (the browser's own press of a button is held back).
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    if (!event.repeat) items[at].click();
    return;
  }
  let next = null;
  if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = items.length - 1;
  else {
    const way = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[event.key];
    if (!way) return;
    const middle = (item) => { const b = item.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; };
    const [hx, hy] = middle(items[at]);
    let best = Infinity;
    items.forEach((item, index) => {
      const [x, y] = middle(item);
      const along = (x - hx) * way[0] + (y - hy) * way[1];
      const across = Math.abs((x - hx) * way[1] - (y - hy) * way[0]);
      if (index === at || along < 2 || across > Math.abs(along) * 2) return;
      if (along + 2 * across < best) { best = along + 2 * across; next = index; }
    });
    if (next === null && way[0]) next = at + way[0] >= 0 && at + way[0] < items.length ? at + way[0] : null;
  }
  event.preventDefault();
  if (next === null) return;
  items[next].focus({ preventScroll: true });
  items[next].scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
  // In a group of radio buttons (the samples, the swatches) the arrows choose as they go, as radio buttons do.
  if (group.getAttribute('role') === 'radiogroup') items[next].click();
}

function drawPreview(now) {
  if ($('creation-screen').hidden || !creation.views.length) return;
  requestAnimationFrame(drawPreview);
  const ms = Math.min(100, now - creation.lastFrame);
  creation.lastFrame = now;
  const action = creation.walking ? 'walk' : 'stand';
  const box = creation.figureBox;
  if (!box) return;                  // the views wait for the box of every hair style: they never change size
  creation.views.forEach((view, index) => {
    view.being.dir = index ? view.direction : creation.bigDirection;
    playInPlace(view.being, action, ms);
    drawFigure(view.being, view.canvas, box);
  });
  // A sample is drawn again when it was dressed anew, or when the samples were laid out at another size.
  const strip = $('creation-styles');
  const first = creation.samples[0]?.button;
  const layout = `${strip.clientWidth} ${first ? first.offsetWidth : 0} ${first ? first.offsetHeight : 0} ${window.devicePixelRatio}`;
  const relaid = layout !== creation.sampleLayout;
  creation.sampleLayout = layout;
  const part = sampleBox(box);
  for (const sample of creation.samples) {
    if (!relaid && sample.drawnAs === sample.version) continue;
    sample.drawnAs = sample.version;
    playInPlace(sample.being, 'stand', 0);
    drawFigure(sample.being, sample.canvas, part);
  }
}

/** Has a being of the preview play an action where it stands (the walk without moving), its sprites together. */
function playInPlace(being, action, ms) {
  if (!being.sprite) return;
  being.sprite.play(action, being.dir);
  being.sprite.update(ms);
  for (const layer of being.extras) {
    layer.play(being.sprite.action, being.sprite.dir);
    layer.update(ms);
  }
}

/** Draws a being in a view's canvas, sharp: the canvas takes the room inside what holds it, in whole pixels of the
 *  screen, with a pixel for each of them, and the box of map pixels given (from the being's feet) is drawn in its
 *  middle enlarged by the most whole pixels that fit. */
function drawFigure(being, canvas, box) {
  const dpr = window.devicePixelRatio || 1;
  const holder = canvas.parentElement;
  const room = holder.getBoundingClientRect();
  const roomWidth = Math.max(0, room.width - 2 * holder.clientLeft), roomHeight = Math.max(0, room.height - 2 * holder.clientTop);
  const width = Math.max(1, Math.floor(roomWidth * dpr)), height = Math.max(1, Math.floor(roomHeight * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = `${width / dpr}px`;
    canvas.style.height = `${height / dpr}px`;
    canvas.style.left = `${Math.floor((roomWidth * dpr - width) / 2) / dpr}px`;
    canvas.style.top = `${Math.floor((roomHeight * dpr - height) / 2) / dpr}px`;
  }
  const c = canvas.getContext('2d');
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, width, height);
  if (!being.sprite || !box) return;
  const boxWidth = box.right - box.left, boxHeight = box.bottom - box.top;
  const scale = Math.max(1, Math.floor(Math.min(width / boxWidth, height / boxHeight)));
  canvas.dataset.drawnScale = String(scale);
  c.imageSmoothingEnabled = false;
  const x = Math.floor((width - boxWidth * scale) / 2) - (box.left + Math.round(being.px)) * scale;
  const y = Math.floor((height - boxHeight * scale) / 2) - (box.top + Math.round(being.py)) * scale;
  c.setTransform(scale, 0, 0, scale, x, y);
  being.draw(c);
  c.setTransform(1, 0, 0, 1, 0, 0);
}

/** Draws a being standing in a preview's canvas, whole and sharp: the canvas has a pixel for each of the screen's,
 *  and the being is drawn enlarged by the most whole pixels that fit a square of PREVIEW_SIZE map pixels into it,
 *  larger where the being is drawn taller (a tall hat, tall hair) or wider; the feet PREVIEW_FOOT_ROOM over the
 *  square's bottom, in the middle. Its drawing top and width are the farthest any frame of it reaches, so the
 *  enlargement stays while it moves. */
function drawPreviewOf(being, preview) {
  const dpr = window.devicePixelRatio || 1;
  const pixels = Math.max(1, Math.round((preview.clientWidth || PREVIEW_SIZE) * dpr));
  let side = PREVIEW_SIZE;
  if (being.sprite) {
    const tall = -Math.min(being.drawingTop(), 0) + PREVIEW_FOOT_ROOM + PREVIEW_TOP_ROOM;
    side = Math.max(PREVIEW_SIZE, Math.ceil(tall), Math.ceil(2 * being.drawingHalfWidth()));
  }
  const scale = Math.max(1, Math.floor(pixels / side));
  if (preview.width !== pixels) preview.width = preview.height = pixels;
  preview.dataset.drawnScale = String(scale);
  const c = preview.getContext('2d', PREVIEW_CONTEXT);
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, pixels, pixels);
  if (!being.sprite) return;
  c.imageSmoothingEnabled = false;
  const corner = Math.floor((pixels - side * scale) / 2);
  const feetX = corner + Math.round(side / 2) * scale, feetY = corner + (side - PREVIEW_FOOT_ROOM) * scale;
  c.setTransform(scale, 0, 0, scale, feetX - Math.round(being.px) * scale, feetY - Math.round(being.py) * scale);
  being.draw(c);
  c.setTransform(1, 0, 0, 1, 0, 0);
}

async function submitCreation() {
  if (creation.busy || !creation.choices) return;
  const name = $('creation-name').value.trim().replace(/\s+/g, ' ');
  creation.busy = true;
  drawCreation();
  try {
    log(`character creation: ${creation.user} asks for "${name}" (hair style ${creation.look.hairStyle}, hair color ${creation.look.hairColor})`);
    const session = await creation.pending.create({ name, ...creation.look, stats: newCharacterStats },
      (text) => { log(`step: ${text}`); setCreationStatus(text); });
    log(`character created: ${creation.user} on ${session.mapName} (${session.x}, ${session.y})`);
    account = creation.pending.form;    // with the untested password, if a change left one (session.js)
    const found = foundPassword(account);
    await startGame(session, creation.user, setCreationStatus);
    if (found && world) showNotice(found);
    creation.pending = null;
    creation.being = null;
    creation.views = [];
    endSamplePasses();
    setCreationStatus('');
  } catch (error) {
    log(`character creation failed: ${error.stack || error.message}`);
    setCreationStatus(error.message, true);
  } finally {
    creation.busy = false;
    drawCreation();
  }
}

function setUpCreation() {
  $('creation-form').addEventListener('submit', (event) => { event.preventDefault(); submitCreation(); });
  $('creation-name').addEventListener('input', drawCreation);
  $('creation-name').addEventListener('blur', () => { creation.nameLeft = $('creation-name').value.trim() !== ''; drawCreation(); });
  $('creation-walk').addEventListener('click', () => { creation.walking = !creation.walking; drawCreation(); });
  $('creation-surprise').addEventListener('click', surpriseLook);
  for (const id of ['creation-styles', 'creation-colors', 'creation-directions']) {
    $(id).addEventListener('keydown', moveAlong);
    $(id).addEventListener('keyup', (event) => { if (event.key === ' ') event.preventDefault(); });
  }
  $('creation-back').addEventListener('click', () => {
    if (creation.busy) return;
    const { pending, user, fromSelection } = creation;
    creation.pending = null;
    creation.being = null;
    creation.views = [];
    endSamplePasses();
    setCreationStatus('');
    if (fromSelection) { openSelection(pending, user); return; }
    pending.cancel();
    backToLogin('');
  });
}

// --- character selection ---------------------------------------------------------------------------------
// The screen of an account with several characters, as the Mana client's (gui/charselectdialog.cpp): each
// character with its name, level and look, drawn by the same code as the beings of the map; enter with one,
// create another in a free character number, or delete one after typing its name. An account with exactly
// one character goes past it; the settings window's change of character brings it back.

const choosing = {
  pending: null,                 // session.js's Characters while the screen shows
  user: '',
  cards: [],                     // [{character, being, canvas, button, ready}], in character number order
  selected: 0,                   // index of cards
  lastId: null,                  // the character played last: selected when the screen opens
  deleting: null,                // the character whose deletion is being asked, while it is
  password: false,               // the password change shows
  busy: false,
  lastFrame: 0,
};

function setSelectionStatus(text, isError = false) {
  const e = $('selection-status');
  e.textContent = text;
  e.classList.toggle('error', isError);
}

/** After a password change whose outcome was in doubt, the words that tell which password a login found to work
 *  ("the new one", "the previous one"; never the password), once; '' when there is nothing to tell. */
function foundPassword(form) {
  if (!form || !form.found) return '';
  const words = t(`password.found.${form.found}`);
  form.found = null;
  return words;
}

/** Puts words first on the character selection's status line (what foundPassword says), before the rest. */
function joinWords(...parts) { return parts.filter(Boolean).join(' '); }

/** Shows the character selection for an account's characters (session.js's Characters). */
async function openSelection(pending, user) {
  choosing.pending = pending;
  choosing.user = user;
  choosing.deleting = null;
  closePassword();
  choosing.busy = true;
  choosing.cards = [];
  $('selection-list').replaceChildren();
  $('selection-account').textContent = t('selection.account', { user });
  showScreen('selection-screen');
  setSelectionStatus(t('selection.loading'));
  drawSelection();
  try {
    await loadData();
  } catch (error) {
    log(`character selection: ${error.stack || error.message}`);
    setSelectionStatus(error.message, true);
    return;
  } finally {
    choosing.busy = false;
  }
  setSelectionStatus(foundPassword(pending.form));
  buildSelectionCards();
  choosing.lastFrame = performance.now();
  requestAnimationFrame(drawSelectionPreviews);
}

/** A card per character: its preview, name and level. */
function buildSelectionCards() {
  const list = choosing.pending.list.slice().sort((a, b) => a.number - b.number);
  choosing.cards = list.map((character, index) => {
    const being = new Being(0, 'player', 0, 0, 0);
    being.gender = character.gender;      // the character's own, as the map draws it
    being.hairStyle = character.hairStyle;
    being.hairColor = character.hairColor;
    being.look = Object.fromEntries(Object.entries(character.look).filter(([, item]) => item > 0));
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const button = createButton('', () => { choosing.selected = index; choosing.deleting = null; drawSelection(); }, 'character-card');
    const name = document.createElement('strong');
    name.textContent = character.name;
    const level = document.createElement('small');
    level.textContent = t('selection.level', { level: character.level });
    button.append(canvas, name, level);
    button.setAttribute('aria-label', t('selection.card', { name: character.name, level: character.level }));
    const card = { character, being, canvas, button, ready: false };
    dressBeing(being, data, resources).then(() => { card.ready = true; });
    return card;
  });
  const last = choosing.cards.findIndex((card) => card.character.id === choosing.lastId);
  choosing.selected = last >= 0 ? last : Math.min(choosing.selected, Math.max(0, choosing.cards.length - 1));
  $('selection-list').replaceChildren(...choosing.cards.map((card) => card.button));
  drawSelection();
}

/** Puts the controls in line with the state of the screen. */
function drawSelection() {
  const { cards, busy, deleting, pending, password } = choosing;
  const none = !cards.length;
  cards.forEach((card, i) => {
    card.button.setAttribute('aria-pressed', String(i === choosing.selected));
    card.button.disabled = busy;
  });
  $('selection-empty').hidden = !pending || !none;
  $('selection-places').textContent = pending ? t('selection.places', { n: pending.list.length, total: MAX_CHARACTERS }) : '';
  $('selection-enter').disabled = busy || none || !!deleting || password;
  $('selection-new').disabled = busy || !pending || pending.freeNumber() < 0 || !!deleting || password;
  $('selection-delete').disabled = busy || none || !!deleting || password;
  $('selection-back').disabled = busy;
  $('selection-password').hidden = password;
  $('selection-password').disabled = busy || !pending || !!deleting;
  $('selection-password-box').hidden = !password;
  $('selection-password-confirm').disabled = busy;
  $('selection-password-cancel').disabled = busy;
  $('selection-delete-box').hidden = !deleting;
  if (deleting) {
    $('selection-delete-text').textContent = t('selection.deleteAsk', { name: deleting.name });
    $('selection-delete-confirm').disabled = busy || $('selection-delete-name').value.trim() !== deleting.name;
    $('selection-delete-cancel').disabled = busy;
  }
}

function drawSelectionPreviews(now) {
  if ($('selection-screen').hidden) return;
  requestAnimationFrame(drawSelectionPreviews);
  const ms = Math.min(100, now - choosing.lastFrame);
  choosing.lastFrame = now;
  for (const card of choosing.cards) {
    const being = card.being;
    being.update(ms);
    drawPreviewOf(being, card.canvas);
  }
}

async function enterSelected() {
  const card = choosing.cards[choosing.selected];
  if (choosing.busy || !card || choosing.deleting || choosing.password) return;
  choosing.busy = true;
  drawSelection();
  const { pending, user } = choosing;
  try {
    log(`character selection: ${user} enters with "${card.character.name}"`);
    const session = await pending.enter(card.character, (text) => { log(`step: ${text}`); setSelectionStatus(text); });
    account = pending.form;        // with the untested password, if a change left one (session.js)
    choosing.lastId = card.character.id;
    choosing.pending = null;       // it holds the password: not kept while playing
    choosing.cards = [];
    const found = foundPassword(account);
    await startGame(session, user, setSelectionStatus);
    if (found && world) showNotice(found);
  } catch (error) {
    log(`entering failed: ${error.stack || error.message}`);
    if (isCancelled(error)) return;            // back on the login screen: the account is forgotten
    if (!world) choosing.pending = pending;    // still on this screen: the characters stay
    setSelectionStatus(joinWords(foundPassword(pending.form), error.message), true);
  } finally {
    choosing.busy = false;
    drawSelection();
  }
}

/** Asks for the name of the character to delete before deleting it. */
function askDelete() {
  const card = choosing.cards[choosing.selected];
  if (choosing.busy || !card) return;
  choosing.deleting = card.character;
  $('selection-delete-name').value = '';
  setSelectionStatus('');
  drawSelection();
  $('selection-delete-name').focus();
}

async function confirmDelete() {
  const character = choosing.deleting;
  if (choosing.busy || !character || $('selection-delete-name').value.trim() !== character.name) return;
  choosing.busy = true;
  drawSelection();
  try {
    log(`character selection: ${choosing.user} deletes "${character.name}"`);
    await choosing.pending.delete(character, (text) => setSelectionStatus(text));
    choosing.deleting = null;
    setSelectionStatus(joinWords(foundPassword(choosing.pending.form), t('selection.deleted', { name: character.name })));
    choosing.busy = false;
    buildSelectionCards();
  } catch (error) {
    log(`deleting failed: ${error.stack || error.message}`);
    setSelectionStatus(joinWords(foundPassword(choosing.pending && choosing.pending.form), error.message), true);
  } finally {
    choosing.busy = false;
    drawSelection();
  }
}

// --- password change -------------------------------------------------------------------------------------
// From the character selection, as in the Mana client (its character selection's "Change password"): the char
// server takes it only there, on the connection the screen keeps (session.js, Characters.changePassword). The
// same rules as a new account's password; what the server says is told in words. Afterwards the session's
// password is the new one: entering, a reconnection and a change of character use it.

const PASSWORD_FIELDS = ['selection-password-current', 'selection-password-new', 'selection-password-repeat'];

function setPasswordStatus(text, isError = false) {
  const e = $('selection-password-status');
  e.textContent = text;
  e.classList.toggle('error', isError);
}

function openPassword() {
  if (choosing.busy || !choosing.pending || choosing.deleting) return;
  choosing.password = true;
  for (const id of PASSWORD_FIELDS) $(id).value = '';
  $('selection-password-user').value = choosing.user;
  setPasswordStatus('');
  setSelectionStatus('');
  drawSelection();
  $('selection-password-current').focus();
}

/** Closes the password change and forgets what was typed in it. */
function closePassword() {
  choosing.password = false;
  for (const id of PASSWORD_FIELDS) $(id).value = '';
  setPasswordStatus('');
}

/** The person closes the password change (Cancel, Escape): the focus goes back to the button that opened it. */
function cancelPassword() {
  if (choosing.busy || !choosing.password) return;
  closePassword();
  drawSelection();
  $('selection-password').focus();
}

async function confirmPassword() {
  if (choosing.busy || !choosing.password || !choosing.pending) return;
  const [current, replacement, repeated] = PASSWORD_FIELDS.map((id) => $(id).value);
  const problem = !current ? t('password.currentMissing')
    : !isNewPassword(replacement) ? t('password.rules', { min: NEW_PASSWORD_MIN })
      : replacement !== repeated ? t('password.mismatch')
        : replacement === current ? t('password.same') : null;
  if (problem) { setPasswordStatus(problem, true); return; }
  choosing.busy = true;
  drawSelection();
  const { pending } = choosing;
  const listed = pending.list;
  let done = false;
  try {
    log(`character selection: ${choosing.user} changes the password`);    // never the passwords themselves
    const words = await pending.changePassword(current, replacement, (text) => setPasswordStatus(text));
    log(`password change: ${words}`);
    closePassword();
    setSelectionStatus(joinWords(foundPassword(pending.form), words));
    done = true;
  } catch (error) {
    log(`password change failed: ${error.message}`);
    setPasswordStatus(error.message, true);
    // A login on the way (the char server had closed the connection) may have found which password works.
    const found = foundPassword(pending.form);
    if (found) setSelectionStatus(found);
  } finally {
    choosing.busy = false;
    // A login on the way (the char server had closed the connection) read the list again: new cards.
    if (choosing.pending === pending && pending.list !== listed) buildSelectionCards();
    drawSelection();
    if (done) $('selection-password').focus();     // the box closed: back to the button that opened it
  }
}

function setUpSelection() {
  $('selection-password').addEventListener('click', openPassword);
  $('selection-password-confirm').addEventListener('click', confirmPassword);
  $('selection-password-cancel').addEventListener('click', cancelPassword);
  // Enter goes to the next field and, on the last, changes it (never the form's "Enter"); Escape cancels,
  // from a field or from a button of the box.
  PASSWORD_FIELDS.forEach((id, i) => $(id).addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (i < PASSWORD_FIELDS.length - 1) $(PASSWORD_FIELDS[i + 1]).focus(); else confirmPassword();
    }
  }));
  $('selection-password-box').addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !choosing.busy) {
      e.preventDefault();
      cancelPassword();
    }
  });
  $('selection-form').addEventListener('submit', (event) => { event.preventDefault(); enterSelected(); });
  $('selection-new').addEventListener('click', () => {
    if (choosing.busy || !choosing.pending) return;
    const pending = choosing.pending;
    choosing.pending = null;       // the creation screen holds it now, and gives it back on "Back"
    choosing.cards = [];
    openCreation(pending, choosing.user, true);
  });
  $('selection-delete').addEventListener('click', askDelete);
  $('selection-delete-confirm').addEventListener('click', confirmDelete);
  $('selection-delete-cancel').addEventListener('click', () => { choosing.deleting = null; drawSelection(); });
  $('selection-delete-name').addEventListener('input', drawSelection);
  $('selection-delete-name').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); confirmDelete(); }     // never the form's "Enter"
    else if (e.key === 'Escape') { e.preventDefault(); choosing.deleting = null; drawSelection(); }
  });
  $('selection-back').addEventListener('click', () => {
    if (choosing.busy) return;
    setSelectionStatus('');
    backToLogin('');
  });
  // The arrows go through the characters; Enter enters with the one selected (the form's button).
  $('selection-form').addEventListener('keydown', (e) => {
    if (e.target instanceof Element && e.target.closest('input')) return;
    const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
    if (!by || !choosing.cards.length || choosing.busy) return;
    e.preventDefault();
    choosing.selected = (choosing.selected + by + choosing.cards.length) % choosing.cards.length;
    choosing.deleting = null;
    drawSelection();
    choosing.cards[choosing.selected].button.focus();
  });
}

// --- game ------------------------------------------------------------------------------------------------

/** Enters the game with what login() or the character creation returned. say: where to tell the progress. */
async function startGame(session, user, say) {
  say(t('login.loadingMap'));
  await loadData();
  const map = await GameMap.load(resources, session.mapName.replace(/\.gat$/, ''));
  shortcutBar = new ShortcutBar(`${config.gameHost}:${config.gamePort}`, session.character.id);
  lastUsedItems = new LastUsedItems(`${config.gameHost}:${config.gamePort}`, session.character.id);
  closeCombatItems();
  showCombatItemsButton(false, true);
  ignored = new IgnoreList(`${config.gameHost}:${config.gamePort}`, user);
  keptWhispers = new KeptWhispers(`${config.gameHost}:${config.gamePort}`, user, () => settings.get('keepWhispers'));
  outfits = new Outfits(`${config.gameHost}:${config.gamePort}`, user);
  outfitShown = 1;
  outfitAdding = false;
  outfitsDrawn = '';
  if (!settings.get('keepWhispers')) keptWhispers.forget();   // kept before the setting was turned off
  world = new World({ resources, data, map, session, trading: config.trade, chatMaxLine, events: {
    noWay: showNoWay,
    dialog: onDialog,
    change: drawHud,
    shop: drawShop,
    quest: onQuestChange,
    effect: onEffect,
    statusEffect: onStatusEffect,
    missile: onMissile,
    pvp: () => { drawPvpSign(); if (!$('player-menu').hidden) drawPlayerMenu(); },
    statusEffectsCleared: onStatusEffectsCleared,
    emote: (being, id) => { const emote = data.emote(id); if (emote && data.effects.has(emote.effect)) onEffect(being, emote.effect); },
    notice: showNotice,
    pickedUp: onPickedUp,
    pickedUpBy: onPickedUpBy,
    chat: onChat,
    ignores: (name) => !!ignored && ignored.has(name),
    announcement: showAnnouncement,
    blow: onBlow,
    itemUsed: (item) => lastUsedItems.used(item),
    beingDied: onBeingDied,
    online: onOnlineList,
    trade: onTrade,
    storage: drawStorage,
    party: onParty,
    partyHp: () => drawPartyList(),
    partyEnded: onPartyEnded,
    partyNaming: namePartyInWindow,
    died: onDied,
    mapChange: onMapChange,
    disconnected: onConnectionLost,
  } });
  world.keepFighting = settings.get('keepFighting');
  restoreKeptWhispers();
  try { localStorage.setItem('user', user); } catch { /* storage blocked */ }
  $('password').value = '';
  showScreen('game-screen');
  say('');
  resizeCanvas();
  drawHud();
  world.start();
  sound.playMusic(map.music);
  lastFrameTime = performance.now();
  if (!looping) { looping = true; requestAnimationFrame(frame); }
  log(`game started: canvas ${canvas.width}x${canvas.height} zoom ${zoom} map ${map.width}x${map.height}`);
  // For the first seconds a heartbeat is logged: if drawing freezes or the page dies, it shows how far it got.
  let beats = 0;
  const heartbeat = setInterval(() => {
    if (!world) { clearInterval(heartbeat); return; }
    log(`heartbeat ${++beats}: ${frameCount} frames, ${world.beings.size} beings, bag ${world.inventory.size}`);
    if (beats >= 10) clearInterval(heartbeat);
  }, 1000);
}

// --- lost connection and reconnection -------------------------------------------------------------------
// When the connection to the map server is lost, an overlay says so over the game (which stops taking actions)
// and the client logs in again by itself with the account of the session (reconnection.js has the waits). A
// refusal sends the player to the login screen with the reason; when another session took the account, the
// client does not try by itself, or the two would keep throwing each other out.

const reconnection = new Reconnection({
  attempt: comeBack,
  isRefusal: (error) => isRefusal(error) || error.refusal === true,
  onChange: drawReconnection,
  onRefused: (error) => {
    log(`reconnection refused: ${error.message}`);
    backToLogin(error.message);
  },
});
let takenOver = null;            // the server said another session took the account: its text, while it shows
let earlierSessions = 0;         // how many times a reconnection met an earlier session and waited it out

function onConnectionLost({ takenOver: taken, code }) {
  log(`map connection lost: ${JSON.stringify(world.connection.closeInfo || { silent: true })} code ${code} after ${frameCount} frames`);
  finger = null;
  pressedKeys.clear();
  attackHeld = false;
  closeChat();
  hideWindows();
  toggleMinimap(false);
  if (taken) {
    takenOver = t(`reconnect.takenOver.${code}`);
    drawReconnection();
    return;
  }
  takenOver = null;
  reconnection.start();
}

/** One attempt: logs in again and enters with the same character, where the server puts it. */
async function comeBack(onProgress) {
  const playing = world;
  // With the same character, also on an account that has several: login() refuses when it is gone.
  // The session's account itself: a login that finds its password refused tries the untested one, and keeps the
  // one that works (session.js, authenticateForm).
  const form = account;
  const result = await login(config, form, (text) => {
    log(`reconnection step: ${text}`);
    if (text === t('session.earlierSession')) earlierSessions++;
    onProgress(text);
  }, { characterId: playing.characterId, signal: leaving.signal });
  const stale = () => world !== playing || !playing.offline;
  if (result.characters) {
    result.characters.cancel();
    if (stale()) return;
    throw Object.assign(new Error(t('reconnect.noCharacter')), { refusal: true });
  }
  try {
    if (stale()) throw new Error('the session ended while coming back');
    const name = result.mapName.replace(/\.gat$/, '');
    const current = playedMap();
    const turn = ++mapTurn;
    const map = name === current.name ? current : await enterMap(name);
    if (stale() || turn !== mapTurn) {
      letGoOf(map, current);
      throw new Error('the session ended while coming back');
    }
    releaseMaps(map);
    viewedMap = null;             // a map the test API was drawing is forgotten: the game goes on where the server says
    if (testReconnectionLook) Object.assign(result.character, testReconnectionLook);
    testReconnectionLook = null;
    playing.reattach(result, map);
    jumpCamera();
    clearOldMapParticles();       // the beings around are announced anew, maybe on another map
    sound.playMusic(map.music);
  } catch (error) {
    result.connection.close();
    throw error;
  }
  takenOver = null;
  $('overlay').hidden = true;
  log(`reconnected: ${result.mapName} (${result.x}, ${result.y}) at attempt ${reconnection.attempt}`);
  const found = foundPassword(form);
  if (found) showNotice(found);
}

/** Puts the overlay in line with the reconnection: what happened, what is being done, and what can be done. */
function drawReconnection() {
  if (!world || !world.offline) return;
  const r = reconnection;
  const counter = { n: r.attempt, total: r.attempts };
  if (takenOver) {
    showOverlay(takenOver, t('reconnect.enterAgain'), () => { takenOver = null; reconnection.start(); },
      { detail: t('reconnect.takenOverHelp'), second: { text: t('reconnect.toLogin'), action: () => backToLogin('') } });
  } else if (r.status === 'waiting') {
    showOverlay(t('reconnect.lost'), t('reconnect.tryNow'), () => reconnection.tryNow(), {
      detail: r.attempt === 0 ? t('reconnect.soon') : t('reconnect.waiting', { seconds: r.secondsLeft, ...counter }) });
  } else if (r.status === 'trying') {
    showOverlay(t('reconnect.lost'), null, null,
      { detail: `${t('reconnect.trying', counter)}${r.progress ? ` ${r.progress}` : ''}` });
  } else if (r.status === 'given up') {
    showOverlay(t('reconnect.gaveUp'), t('reconnect.tryAgain'), () => reconnection.tryNow(), {
      detail: r.lastError ? r.lastError.message : '', error: true,
      second: { text: t('reconnect.toLogin'), action: () => backToLogin('') } });
  }
}

/** Leaves the game: the world, its windows and what shows over the map go. */
function leaveGame() {
  reconnection.stop();
  hideCarriedCount();
  takenOver = null;
  faceBeing = null;               // the next character's face is its own
  // A shared device: the next account sees nothing of this one's tabs, nor whispers to its partners.
  chatTabs.open = 'general';
  chatTabs.whispers = [];
  chatTabs.unread.clear();
  if (keptWhispers) keptWhispers.flush();   // what waited to be kept, before the tabs are forgotten
  keptWhispers = null;
  closeLinkCard();
  heldLine = null;
  showChatNote(null);
  placeChoice = null;
  $('place-choice').hidden = true;
  onlineShown = false;
  playerMenuFor = null;
  partyKickFor = null;
  partyListDrawn = '';
  deathCard.asking = false;
  deathCard.drawn = '';
  talk.open = false;
  talk.answered = -Infinity;
  $('game-screen').classList.remove('local-dead');
  releaseMaps(null);
  prefetch = null;
  forgetTouches();
  $('minimap-window').hidden = true;
  if (world) world.close();
  world = null;
  viewedMap = null;
  cameraPlace = null;
  cameraFor = {};
  startMapEffects(null);
  sound.playMusic(null);
  closeChat();
  hideWindows();
  for (const id of ['overlay', 'dialog', 'shop', 'trade', 'storage', 'death-card', 'trade-request', 'party-invitation', 'party-list', 'map-loading']) $(id).hidden = true;
  $('game-screen').classList.remove('storage-open');
  $('chat-log').replaceChildren();
  $('notices').replaceChildren();
  statusIcons.clear();
  $('status-icons').replaceChildren();
  $('status-icons').hidden = true;
  $('pvp-sign').hidden = true;
  $('announcements').replaceChildren();
}

/** Forgets the account of the session: its password, what was typed, who it ignores, its characters. */
function forgetAccount() {
  if ($('news').open) closeNews();
  closeCompanion();
  if (news.early) { news.early.stop(); news.early = null; }
  news.text = null;              // the next login reads its own server's news
  news.source = null;
  drawNewsLinks();
  leaving.abort();               // a login under way stops at once and sends nothing more
  leaving = new AbortController();
  account = null;
  typedLines.length = 0;         // a shared device: the next account does not recall what this one typed
  ignored = null;
  if (choosing.pending) choosing.pending.cancel();
  choosing.pending = null;       // it holds the password, to log in again
  choosing.cards = [];
  choosing.deleting = null;
  closePassword();
  if (creation.pending && creation.pending !== choosing.pending) creation.pending.cancel();
  creation.pending = null;
  creation.being = null;
  creation.views = [];
  endSamplePasses();
}

/** Leaves the game (if in it) for the login screen, forgetting the account; reason, if any, goes on its status
 *  line. Every way to the login screen goes through here. */
function backToLogin(reason) {
  leaveGame();
  forgetAccount();
  showScreen('login-screen');
  setLoginStatus(reason, !!reason);
  checkServers();                // the login screen appears: one server check each, when there are several
}

/**
 * The change of character, from the settings window: the map server lets the character go and the char server
 * lists the account's characters again, without the password (the Mana client's way); if that does not work,
 * the account logs in again with the password of the session, kept in memory. The character selection shows
 * even for an account with one character, so that it can create another.
 */
let changingCharacter = false;
async function changeCharacter() {
  if (!world || world.offline || changingCharacter) return;
  changingCharacter = true;
  const playing = world;
  const form = account;           // with the untested password, if a change left one (session.js)
  hideWindows();
  showOverlay(t('characters.leaving'), null, null);
  let answered;
  try {
    answered = await playing.leaveForCharacterSelection();
  } catch (error) {
    // The server said no: back to the game as it was (the death card shows by itself while the player is dead).
    $('overlay').hidden = true;
    changingCharacter = false;
    showNotice(error.message);
    return;
  }
  log(`change of character: the map server ${answered ? 'let the character go' : 'did not answer'}`);
  choosing.lastId = playing.characterId;
  leaveGame();
  account = null;
  choosing.pending = null;
  choosing.cards = [];
  choosing.busy = true;
  $('selection-list').replaceChildren();
  showScreen('selection-screen');
  drawSelection();
  try {
    const result = await backToCharacters(config, form, answered ? playing.account : null,
      (text) => { log(`step: ${text}`); setSelectionStatus(text); }, leaving.signal);
    choosing.busy = false;
    await openSelection(result.characters, form.user);
  } catch (error) {
    log(`change of character failed: ${error.stack || error.message}`);
    choosing.busy = false;
    if (!isCancelled(error)) backToLogin(error.message);
  } finally {
    changingCharacter = false;
  }
}

/** "Log out", from the settings window: back to the login screen. The server lets the character go when the
 *  connection closes. */
function logOut() {
  if (changingCharacter) return;
  backToLogin('');
}

/** Back to the page (a phone unlocked, a tab shown again) or back on the network: the connection is checked at
 *  once, and a reconnection that waits tries now. */
function onBackToPage() {
  if (world) world.visibilityChanged();   // a ping out across it measures nothing
  if (!world || document.visibilityState === 'hidden') return;
  if (!world.offline) world.probe();
  else if (!takenOver && (reconnection.status === 'waiting' || reconnection.status === 'given up')) reconnection.tryNow();
}

// --- particle effects ------------------------------------------------------------------------------------
// An effect starts at the centre of the being's tile and travels with it while it lasts.

/** blow: started by a blow (its hit effect, its attacker's attack effect), which the particle engine may refuse
 *  (Particles.roomForFleeting). rotation: degrees the effect is turned by (an attack effect, to where its
 *  attacker faces). */
async function onEffect(being, number, blow = false, rotation = 0) {
  // Its sound, if it names one: with no place, at full volume, as the Mana client's EffectManager::trigger.
  sound.play(data.effectSounds.get(number));
  const file = data.effects.get(number);
  if (file) await attachEffect(being, file, false, blow, rotation);
}

/** Starts an effect file on a being, travelling with it; returns its root particles (none if the game ended or
 *  changed while the file loaded). fleeting: started by a blow (Particles.addEffect). rotation: in degrees. */
async function attachEffect(being, file, lasting = false, fleeting = false, rotation = 0) {
  if (!particles) particles = new Particles(resources);
  const playing = world;
  const x = being.px, y = being.py - TILE / 2;
  const roots = await particles.addEffect(file, x, y, 0, fleeting, 0, rotation);
  if (world !== playing) { particles.remove(roots); return []; }
  if (roots.length) {
    attachedEffects.push({ being, lasting, file, roots: roots.map((root) => ({ root, dx: root.x - x, dy: root.y - y })) });
    testEffectsStarted.push({ n: testEffectsCount++, being: being.id, file, rotation });
    if (testEffectsStarted.length > 32) testEffectsStarted.shift();
  }
  return roots;
}

// --- the map's effects ----------------------------------------------------------------------------------
// As the Mana client's Map::initializeParticleEffects: the effects a map places at spots of itself and the portal
// marker on each of its portals play while it is the map shown; on a map change they go at once. The Mana
// client keeps every one spawning wherever it is; here one farther than MAP_EFFECT_MARGIN off screen spawns
// nothing until it comes near (what it spawned before fades out): the particles alive are capped at 500, and a
// map of many fires would otherwise spend them on what nobody sees.

const MAP_EFFECT_MARGIN = 4 * TILE;
let mapEffects = { map: null, list: [] };    // the map whose effects play, and [{effect, file, roots}]

/** Starts the effects of the map shown when it changed, and lets spawn only those near the screen. */
function updateMapEffects() {
  if (mapEffects.map !== world.map) startMapEffects(world.map);
  if (!mapEffects.list.length) return;
  const x0 = camera.x - MAP_EFFECT_MARGIN, y0 = camera.y - MAP_EFFECT_MARGIN;
  const x1 = camera.x + canvas.width / zoom + MAP_EFFECT_MARGIN, y1 = camera.y + canvas.height / zoom + MAP_EFFECT_MARGIN;
  for (const { effect, roots } of mapEffects.list) {
    const near = effect.x + effect.width >= x0 && effect.x <= x1 && effect.y + effect.height >= y0 && effect.y <= y1;
    for (const root of roots) root.paused = !near;
  }
}

/** Takes away the effects of the map shown before, if any, and starts those of `map` (null: none). */
function startMapEffects(map) {
  if (particles) particles.remove(mapEffects.list.flatMap((entry) => entry.roots));
  const shown = { map, list: [] };
  mapEffects = shown;
  if (!map || !map.effects.length) return;
  if (!particles) particles = new Particles(resources);
  for (const effect of map.effects) {
    const file = effect.portal ? data.portalEffect : effect.file;
    if (!file) continue;
    const entry = { effect, file, roots: [] };
    shown.list.push(entry);
    particles.addEffect(file, effect.x, effect.y).then((roots) => {
      if (mapEffects !== shown) { particles.remove(roots); return; }
      // The object's size is the area of the effect's last root particle's emitters, as there.
      if (roots.length && effect.width > 0 && effect.height > 0) roots[roots.length - 1].adjustEmitterSize(effect.width, effect.height);
      entry.roots = roots;
    });
  }
}

// --- missiles -------------------------------------------------------------------------------------------
// A ranged attack's particle flies from the attacker to the victim and follows the victim while it walks
// (particles.js, addMissile, as the Mana client's Being::fireMissile).

const missiles = [];             // {missile, roots, from, to, file}: the missiles started, until their particle is gone
let missilesArrived = 0;         // how many reached their victim (the test API reports it)
let missilesLost = 0;            // how many ended otherwise (their 9 s ran out)
const missilesFired = [];        // for the test API: the last missiles started, {from, to, file}

async function onMissile(attacker, victim, file) {
  if (!particles) particles = new Particles(resources);
  const playing = world;
  const at = (being) => ({ x: being.px, y: being.py - TILE / 2 });
  const fired = await particles.addMissile(file, at(attacker), at(victim));
  if (!fired) return;
  // The game ended, or the victim left (a map change), while the file loaded: no missile.
  if (world !== playing || world.beings.get(victim.id) !== victim) { particles.remove(fired.roots); return; }
  // The victim carries the target, as the Mana client's controlParticle: the missile turns to follow it.
  attachedEffects.push({ being: victim, lasting: false, roots: [{ root: fired.target, dx: 0, dy: 0 }] });
  missiles.push({ missile: fired.missile, roots: fired.roots, from: attacker.id, to: victim.id, file });
  missilesFired.push({ from: attacker.id, to: victim.id, file });
  if (missilesFired.length > 16) missilesFired.shift();
}

/**
 * On a map change, what the old map's particles were goes at once: missiles in flight and their targets, hit
 * effects, effects started on beings that are gone, a death effect left on the ground. What stays: the effects
 * on the local player (status effects, a level up) and the map's own effects, which updateMapEffects replaces
 * with the new map's (or keeps, on the same map).
 */
function clearOldMapParticles() {
  if (!particles) return;
  const missileRoots = new Set(missiles.flatMap((m) => m.roots));
  const kept = new Set(mapEffects.list.flatMap((entry) => entry.roots));
  for (const attached of attachedEffects) {
    if (attached.being !== world.localPlayer) continue;
    for (const { root } of attached.roots) if (!missileRoots.has(root)) kept.add(root);
  }
  particles.keepOnly(kept);
}

/** Forgets the missiles whose particle is gone, counting how each one ended. */
function updateMissiles() {
  for (let i = missiles.length - 1; i >= 0; i--) {
    const m = missiles[i].missile;
    if (m.isAlive()) continue;
    if (m.diedOf === 8) missilesArrived++; else missilesLost++;    // 8: DEAD_IMPACT, it reached its target
    missiles.splice(i, 1);
  }
}

// --- status effects --------------------------------------------------------------------------------------
// As the Mana client (being.cpp setStatusEffect, updateStatusEffect; gui/ministatuswindow.cpp): on any being,
// the particle of the effect's start while it lasts, and its end's when it ends; for the local player also an
// icon by the player card, the start and end message (a notice) and their sound. An effect the data does not
// know shows nothing.

const statusIcons = new Map();   // id -> {canvas, sprite, frame}: the local player's icons, in order of start

/** Switches off the particle a being shows for a status effect, if any. */
function killStatusParticle(being, id) {
  const shown = being.statusParticles && being.statusParticles.get(id);
  if (!shown) return;
  being.statusParticles.delete(id);
  shown.cancelled = true;
  for (const root of shown.roots) root.kill();
}

async function onStatusEffect(being, id, active) {
  const effect = data.statusEffects.get(id);
  if (!effect) return;
  // The new particle takes the place of the one before (the start's, or a quick end's), as there.
  killStatusParticle(being, id);
  const file = active ? effect.start.particle : effect.end.particle;
  if (file) {
    being.statusParticles ||= new Map();
    const shown = { roots: [], cancelled: false };
    being.statusParticles.set(id, shown);
    const playing = world;
    const roots = await attachEffect(being, file, true);
    if (world !== playing) return;                               // the game ended while the file loaded
    if (shown.cancelled) roots.forEach((root) => root.kill());   // it ended while the file loaded
    else shown.roots = roots;
  }
  if (being !== world.localPlayer) return;
  const said = active ? effect.start : effect.end;
  if (said.message && world.statusMessageWanted(id, active)) showNotice(said.message);
  sound.play(said.audio || null);
  if (!active) {
    statusIcons.get(id)?.canvas.remove();
    statusIcons.delete(id);
  } else if (effect.icon && !statusIcons.has(id)) {
    const entry = { canvas: document.createElement('canvas'), sprite: null, frame: null };
    entry.canvas.title = effect.name;
    entry.canvas.dataset.effect = String(id);
    statusIcons.set(id, entry);
    $('status-icons').append(entry.canvas);
    loadSprite(resources, effect.icon).then((def) => { entry.sprite = new Sprite(def); })
      .catch((error) => console.warn(`status icon ${effect.icon}: ${error.message}`));
  }
  $('status-icons').hidden = !statusIcons.size;
}

/** The local player's effects ended without a word (a new connection): icons and particles go. */
function onStatusEffectsCleared(being) {
  for (const id of [...(being.statusParticles?.keys() || [])]) killStatusParticle(being, id);
  if (being !== world.localPlayer) return;
  for (const entry of statusIcons.values()) entry.canvas.remove();
  statusIcons.clear();
  $('status-icons').hidden = true;
}

/** Animates the status icons: each frame of its sprite drawn whole, its offsets kept within the icon. */
function drawStatusIcons(ms) {
  for (const entry of statusIcons.values()) {
    const sprite = entry.sprite;
    if (!sprite || !sprite.anim) continue;
    sprite.update(Math.min(ms, MAX_FRAME_MS));
    const frame = sprite.anim.frames[sprite.frame];
    if (entry.frame === frame) continue;
    const set = sprite.def.imagesets.get(frame.imageset);
    if (!set) continue;
    entry.frame = frame;
    const dxs = sprite.anim.frames.map((f) => f.dx), dys = sprite.anim.frames.map((f) => f.dy);
    const minX = Math.min(...dxs), minY = Math.min(...dys);
    const width = set.width + Math.max(...dxs) - minX, height = set.height + Math.max(...dys) - minY;
    const c = entry.canvas;
    if (c.width !== width || c.height !== height) { c.width = width; c.height = height; }
    const g = c.getContext('2d');
    g.clearRect(0, 0, width, height);
    g.drawImage(set.image, (frame.index % set.columns) * set.width, Math.floor(frame.index / set.columns) * set.height,
      set.width, set.height, frame.dx - minX, frame.dy - minY, set.width, set.height);
  }
}

// --- sound ------------------------------------------------------------------------------------------------
// The sounds the Mana client gives a fight (being.cpp): the attacker's blow, the struck monster's groan and a
// monster's death, each quieter the farther from the local player. A player's blow is its weapon's sound
// ("hit", or "strike" for a miss), or without a weapon the body's (item -100); a monster's, its own "hit" or
// "miss". The groan sounds where the attacker is, as there.

const WHISPER_SOUND = 'system/newmessage.ogg';
const pick = (files) => (files && files.length ? files[Math.floor(Math.random() * files.length)] : null);
const placeOf = (being) => (being ? { x: being.px, y: being.py } : null);

function playSoundAt(files, being) {
  if (!world) return;
  const at = placeOf(being);
  sound.play(pick(files), at, at && placeOf(world.localPlayer));
}

const testBlows = [];             // for the test API: the last blows told
function onBlow(attacker, struck, damage, drawn = null) {
  testBlows.push({ from: attacker ? attacker.id : null, to: struck.id, damage, attack: drawn?.attack ?? null,
    distance: drawn?.distance ?? null });
  if (testBlows.length > 16) testBlows.shift();
  if (attacker && attacker.type === 'player') {
    const weapon = attacker.look.weapon ? data.item(attacker.look.weapon).sounds : null;
    const event = damage > 0 ? 'hit' : 'strike';
    playSoundAt(weapon && weapon[event] ? weapon[event] : data.raceSounds[event], attacker);
  } else if (attacker && attacker.type === 'monster') {
    playSoundAt(data.monster(attacker.species)?.sounds[damage > 0 ? 'hit' : 'miss'], attacker);
  }
  if (damage > 0 && struck.type === 'monster') {
    playSoundAt(data.monster(struck.species)?.sounds.hurt, attacker);
  }
}

function onBeingDied(being) {
  if (being.type === 'monster') playSoundAt(data.monster(being.species)?.sounds.die, being);
}

/** The settings of the sound, given to the sound engine. */
function applySoundSettings() {
  sound.setVolumes({ on: settings.get('sound'), music: settings.get('music'), effects: settings.get('effects') });
}

function setUpSound() {
  // Browsers let a page sound only after a touch or a key: the first one starts the sound.
  const unlock = () => sound.unlock();
  for (const kind of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(kind, unlock, { capture: true, passive: true });
  const hidden = () => sound.setHidden(document.visibilityState === 'hidden');
  document.addEventListener('visibilitychange', hidden);
  window.addEventListener('pagehide', () => sound.setHidden(true));
  window.addEventListener('pageshow', hidden);
}

function updateEffects(ms) {
  if (!particles) return;
  for (let i = attachedEffects.length - 1; i >= 0; i--) {
    const attached = attachedEffects[i];
    // A lasting effect of a being that left the world (removed, a map change) ends with it.
    if (attached.lasting && world.beings.get(attached.being.id) !== attached.being) {
      for (const { root } of attached.roots) root.kill();
      attached.lasting = false;
    }
    attached.roots = attached.roots.filter(({ root }) => particles.particles.includes(root));
    if (!attached.roots.length) { attachedEffects.splice(i, 1); continue; }
    for (const { root, dx, dy } of attached.roots) root.moveTo(attached.being.px + dx, attached.being.py - TILE / 2 + dy);
  }
  particles.update(ms);
}

/** The map played: the world's, or the one kept while the test API's viewMap draws another. */
function playedMap() { return viewedMap ? viewedMap.map : world.map; }

// A large map left for a much smaller one (a town for a house) is kept decoded, its chunks freed, to come back to
// at once: going back out of a house reloaded and decoded the whole town (seconds over a slow link). One map at
// most, and only within keptMapBudget(): what it holds counted whole (keptBytes: its layers and collision, and
// its pictures decoded, which the next map does not use; a town of ours held some 50 MB), or, where only its layers
// and collision fit, with those alone (a town's: some 10 MB), its pictures read again from the browser's cache on
// the way back (the data is kept there for good).
const KEPT_MAP_RATIO = 4;        // kept when it has this many times the tiles of the map entered, or more
const KEPT_MAP_BYTES = 128 * 1024 * 1024;
// A phone, or a device with little memory: a browser there closes a tab that holds much (an iPhone's at about
// 80 to 100 MB), so the budget is small there. iOS does not tell its memory (no navigator.deviceMemory): a touch
// screen without it counts as a phone.
const KEPT_MAP_BYTES_SMALL = 24 * 1024 * 1024;
let keptMapBudgetSet = null;     // the test API's budget, or null
let keptMap = null;              // the large map kept while in a small one, or null

function keptMapBudget() {
  if (keptMapBudgetSet != null) return keptMapBudgetSet;
  const memory = navigator.deviceMemory;
  const small = memory ? memory <= 4 : matchMedia('(pointer: coarse)').matches;
  return small ? KEPT_MAP_BYTES_SMALL : KEPT_MAP_BYTES;
}

// Near a portal whose object names where it leads (dest_map), that map's files are read ahead (GameMap.readAhead:
// its file, tilesets and pictures, not decoded), one map at a time, so that walking through reads nothing more;
// walked away from it, or on another map, what was read ahead is let go (what a map shown uses stays).
const PREFETCH_NEAR = 6;         // tiles from a portal at which its map is read ahead
const PREFETCH_FAR = 12;         // tiles from it at which what was read ahead goes
const PREFETCH_EVERY_MS = 500;
const PREFETCH_MAX_FILES = 40;   // files and pictures read ahead at most (one map: a town has about 50)
const PREFETCH_PICTURES_NEAR = 3; // on a connection paid by the byte, tiles from the portal at which its pictures are
let meteredSet = null;           // the test API's answer to metered(), or null
let prefetch = null;             // {map, portal: {x, y}, on: the map it is on, status: reading | ready | failed, files}
let prefetchNext = 0;
let readAheadOn = true;           // the test API turns it off, to see a map change load as without it

/** The paths a map shown holds: its files, its tilesets' pictures, its ambient layers'. */
function heldPaths(map) {
  return map ? map.heldPaths() : [];
}

/** Lets go what was read ahead, but what a map shown or kept holds. */
function forgetPrefetch() {
  const p = prefetch;
  prefetch = null;
  forgetRead(p);
}

function forgetRead(p) {
  if (!p || !world) return;
  const held = new Set([...heldPaths(world.map), ...heldPaths(keptMap), ...heldPaths(viewedMap && viewedMap.map)]);
  for (const path of p.files) if (!held.has(path)) p.resources.forget(path);
}

/** Whether the connection may be paid by the byte: mobile data, a slow one, or one the browser does not tell of
 *  on a touch screen (an iPhone's Safari has no navigator.connection): its pictures are read ahead only close to
 *  the portal, where the player is likely to walk in. */
function metered() {
  if (meteredSet != null) return meteredSet;
  const c = navigator.connection;
  return c ? c.type === 'cellular' || /(^|-)[23]g$/.test(c.effectiveType || '') : matchMedia('(pointer: coarse)').matches;
}

/** Reads ahead the pictures of what was read ahead. */
function readPicturesAhead(p) {
  p.status = 'pictures';
  Promise.all(p.pictures.map((path) => p.resources.image(path))).then(() => {
    p.files.push(...p.pictures);
    p.picturesRead = p.pictures.length;
    p.status = 'ready';
    if (prefetch !== p) forgetRead(p);   // let go meanwhile: what arrived goes too
  }, () => { p.status = 'failed'; });
}

/** Called every frame: reads ahead the map of the portal near the local player, or lets it go. */
function followPortals(now) {
  if (!world || now < prefetchNext) return;
  prefetchNext = now + PREFETCH_EVERY_MS;
  const map = world.map, me = world.localPlayer;
  const away = (x, y) => Math.max(Math.abs(x - me.x), Math.abs(y - me.y));
  if (prefetch && (prefetch.on !== map || prefetch.resources !== resources
    || away(prefetch.portal.x, prefetch.portal.y) > PREFETCH_FAR)) forgetPrefetch();
  if (prefetch && prefetch.status === 'files' && (!metered() || away(prefetch.portal.x, prefetch.portal.y)
    <= PREFETCH_PICTURES_NEAR)) readPicturesAhead(prefetch);
  // Not where the browser asks to save data.
  if (prefetch || world.viewing || world.offline || !readAheadOn || navigator.connection?.saveData) return;
  let near = null;
  for (const e of map.effects) {
    // A map kept whole needs nothing; one kept with its layers only, its pictures (read ahead as any).
    if (!e.portal || !e.dest || e.dest === map.name || (keptMap && keptMap.name === e.dest && keptMap.parked === 'whole')) continue;
    const x = Math.floor((e.x + e.width / 2) / TILE), y = Math.floor((e.y + e.height / 2) / TILE);
    if (away(x, y) <= PREFETCH_NEAR && (!near || away(x, y) < away(near.x, near.y))) near = { x, y, dest: e.dest };
  }
  if (!near) return;
  const p = { map: near.dest, portal: { x: near.x, y: near.y }, on: map, resources, status: 'reading', files: [],
    pictures: [], picturesRead: 0 };
  prefetch = p;
  GameMap.readAhead(resources, near.dest, PREFETCH_MAX_FILES).then(({ files, pictures }) => {
    p.files = files;
    p.pictures = pictures;
    p.status = 'files';            // the pictures follow at once, or, paid by the byte, close to the portal
    if (prefetch !== p) forgetRead(p);
  }, () => { p.status = 'failed'; });
}

/** A map to go to: the one kept, if it is that one, made ready again (kept with its layers only: its pictures
 *  read again, from the browser's cache); else, or if they do not come, null. */
async function takeKeptMap(name) {
  if (!keptMap || keptMap.name !== name) return null;
  const map = keptMap;
  keptMap = null;
  try {
    await passUnparkGate();
    await map.unpark();
  } catch {
    mapTurnStats.unparkFailed++;
    map.release(world ? world.map : null);
    return null;                 // loaded anew
  }
  map.setMask(1);                // a map entered starts at mask 1; the server says another one if it has one
  return map;
}

let mapTurn = 0;                 // map changes and comebacks begun: one that ends after a newer one began is let go
const mapTurnStats = { unparkFailed: 0, discarded: 0 };   // for the test API
// The test API's hold on a kept map's pictures coming back (unparkGate): 'fail' fails the next, 'hold' keeps them
// back until the gate is lifted. The browser answers a picture it has shown from its memory, whatever the network.
const unparkGate = { mode: null, held: 0, lift: null, lifted: null };

function passUnparkGate() {
  if (unparkGate.mode === 'fail') {
    unparkGate.mode = null;
    return Promise.reject(new Error('held by the test API'));
  }
  if (unparkGate.mode !== 'hold') return null;
  unparkGate.held++;
  return unparkGate.lifted;
}

/** A map obtained for a map change that no longer applies: given back unless it is the one played (or `current`,
 *  which was not loaded for it). */
function letGoOf(map, current) {
  mapTurnStats.discarded++;
  if (map === current || (world && map === world.map) || map === keptMap) return;
  map.release(world ? world.map : null);
}

/** The map `name`: the one kept, or loaded. */
async function enterMap(name) {
  return (await takeKeptMap(name)) || GameMap.load(resources, name);
}

/** Gives back what the maps of the world (the one played, and one viewed) held, but `next`, the map that stays
 *  (null: none), and what it uses; a large map left for a much smaller one is kept instead (keptMap). */
function releaseMaps(next) {
  if (!world) return;
  // Kept whole within the budget; or, where only its layers and collision fit (a phone's budget and a town's
  // pictures), with those, its pictures let go and read again from the browser's cache on the way back.
  const keep = (map) => {
    if (!next || map !== world.map || viewedMap || map.width * map.height < KEPT_MAP_RATIO * next.width * next.height) return null;
    const size = map.keptBytes(next), budget = keptMapBudget();
    return size.bytes <= budget ? 'whole' : size.bytes - size.images <= budget ? 'layers' : null;
  };
  for (const map of new Set([world.map, playedMap()])) {
    if (map === next) continue;
    const mode = keep(map);
    if (mode) {
      if (keptMap && keptMap !== map) keptMap.release(next);
      keptMap = map;
      map.park(next, mode === 'layers');
    } else if (map !== keptMap) map.release(next);
  }
  // Another map of its size or more, or none (leaving the game): the one kept goes.
  if (keptMap && keptMap !== next && (!next || next.width * next.height * KEPT_MAP_RATIO > keptMap.width * keptMap.height)) {
    keptMap.release(next);
    keptMap = null;
  }
}

const MAP_LOADING_AFTER_MS = 300;    // a map change that loads longer than this shows the map loading notice

async function onMapChange(name, x, y) {
  const playing = world;
  const turn = ++mapTurn;
  // While the map loads the connection may be lost, the player may go to the login screen, or a newer map change
  // may come (a slower load or unpark of an older one must not land after it): then this one no longer applies.
  const gone = () => world !== playing || playing.offline || turn !== mapTurn;
  // Past MAP_LOADING_AFTER_MS of loading, a notice says so over the old map: a slow link takes seconds.
  const notice = setTimeout(() => { if (!gone()) $('map-loading').hidden = false; }, MAP_LOADING_AFTER_MS);
  try {
    const current = playedMap();
    const map = name === current.name ? current : await enterMap(name).finally(() => {
      if (turn === mapTurn) $('map-loading').hidden = true;     // a newer map change's notice is its own
    });
    clearTimeout(notice);
    if (gone()) {
      letGoOf(map, current);
      return;
    }
    releaseMaps(map);
    viewedMap = null;             // a map the test API was drawing is forgotten: viewMap(null) changes nothing now
    $('overlay').hidden = true;
    playing.relocate(map, x, y);
    jumpCamera();
    clearOldMapParticles();
    sound.playMusic(map.music);
  } catch (error) {
    clearTimeout(notice);
    if (gone()) return;
    showOverlay(t('error.map', { map: name, detail: error.message }), t('game.reconnect'), () => location.reload());
  }
}

function resizeCanvas() {
  if (!canvas) return;
  const dpr = window.devicePixelRatio || 1;
  const width = Math.round(canvas.clientWidth * dpr);
  const height = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  fitZoom(width, height);
}

// --- zoom ------------------------------------------------------------------------------------------------
// The zoom is the automatic zoom (about eleven tiles along the short side of the screen) plus the player's zoom
// step, a setting. It ends on whole numbers only, so the art stays sharp: up to ZOOM_STEPS_IN steps in, and out
// no further than the view range nor a zoom of 1. A pinch (two fingers on the map, or a trackpad's) shows the
// zooms between while it lasts, and settles on the nearest step; every change of step glides there in
// ZOOM_GLIDE_MS, or jumps where the device asks for reduced motion. A screen that changes gets its new zoom at
// once, as the camera jumps. Only the map scales: what is drawn over it in points (names, bars, markers, speech
// bubbles) and the HUD keep their size. The Mana client's scale (video settings: "Auto" or a whole 1x, 2x...;
// video.cpp, VideoSettings::scale) is also whole, but scales its interface with the map and has no pinch.

// tmwAthena tells a client of the beings and floor items within area_size tiles of its player each way, a
// square (map.hpp, AREA_SIZE; clif.cpp, map_foreachinarea), 14 unless the server's battle_athena.conf changes it
// (tools/config.py's default). The server never tells the client: a game whose server changed it says so in its
// game file (viewRange), or a deployment for one of its servers in config.json. Zooming out stops where half the long side of the screen would show more than that
// around the player's tile.
const VIEW_RANGE = 14;
const VIEW_RANGE_LEAST = 5, VIEW_RANGE_MOST = 40;   // what the game file may say
const ZOOM_GLIDE_MS = 220;
const ZOOM_GIVE = 0.25;          // how far past a limit, in steps, a pinch still shows the zoom before it holds
// Ctrl and the wheel come in bursts: a mouse's notch (one event of 100 or 120 CSS pixels in Chrome, 48 or three
// lines in Firefox, or several smaller ones with smooth scrolling) or a trackpad's pinch (many small turns, which
// Chrome and Firefox send for it). A burst ends WHEEL_BURST_ENDS_MS after its last turn. While it lasts the map
// follows it, a step every WHEEL_STEP_PIXELS of turns, the same at any zoom; when it ends the zoom settles on the
// nearest step, and a burst of at least WHEEL_NOTCH pixels is a step at least.
const WHEEL_STEP_PIXELS = 100;
const WHEEL_NOTCH = 40;
const WHEEL_BURST_ENDS_MS = 160;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

let gameViewRange = VIEW_RANGE;  // the game file's viewRange, or tmwAthena's default
let testViewRange = null;        // one the test API simulates

/** The view range in use: one the test API simulates, the server's (its entry in config.json), or the game's. */
function viewRange() {
  return testViewRange || (config && config.viewRange) || gameViewRange;
}
let zoomLimits = { automatic: 2, least: 1, most: 2 + ZOOM_STEPS_IN };
let zoomGoal = 0;                // the whole zoom of the step chosen, where the zoom ends (0: none yet)
let zoomGlide = null;            // {from, start}: the zoom gliding from `from` to zoomGoal since `start` (page clock)
let zoomGesture = null;          // while a pinch lasts: {from: the zoom it started at, scale, source, timer}
const mapTouches = new Map();    // the fingers on the map: pointer id -> {x, y}
let pinchFingers = null;         // the two fingers of a pinch on the map: {ids, apart: how far apart they started}
let pinchLeftover = false;       // a finger of a pinch is still down: it neither taps nor guides the character
let wheelBurst = null;           // while Ctrl and the wheel turn over the map: {pixels: their sum, signed}

/** The whole zoom nearest to `wanted` that the screen allows. */
function wholeZoom(wanted) {
  return Math.max(zoomLimits.least, Math.min(zoomLimits.most, Math.round(wanted)));
}

/** The automatic zoom and the limits of a screen of width x height real pixels, and the zoom of the step kept on
 *  it. A step the screen does not allow shows as the nearest one it does, and stays kept as it was. */
function fitZoom(width, height) {
  const automatic = Math.max(1, Math.round(Math.min(width, height) / (TILES_ON_SHORT_SIDE * TILE)));
  const reach = Math.max(1, Math.ceil(Math.max(width, height) / (2 * (viewRange() + 0.5) * TILE)));
  const limits = { automatic, least: Math.min(automatic, reach), most: automatic + ZOOM_STEPS_IN };
  const changed = limits.automatic !== zoomLimits.automatic || limits.least !== zoomLimits.least;
  zoomLimits = limits;
  const goal = wholeZoom(automatic + settings.get('zoomStep'));
  if (goal !== zoomGoal) {
    zoomGoal = goal;
    zoomGlide = null;
    if (!zoomGesture) zoom = goal;
  } else if (!changed) {
    return;
  }
  drawZoomSetting();                 // the step shown and the buttons' limits
}

/** The player chose another zoom (by a pinch, a key, the wheel, the settings window): its step is kept, and the
 *  zoom glides from the one shown to the nearest whole one allowed. */
function chooseZoom(wanted) {
  const goal = wholeZoom(wanted);
  settings.set('zoomStep', goal - zoomLimits.automatic);
  zoomGoal = goal;
  zoomGlide = zoom === goal || reducedMotion.matches ? null : { from: zoom, start: performance.now() };
  if (!zoomGlide && !zoomGesture) zoom = goal;
  drawZoomSetting();
}

/** The zoom a pinch shows: the one it started at times its scale (for the wheel, plus its steps), held a little
 *  past the limits. */
function pinchZoom() {
  const wanted = zoomGesture.source === 'wheel' ? zoomGesture.from + zoomGesture.steps : zoomGesture.from * zoomGesture.scale;
  const { least, most } = zoomLimits;
  const give = (past) => ZOOM_GIVE * (1 - 1 / (1 + past));
  if (wanted > most) return most + give(wanted - most);
  if (wanted < least) return least - give(least - wanted);
  return wanted;
}

function startPinch(source) {
  if (zoomGesture) clearTimeout(zoomGesture.timer);
  zoomGesture = { from: zoom, scale: 1, steps: 0, source, timer: 0 };
  zoomGlide = null;
}

/** The pinch ended: the zoom settles on the nearest step from where the pinch left it. A burst of the wheel of a
 *  notch or more moves a step at least. */
function endPinch() {
  if (!zoomGesture) return;
  clearTimeout(zoomGesture.timer);
  const { from, steps, source } = zoomGesture;
  let wanted = pinchZoom();
  if (source !== 'wheel') zoom = wanted;      // the wheel's zoom shown is still on its way there: it glides on
  zoomGesture = null;
  if (source === 'wheel') {
    if (Math.abs(wheelBurst.pixels) >= WHEEL_NOTCH && Math.round(from + steps) === Math.round(from)) wanted = from - Math.sign(wheelBurst.pixels);
    wheelBurst = null;
  }
  chooseZoom(wanted);
}

const WHEEL_EASE_MS = 50;        // the zoom shown follows a burst of the wheel with this delay (an exponential's)
let zoomFrameTime = 0;

/** Called every frame: the zoom of this frame, while a pinch lasts or a glide goes on. A burst of the wheel comes in
 *  jumps (a notch is a whole step at once): the zoom shown eases after it, unless the device asks for reduced
 *  motion. */
function updateZoom(now) {
  const elapsed = Math.max(0, Math.min(MAX_FRAME_MS, now - zoomFrameTime));
  zoomFrameTime = now;
  if (zoomGesture && zoomGesture.source === 'wheel' && !reducedMotion.matches) {
    zoom += (pinchZoom() - zoom) * (1 - Math.exp(-elapsed / WHEEL_EASE_MS));
  } else if (zoomGesture) {
    zoom = pinchZoom();
  } else if (zoomGlide) {
    const done = Math.max(0, Math.min(1, (now - zoomGlide.start) / ZOOM_GLIDE_MS));
    zoom = done >= 1 ? zoomGoal : zoomGlide.from + (zoomGoal - zoomGlide.from) * (1 - (1 - done) ** 3);
    if (done >= 1) zoomGlide = null;
  } else {
    zoom = zoomGoal;
  }
}

/** A second finger landed on the map: what the first one started (a tap, guiding the character) is cancelled, and
 *  the two pinch. A third finger changes nothing. */
function startTouchPinch() {
  if (pinchFingers) return;
  const [a, b] = [...mapTouches.values()];
  pinchFingers = { ids: [...mapTouches.keys()].slice(0, 2), apart: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  // A finger that was guiding the character already asked for a walk: the character stops where its step ends.
  if (finger && finger.guiding && world) world.stop();
  finger = null;
  // A ring open goes: laid out for the zoom it opened at, it would be worked out anew at every step of the pinch.
  closeRing();
  hideHoverCard();
  startPinch('touch');
}

/** A finger left the map (lifted, cancelled, its capture lost): a pinch it was part of ends, and two fingers still
 *  down pinch on from there. */
function liftTouch(id) {
  if (!mapTouches.delete(id)) return;
  if (pinchFingers && pinchFingers.ids.includes(id)) {
    pinchFingers = null;
    pinchLeftover = true;
    if (zoomGesture && zoomGesture.source === 'touch') endPinch();
    if (mapTouches.size >= 2) startTouchPinch();
  }
  if (!mapTouches.size) pinchLeftover = false;
}

/** Forgets every finger on the map, as on leaving the game: none is left down for the next one. */
function forgetTouches() {
  mapTouches.clear();
  pinchFingers = null;
  pinchLeftover = false;
  finger = null;
  if (zoomGesture) { clearTimeout(zoomGesture.timer); zoomGesture = null; }
  wheelBurst = null;
}

function movePinch() {
  const [a, b] = pinchFingers.ids.map((id) => mapTouches.get(id));
  if (zoomGesture && zoomGesture.source === 'touch') zoomGesture.scale = Math.hypot(a.x - b.x, a.y - b.y) / pinchFingers.apart;
}

/** Ctrl and the wheel while playing: never the page's zoom. Over the map, a burst of turns zooms (see
 *  WHEEL_STEP_PIXELS): a mouse's notch a step, a trackpad's pinch as far as it goes. */
function onWheel(e) {
  if (!e.ctrlKey || !world || $('game-screen').hidden) return;
  e.preventDefault();
  if (e.target !== canvas || (zoomGesture && zoomGesture.source !== 'wheel')) return;
  // Lines (Firefox's notch is three) count as 16 pixels each, pages as a screen.
  const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1);
  if (!pixels) return;
  if (!zoomGesture) { startPinch('wheel'); wheelBurst = { pixels: 0 }; }
  wheelBurst.pixels += pixels;
  const { least, most } = zoomLimits;
  const from = zoomGesture.from;
  wheelBurst.pixels = Math.max((from - most - 1) * WHEEL_STEP_PIXELS, Math.min((from - least + 1) * WHEEL_STEP_PIXELS, wheelBurst.pixels));
  zoomGesture.steps = -wheelBurst.pixels / WHEEL_STEP_PIXELS;
  clearTimeout(zoomGesture.timer);
  zoomGesture.timer = setTimeout(endPinch, WHEEL_BURST_ENDS_MS);
}

/** Safari's gesture events: a trackpad's pinch over the map (on a Mac, an iPad), never the page's zoom (Safari on
 *  an iPhone ignores the page's user-scalable=no). A pinch of fingers on the map is followed by its touches. */
function onGesture(e) {
  if (!world || $('game-screen').hidden) return;       // elsewhere (the login, a notice) the page zooms as always
  e.preventDefault();
  if (e.type === 'gesturestart') {
    if (e.target === canvas && !mapTouches.size && !zoomGesture) startPinch('gesture');
    return;
  }
  if (!zoomGesture || zoomGesture.source !== 'gesture') return;
  if (typeof e.scale === 'number' && e.scale > 0) zoomGesture.scale = e.scale;
  if (e.type === 'gestureend') endPinch();
}

function setUpZoom() {
  window.addEventListener('wheel', onWheel, { passive: false });
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, onGesture, { passive: false });
  // The device asks for reduced motion meanwhile: a glide under way ends at once.
  reducedMotion.addEventListener('change', () => { if (reducedMotion.matches && zoomGlide) { zoomGlide = null; zoom = zoomGoal; } });
}

let frameCount = 0;
const FRAME_COSTS_KEPT = 60;     // the last frames measured, for the test API
const frameCosts = [];           // {work, particles, covered, night, weather, life}: ms of the page's own work in each of the last frames
let worstFrame = 0;              // ms of the page's own work in the slowest frame since the test API asked
let particleWork = 0;            // ms the particles took so far in this frame
let coveredWork = 0;             // ms the covered beings took in this frame: finding them and drawing them again

// After a stall (a slow phone, a tab in the background) the beings catch up at once with all the time that
// passed, so they are where the server has them; what only looks (animations, particles, the walk marker)
// moves on at most this much per frame.
const MAX_FRAME_MS = 100;

function frame(now) {
  const elapsed = Math.max(0, now - lastFrameTime);
  const ms = Math.min(MAX_FRAME_MS, elapsed);
  lastFrameTime = now;
  // The next frame is requested first: an error while drawing one must not leave the screen frozen.
  requestAnimationFrame(frame);
  if (world) {
    // The screen can change without a resize event (a window taken to a screen of another density, a turned
    // phone whose layout settles later): the drawing follows it every frame.
    resizeCanvas();
    updateZoom(now);
    followFinger(now);
    followKeys(now);
    followPortals(now);
    world.update(elapsed);
    world.map.update(ms);
    updateCamera(elapsed);
    const particlesStart = performance.now();
    updateMapEffects();
    updateEffects(ms);
    updateMissiles();
    particleWork += performance.now() - particlesStart;
    drawStatusIcons(ms);
    updateEquipmentGlows(now);
    updateWeather(ms);
    updateAmbientLife(ms);
    draw(ms);
    if (!$('equipment').hidden) drawEquipmentPreview();
    world.map.buildMinimap(MINIMAP_SLICE_MS);
    drawMinimap(now);
    drawThumb(now);
    drawCombatItems(now);
    placeRing();
    drawDeathCard();
    drawPartyList(now);
    placeAnnouncements();
    updateHoverCard(now);
    frameCount++;
    // What this frame cost the page, and its particles' part (updating them here, drawing them in draw()).
    frameCosts.push({ work: performance.now() - now, particles: particleWork, covered: coveredWork, night: nightWork,
      weather: weatherWork, life: lifeWork });
    worstFrame = Math.max(worstFrame, frameCosts[frameCosts.length - 1].work);
    if (frameCosts.length > FRAME_COSTS_KEPT) frameCosts.shift();
    particleWork = 0;
    coveredWork = 0;
    nightWork = 0;
    weatherWork = 0;
    lifeWork = 0;
  }
}

/**
 * Names that would overlap are stacked, as the Mana client moves a text that would cover another
 * (textmanager.cpp, TextManager::place). Each name keeps its place under its being's feet unless a name placed
 * before it is there; then it goes just below the lowest one in its way, never sideways, so it stays under its
 * own being. Names are placed in the order of the beings' ids, which never changes: what is drawn depends only
 * on where the beings are, so a name moves only when it starts or stops being in the way of another, never back
 * and forth from frame to frame. names: [{being, x, y, width, height}] in canvas pixels; returns them placed.
 */
function placeNames(names, dpr) {
  const pad = 2 * dpr;               // the outline, and a little air between two names
  const placed = [];
  names.sort((a, b) => a.being.id - b.being.id);
  for (const box of names) {
    const across = placed.filter((other) => other.x < box.x + box.width + pad && box.x < other.x + other.width + pad);
    // Below each name in the way until a place is free: the wanted one or the first one under it.
    for (let moved = true; moved;) {
      moved = false;
      for (const other of across) {
        if (other.y < box.y + box.height + pad && box.y < other.y + other.height + pad) {
          box.y = other.y + other.height + pad;
          moved = true;
        }
      }
    }
    placed.push(box);
  }
  return placed;
}

// --- camera ----------------------------------------------------------------------------------------------
// The camera follows the local player and never leaves the map (a map smaller than the screen is centred). The
// smooth camera (a setting) catches up with the player with a soft delay, as the Mana client's (viewport.cpp,
// Viewport::draw): every 10 ms it covers 1/16 of what is left (its scrollLaziness of 16, with no dead zone: its
// scrollRadius of 0), whatever the frames last. It jumps instead where a glide would show the wrong place for a
// while: a new world or map, a map change, a reconnection, a screen or a zoom that changed, and a player farther
// from the middle of the screen than half of it (the Mana client's "auto center"). With the setting off the
// camera is on the player in every frame.

const CAMERA_LAZINESS = 16;      // the Mana client's default scrollLaziness
const CAMERA_TICK_MS = 10;       // the Mana client's tick: what the laziness and the shake's decay are per
// The camera shake on the local player's death (the Mana client's shakeScreen(100), playerhandler.cpp): a swing
// of sin(age in ticks) along a direction picked at random, which loses 5 % every tick and ends below 1 %, some
// 900 ms later. The Mana client swings 100 px on a window at least 800 px wide; here the screen shows about 11
// tiles along its short side, so a tile and a half is that much of it.
const SHAKE_PIXELS = 48;
const SHAKE_DECAY = 0.95;
const SHAKE_ENDS_AT = 0.01;

let cameraPlace = null;          // where the camera is before rounding and shaking: {x, y}; null: not placed yet
let cameraFor = {};              // what cameraPlace was computed for: {world, map, width, height, zoom}
let cameraJumps = false;         // the next frame puts the camera on the player at once
let cameraShake = null;          // while the camera shakes: {x, y: the swing's size in map pixels, age: in ticks}
let cameraSawDead = false;       // whether the local player was dead in the last frame: a shake starts once per death
let cameraShown = null;          // for the test API: the camera of the last frame and where it was heading

/** Has the next frame put the camera on the local player at once: the player was moved, not walking. */
function jumpCamera() {
  cameraJumps = true;
}

/** Called every frame, after the beings moved: where the camera is for this frame. elapsed: ms since the last. */
function updateCamera(elapsed) {
  const map = world.map, me = world.localPlayer;
  const width = canvas.width / zoom, height = canvas.height / zoom;
  const within = (v, total, view) => (
    total <= view ? (total - view) / 2 : Math.max(0, Math.min(total - view, v)));
  // On a whole pixel of the screen: tiles drawn between two of them shimmer and show seams. The place kept is
  // the precise one, or a slow glide would never get anywhere.
  const onPixel = (v) => Math.round(v * zoom) / zoom;
  const centre = { x: me.px, y: me.py - TILE / 2 };
  const goal = { x: within(centre.x - width / 2, map.width * TILE, width), y: within(centre.y - height / 2, map.height * TILE, height) };
  const smooth = settings.get('smoothCamera');
  const moved = cameraJumps || !cameraPlace || cameraFor.world !== world || cameraFor.map !== map;
  const jump = !smooth || moved || cameraFor.width !== width || cameraFor.height !== height || cameraFor.zoom !== zoom
    || Math.abs(centre.x - (cameraPlace.x + width / 2)) > width / 2 || Math.abs(centre.y - (cameraPlace.y + height / 2)) > height / 2;
  if (jump) {
    cameraPlace = { ...goal };
  } else {
    // The whole time since the last frame, also after a stall: the camera catches up as the beings do.
    const part = 1 - (1 - 1 / CAMERA_LAZINESS) ** (elapsed / CAMERA_TICK_MS);
    for (const axis of ['x', 'y']) {
      cameraPlace[axis] += (goal[axis] - cameraPlace[axis]) * part;
      // What is left would not show: the camera ends exactly on the player, as without the delay.
      if (Math.abs(goal[axis] - cameraPlace[axis]) * zoom < 0.5) cameraPlace[axis] = goal[axis];
    }
  }
  cameraFor = { world, map, width, height, zoom };
  cameraJumps = false;

  // A death seen in a world just entered, or after the player was moved, is not one that happened before the
  // person's eyes: only a player that was alive in the last frame of this place shakes the camera.
  const died = me.dead && !cameraSawDead && !moved;
  cameraSawDead = me.dead;
  if (!smooth || moved) cameraShake = null;
  if (died && smooth) {
    const direction = Math.random() * 2 * Math.PI;
    cameraShake = { x: Math.sin(direction) * SHAKE_PIXELS, y: Math.cos(direction) * SHAKE_PIXELS, age: 0 };
  }
  let swing = 0;
  if (cameraShake) {
    cameraShake.age += elapsed / CAMERA_TICK_MS;
    const strength = SHAKE_DECAY ** cameraShake.age;
    if (strength < SHAKE_ENDS_AT) cameraShake = null;
    else swing = strength * Math.sin(cameraShake.age);
  }
  // The shake stops at the map's edges too: nothing outside the map ever shows.
  const shaken = (axis, total, view) => (
    cameraShake ? within(cameraPlace[axis] + swing * cameraShake[axis], total, view) : cameraPlace[axis]);
  camera.x = onPixel(shaken('x', map.width * TILE, width));
  camera.y = onPixel(shaken('y', map.height * TILE, height));
  cameraShown = { x: camera.x, y: camera.y, width, height, goal: { x: onPixel(goal.x), y: onPixel(goal.y) }, smooth,
    shaking: !!cameraShake, mapWidth: map.width * TILE, mapHeight: map.height * TILE, frame: frameCount };
}

const HP_BAR_GAP = 2;            // points between a monster HP bar and the drawing top under it

function draw(ms) {
  const map = world.map;
  const viewWidth = canvas.width / zoom;
  const viewHeight = canvas.height / zoom;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = theme.mapBackground;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;
  // The map's ambient layers: those under it first, those over it after the particles (the Mana client's
  // particles are under them too).
  map.updateAmbient(ms, camera.x, camera.y);
  if (!testAmbientHidden) map.drawAmbient(ctx, 'background', viewWidth, viewHeight, zoom);
  ctx.setTransform(zoom, 0, 0, zoom, -camera.x * zoom, -camera.y * zoom);

  const view = {
    x0: Math.max(0, Math.floor(camera.x / TILE)), y0: Math.max(0, Math.floor(camera.y / TILE)),
    x1: Math.min(map.width - 1, Math.floor((camera.x + viewWidth) / TILE)),
    y1: Math.min(map.height - 1, Math.floor((camera.y + viewHeight) / TILE)),
    // How many tiles the screen spans, also where the map ends first: the chunks' budget is of that size.
    across: Math.ceil(viewWidth / TILE) + 1, down: Math.ceil(viewHeight / TILE) + 1,
  };

  // Beings and floor items grouped by row, so that what is lower down covers what is above.
  const rows = new Map();
  const toRow = (row, thing) => { if (!rows.has(row)) rows.set(row, []); rows.get(row).push(thing); };
  for (const [, item] of world.floorItems) toRow(item.y, { floorItem: item, order: (item.y + 1) * TILE - 1 });
  for (const being of world.beings.values()) toRow(Math.floor((being.py - 1) / TILE), { being, order: being.py });

  let markerDrawn = false;
  const target = markedTarget();
  let targetDrawn = !target;
  map.draw(ctx, view, (row) => {
    if (walkMarker && !markerDrawn && row >= walkMarker.y) { drawWalkMarker(ms); markerDrawn = true; }
    if (!targetDrawn && row >= Math.floor((target.py - 1) / TILE)) { drawTargetMarker(target); targetDrawn = true; }
    const list = rows.get(row);
    if (!list) return;
    list.sort((a, b) => a.order - b.order);
    for (const thing of list) {
      if (thing.floorItem) drawFloorItem(thing.floorItem);
      else if (thing.being.sprite) thing.being.draw(ctx);
      else drawWithoutSprite(thing.being);
    }
  });
  if (itemFlights.length) drawItemFlights(performance.now());

  const coveredDrawn = performance.now();
  drawCoveredBeings(map, view);
  coveredWork += performance.now() - coveredDrawn;

  const particlesDrawn = performance.now();
  if (particles) particles.draw(ctx);       // for now always above the beings
  particleWork += performance.now() - particlesDrawn;
  if (!testAmbientHidden) map.drawAmbient(ctx, 'overlay', viewWidth, viewHeight, zoom);
  drawAmbientLife();
  // The rain's streaks, then the sky over all of that and under the names, bars and texts: the weather's darker
  // light and fog and the night with its lights, in one copy of the screen's size (night.js, drawSky).
  const weatherDrawn = performance.now();
  weather.drawDrops(ctx, zoom, theme.rain);
  const nightDrawn = performance.now();
  weatherWork += nightDrawn - weatherDrawn;
  nightAmount = dayNight.amount(map, nightDrawn, settings.get('night'));
  dayNight.drawSky(ctx, { amount: nightAmount, night: theme.night, warm: theme.nightLight, shade: theme.rainShade,
    fog: theme.fog, weather, map, camera, zoom, beings: world.beings.values(), now: nightDrawn });
  nightWork += performance.now() - nightDrawn;

  // Texts: in real pixels, so the lettering stays sharp at any zoom.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const dpr = window.devicePixelRatio || 1;
  const toScreen = (x, y) => [(x - camera.x) * zoom, (y - camera.y) * zoom];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.lineJoin = 'round';
  const nameSize = Math.round(12 * dpr);
  ctx.font = `600 ${nameSize}px ${theme.fontUi}`;
  const names = [];
  for (const being of world.beings.values()) {
    being.nameBox = null;
    // A dead monster has no name; a dead player keeps its own, under where it lies.
    if (!being.name || being === world.localPlayer || (being.dead && being.type !== 'player')) continue;
    if (being.type === 'monster' && being.id !== world.target) continue;
    if (!settings.get('names') && being.id !== world.target) continue;     // names off: only the target's
    const [x, y] = toScreen(being.px, being.py);
    const width = ctx.measureText(being.name).width;
    names.push({ being, x: x - width / 2, y: y + 2 * dpr, width, height: nameSize });
  }
  for (const box of placeNames(names, dpr)) {
    const { being } = box;
    // An administrator's name in green, then a party member's in its own color (the Mana client's GM and party
    // colors and their order, userpalette.cpp and being.cpp, updateColors).
    const color = being.type === 'npc' ? theme.nameNpc : being.type === 'monster' ? theme.nameMonster
      : being.gm ? theme.nameAdministrator : world.party.isMemberBeing(being) ? theme.nameParty : theme.namePlayer;
    outlinedText(being.name, box.x + box.width / 2, box.y, color, dpr);
    being.nameColor = color;
    // Where it was drawn, in screen points, through the canvas's real size on screen: the test API reports it.
    being.nameBox = { x: box.x, y: box.y, width: box.width, height: box.height };
  }
  // HP bar of wounded or targeted monsters, and quest marker over NPCs: over the drawing top, on the whole map
  // pixel its sprites' rows are drawn from (Sprite.draw rounds).
  const overTop = (being) => toScreen(being.px, Math.round(being.py + being.drawingTop()));
  for (const being of world.beings.values()) {
    being.hpBarBox = null;
    if (being.dead) continue;
    if (being.type === 'monster' && being.maxHp && (being.hp < being.maxHp || being.id === world.target)) {
      // Its backdrop's bottom edge HP_BAR_GAP points over the drawing.
      const [x, top] = overTop(being);
      const width = 34 * dpr, height = 5 * dpr, y = top - (HP_BAR_GAP + 1) * dpr - height;
      ctx.fillStyle = theme.barBackdrop;
      ctx.fillRect(x - width / 2 - dpr, y - dpr, width + 2 * dpr, height + 2 * dpr);
      being.hpBarBox = { x: x - width / 2 - dpr, y: y - dpr, width: width + 2 * dpr, height: height + 2 * dpr };
      ctx.fillStyle = theme.hp;
      ctx.fillRect(x - width / 2, y, width * Math.max(0, Math.min(1, being.hp / being.maxHp)), height);
    } else if (being.type === 'npc') {
      const marker = data.questMarker(map.name, being.species, world.quests);
      if (marker) {
        const [x, top] = overTop(being);
        const radius = 11 * dpr, y = top - 16 * dpr + Math.sin(performance.now() / 300) * 2 * dpr;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = marker === 'new' ? theme.questNew : theme.questActive;
        ctx.fill();
        ctx.lineWidth = 2 * dpr;
        ctx.strokeStyle = theme.nameOutline;
        ctx.stroke();
        ctx.fillStyle = theme.questMark;
        ctx.font = `800 ${Math.round(15 * dpr)}px ${theme.fontUi}`;
        ctx.textBaseline = 'middle';
        ctx.fillText(marker === 'new' ? '!' : '?', x, y + dpr);
        ctx.textBaseline = 'top';
      }
    }
  }
  const now = performance.now();
  for (const being of world.beings.values()) drawSpeech(being, now, dpr, toScreen);
  ctx.textAlign = 'center';
  ctx.font = `700 ${Math.round(15 * dpr)}px ${theme.fontUi}`;
  ctx.textBaseline = 'bottom';
  for (const f of world.floatingTexts) {
    const [x, y] = toScreen(f.x, f.y);
    ctx.globalAlpha = Math.max(0, 1 - f.age / 1100);
    outlinedText(f.text, x, y, damageColor(f.kind, f.age), dpr);
  }
  ctx.globalAlpha = 1;
}

// --- covered beings --------------------------------------------------------------------------------------
// A being behind something drawn after it is drawn again over the map at 30 % opacity, as the Mana client does
// after its last layer (map.cpp, Map::draw) so that beings are "visible even when covered by a wall". The Mana
// client does it for every being of a single sprite, covered or not, whole, and for none of several (being.cpp,
// drawnWhenBehind: its sprites would show through one another). Here it is every being with a sprite, the
// players too, and only where something covers it: the tiles of the layers over the fringe layer, and the
// fringe tiles of the rows below its own (a trunk, a wall), asked tile by tile (GameMap.covering). The second
// drawing is cut to those tiles' pictures, so beside a roof's edge nothing is drawn twice (a shadow would get
// darker) nor over what stands in front where no tile covers. Not asked: another being or a floor item in front.
// A being of several sprites is put together first, whole, and that picture is drawn faint, so it looks as it
// does in the open. Names and speech bubbles are over the map already.
// Those of several sprites are put together side by side on one canvas and copied from it afterwards: a canvas
// drawn from right after it was drawn on is copied whole by the browser each time, which cost more than the
// drawing itself (measured: 0.21 ms per being one by one, in a headless Chromium on a Raspberry Pi 5).

const COVERED_ALPHA = 0.3;
const COVERED_ROW = 2048;        // widest row of beings put together at once, in pixels: more go in a next row
let coveredCanvas = null;        // where the beings of several sprites are put together
const coveredBox = {};           // a being's box, read into here
const coveredTiles = [];         // the pictures of the tiles that cover the beings of this frame: x, y, width, height each
const coveredPool = [];          // the entries of covered beings, kept from frame to frame
const covered = [];              // those of this frame
let coveredMarked = false;       // whether the last frame told any being as covered
let coveredRows = 0;             // for the test API: the rows the last frame put together

function drawCoveredBeings(map, view) {
  coveredRows = 0;
  if (!map.canCover()) {
    // Nothing of this map can be over a being: nothing to ask of each one.
    if (coveredMarked) for (const being of world.beings.values()) being.covered = false;
    coveredMarked = false;
    return;
  }
  covered.length = 0;
  coveredTiles.length = 0;
  for (const being of world.beings.values()) {
    being.covered = false;
    if (!being.sprite) continue;
    // Only those in view, as the rows of beings drawn (three rows below it: sprites are taller than a tile).
    const tx = being.px / TILE, ty = being.py / TILE;
    if (tx < view.x0 - 2 || tx > view.x1 + 3 || ty < view.y0 - 1 || ty > view.y1 + 5) continue;
    const box = being.boundsInto(coveredBox);
    const from = coveredTiles.length;
    if (!map.covering(being.px + box.x, being.py + box.y, box.width, box.height, Math.floor((being.py - 1) / TILE), coveredTiles)) continue;
    being.covered = true;
    if (covered.length === coveredPool.length) coveredPool.push({});
    const one = coveredPool[covered.length];
    one.being = being;
    // On whole pixels of the map, as its sprites are drawn there: the copy lands where the being is.
    one.left = Math.floor(being.px + box.x) - 1; one.top = Math.floor(being.py + box.y) - 1;
    one.width = Math.ceil(box.width) + 3; one.height = Math.ceil(box.height) + 3;
    one.from = from; one.to = coveredTiles.length;
    one.whole = map.coversWhole;
    one.at = -1;
    covered.push(one);
  }
  coveredMarked = covered.length > 0;
  if (!covered.length) return;
  covered.sort((a, b) => a.being.py - b.being.py);
  for (let from = 0; from < covered.length;) {
    // A row of them: each of several sprites gets a place on the canvas, `at` pixels from its left.
    let to = from, wide = 0, tall = 0;
    for (; to < covered.length && (to === from || wide + covered[to].width <= COVERED_ROW); to++) {
      const one = covered[to];
      if (!one.being.extras.length) continue;
      one.at = wide;
      wide += one.width;
      tall = Math.max(tall, one.height);
    }
    if (wide) {
      if (!coveredCanvas) coveredCanvas = document.createElement('canvas');
      if (coveredCanvas.width < wide) coveredCanvas.width = wide;
      if (coveredCanvas.height < tall) coveredCanvas.height = tall;
      const c = coveredCanvas.getContext('2d');
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, wide, tall);
      for (let i = from; i < to; i++) {
        const one = covered[i];
        if (one.at < 0) continue;
        c.setTransform(1, 0, 0, 1, one.at - one.left, -one.top);
        one.being.draw(c);
      }
      coveredRows++;
    }
    for (let i = from; i < to; i++) {
      const one = covered[i];
      // Only where a tile covers it: cut to those tiles, unless they take its whole box.
      ctx.save();
      if (!one.whole) {
        ctx.beginPath();
        for (let r = one.from; r < one.to; r += 4) ctx.rect(coveredTiles[r], coveredTiles[r + 1], coveredTiles[r + 2], coveredTiles[r + 3]);
        ctx.clip();
      }
      ctx.globalAlpha = COVERED_ALPHA;
      if (one.at < 0) one.being.draw(ctx);
      else ctx.drawImage(coveredCanvas, one.at, 0, one.width, one.height, one.left, one.top, one.width, one.height);
      ctx.restore();
    }
    from = to;
  }
  for (const one of covered) one.being = null;     // the pool keeps no being of a world left
}

// --- speech bubbles --------------------------------------------------------------------------------------
// What a being says in map chat stays over its head for a few seconds, as in the Mana client (being.cpp,
// setSpeech and drawSpeech; its bubble wraps at 130 pixels). For a phone: short lines, a dark box that reads
// over any ground, always clear of the being's own drawing.

const SPEECH_WIDTH = 168;        // widest line of a bubble, in screen points
const SPEECH_LINES = 4;          // a longer text ends in an ellipsis
const SPEECH_FADE_MS = 300;
const speechBox = {};            // a being's box, read into here
const LYING_HEIGHT = 20;         // how far above its feet line the body of a dead player reaches, in map pixels

/** Breaks a text into lines no wider than `width` (with the font already set on ctx); long words are split. */
function wrapSpeech(text, width) {
  const lines = [];
  let line = '';
  const push = (piece) => {
    const joined = line ? `${line} ${piece}` : piece;
    if (ctx.measureText(joined).width <= width) { line = joined; return; }
    if (line) { lines.push(line); line = ''; }
    for (const letter of piece) {
      if (line && ctx.measureText(line + letter).width > width) { lines.push(line); line = ''; }
      line += letter;
    }
  };
  for (const word of text.split(/\s+/).filter(Boolean)) push(word);
  if (line) lines.push(line);
  if (lines.length > SPEECH_LINES) {
    lines.length = SPEECH_LINES;
    let last = lines[SPEECH_LINES - 1];
    while (last && ctx.measureText(`${last}…`).width > width) last = last.slice(0, -1);
    lines[SPEECH_LINES - 1] = `${last.trimEnd()}…`;
  }
  return lines;
}

function drawSpeech(being, now, dpr, toScreen) {
  // A dead player still speaks (the server relays its chat); a dead monster or NPC shows nothing.
  const lying = being.dead && being.type === 'player';
  const speech = (being.dead && !lying) || !settings.get('bubbles') ? null : being.currentSpeech(now);
  if (!speech) { being.speechBox = null; return; }
  const size = Math.round(13 * dpr);
  const lineHeight = Math.round(17 * dpr);
  ctx.font = `600 ${size}px ${theme.fontUi}`;
  if (speech.wrappedAt !== dpr) {
    speech.lines = wrapSpeech(speech.text, SPEECH_WIDTH * dpr);
    speech.width = Math.max(...speech.lines.map((line) => ctx.measureText(line).width));
    speech.wrappedAt = dpr;
  }
  const padX = 8 * dpr, padY = 5 * dpr, tail = 5 * dpr, margin = 4 * dpr;
  const width = Math.ceil(speech.width + 2 * padX);
  const height = speech.lines.length * lineHeight + 2 * padY;
  // Over the head: the top of its sprites (all of them: the first may be a shadow), but no more than two tiles
  // above the feet (a frame with a raised weapon must not make the bubble jump), and above what is already drawn
  // there (HP bar, quest marker).
  const box = being.sprite ? being.boundsInto(speechBox) : { y: -TILE };
  // Over a dead player, right above where it lies: its frame is as tall as a standing one's, the body is not.
  const [cx, top] = toScreen(being.px, being.py + (lying ? -LYING_HEIGHT : Math.max(box.y, -2 * TILE)));
  let gap = 6 * dpr;
  if (being.type === 'monster' && being.maxHp) gap = 16 * dpr;
  else if (being.type === 'npc' && data.questMarker(world.map.name, being.species, world.quests)) gap = 32 * dpr;
  const x = Math.round(Math.max(margin, Math.min(canvas.width - width - margin, cx - width / 2)));
  let y = Math.round(top - gap - tail - height);
  let below = false;
  if (y < margin) {              // no room above (the being is at the top of the screen): under its name
    below = true;
    y = Math.round(toScreen(being.px, being.py)[1] + 22 * dpr + tail);
  }
  const age = now - speech.since;
  ctx.globalAlpha = Math.max(0, Math.min(1, (speech.duration - age) / SPEECH_FADE_MS));
  ctx.fillStyle = theme.speechBubble;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, width, height, 8 * dpr); else ctx.rect(x, y, width, height);
  const tipX = Math.max(x + 12 * dpr, Math.min(x + width - 12 * dpr, cx));
  const edge = below ? y : y + height;
  ctx.moveTo(tipX - tail, edge);
  ctx.lineTo(tipX, edge + (below ? -tail : tail));
  ctx.lineTo(tipX + tail, edge);
  ctx.fill();
  ctx.fillStyle = theme.speechText;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  speech.lines.forEach((line, i) => ctx.fillText(line, x + width / 2, y + padY + lineHeight * (i + 0.5)));
  ctx.globalAlpha = 1;
  // Where it was drawn, in screen points: the test API reports it.
  const screen = canvas.getBoundingClientRect();
  being.speechBox = { x: screen.left + x / dpr, y: screen.top + y / dpr, width: width / dpr, height: height / dpr,
    lines: speech.lines.slice() };
}

/** Mark on the floor under the target: red while attacking it, light when only picked with a key. Drawn
 *  before the being, so that it stays underneath. */
function drawTargetMarker(being) {
  ctx.strokeStyle = world.attacking ? theme.targetRingAttacking : theme.targetRing;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(being.px, being.py - 3, 15, 7, 0, 0, Math.PI * 2);
  ctx.stroke();
}

/** The color of a blow's floating text by its kind, from the theme; "rainbow" goes through the hues while it
 *  rises, as the Mana client's critical. */
function damageColor(kind, age) {
  const color = theme[kind] || theme.miss;
  return color === 'rainbow' ? rainbow(age) : color;
}

function outlinedText(text, x, y, color, dpr) {
  ctx.lineWidth = 3 * dpr;
  ctx.strokeStyle = theme.nameOutline;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

const NO_WAY_MS = 700;           // how long the crossed-out walk marker shows
const NO_WAY_SHAKE = 3;          // map pixels it shakes each way, three times, unless the device asks for reduced motion

/** No path leads to (x, y), or the server refused the walk there twice: the walk marker shows there crossed out.
 *  The same tile asked again while it shows (a guiding finger) does not start it again. */
function showNoWay(x, y) {
  if (walkMarker && walkMarker.refused && walkMarker.x === x && walkMarker.y === y) return;
  walkMarker = { x, y, age: 0, refused: true, offset: 0 };
}

/** How far the crossed-out walk marker is from its place now (map pixels): a short shake, never with reduced
 *  motion. */
function noWayOffset(age) {
  if (reducedMotion.matches || age >= NO_WAY_MS / 2) return 0;
  return NO_WAY_SHAKE * Math.sin((age / (NO_WAY_MS / 2)) * Math.PI * 6) * (1 - age / (NO_WAY_MS / 2));
}

function drawWalkMarker(ms) {
  walkMarker.age += ms;
  if (walkMarker.refused) {
    if (walkMarker.age > NO_WAY_MS) { walkMarker = null; return; }
    walkMarker.offset = noWayOffset(walkMarker.age);
    const cx = walkMarker.x * TILE + TILE / 2 + walkMarker.offset, cy = walkMarker.y * TILE + TILE / 2 + 4;
    ctx.globalAlpha = Math.min(1, 2 * (1 - walkMarker.age / NO_WAY_MS));
    ctx.strokeStyle = theme.walkMarkerRefused;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 11, 6, 0, 0, Math.PI * 2);
    ctx.moveTo(cx - 7, cy - 4); ctx.lineTo(cx + 7, cy + 4);
    ctx.moveTo(cx + 7, cy - 4); ctx.lineTo(cx - 7, cy + 4);
    ctx.stroke();
    ctx.globalAlpha = 1;
    return;
  }
  if (walkMarker.age > 600) { walkMarker = null; return; }
  const f = walkMarker.age / 600;
  ctx.globalAlpha = 1 - f;
  ctx.strokeStyle = theme.walkMarker;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(walkMarker.x * TILE + TILE / 2, walkMarker.y * TILE + TILE / 2 + 4, 6 + 10 * f, 3 + 5 * f, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function drawFloorItem(item) {
  let x = item.x * TILE, y = item.y * TILE;
  const lively = livelyItemsOn();
  const now = lively ? performance.now() : 0;
  const arc = lively ? dropArc(item, now) : null;
  // What this frame draws of the arc, for the test API: counted here, where it is drawn.
  item.arcDrawn = arc;
  if (arc) {
    if (!item.arcCounted) { item.arcCounted = true; livelyStats.arcs++; }
    livelyStats.highest = Math.max(livelyStats.highest, arc.lift);
    // Its shadow stays on the ground while it hops.
    ctx.globalAlpha = 0.35 * (1 - arc.lift / (DROP_ARC_HEIGHT * 2));
    ctx.fillStyle = theme.barBackdrop;
    ctx.beginPath();
    ctx.ellipse(x + TILE / 2 + arc.dx, y + TILE / 2 + 8, 6, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    x += arc.dx;
    y -= arc.lift;
  }
  if (item.icon) {
    const [width, height] = imageSize(item.icon);
    ctx.drawImage(item.icon, x + (TILE - width) / 2, y + (TILE - height) / 2);
  } else {
    ctx.fillStyle = theme.floorItem;
    ctx.fillRect(x + 12, y + 14, 8, 8);
  }
  if (lively && !arc) drawItemSparkle(item, x, y, now);
}

/** Width and height of an image or of a canvas (a dyed icon arrives as a canvas). */
function imageSize(image) {
  return [image.naturalWidth || image.width, image.naturalHeight || image.height];
}

function drawWithoutSprite(being) {
  ctx.fillStyle = being.type === 'monster' ? theme.beingPlaceholderMonster : theme.beingPlaceholder;
  ctx.beginPath();
  ctx.ellipse(being.px, being.py - 12, 8, 12, 0, 0, Math.PI * 2);
  ctx.fill();
}

// --- keyboard --------------------------------------------------------------------------------------------
// The Mana client's keys (keyboardconfig.cpp, its factory ones) for the actions this client has. The arrows move
// the character while held; two at once go diagonally; on release, the character stops at the next tile. No key
// plays while a text field has the focus (there Escape only leaves the chat), and the browser keeps every chord
// with Cmd or Alt and, with Ctrl, all but the arrows: Left Ctrl alone attacks, and it walks with the arrows.

const ARROWS = { arrowup: [0, -1], arrowleft: [-1, 0], arrowdown: [0, 1], arrowright: [1, 0] };
// The arrows ask for the tile after the one being entered, as the Mana client walks a tile at a time (its
// LocalPlayer::nextTile), and letting them go asks for nothing: the walk ends on that tile, never behind (asking
// to stop where the player is drawn sent the server, already a step on, back to it, and the player with it).
// Over a slow link a tile more for each whole walk step a round trip takes (the middle of the last few), so the walk
// does not break between one request and the next (the server is that much ahead of what is drawn): the walk
// ends that much further.
const KEYS_AHEAD_MOST = 4;
function keysAhead() {
  const step = world.localPlayer.speed || 150;
  return Math.min(KEYS_AHEAD_MOST, 1 + Math.floor(world.typicalRoundTrip() / step));
}
const MAC = /mac/i.test(navigator.userAgentData?.platform || navigator.platform || '');
const MAC_CTRL_CLICK_MS = 250;   // on a Mac, how long Left Ctrl waits for a click (a right click) before it attacks
const ATTACK_HELD_MS = 400;      // how often Left Ctrl held asks to attack again when no attack is under way
const pressedKeys = new Set();   // arrows held down
let keysRequested = null;        // last tile requested with the keyboard, "x,y"
let keysWalk = null;             // the arrows' walk: {goal: the tile last asked for, ahead: how far, dx, dy: the way}
let keysReleased = null;         // the arrows' last letting go, for the test API: {from, before, stop, lead, ahead}
let keysNextTime = 0;
let attackHeld = false;          // Left Ctrl is held down
let macCtrlWaiting = false;      // on a Mac, Left Ctrl pressed and its attack still waiting for a click (a right click)
let rightCtrlHeld = false;       // Right Ctrl is held down: the keys of OUTFIT_KEYS put outfits on
// The keys that put on the outfits 1 to 15 with Right Ctrl (the Mana client's game.cpp), by code.
const OUTFIT_KEYS = Object.fromEntries([...'1234567890'].map((d, i) => [`Digit${d}`, i + 1])
  .concat([['Minus', 11], ['Equal', 12], ['Backspace', 13], ['Insert', 14], ['Home', 15]]));
let attackNextTime = 0;

// What each key does while playing. An action that returns false did nothing, and the browser keeps the key.
// Game actions follow what touches allow: none while a dialog or a shop is open, or while dead.
const KEY_ACTIONS = {
  a: () => { world.targetNearest('monster'); },
  n: () => { world.targetNearest('npc'); },
  q: () => { world.targetNearest('player'); },
  x: () => { if (world.canAct()) world.attackNearest(true); },
  t: () => { if (world.canAct()) world.talkToTarget(); },
  z: () => { if (world.canAct()) world.pickUpNearest(); },
  s: () => { world.toggleSit(); },
  h: () => { hideWindows(); },
  // Not one of the Mana client's keys, which has none for it: C, a letter it leaves free.
  c: () => toggleCombatItems(true),
  enter: () => typeInChat(),
  escape: () => closeTopWindow(),
  ' ': () => pressDialogButton(),
  f1: () => toggleWindow('keys', drawKeys),
  // ? as well: by the character, whatever keys type it (Shift and / on a US keyboard, Shift and the key beside 0
  // on a Spanish one); Firefox's quick find, which some take for it, is cancelled with it.
  '?': () => toggleWindow('keys', drawKeys),
  f2: () => toggleWindow('status', drawStatus),
  f3: () => toggleWindow('bag', drawBag),
  f4: () => toggleWindow('equipment', openedEquipment),
  o: () => toggleWindow('outfits', drawOutfits),
  // F5 is the skills window's key and, in a browser, a reload: while playing it is never the browser's.
  f5: () => { toggleWindow('skills', openedSkills); return true; },
  f9: () => toggleWindow('settings', drawSettings),
  f11: () => toggleWindow('party', drawPartyWindow),
  f6: () => { if (!minimapOpen() && panelInTheWay()) return false; toggleMinimap(); return true; },
  f7: () => toggleChat(),
};

// The Mana client's emote keys (keyboardconfig.cpp, EmoteShortcut1 to 12) and the emote each one shows by default
// (emoteshortcut.cpp: the first twelve of emotes.xml).
const EMOTE_KEYS = Object.fromEntries([...'1234567890'].map((d, i) => [`Digit${d}`, i]).concat([['Minus', 10], ['Equal', 11]]));
const EMOTE_KEY_NAMES = [...'1234567890', '-', '='];

// The keys window: each row, the keys (a text key, or the key's own name) and what they do.
const KEYS_HELP = [
  [['keys.arrows'], 'keys.walk'], [['keys.leftCtrl', 'X'], 'keys.attack'], [['A'], 'keys.targetMonster'],
  [['N'], 'keys.targetNpc'], [['Q'], 'keys.targetPlayer'], [['T'], 'keys.talk'], [['Z'], 'keys.pickUp'],
  [['S'], 'keys.sit'], [['keys.leftShift'], 'keys.stopAttack'], [['1 – 0', '-', '='], 'keys.shortcuts'],
  [['C'], 'keys.combatItems'],
  [['keys.enter'], 'keys.chat'], [['keys.space'], 'keys.dialog'], [['keys.upDown'], 'keys.dialogChoose'],
  [['1 – 9'], 'keys.dialogNumber'], [['keys.escape'], 'keys.closeWindow'],
  [['H'], 'keys.hide'], [['F1', '?'], 'keys.help'], [['F2'], 'keys.status'], [['F3'], 'keys.bag'], [['F4'], 'keys.equipment'],
  [['O'], 'keys.outfits'], [['keys.outfitKeys'], 'keys.putOnOutfit'], [['F5'], 'keys.skills'],
  [['F9'], 'keys.settings'], [['F11'], 'keys.party'], [['F6'], 'keys.minimap'], [['F7'], 'keys.chatWindow'], [['[', ']'], 'keys.chatTabs'], [['Alt + 1 – 0', '-', '='], 'keys.emotes'],
  [['keys.altArrows'], 'keys.turn'], [['+', 'keys.zoomOutKey'], 'keys.zoom'],
  [['keys.leftClick'], 'keys.leftClickDoes'], [['keys.rightClick'], 'keys.rightClickDoes'],
];

function keysHelp() {
  return KEYS_HELP.map(([keys, action]) => ({
    keys: keys.map((key) => (key.startsWith('keys.') ? t(key) : key)),
    action: t(action, { next: t('dialog.next'), close: t('dialog.close'), leave: t('dialog.leave') }),
  }));
}

function drawKeys() {
  $('keys-list').replaceChildren(...keysHelp().flatMap((row) => {
    const dt = document.createElement('dt');
    row.keys.forEach((key, i) => {
      if (i) dt.append(' ');
      const kbd = document.createElement('kbd');
      kbd.textContent = key;
      dt.append(kbd);
    });
    const dd = document.createElement('dd');
    dd.textContent = row.action;
    return [dt, dd];
  }));
}

/** A window from its key: opens it in place of the one open, or closes it if it is open. Not over a dialog,
 *  a shop or an overlay, as the buttons that open them. */
function toggleWindow(id, draw) {
  if (panelInTheWay()) return false;
  closeLinkCard();                 // what it offered belonged to the window that opened it
  if (!$(id).hidden) {
    $(id).hidden = true;
    updateButtons();
    return true;
  }
  if (!$('chat').hidden) closeChat();
  openWindow(id, draw);
  return true;
}

/** [ or ]: the next or the previous chat tab; with the chat closed, it opens on that tab, without the focus in its
 *  field (so the next key goes on through the tabs). Not over a dialog, a shop or an overlay. */
function chatTabKey(by) {
  if ($('chat').hidden) {
    if (panelInTheWay()) return false;
    hideWindows();
    openChat(false);
  }
  stepChatTab(by);
  return true;
}

function toggleChat() {
  if (!$('chat').hidden) { closeChat(); return true; }
  return typeInChat();
}

/** Enter: opens the chat, in place of the window open, with the focus in its field. */
function typeInChat() {
  if (panelInTheWay()) return false;
  hideWindows();
  openChat();
  return true;
}

/** A dialog, a shop, the trade window, the storage window or an overlay shows: the other windows do not open
 *  over it. */
function panelInTheWay() {
  return !$('dialog').hidden || !$('shop').hidden || !$('trade').hidden || !$('storage').hidden || !$('overlay').hidden;
}

/** H, as in the Mana client: closes the windows (not the chat, a dialog or a shop). */
function hideWindows() {
  closeLinkCard();
  for (const id of WINDOWS) $(id).hidden = true;
  updateButtons();
}

/** Escape: closes the item card, the window on top, the chat, the shop or the enlarged minimap, in that order. */
function closeTopWindow() {
  if (combatItems.open) { closeCombatItems(); return true; }
  if (actionRing.open) { closeRing(); return true; }
  if (closeLinkCard()) return true;        // the item card, over everything
  if (!$('trade').hidden) return false;    // the trade window's own keys (tradeKeys) handle it
  if (!$('storage').hidden) return false;  // and the storage window's (storageKeys)
  const open = WINDOWS.find((id) => !$(id).hidden);
  if (open === 'minimap-window') { toggleMinimap(false); return true; }
  if (open) { $(open).hidden = true; updateButtons(); return true; }
  if (!$('chat').hidden) { closeChat(); return true; }
  if (world.shop) { world.shopClose(); return true; }
  if (minimapOpen()) { toggleMinimap(false); return true; }
  if (deathCard.asking) { deathCard.asking = false; drawDeathCard(); return true; }
  return false;
}

/** Space: presses the dialog's main button (Next or Close), when that is what the dialog waits for. */
function pressDialogButton() {
  if ($('dialog').hidden || !talk.mainButton || !talk.mainButton.isConnected) return false;
  talk.mainButton.click();
  return true;
}

/**
 * The keys of a dialog. In a choice, Up and Down move the highlight (going round), Enter or Space picks it, a
 * number key picks that option and Escape leaves the choice; on Next or Close, Enter does what Space does and
 * Escape presses Close; on a prompt, Enter puts the focus in its field. While a dialog shows, the number keys
 * do nothing else. Returns whether the key was the dialog's.
 */
function dialogKeys(e, key) {
  if ($('dialog').hidden) return false;
  const digit = /^[1-9]$/.test(key);
  if (talk.choice && talk.choice[0].isConnected) {
    const count = talk.choice.length;
    if (key === 'arrowdown' || key === 'arrowup') {
      $('dialog').classList.add('keyboard');
      highlightOption((talk.highlight + (key === 'arrowdown' ? 1 : -1) + count) % count);
      talk.choice[talk.highlight].scrollIntoView({ block: 'nearest' });
      return true;
    }
    if (e.repeat && (key === 'enter' || key === ' ' || digit)) return true;
    if (key === 'enter' || key === ' ') { talk.choice[talk.highlight].click(); return true; }
    if (digit) {
      const option = talk.choice[Number(key) - 1];
      if (option && option !== talk.leaveButton) option.click();
      return true;
    }
    if (key === 'escape') { talk.leaveButton.click(); return true; }
    return false;
  }
  if (talk.mainButton && talk.mainButton.isConnected) {
    if (key === 'enter' || key === ' ') { if (!e.repeat) talk.mainButton.click(); return true; }
    if (key === 'escape' && talk.mainButton.textContent === t('dialog.close')) { talk.mainButton.click(); return true; }
  }
  if (key === 'enter' && talk.field && talk.field.isConnected) { talk.field.focus(); return true; }
  return digit;
}

/** The keys of a shop: the arrows go through the list (Up and Down by rows), Enter presses the button that buys
 *  or sells what is selected. Escape closes it (closeTopWindow). Returns whether the key was the shop's. */
function shopKeys(e, key) {
  if (!world.shop || $('shop').hidden) return false;
  const slots = [...$('shop-slots').children];
  if (ARROWS[key]) {
    if (!slots.length) return true;
    const current = slots.findIndex((b) => b.classList.contains('selected'));
    const columns = Math.max(1, slots.filter((b) => b.offsetTop === slots[0].offsetTop).length);
    const step = { arrowleft: -1, arrowright: 1, arrowup: -columns, arrowdown: columns }[key];
    const next = current < 0 ? 0 : Math.max(0, Math.min(slots.length - 1, current + step));
    if (next !== current) slots[next].click();
    $('shop-slots').querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
    return true;
  }
  if (key === 'enter') {
    const confirm = $('shop-buttons').querySelector('button');
    if (confirm && confirm.getAttribute('aria-disabled') !== 'true' && !e.repeat) confirm.click();
    return true;
  }
  return /^[1-9]$/.test(key);
}

/** The keys of the trade window: Enter presses its main button (confirm, or agree), Escape cancels the trade,
 *  as closing the Mana client's trade window does. A trade request takes no key: whatever the player is doing
 *  keeps them. Returns whether the key was the trade window's. */
function tradeKeys(e, key) {
  if ($('trade').hidden || !$('overlay').hidden) return false;
  // Right after the window opens, Enter and Escape were meant for something else (a chat line just sent).
  const fresh = performance.now() - tradeOpenedAt < TRADE_KEYS_AFTER_MS;
  if (key === 'escape') { if (!e.repeat && !fresh) world.trade.cancel(); return true; }
  if (key === 'enter') {
    if (fresh) return true;
    const main = [$('trade-agree'), $('trade-confirm')].find((b) => !b.hidden && !b.disabled);
    if (main && !e.repeat) main.click();
    return true;
  }
  return /^[1-9]$/.test(key) || !!ARROWS[key];
}

/** The keys of the storage window: Escape closes it, telling the server, as closing the Mana client's does
 *  (which has no key for the storage); Enter presses the button that moves the amount chosen. The arrows, the
 *  number keys and Space do nothing meanwhile: the server takes no walk while the storage is open, and a
 *  dialog that waits behind takes no key. Returns whether the key was the storage window's. */
function storageKeys(e, key) {
  if ($('storage').hidden || !$('overlay').hidden) return false;
  if (key === 'escape') { if (!e.repeat) world.storage.close(); return true; }
  if (key === 'enter') {
    if (!e.repeat && !$('storage-pick-detail').hidden) $('storage-move').click();
    return true;
  }
  return /^[1-9]$/.test(key) || !!ARROWS[key] || key === ' ';
}

function onKeyDown(e) {
  if (!e.ctrlKey) { attackHeld = false; macCtrlWaiting = false; }   // a release that was missed (the page had lost the focus)
  if (!e.ctrlKey) rightCtrlHeld = false;    // the same for Right Ctrl
  // The license notice, the news notice and the install steps take the keys (Tab, Escape) while they show.
  // So does the companion panel: while it shows, no key is the game's.
  if ($('license').open || $('news').open || $('install-steps').open || $('companion').open) return;
  // F11 is the party window's key and, in a browser, full screen; F5 the skills window's and a reload: while
  // playing neither is the browser's, also where the key does nothing (in a text field, over a dialog or a shop).
  if ((e.key === 'F11' || e.key === 'F5') && world && !$('game-screen').hidden && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
  }
  if (e.target instanceof Element && e.target.closest('input, textarea, select')) {
    // Escape in the chat field closes the item card first, when one shows, and then the chat.
    if (e.key === 'Escape' && e.target === $('chat-input')) { e.preventDefault(); if (!closeLinkCard()) closeChat(); }
    // In the storage window's fields: Escape closes the window, after emptying the search field if it holds
    // something; Enter in the amount's field presses the button that moves that many.
    if (world && !e.repeat && $('storage').contains(e.target)) {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (e.target === $('storage-search') && e.target.value) { e.target.value = ''; drawStorage(); } else world.storage.close();
      } else if (e.key === 'Enter' && e.target === $('storage-count')) {
        e.preventDefault();
        $('storage-move').click();
      }
    }
    return;
  }
  if (!world || $('game-screen').hidden) return;
  // [ and ]: the chat tab before and after, as in the Mana client; by the character the key types, whatever
  // the keyboard needs for it: AltGr on many layouts (reported as Ctrl and Alt), Alt + 5 and 6 on a German Mac,
  // which is why they come before the emote chords.
  if ((e.key === '[' || e.key === ']') && !e.metaKey && (!e.ctrlKey || e.getModifierState('AltGraph'))) {
    e.preventDefault();
    if (!e.repeat) chatTabKey(e.key === ']' ? 1 : -1);
    return;
  }
  // Alt + a number key, - or =: an emote, as in the Mana client. Only those Alt chords: the others stay the
  // browser's. By the key's place (code), since Alt changes the letter a key types on a Mac.
  if (e.altKey && !e.ctrlKey && !e.metaKey && Object.hasOwn(EMOTE_KEYS, e.code)) {
    e.preventDefault();
    if (!e.repeat && $('overlay').hidden) sendEmote(EMOTE_KEYS[e.code]);
    return;
  }
  // Alt + an arrow: turn without walking, as in the Mana client. Browsers go back and forward in the history with
  // Alt + Left and Right: cancelled, like the emote chords, so the game is not left by mistake.
  if (e.altKey && !e.ctrlKey && !e.metaKey && ARROWS[e.key.toLowerCase()]) {
    e.preventDefault();
    if (!e.repeat && $('overlay').hidden) world.turn(e.key.slice(5).toLowerCase());
    return;
  }
  if (e.metaKey || e.altKey) return;
  if (!e.ctrlKey && placeChoiceKeys(e, e.key.toLowerCase())) { e.preventDefault(); return; }
  // Enter or Space held on the combat items button or on a button of its strip presses nothing again: the strip
  // would open, use an item and close for as long as the key stays down.
  if (e.repeat && (e.key === 'Enter' || e.key === ' ') && e.target instanceof Element
    && e.target.closest('#combat-items-button, #combat-items')) { e.preventDefault(); return; }
  // Enter and Space on a button reached with Tab press that button, as on any page.
  if ((e.key === 'Enter' || e.key === ' ') && e.target instanceof Element
    && e.target.closest('button, [role="button"]') && e.target.matches(':focus-visible')) return;
  if (e.code === 'ControlLeft') {
    if (!e.repeat) {
      attackHeld = true;
      world.attackRefused = false;   // pressed anew: one more try, even after "equip arrows first"
      // On a Mac it may be the Ctrl of a right click (Ctrl and a click): the attack waits a moment for the click,
      // which takes the key's attack away; held alone, it attacks then.
      attackNextTime = performance.now() + (MAC ? MAC_CTRL_CLICK_MS : ATTACK_HELD_MS);
      macCtrlWaiting = MAC;
      if (!MAC && world.canAct() && !pressedKeys.size) world.attackNearest(true);
    }
    return;
  }
  if (e.code === 'ShiftLeft') {
    if (!e.repeat) world.stopAttack();
    return;
  }
  // Right Ctrl held: its number keys, -, =, Backspace, Insert and Home put on the outfits 1 to 15, as in the Mana
  // client (game.cpp, KEY_WEAR_OUTFIT). By the key's place (code), whatever the layout types there.
  if (e.code === 'ControlRight') { rightCtrlHeld = true; return; }
  if (e.ctrlKey && rightCtrlHeld && Object.hasOwn(OUTFIT_KEYS, e.code)) {
    e.preventDefault();
    if (!e.repeat && !panelInTheWay()) putOnOutfit(OUTFIT_KEYS[e.code]);
    return;
  }
  const key = e.key.toLowerCase();
  // Escape closes the item card first, whatever is under it (a dialog, a quest).
  if (key === 'escape' && !e.ctrlKey && closeLinkCard()) {
    e.preventDefault();
    return;
  }
  if (!e.ctrlKey && (storageKeys(e, key) || dialogKeys(e, key) || shopKeys(e, key) || tradeKeys(e, key))) {
    e.preventDefault();
    return;
  }
  if (minimapKeys(e)) {
    e.preventDefault();
    return;
  }
  if (!e.ctrlKey && combatItemsKeys(e, key)) {
    e.preventDefault();
    return;
  }
  if (ARROWS[key]) {
    pressedKeys.add(key);
    e.preventDefault();          // so the arrows do not scroll the page
    return;
  }
  if (e.ctrlKey) return;         // Ctrl + anything else is the browser's (Ctrl and + its own zoom of the page)
  // + (Shift and = on many keyboards) and _ (Shift and -), or the number pad's + and -: the zoom, a step at a
  // time. The - and = keys alone are the shortcuts' 11 and 12, as in the Mana client, which has no zoom.
  const zoomWay = e.key === '+' ? 1 : e.key === '_' || e.code === 'NumpadSubtract' ? -1 : 0;
  if (zoomWay && !e.metaKey && !e.altKey) {
    e.preventDefault();
    chooseZoom(zoomGoal + zoomWay);
    return;
  }
  // The number keys, - and = trigger the shortcuts, as in the Mana client, while the shortcut bar is on screen.
  const place = SHORTCUT_KEYS.indexOf(key);
  if (place >= 0 && place < shownPlaces() && !$('shortcut-bar').hidden && !panelInTheWay()) {
    if (!e.repeat) triggerShortcut(place);
    e.preventDefault();
    return;
  }
  if (!Object.hasOwn(KEY_ACTIONS, key)) return;
  if (e.repeat || KEY_ACTIONS[key]() !== false) e.preventDefault();
}

function setUpKeyboard() {
  window.addEventListener('keydown', onKeyDown);
  const release = () => { releaseKeys(); };
  window.addEventListener('keyup', (e) => {
    if (e.code === 'ControlLeft') {
      attackHeld = false;
      // On a Mac, a tap shorter than the wait for a click, with no click in it: the key's attack, now.
      if (macCtrlWaiting && world && world.canAct() && !pressedKeys.size) world.attackNearest(true);
      macCtrlWaiting = false;
    }
    if (e.code === 'ControlRight') rightCtrlHeld = false;
    if (pressedKeys.delete(e.key.toLowerCase()) && !pressedKeys.size) release();
  });
  window.addEventListener('blur', () => {
    attackHeld = false;
    macCtrlWaiting = false;
    rightCtrlHeld = false;
    if (pressedKeys.size) { pressedKeys.clear(); release(); }
  });
  $('close-keys').addEventListener('click', () => { $('keys').hidden = true; updateButtons(); });
}

/** Called every frame: with arrows held, requests a path towards a few tiles ahead; with Left Ctrl held, attacks. */
function followKeys(now) {
  // Left Ctrl held and no arrow: when no attack is under way (the monster died, an arrow walked away), it
  // attacks again; not after the server refused the attack for want of arrows, which it would at every try.
  if (attackHeld && !pressedKeys.size && now >= attackNextTime && world.canAct() && !world.attackUnderWay()
    && !world.attackRefused) {
    attackNextTime = now + ATTACK_HELD_MS;
    macCtrlWaiting = false;
    world.attackNearest(true);
  }
  if (!pressedKeys.size || now < keysNextTime || !world.canAct()) return;
  keysNextTime = now + 80;
  let dx = 0, dy = 0;
  for (const key of pressedKeys) { dx += ARROWS[key][0]; dy += ARROWS[key][1]; }
  dx = Math.sign(dx);
  dy = Math.sign(dy);
  if (!dx && !dy) return;
  const from = world.localPlayer.tile();
  const ahead = keysAhead();
  const advance = (px, py) => {
    let x = from.x, y = from.y;
    for (let i = 0; i < ahead && world.map.walkable(x + px, y + py); i++) { x += px; y += py; }
    return { x, y };
  };
  let goal = advance(dx, dy);
  // A diagonal against a wall slides along whichever side is free.
  if (goal.x === from.x && goal.y === from.y && dx && dy) {
    goal = advance(dx, 0);
    if (goal.x === from.x) goal = advance(0, dy);
  }
  const request = `${goal.x},${goal.y}`;
  if (request === keysRequested || (goal.x === from.x && goal.y === from.y)) return;
  keysRequested = request;
  if (!keysWalk) keysReleased = null;       // a new walk of the arrows: the last letting go is past
  keysWalk = { goal, ahead, dx: Math.sign(goal.x - from.x), dy: Math.sign(goal.y - from.y) };
  world.goTo(goal.x, goal.y);
}

/** The arrows let go. On a quick link the walk ends on the tile they last asked for, one after the tile being
 *  entered, and nothing is asked. Over a slow one, where they asked further ahead, the walk is asked to end on the
 *  tile being entered and the server's lead (a one-way trip at walking speed: how far it is ahead of what is drawn),
 *  never past the tile last asked for nor behind the one being entered. */
function releaseKeys() {
  const walk = keysWalk;
  keysRequested = null;
  keysWalk = null;
  if (!walk || !world || !world.canAct()) return;
  const from = world.localPlayer.tile();
  const lead = Math.max(1, Math.ceil(world.typicalRoundTrip() / 2 / (world.localPlayer.speed || 150)));
  keysReleased = { from: { ...from }, before: { ...walk.goal }, stop: null, lead, ahead: walk.ahead };
  let x = from.x, y = from.y;
  for (let i = 0; i < lead && (x !== walk.goal.x || y !== walk.goal.y) && world.map.walkable(x + walk.dx, y + walk.dy); i++) {
    x += walk.dx;
    y += walk.dy;
  }
  if (x === walk.goal.x && y === walk.goal.y) return;          // where the walk goes already
  const onTheWay = (walk.goal.x - x) * walk.dx >= 0 && (walk.goal.y - y) * walk.dy >= 0;
  if (onTheWay) {
    keysReleased.stop = { x, y };
    world.stopAt({ x, y }, walk.goal);
  }
}

// --- minimap ---------------------------------------------------------------------------------------------
// Small, it shows the character's surroundings; tapped, it opens the enlarged minimap, a window over the map with
// the whole map, its own zoom (+ and −, a pinch, the wheel, + and − keys) and a drag to move it, which never walk
// the character nor change the zoom of the map played (minimap-view.js keeps its view). The terrain comes from
// GameMap.minimapImage() (one pixel per tile); over it the portal signs (the map's WARP objects) and the landmark
// signs (the game file's landmarks), then dots: oneself, NPCs, monsters and other players, and a party dot for each
// party member on the map: where its being is while in sight, and where the server last told while not
// (party.js, places). The Mana client's minimap (gui/minimap.cpp) gives a party member in sight its party color
// and knows nothing of those out of sight, nor of portals or landmarks. Only the enlarged minimap names the
// landmarks.

const MINI_RADIUS = 22;          // tiles visible to each side in the small minimap
const MINI_EVERY_MS = 150;       // no need to redraw it every frame
// The most of a frame the minimap image's build takes (GameMap.buildMinimap): a map as large as a whole town is
// built in some forty frames on a Raspberry Pi 5 instead of stalling one for 150 ms.
const MINIMAP_SLICE_MS = 3;
const MINI_COLOR = { npc: 'minimapNpc', monster: 'minimapMonster', player: 'minimapPlayer' };   // names in theme
const SIGN_SMALL = 7;            // CSS pixels of a sign on the small minimap
const SIGN_LARGE = 14;           // and on the enlarged one
const SIGN_TOUCH = 22;           // how near a touch must land to a sign on the enlarged minimap (CSS pixels)
const MINIMAP_PAN_KEY = 48;      // CSS pixels an arrow moves the enlarged minimap
const NAME_FONT = 12;            // CSS pixels of a landmark's name
let miniNextTime = 0;
let miniDots = [];               // what the small minimap or the enlarged one last drew, for the test API
let miniSigns = [];              // the signs it last drew, for the test API
const minimapView = new MinimapView();
let largeNextTime = 0;           // the enlarged minimap's next redraw for its dots (a change of view redraws at once)
let largeDirty = true;           // its view changed: redraw in this frame
let minimapViewMap = null;
let minimapOpener = null;        // what had the focus when the enlarged minimap opened       // the map the enlarged minimap's view was opened on
let minimapGesture = false;      // a finger or a pinch is moving it: the names are laid out at most every NAMES_EVERY_MS
const NAMES_EVERY_MS = 150;
let mapSignsFor = null;          // the map the signs below were found for
let mapSigns = [];               // the signs of the map shown: {kind: 'portal' | 'landmark', x, y (tiles), name, icon}
let names = { key: '', ways: [], layouts: 0, sizes: new Map(), places: [], at: 0 };   // the landmarks' names laid out (layOutNames)
let largeLabels = [];            // the names the enlarged minimap last drew, for the test API: {name, box, shown}
let minimapInfo = null;          // the sign touched on the enlarged minimap: {sign}, or null
const landmarkIcons = new Map(); // icon path -> HTMLImageElement (loaded once, drawn once it is)

function minimapOpen() { return !$('minimap-window').hidden; }

/** The portal signs and landmark signs of the map shown, found once per map. */
function signsOfMap(map) {
  if (mapSignsFor === map) return mapSigns;
  mapSignsFor = map;
  mapSigns = map.effects.filter((e) => e.portal).map((e) => ({
    kind: 'portal', x: (e.x + e.width / 2) / TILE, y: (e.y + e.height / 2) / TILE, name: '', icon: null }));
  for (const l of gameLandmarks.get(map.name) || []) {
    if (l.x >= map.width || l.y >= map.height) { console.warn(`game.json: the landmark ${l.name} is outside ${map.name}`); continue; }
    mapSigns.push({ kind: 'landmark', x: l.x + 0.5, y: l.y + 0.5, name: l.name, icon: l.icon });
    if (l.icon && !landmarkIcons.has(l.icon)) {
      const image = new Image();
      image.addEventListener('load', () => { largeDirty = true; });
      image.addEventListener('error', () => console.warn(`game.json: the icon ${l.icon} did not load`));
      image.src = l.icon;
      landmarkIcons.set(l.icon, image);
    }
  }
  names.key = '';
  minimapInfo = null;
  return mapSigns;
}

/** Draws a sign at (x, y) of a minimap's canvas, `size` real pixels across. */
function drawSign(c, sign, x, y, size) {
  const icon = sign.icon && landmarkIcons.get(sign.icon);
  if (icon && icon.complete && icon.naturalWidth) {
    c.imageSmoothingEnabled = true;
    c.drawImage(icon, x - size / 2, y - size / 2, size, size);
    c.imageSmoothingEnabled = false;
    return;
  }
  const r = size / 2;
  c.beginPath();
  if (sign.kind === 'portal') {        // a diamond
    c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath();
  } else {                             // a square with rounded corners
    c.roundRect(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6, r * 0.35);
  }
  c.fillStyle = sign.kind === 'portal' ? theme.minimapPortal : theme.minimapLandmark;
  c.fill();
  c.lineWidth = Math.max(1, size / 8);
  c.strokeStyle = theme.barBackdrop;
  c.stroke();
}

/** The dots of the beings and party members, drawn with `place(px, py)` -> canvas point or null when outside. */
function drawDots(c, place, radius) {
  const dots = [];
  const dot = (px, py, color, r, what) => {
    const at = place(px / TILE, py / TILE - 0.5);
    dots.push({ ...what, color, shown: !!at, px, py, at });
    if (!at) return;
    c.beginPath();
    c.arc(at.x, at.y, r, 0, Math.PI * 2);
    c.fillStyle = color;
    c.fill();
    c.lineWidth = Math.max(1, r / 3);
    c.strokeStyle = theme.barBackdrop;
    c.stroke();
  };
  const party = world.viewing ? [] : world.party.places();
  const members = new Set(party.filter((p) => p.seen).map((p) => p.id));
  for (const being of world.beings.values()) {
    // A party member in sight has its party dot instead, dead or not: that is where to go and help.
    if (being === world.localPlayer || being.dead || members.has(being.id)) continue;
    dot(being.px, being.py, theme[MINI_COLOR[being.type]] || theme.minimapSelf, radius, { kind: being.type, id: being.id, name: being.name });
  }
  // Over the other beings, under the local player; a little larger than another player's.
  for (const p of party) dot(p.px, p.py, theme.minimapParty, radius * 1.25, { kind: 'party', id: p.id, name: p.name, seen: p.seen });
  dot(world.localPlayer.px, world.localPlayer.py, theme.minimapSelf, radius * 1.5, { kind: 'localPlayer', id: world.localPlayer.id, name: world.status.name });
  return dots;
}

function drawMinimap(now) {
  if (minimapOpen()) { drawLargeMinimap(now); return; }
  if (now < miniNextTime) return;
  miniNextTime = now + MINI_EVERY_MS;
  const miniCanvas = $('minimap-canvas');
  const dpr = window.devicePixelRatio || 1;
  const side = Math.round(miniCanvas.clientWidth * dpr);
  if (!side) { miniDots = []; miniSigns = []; return; }      // hidden behind a window: it shows no dot
  if (miniCanvas.width !== side) miniCanvas.width = miniCanvas.height = side;
  const map = world.map;
  // A square around the character, in tiles.
  const tiles = MINI_RADIUS * 2 + 1;
  const x0 = world.localPlayer.px / TILE - tiles / 2;
  const y0 = world.localPlayer.py / TILE - 0.5 - tiles / 2;
  const scale = side / tiles;
  const c = miniCanvas.getContext('2d');
  c.imageSmoothingEnabled = false;
  c.fillStyle = theme.mapBackground;
  c.fillRect(0, 0, side, side);
  c.drawImage(map.minimapImage(), -x0 * scale, -y0 * scale, map.width * scale, map.height * scale);
  // The night darkens the minimap's map as much as the map, never its signs and dots.
  dayNight.draw(c, nightAmount, theme.night);
  minimapNightAmount = nightAmount;
  const place = (x, y) => {
    const at = { x: (x - x0) * scale, y: (y - y0) * scale };
    return at.x < 0 || at.y < 0 || at.x > side || at.y > side ? null : at;
  };
  miniSigns = signsOfMap(map).map((sign) => {
    const at = place(sign.x, sign.y);
    if (at) drawSign(c, sign, at.x, at.y, SIGN_SMALL * dpr);
    return { sign, at, canvas: miniCanvas, side };
  });
  miniDots = drawDots(c, place, Math.max(2, side / 45)).map((d) => ({ ...d, canvas: miniCanvas }));
  $('minimap-title').textContent = map.title;
}

/** Where the names of the landmarks go at the zoom shown: laid out again only when the zoom, the map, the
 *  landmarks or the font changed. */
function layOutLandmarkNames(c, signs, dpr, now) {
  const landmarks = signs.filter((sign) => sign.kind === 'landmark');
  // At the zoom a glide goes to, so a glide lays them out once; while a finger moves it, now and then.
  const key = `${world.map.name}|${minimapView.goal.toFixed(3)}|${landmarks.length}|${theme.fontUi}|${dpr}`;
  if (key === names.key || (minimapGesture && now - names.at < NAMES_EVERY_MS)) return;
  c.font = `600 ${NAME_FONT * dpr}px ${theme.fontUi}`;
  const places = landmarks.map((l) => {
    const font = `${c.font}|${l.name}`;
    if (!names.sizes.has(font)) names.sizes.set(font, c.measureText(l.name).width / dpr + 4);
    return { x: l.x, y: l.y, width: names.sizes.get(font), height: NAME_FONT + 4 };
  });
  names = { key, ways: layOutNames(places, minimapView.goal, SIGN_LARGE), layouts: names.layouts + 1, sizes: names.sizes,
    places, at: now };
}

function drawLargeMinimap(now) {
  if (minimapViewMap !== world.map) openMinimapView();      // another map entered while it shows: on the player there
  const changed = minimapView.update(now);
  if (!changed && !largeDirty && now < largeNextTime) return;
  largeNextTime = now + MINI_EVERY_MS;
  largeDirty = false;
  const large = $('minimap-map');
  const dpr = window.devicePixelRatio || 1;
  const width = large.clientWidth, height = large.clientHeight;
  if (!width || !height) return;
  if (large.width !== Math.round(width * dpr) || large.height !== Math.round(height * dpr)) {
    large.width = Math.round(width * dpr);
    large.height = Math.round(height * dpr);
  }
  const map = world.map;
  if (minimapView.width !== width || minimapView.height !== height || minimapView.mapWidth !== map.width || minimapView.mapHeight !== map.height) {
    minimapView.resize(width, height, map.width, map.height);
  }
  const v = minimapView;
  const c = large.getContext('2d');
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.imageSmoothingEnabled = false;
  c.fillStyle = theme.mapBackground;
  c.fillRect(0, 0, large.width, large.height);
  // Only the part of the image in view (a town's whole image scaled up would be many times the canvas).
  const from = v.toMap(0, 0), to = v.toMap(width, height);
  const x0 = Math.max(0, Math.floor(from.tx)), y0 = Math.max(0, Math.floor(from.ty));
  const x1 = Math.min(map.width, Math.ceil(to.tx)), y1 = Math.min(map.height, Math.ceil(to.ty));
  if (x1 > x0 && y1 > y0) {
    const at = v.toCanvas(x0, y0);
    c.drawImage(map.minimapImage(), x0, y0, x1 - x0, y1 - y0, at.sx * dpr, at.sy * dpr, (x1 - x0) * v.scale * dpr, (y1 - y0) * v.scale * dpr);
  }
  dayNight.draw(c, nightAmount, theme.night);
  largeMinimapNightAmount = nightAmount;
  const place = (x, y) => {
    const { sx, sy } = v.toCanvas(x, y);
    return sx < 0 || sy < 0 || sx > width || sy > height ? null : { x: sx * dpr, y: sy * dpr };
  };
  const signs = signsOfMap(map);
  miniSigns = signs.map((sign) => {
    const at = place(sign.x, sign.y);
    if (at) drawSign(c, sign, at.x, at.y, SIGN_LARGE * dpr);
    return { sign, at, canvas: large, large: true };
  });
  // The landmarks' names, with an outline so they read over any ground.
  layOutLandmarkNames(c, signs, dpr, now);
  c.font = `600 ${NAME_FONT * dpr}px ${theme.fontUi}`;
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  largeLabels = [];
  let i = 0;
  for (const sign of signs) {
    if (sign.kind !== 'landmark') continue;
    const way = names.ways[i], size = names.places[i];
    if (!size) continue;
    i++;
    if (!way) { largeLabels.push({ name: sign.name, box: null, shown: false }); continue; }
    const { sx, sy } = v.toCanvas(sign.x, sign.y);
    const box = { x: sx + way.dx, y: sy + way.dy, width: size.width, height: size.height };
    // Only beside a sign in view: a name alone at an edge would say nothing of where the place is.
    const shown = sx >= 0 && sy >= 0 && sx <= width && sy <= height;
    largeLabels.push({ name: sign.name, box, shown });
    if (!shown) continue;
    c.lineWidth = 3 * dpr;
    c.strokeStyle = theme.nameOutline;
    c.strokeText(sign.name, (box.x + 2) * dpr, (box.y + box.height / 2) * dpr);
    c.fillStyle = theme.minimapName;
    c.fillText(sign.name, (box.x + 2) * dpr, (box.y + box.height / 2) * dpr);
  }
  miniDots = drawDots(c, place, Math.max(3, 4 * dpr)).map((d) => ({ ...d, canvas: large }));
  drawMinimapControls();
}

/** The window's title, its zoom buttons off at their ends, and the card of the sign touched. */
function drawMinimapControls() {
  const v = minimapView;
  $('minimap-window-title').textContent = world.map.title;
  const focused = document.activeElement;
  $('minimap-zoom-in').disabled = v.goal >= v.most - 1e-6;
  $('minimap-zoom-out').disabled = v.goal <= v.least + 1e-6;
  if (focused && focused.disabled && $('minimap-window').contains(focused)) $('minimap-centre').focus();
  const info = $('minimap-info');
  if (!minimapInfo) { info.hidden = true; return; }
  const sign = minimapInfo.sign, me = world.localPlayer;
  const tiles = Math.max(Math.abs(Math.floor(sign.x) - me.x), Math.abs(Math.floor(sign.y) - me.y));
  const text = sign.kind === 'portal' ? t('minimap.portalFar', { n: tiles }) : t('minimap.landmarkFar', { name: sign.name, n: tiles });
  if (info.textContent !== text) info.textContent = text;
  info.hidden = false;
}

/** Opens or closes the enlarged minimap, a window among the windows: it takes the place of the one open, and
 *  another one takes its place. Opened, it shows the local player; the focus goes into it, and an arrow held
 *  stops walking (the arrows move the minimap now). */
function toggleMinimap(open = !minimapOpen()) {
  if (open === minimapOpen()) return;
  minimapInfo = null;
  miniNextTime = 0;
  if (!open) {
    const inside = $('minimap-window').contains(document.activeElement);
    $('minimap-window').hidden = true;
    updateButtons();
    // The focus goes back where it was when it opened: the minimap that opened it, or nowhere (a key opened it,
    // and Enter must open the chat again, not press a button the focus was put on).
    if (inside) {
      if (minimapOpener && minimapOpener.isConnected && !minimapOpener.hidden && minimapOpener !== document.body) minimapOpener.focus();
      else document.activeElement.blur();
    }
    minimapOpener = null;
    return;
  }
  if (!$('chat').hidden) closeChat();
  if (pressedKeys.size) {          // as if let go
    pressedKeys.clear();
    releaseKeys();
  }
  minimapOpener = document.activeElement;
  openWindow('minimap-window', () => {});
  openMinimapView();
  $('minimap-window').focus();
}

/** Puts the enlarged minimap's view on the local player, on the map shown. */
function openMinimapView() {
  const map = world.map, large = $('minimap-map');
  minimapView.resize(large.clientWidth, large.clientHeight, map.width, map.height);
  minimapView.open(world.localPlayer.px / TILE, world.localPlayer.py / TILE - 0.5);
  minimapViewMap = map;
  names.key = '';
  largeDirty = true;
}

/** The view changed by the player's hand: redrawn in this frame. */
function minimapMoved() { largeDirty = true; }

/** A step of the minimap zoom, gliding (at once where the device asks for reduced motion). */
function minimapZoomStep(way, sx, sy) {
  minimapView.step(way, !reducedMotion.matches, sx, sy);
  minimapMoved();
}

function setUpMinimap() {
  $('minimap').addEventListener('click', () => toggleMinimap());
  $('close-minimap').addEventListener('click', () => toggleMinimap(false));
  $('minimap-zoom-in').addEventListener('click', () => minimapZoomStep(1));
  $('minimap-zoom-out').addEventListener('click', () => minimapZoomStep(-1));
  $('minimap-centre').addEventListener('click', () => {
    minimapView.centreOn(world.localPlayer.px / TILE, world.localPlayer.py / TILE - 0.5);
    minimapMoved();
  });
  const large = $('minimap-map');
  keepFlingsOff(large);
  const local = (e) => { const box = large.getBoundingClientRect(); return { x: e.clientX - box.left, y: e.clientY - box.top }; };
  // The fingers (or the mouse) on it: one drags, two pinch; a touch that did not move picks a sign.
  const fingers = new Map();
  let gesture = null;     // {moved, pinch: {apart, scale}}
  const apart = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  const middle = () => { const [a, b] = [...fingers.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  large.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    large.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, local(e));
    minimapGesture = true;
    if (fingers.size === 1) gesture = { moved: false, pinch: null, start: local(e) };
    else if (fingers.size === 2) {
      gesture.moved = true;
      minimapView.glide = null;
      gesture.pinch = { apart: apart(), scale: minimapView.scale, middle: middle() };
    }
  });
  large.addEventListener('pointermove', (e) => {
    const before = fingers.get(e.pointerId);
    if (!before || !gesture) return;
    const now = local(e);
    if (fingers.size === 1) {
      if (!gesture.moved && Math.hypot(now.x - gesture.start.x, now.y - gesture.start.y) < 6) return;
      gesture.moved = true;
      fingers.set(e.pointerId, now);
      minimapView.panBy(now.x - before.x, now.y - before.y);
    } else if (fingers.size === 2) {
      fingers.set(e.pointerId, now);
      const mid = middle();
      minimapView.panBy(mid.x - gesture.pinch.middle.x, mid.y - gesture.pinch.middle.y);
      gesture.pinch.middle = mid;
      minimapView.zoomTo(gesture.pinch.scale * apart() / gesture.pinch.apart, false, mid.x, mid.y);
    }
    minimapMoved();
  });
  const lift = (e) => {
    if (!fingers.has(e.pointerId)) return;
    const at = fingers.get(e.pointerId);
    fingers.delete(e.pointerId);
    if (fingers.size === 1 && gesture) gesture.pinch = null;   // the finger left drags on
    if (fingers.size || !gesture) return;
    if (!gesture.moved && e.type === 'pointerup') pickSign(at);
    gesture = null;
    minimapGesture = false;
    minimapMoved();                          // the names laid out for where it ended
  };
  large.addEventListener('pointerup', lift);
  large.addEventListener('pointercancel', lift);
  large.addEventListener('lostpointercapture', lift);
  // The wheel alone (a trackpad's two fingers, a mouse's notch) moves it, as it scrolls a page and as the wheel
  // does nothing to the map played; with Ctrl (also a trackpad's pinch, which comes so) it zooms around the
  // pointer, as Ctrl and the wheel zoom the map played.
  large.addEventListener('wheel', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
    if (!e.ctrlKey) {
      minimapView.panBy(-e.deltaX * unit, -e.deltaY * unit);
      minimapMoved();
      return;
    }
    const pixels = e.deltaY * unit;
    if (!pixels) return;
    const at = local(e);
    const notch = Math.abs(pixels) >= 40;
    minimapView.zoomTo((notch ? minimapView.goal : minimapView.scale) * Math.exp(-pixels / 250),
      notch && !reducedMotion.matches, at.x, at.y);
    minimapMoved();
  }, { passive: false });
  // Safari's gesture events (a trackpad's pinch on a Mac).
  let gestureScale = null;
  for (const kind of ['gesturestart', 'gesturechange', 'gestureend']) {
    large.addEventListener(kind, (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (kind === 'gesturestart') gestureScale = minimapView.scale;
      else if (gestureScale && kind === 'gesturechange') {
        const at = local(e);
        minimapView.zoomTo(gestureScale * e.scale, false, at.x, at.y);
        minimapMoved();
      } else gestureScale = null;
    });
  }
}

/** A touch on the enlarged minimap that did not move: the sign nearest to it, if near enough, says what it is. */
function pickSign(at) {
  let best = null, bestDistance = SIGN_TOUCH;
  for (const { sign } of miniSigns) {
    const { sx, sy } = minimapView.toCanvas(sign.x, sign.y);
    const distance = Math.hypot(sx - at.x, sy - at.y);
    if (distance <= bestDistance) { best = sign; bestDistance = distance; }
  }
  minimapInfo = best ? { sign: best } : null;
  minimapMoved();
}

/** The keys while the enlarged minimap shows: the arrows move it, + and _ (Shift and -) or the number pad's zoom
 *  it. Returns whether the key was its. */
function minimapKeys(e) {
  if (!minimapOpen() || e.ctrlKey || e.metaKey || e.altKey) return false;
  const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (move) {
    minimapView.panBy(-move[0] * MINIMAP_PAN_KEY, -move[1] * MINIMAP_PAN_KEY);
    minimapMoved();
    return true;
  }
  // The zoom's keys, as for the map played; = and - stay the shortcut bar's.
  const way = e.key === '+' ? 1 : e.key === '_' || e.code === 'NumpadSubtract' ? -1 : 0;
  if (!way) return false;
  minimapZoomStep(way);
  return true;
}

// --- touches ---------------------------------------------------------------------------------------------

// A short tap acts on what it lands on, or walks there. With the finger (or the button) held on the ground, the
// character walks towards where the finger is and follows it if it moves, until it is released. A finger held still
// on a being or a floor item (a hold) opens its action ring instead.
const HOLD_MS = 250;             // from here on a tap is no longer short and starts guiding the character
const HOLD_STEP_MS = 150;        // how often to look again at where the finger is going
const HOLD_ON_MAP_MS = 500;      // a finger kept still this long on a being or floor item opens its action ring
const HOLD_SLOP_MAP_PX = 14;     // farther than this the finger moved: it guides, or taps where it lifts
let finger = null;               // {id, x0, y0, x, y, t0, guiding, next, last, thing, held}

/** Keeps the browser from taking a flick over `element` for a fling. Over an element with `touch-action: none`,
 *  Chromium starts one even with nothing to scroll, and the next tap, on any control, only stops it: for a second or
 *  more a button gets its touch and no click. A drag whose moves are the page's has none. The buttons, the cards and
 *  the windows (`touch-action: manipulation` or none given) were tried and lose no tap. */
function keepFlingsOff(element) {
  element.addEventListener('touchmove', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
}

function setUpTouches() {
  keepFlingsOff(canvas);
  // Every finger on the map is followed: two pinch (the zoom), and none of a pinch taps or guides until all are
  // lifted.
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') {
      mapTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { canvas.setPointerCapture(e.pointerId); } catch { /* no capture: it is followed while over the map */ }
      if (mapTouches.size >= 2) { startTouchPinch(); return; }
      if (pinchLeftover) return;
    }
    // The other half of a double tap on a combat item, which went away with the first: it is not the map's.
    if (combatItemsJustUsed()) return;
    // A mouse's right button: the action ring of what lies under the pointer (a pen's too, where it has one). On a
    // Mac, Ctrl and a click is the right click (the system's own menu comes with it): the Ctrl pressed for it
    // attacks nothing.
    const macRight = MAC && e.pointerType === 'mouse' && e.button === 0 && e.ctrlKey;
    if ((e.button === 2 && e.pointerType !== 'touch') || macRight) {
      if (macRight) { attackHeld = false; macCtrlWaiting = false; }
      ringByMouse(e.clientX, e.clientY);
      return;
    }
    if (finger || (e.pointerType === 'mouse' && e.button !== 0)) return;
    // A mouse's press on something acts at once, as the Mana client's (Viewport::mousePressed): however long the
    // button stays down, it never becomes a hold that guides. On the ground it guides while held, as there.
    if (e.pointerType === 'mouse' && world && !ringShown()
      && thingAt(e.clientX, e.clientY, (MIN_TOUCH_SIZE * (window.devicePixelRatio || 1)) / zoom)) {
      onTap(e.clientX, e.clientY, 'mouse');
      return;
    }
    // What a finger (not a mouse) went down on, for a hold: the being or floor item under it, unless a ring shows.
    const under = e.pointerType !== 'mouse' && world && !ringShown()
      ? thingAt(e.clientX, e.clientY, (MIN_TOUCH_SIZE * (window.devicePixelRatio || 1)) / zoom, true) : null;
    finger = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY,
      t0: performance.now(), guiding: false, next: 0, last: null, thing: under ? targetOfThing(under) : null, held: false };
    try { canvas.setPointerCapture(e.pointerId); } catch { /* no capture: it is followed while over the map */ }
  });
  canvas.addEventListener('pointermove', (e) => {
    const touch = mapTouches.get(e.pointerId);
    if (touch) {
      touch.x = e.clientX;
      touch.y = e.clientY;
      if (pinchFingers && pinchFingers.ids.includes(e.pointerId)) movePinch();
    }
    if (!finger || finger.id !== e.pointerId) return;
    finger.x = e.clientX;
    finger.y = e.clientY;
  });
  canvas.addEventListener('pointerup', (e) => {
    liftTouch(e.pointerId);
    if (!finger || finger.id !== e.pointerId) return;
    const wasGuiding = finger.guiding || finger.held;
    finger = null;
    if (!wasGuiding) onTap(e.clientX, e.clientY, e.pointerType);
  });
  canvas.addEventListener('pointercancel', (e) => {
    liftTouch(e.pointerId);
    if (finger && finger.id === e.pointerId) finger = null;
  });
  // A finger whose capture is lost (the browser took it, the page hid) sends no pointerup to the map: it is
  // forgotten, or it would count as down in the next pinch.
  canvas.addEventListener('lostpointercapture', (e) => {
    liftTouch(e.pointerId);
    if (finger && finger.id === e.pointerId) finger = null;
  });
  // The browser's own menu never shows over the map, nor over the ring a right click opened on it: the right
  // button is the ring's. Everywhere else (the HUD, the windows, the chat) it is the browser's.
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  $('action-ring').addEventListener('contextmenu', (e) => e.preventDefault());
}

/** Point of the map, in pixels, that lies under a point of the screen. */
function toMap(clientX, clientY) {
  const box = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  return {
    x: camera.x + ((clientX - box.left) * dpr) / zoom,
    y: camera.y + ((clientY - box.top) * dpr) / zoom,
  };
}

/** Called every frame: while the finger stays down, leads the character towards it. */
function followFinger(now) {
  if (!finger || finger.held) return;
  if (!finger.guiding) {
    const far = Math.hypot(finger.x - finger.x0, finger.y - finger.y0) > HOLD_SLOP_MAP_PX;
    // Kept still on a being or a floor item: a hold, which opens its action ring when it is long enough.
    if (!far && finger.thing) {
      if (now - finger.t0 < HOLD_ON_MAP_MS) return;
      // Refused (a death, a dialog, its being gone): the finger is a plain one again, which guides or taps.
      if (holdOn(finger.thing, { x: finger.x0, y: finger.y0 })) { finger.held = true; return; }
      finger.thing = null;
    }
    if (!far && now - finger.t0 < HOLD_MS) return;
    // While the combat items show, a finger on the ground guides nobody: lifted, it closes them (onTap).
    if (combatItems.open) return;
    finger.guiding = true;
  }
  if (now < finger.next) return;
  finger.next = now + HOLD_STEP_MS;
  const point = toMap(finger.x, finger.y);
  const tile = `${Math.floor(point.x / TILE)},${Math.floor(point.y / TILE)}`;
  // Since the camera follows the character, a still finger keeps pointing at new tiles: only then is a path
  // requested.
  if (tile === finger.last) return;
  finger.last = tile;
  world.goTo(Math.floor(point.x / TILE), Math.floor(point.y / TILE));
}

/**
 * What lies under a point of the screen: {being}, {floorItem: id} or null. A being wins over a floor item; among
 * beings, the one whose centre is closest. minimum: the least side, in map pixels, that a being or a floor item
 * takes (a finger needs more than the drawing); self: whether the local player counts.
 */
function thingAt(clientX, clientY, minimum, self = false) {
  const { x, y } = toMap(clientX, clientY);
  let chosen = null;
  let distance = Infinity;
  const under = (being, least) => {
    const c = being.sprite ? being.boundsInto({}) : { x: -16, y: -32, width: 32, height: 32 };
    const width = Math.max(c.width, least), height = Math.max(c.height, least);
    const cx = being.px + c.x + c.width / 2, cy = being.py + c.y + c.height / 2;
    return Math.abs(x - cx) <= width / 2 && Math.abs(y - cy) <= height / 2 ? Math.hypot(x - cx, y - cy) : null;
  };
  for (const being of world.beings.values()) {
    if (being === world.localPlayer || being.dead) continue;
    const d = under(being, minimum);
    if (d !== null && d < distance) { chosen = being; distance = d; }
  }
  if (chosen) return { being: chosen };
  for (const [id, item] of world.floorItems) {
    const cx = item.x * TILE + TILE / 2, cy = item.y * TILE + TILE / 2;
    if (Math.abs(x - cx) <= Math.max(TILE, minimum) / 2 && Math.abs(y - cy) <= Math.max(TILE, minimum) / 2) {
      return { floorItem: id };
    }
  }
  // The local player last, and only on its own tile and the one above (its body, whatever empty room its sprite's
  // frames have around it): anyone else under the finger wins, and a tap on the next tile walks there.
  const me = world.localPlayer;
  if (self && !me.dead && Math.abs(x - me.px) <= TILE / 2 && y <= me.py && y >= me.py - 2 * TILE) return { being: me };
  return null;
}

/**
 * A tap on the map. A finger (or a pen): the tap action of what it lands on (pickByTouch), a first tap on another
 * player makes it the target and a second opens its action ring; elsewhere, a walk there. While a ring shows, a tap
 * anywhere on the map only closes it (a tap on its target right after it opened, the other half of a double tap,
 * leaves it). A mouse acts at once, as the Mana client's click (another player clicked becomes the target).
 */
function onTap(clientX, clientY, pointerType = 'touch') {
  // A tap on the map while the combat items show only closes them, as a tap outside a ring does.
  if (combatItems.open) { closeCombatItems(); return; }
  if (ringShown()) {
    const thing = world ? thingAt(clientX, clientY, (MIN_TOUCH_SIZE * (window.devicePixelRatio || 1)) / zoom, true) : null;
    if (!(performance.now() - actionRing.openedAt < RING_DEAF_MS && thing && sameTarget(targetOfThing(thing), actionRing.target))) {
      closeRing();
    }
    return;
  }
  if (world && deadRefusal()) return;
  if (!world || !world.canAct()) return;
  // A finger's tap on the map while an item or monster card shows only closes it, as a tap outside a ring does.
  if (pointerType !== 'mouse' && closeLinkCard()) return;
  if (pointerType !== 'mouse') { pickByTouch(clientX, clientY); return; }
  const dpr = window.devicePixelRatio || 1;
  const minimum = (MIN_TOUCH_SIZE * dpr) / zoom;  // minimum side of anything tappable, in map pixels
  const thing = thingAt(clientX, clientY, minimum);
  // A click on something does its tap action, as the Mana client's click: a monster is attacked, an NPC talked to,
  // a floor item picked up. Another player becomes the target, and nothing opens (its right click has its ring).
  // Otherwise, the local player included, walk there.
  if (thing) {
    touchMe = false;
    const target = targetOfThing(thing);
    if (target.kind === 'player') pickTouchTarget(target);
    else tapAction(target, { x: clientX, y: clientY });
    return;
  }
  touchMe = false;
  const { x, y } = toMap(clientX, clientY);
  const destination = world.goTo(Math.floor(x / TILE), Math.floor(y / TILE));
  if (destination) walkMarker = { x: destination.x, y: destination.y, age: 0 };
}

// --- action ring and thumb button ------------------------------------------------------------------------
// On a touch screen a tap does the tap action of what it lands on; a hold on a being or a floor item, or a second
// tap on another player, opens its action ring: the ring buttons of what can be done with it (hud-actions.js
// chooses them), around it or, as the action fan, beside the thumb button (the setting actionPlacement). The thumb button, in a bottom corner, does the most likely thing.
// Nothing lies under the finger that opened a ring: its target stays clear in the middle, so the other half of a
// double tap presses nothing, and the ring takes taps from its first frame.

const RING_DEAF_MS = 400;        // a tap on the target this soon after its ring opened leaves the ring alone
const RING_MARGIN = 4;           // CSS px a ring keeps from the screen's edges
const RING_GAP = 4;              // CSS px between two ring buttons
const RING_KEEP_SLACK = 8;       // CSS px a ring slid already may come nearer its target than its reach, and stay slid
const RING_FARTHER_STEP = 8;     // CSS px a ring in a corner goes out at each try
const RING_FARTHER_MOST = 160;   // and at most
const FAN_RADII = [104, 184, 264, 344, 424, 504];   // the arcs the action fan fills, from the thumb button's middle out
const FAN_FROM = 33;             // degrees above the horizontal the action fan starts, clear of the bottom row
const THUMB_EVERY_MS = 250;      // how often the thumb button looks again at what it would do
const FACE_SIZE = 32;            // map pixels of the local player's drawing the face shows, square
const FACE_HAT_ROWS = 10;        // map pixels the face moves up at most to show a hat, giving up the shoulders
const FACE_TOP_ROOM = 2;         // map pixels left over the highest pixel the face shows, where it shows it

let touchItem = null;            // the floor item that is the target (its id), or null: the server knows nothing of it
let touchItemEntry = null;       // that floor item as it was picked: a block id told again later is another item
let touchMe = false;             // the local player was tapped once: a second tap opens the me ring
let hudIcons = {};               // the game's HUD icons: {name: address}
let hudPictures = {};            // the game's HUD icons read ahead and decoded: {name: img}, so a ring shows them drawn
let hudDefaults = {};            // what the game file said of the HUD's settings (and took)
const actionRing = { open: false, target: null, mode: 'ring', openedAt: 0, centre: null, buttons: [], anchor: null, tapPoint: null };
let thumbNextTime = 0;
let thumbShown = '';             // what the thumb button shows: does, and the icon's name
let thumbChoiceNow = { does: 'me', target: { kind: 'me' } };

/** The game file's "hud": the defaults of the HUD's settings and the game's HUD icons, inside its folder. */
function readHud(hud) {
  hudIcons = {};
  hudDefaults = settings.setGameDefaults(hud && typeof hud === 'object' ? hud : {});
  document.body.dataset.keyBadges = settings.get('keyBadges');
  const icons = hud && typeof hud.icons === 'object' && hud.icons ? hud.icons : {};
  for (const [name, path] of Object.entries(icons)) {
    if (!HUD_ICON_NAMES.includes(name) && name !== 'unignore') {
      console.warn(`game.json: hud.icons names ${name}, which is no HUD icon of the client`);
    } else if (typeof path !== 'string' || !/^[\w./-]+\.(png|webp|gif|svg)$/i.test(path) || path.includes('..') || path.startsWith('/')) {
      console.warn(`game.json: hud.icons.${name} must be a picture inside the game's folder`);
    } else hudIcons[name] = new URL(`game/${path}`, document.baseURI).href;
  }
  // Read and decoded now, not when a ring opens: its buttons show their pictures from their first frame.
  hudPictures = {};
  for (const [name, address] of Object.entries(hudIcons)) {
    const img = new Image();
    img.className = 'hud-icon';
    img.alt = '';
    img.src = address;
    img.decode().catch(() => {});
    hudPictures[name] = img;
  }
  drawSendButton();
}

/** The send button's paper plane: the game's picture, else the client's. Its word is its label and title only. */
function drawSendButton() {
  $('chat-send').replaceChildren(hudIcon('send'));
  setKeyBadge($('chat-send'), 'keys.enter');   // its key badge, which the picture's change took away
}

/** The picture of a HUD icon: the game's, else the client's. */
function hudIcon(name) {
  const address = hudIcons[name] || (name === 'unignore' ? hudIcons.ignore : null);
  if (!address) return plainIcon(name === 'unignore' ? 'ignore' : name);
  const ready = hudPictures[name] || (name === 'unignore' ? hudPictures.ignore : null);
  if (ready && ready.complete && ready.naturalWidth) return ready.cloneNode();
  const img = document.createElement('img');
  img.className = 'hud-icon';
  img.alt = '';
  img.src = address;
  return img;
}

/** The target as the touch screen sees it: {kind, id, being}, or null. */
function touchTarget() {
  if (!world) return null;
  if (touchMe) return { kind: 'me' };
  if (touchItem !== null) {
    if (world.floorItems.get(touchItem) === touchItemEntry) return { kind: 'floorItem', id: touchItem };
    touchItem = null;
  }
  const being = world.beings.get(world.target);
  if (!being || being.dead || being === world.localPlayer) return null;
  return { kind: being.type, id: being.id, being };
}

function sameTarget(a, b) {
  return !!a && !!b && a.kind === b.kind && (a.kind === 'me' || a.id === b.id);
}

/** What thingAt found, as a touch target. */
function targetOfThing(thing) {
  if (thing.floorItem !== undefined) return { kind: 'floorItem', id: thing.floorItem };
  if (thing.being === world.localPlayer) return { kind: 'me' };
  return { kind: thing.being.type, id: thing.being.id, being: thing.being };
}

/** What the target marker is drawn under: a being, the local player picked once, or a floor item's tile. */
function markedTarget() {
  const target = touchTarget();
  if (!target) return null;
  if (target.kind === 'me') return world.localPlayer;
  if (target.kind === 'floorItem') {
    const item = world.floorItems.get(target.id);
    return { px: item.x * TILE + TILE / 2, py: (item.y + 1) * TILE };
  }
  return target.being;
}

/** A finger's tap on the map, with no ring showing: the tap action of what it landed on (another player: a first
 *  tap makes it the target, a second opens its ring), or a walk there. */
function pickByTouch(clientX, clientY) {
  const dpr = window.devicePixelRatio || 1;
  const thing = thingAt(clientX, clientY, (MIN_TOUCH_SIZE * dpr) / zoom, true);
  if (!thing) {
    touchMe = false;
    const { x, y } = toMap(clientX, clientY);
    const destination = world.goTo(Math.floor(x / TILE), Math.floor(y / TILE));
    if (destination) walkMarker = { x: destination.x, y: destination.y, age: 0 };
    return;
  }
  const target = targetOfThing(thing);
  const at = { x: clientX, y: clientY };
  // A tap on the target (a player tapped before, a monster attacked, a floor item asked for) opens its ring: what a
  // hold opens, without its wait.
  if (target.kind !== 'me' && target.kind !== 'npc' && sameTarget(target, touchTarget())) { openRing(target, null, at); return; }
  if (target.kind === 'player') { pickTouchTarget(target); return; }
  tapAction(target, at);
}

/** What one tap does to something of the map, as the Mana client's click: a monster is attacked, an NPC talked to,
 *  a floor item picked up (the monster and the floor item become the target); the local player opens the me ring. */
function tapAction(target, at) {
  touchMe = false;
  if (target.kind === 'me') { openRing(target, null, at); return; }
  if (target.kind === 'floorItem') { world.tapFloorItem(target.id); pickTouchTarget(target); return; }
  if (target.kind === 'monster') world.attackBeing(target.being);
  else world.tapBeing(target.being);
}

/** A right click on the map: the action ring of what lies under the pointer, around the point clicked and kept inside
 *  the screen, as the Mana client's menu of a being (an NPC's too, with its one button: a right click never acts by
 *  itself; the local player's me ring, also while dead). Elsewhere it only closes a ring that shows. Nothing is
 *  sent, and the target stays as it was. */
function ringByMouse(clientX, clientY) {
  closeRing();
  if (!world) return;
  const thing = thingAt(clientX, clientY, (MIN_TOUCH_SIZE * (window.devicePixelRatio || 1)) / zoom, true);
  if (!thing) return;
  const target = targetOfThing(thing);
  if (target.kind === 'me') {
    if (!world.canAct() && !(world.localPlayer.dead && !world.offline && !world.viewing)) return;
  } else if (deadRefusal() || !world.canAct()) return;
  const at = { x: clientX, y: clientY };
  openRing(target, at, at, false, true);
}

/** A hold on a being or a floor item: its action ring, the target and whatever is under way left as they are (a
 *  ring button acting on it changes them); what has a single thing to do (an NPC) does it, as a tap would. Whether
 *  it opened the ring or acted. */
function holdOn(target, at) {
  if (!world || ringShown()) return false;
  if (deadRefusal() || !world.canAct()) return false;
  if (target.kind === 'floorItem' ? !world.floorItems.has(target.id)
    : target.kind !== 'me' && (world.beings.get(target.id) !== target.being || target.being.dead)) return false;
  if (target.kind === 'npc') { tapAction(target, at); return true; }
  openRing(target, null, at);
  return ringShown();
}

/** Makes something the target, as a first tap does. */
function pickTouchTarget(target) {
  touchMe = target.kind === 'me';
  if (target.kind === 'me') return;
  if (target.kind === 'floorItem') {
    world.dropTarget();
    touchItem = target.id;
    touchItemEntry = world.floorItems.get(target.id) || null;
    return;
  }
  touchItem = null;
  world.selectTarget(target.being);
}

function ringShown() { return actionRing.open; }

/** Which windows show, as one word: a ring closes when another window comes. */
function shownWindows() { return WINDOWS.filter((id) => !$(id).hidden).join(' '); }

/** The screen point a target's ring goes around: halfway up its being's drawing, from its feet to its drawing top
 *  (the same in every frame, walking or standing: the box of a frame changes with the frame), or its floor item's
 *  tile. */
function ringCentre(target) {
  if (target.kind === 'floorItem') {
    const item = world.floorItems.get(target.id);
    return item ? testScreenPoint(item.x * TILE + TILE / 2, item.y * TILE + TILE / 2) : null;
  }
  const being = target.kind === 'me' ? world.localPlayer : world.beings.get(target.id);
  if (!being) return null;
  if (!being.sprite) return testScreenPoint(being.px, being.py - 14);
  return testScreenPoint(being.px, being.py + being.drawingTop() / 2);
}

/** How far from its middle a target is drawn on screen at the zoom shown (CSS px), and a gap: the ring goes around
 *  it, not over it, as near as that. Half of its drawing's height, the same in every frame (half a tile for a floor
 *  item), in even pixels, so that a zoom gliding lays the ring out anew a few times only. */
function targetReach(target) {
  const scale = zoom / (window.devicePixelRatio || 1);
  let half = TILE / 2;
  if (target.kind !== 'floorItem') {
    const being = target.kind === 'me' ? world.localPlayer : world.beings.get(target.id);
    if (being && being.sprite) half = -being.drawingTop() / 2;
  }
  return Math.ceil((half * scale + RING_GAP) / 2) * 2;
}

// A phone held upright, where ring buttons are at most 72 px wide: the same as style.css's rule.
const NARROW_RING = matchMedia('(max-width: 480px)');

/** The ring buttons' size, from the style sheet's layout variables (narrower on a phone held upright). */
function ringButtonSize() {
  const style = getComputedStyle(document.documentElement);
  const width = parseFloat(style.getPropertyValue('--ring-button-width')) || 64;
  return { width: NARROW_RING.matches ? Math.min(width, 72) : width,
    height: parseFloat(style.getPropertyValue('--ring-button-height')) || 84 };
}

function boxesMeet(a, b) {
  return a.x < b.x + b.width + RING_GAP && b.x < a.x + a.width + RING_GAP && a.y < b.y + b.height + RING_GAP && b.y < a.y + a.height + RING_GAP;
}

/** Where the ring buttons go around a point, the first at the top, going clockwise; none meets another nor covers
 *  the point, and each keeps the target's reach (least) from it. A whole ring (no angles given) of three buttons or
 *  more is the tightest ellipse that holds them, spaced evenly along it; given angles (an arc), a circle wide enough
 *  that grows into an ellipse where the screen is too narrow or too low. Boxes relative to the point. */
function ringLayout(n, size, angles = null, least = 0) {
  // The nearest the buttons' middles can be: half a button past the target's reach.
  const nearest = least + Math.min(size.width, size.height) / 2;
  // As wide and as tall as the screen allows.
  const widest = Math.max(nearest, (innerWidth - 2 * RING_MARGIN - size.width) / 2);
  const tallest = Math.max(nearest, (innerHeight - 2 * RING_MARGIN - size.height) / 2);
  if (!angles && n >= 3) {
    const tight = tightRing(n, size, least, nearest, widest, tallest);
    if (tight) return tight;
  }
  angles = angles || (n === 1 ? [-90] : n === 2 ? [-150, -30] : Array.from({ length: n }, (_, i) => -90 + (360 * i) / n));
  for (let radius = nearest; ; radius += 4) {
    const rx = Math.min(radius, widest), ry = Math.min(radius, tallest);
    const boxes = angles.map((a) => {
      const r = (a * Math.PI) / 180;
      return { x: Math.cos(r) * rx - size.width / 2, y: Math.sin(r) * ry - size.height / 2, width: size.width, height: size.height };
    });
    if (ringClear(boxes, least) || radius > 400) return boxes;
  }
}

/** How far a box lies from a point (0 when it covers it). */
function boxDistance(b, x, y) {
  return Math.hypot(Math.max(b.x - x, 0, x - b.x - b.width), Math.max(b.y - y, 0, y - b.y - b.height));
}

/** Whether no box covers the ring's middle nor comes nearer it than least, and none meets another. */
function ringClear(boxes, least = 0) {
  return boxes.every((b, i) => !(b.x < 0 && b.x + b.width > 0 && b.y < 0 && b.y + b.height > 0)
    && boxDistance(b, 0, 0) >= least
    && boxes.every((other, j) => j <= i || !boxesMeet(b, other)));
}

const tightRings = new Map();    // the tightest ellipses worked out, by what they were worked out for
const TIGHT_RING_TRIES = 600;    // the most ellipses tried for one layout: past that, the plain ring
let tightRingsWorked = 0;        // how many layouts were worked out (the test API's)

/** The tightest ellipse that holds n buttons spaced evenly along it, inside widest x tallest, each the target's reach
 *  (least) from its middle: the one whose farthest button is nearest its middle, and of those the smallest. Its
 *  radii start at nearest. Boxes relative to its middle, or null where none is found within TIGHT_RING_TRIES. Worked
 *  out once for each count, size, reach and screen, in whole pixels (a ring that follows a walking target asks
 *  every frame). */
function tightRing(n, size, least, nearest, widest, tallest) {
  nearest = Math.ceil(nearest);
  widest = Math.floor(widest);
  tallest = Math.floor(tallest);
  const key = [n, size.width, size.height, least, nearest, widest, tallest].join('|');
  if (tightRings.has(key)) return tightRings.get(key);
  tightRingsWorked++;
  let found = null;
  let tries = 0;
  const most = Math.min(400, Math.max(widest, tallest));
  for (let r = nearest; r <= most && !found && tries < TIGHT_RING_TRIES; r += 4) {
    // Ellipses whose larger radius is r, in at most eight steps of the other, the rounder ones last.
    const pairs = [];
    const step = Math.max(4, Math.ceil((r - nearest) / 8));
    for (let other = nearest; other <= r; other += step) pairs.push([r, other], [other, r]);
    for (const [rx, ry] of pairs) {
      if (rx > widest || ry > tallest) continue;
      for (const shift of [0, 0.5]) {
        tries++;
        const boxes = alongEllipse(n, rx, ry, shift).map(([x, y]) => ({ x: x - size.width / 2, y: y - size.height / 2,
          width: size.width, height: size.height }));
        if (ringClear(boxes, least)) { found = boxes; break; }
      }
      if (found) break;
    }
  }
  if (tightRings.size > 40) tightRings.clear();
  tightRings.set(key, found);
  return found;
}

/** n points spaced evenly along an ellipse, from its top (or half a space past it: shift), clockwise. */
function alongEllipse(n, rx, ry, shift = 0) {
  const STEPS = 360;
  const points = [], lengths = [0];
  for (let i = 0; i <= STEPS; i++) {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / STEPS;
    points.push([Math.cos(a) * rx, Math.sin(a) * ry]);
    if (i) lengths.push(lengths[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  }
  const total = lengths[STEPS];
  const out = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const want = (total * (k + shift)) / n;
    while (j < STEPS - 1 && lengths[j + 1] < want) j++;
    out.push(points[j]);
  }
  return out;
}

/** Whether boxes around a point lie inside the screen. */
function insideScreen(boxes, at) {
  return boxes.every((b) => b.x + at.x >= RING_MARGIN && b.y + at.y >= RING_MARGIN
    && b.x + at.x + b.width <= innerWidth - RING_MARGIN && b.y + at.y + b.height <= innerHeight - RING_MARGIN);
}

/** The ring buttons around a screen point, inside the screen, none over the point: the whole ring where it fits;
 *  where it does not, the whole ring slid inside the screen when it still keeps the target's reach (least) from the
 *  point (one slid already: all but RING_KEEP_SLACK of it), the same shape a little off it (a target off the middle of the screen, a camera that lags behind a walk);
 *  near an edge, an arc on the side away from it (half a turn, then two thirds, then most of one); in a corner, a
 *  quarter or half a turn towards the middle of the screen, farther out (an arc taken stays while it fits); where
 *  none fits, the whole ring slid
 *  inside the screen as little as it must (a button may then lie over the point). Boxes in
 *  screen px, and the middle they go around. */
function ringAround(at, n, size, least = 0, kept = null, wasSlid = false) {
  // The arc a ring of a walking target took, while it still fits: neither worked out anew at every frame nor swapped
  // for another as the target moves a little, nor for the whole ring as it walks back (never back and forth).
  if (kept && insideScreen(kept, at)) return { boxes: kept.map((b) => ({ ...b, x: b.x + at.x, y: b.y + at.y })), centre: at, layout: kept, placement: 'arc' };
  const whole = ringLayout(n, size, undefined, least);
  if (insideScreen(whole, at)) return { boxes: whole.map((b) => ({ ...b, x: b.x + at.x, y: b.y + at.y })), centre: at, layout: null, placement: 'whole' };
  // Slid, it keeps the target's reach from the point; a ring slid already stays so while it keeps all but
  // RING_KEEP_SLACK of it, so it does not go back and forth with an arc as its target walks along where they meet.
  const slid = slideInside(whole, at);
  if (ringClear(whole.map((b) => ({ ...b, x: b.x + slid.x - at.x, y: b.y + slid.y - at.y })),
    wasSlid ? Math.max(1, least - RING_KEEP_SLACK) : least)) {
    return { boxes: whole.map((b) => ({ ...b, x: b.x + slid.x, y: b.y + slid.y })), centre: slid, layout: null, placement: 'slid' };
  }
  const found = (arc) => ({ boxes: arc.map((b) => ({ ...b, x: b.x + at.x, y: b.y + at.y })), centre: at, layout: arc, searched: true, placement: 'arc' });
  const away = (Math.atan2(innerHeight / 2 - at.y, innerWidth / 2 - at.x) * 180) / Math.PI;
  const arcOf = (span, towards = away) => (n === 1 ? [towards]
    : Array.from({ length: n }, (_, i) => towards - span / 2 + (span * i) / (n - 1)));
  if (n > 1) {
    for (const span of [180, 240, 300]) {
      const arc = ringLayout(n, size, arcOf(span), least);
      if (insideScreen(arc, at)) return found(arc);
    }
  }
  // Nearer a corner than those arcs allow (a right click there): a quarter turn or half of one towards the middle of
  // the screen, or turned a little from it, a little farther out at each try, before anything slides over the point.
  for (let farther = RING_FARTHER_STEP; farther <= RING_FARTHER_MOST; farther += RING_FARTHER_STEP) {
    for (const span of [90, 180]) {
      for (const turn of [0, -15, 15, -30, 30, -45, 45]) {
        const arc = ringLayout(n, size, arcOf(span, away + turn), least + farther);
        if (ringClear(arc) && insideScreen(arc, at)) return found(arc);
      }
    }
  }
  const { x, y } = slid;
  return { boxes: whole.map((b) => ({ ...b, x: b.x + x, y: b.y + y })), centre: { x, y }, layout: null, searched: true, placement: 'pushed' };
}

/** Where a ring laid out around a point goes when slid inside the screen as little as it must: its new middle. */
function slideInside(boxes, at) {
  const left = Math.min(...boxes.map((b) => b.x)), right = Math.max(...boxes.map((b) => b.x + b.width));
  const top = Math.min(...boxes.map((b) => b.y)), bottom = Math.max(...boxes.map((b) => b.y + b.height));
  return { x: Math.min(Math.max(at.x, RING_MARGIN - left), innerWidth - RING_MARGIN - right),
    y: Math.min(Math.max(at.y, RING_MARGIN - top), innerHeight - RING_MARGIN - bottom) };
}

/** Where the action fan's buttons go: along arcs around the thumb button's middle, from the side away from the
 *  screen's edge up, each clear of the others, of the thumb button, of the combat items button's place and of the
 *  screen's edges. Boxes in screen px. */
function fanLayout(n, size, thumb, left) {
  const middle = { x: thumb.left + thumb.width / 2, y: thumb.top + thumb.height / 2 };
  const thumbBox = { x: thumb.left, y: thumb.top, width: thumb.width, height: thumb.height };
  // The combat items button's place beside the thumb button stays clear, whether that button shows or not: combat
  // may start while the fan is open.
  const beside = combatItemsButtonPlace(thumb, left);
  const placed = [];
  for (const radius of FAN_RADII) {
    // From above the bottom row of buttons (the thumb button's own row is the HUD's) up to straight above it.
    for (let step = FAN_FROM; step <= 90 && placed.length < n; step += 3) {
      const angle = ((left ? 360 - step : 180 + step) * Math.PI) / 180;
      const box = { x: middle.x + Math.cos(angle) * radius - size.width / 2, y: middle.y + Math.sin(angle) * radius - size.height / 2,
        width: size.width, height: size.height };
      if (box.x < RING_MARGIN || box.y < RING_MARGIN || box.x + box.width > innerWidth - RING_MARGIN
        || box.y + box.height > innerHeight - RING_MARGIN) continue;
      if (boxesMeet(box, thumbBox) || boxesMeet(box, beside) || placed.some((other) => boxesMeet(box, other))) continue;
      placed.push(box);
    }
  }
  return placed;
}

/** Opens a target's action ring (or fan). centreAt: a screen point to open it at instead of its target's;
 *  tapPoint: where the finger that opened it is; byMouse: a right click opened it, at centreAt, the pointer: a
 *  ring (never the fan, which goes by the thumb button), with only the pointer clear in its middle. */
function openRing(target, centreAt = null, tapPoint = null, byKeyboard = false, byMouse = false) {
  if (!world) return;
  const does = ringButtons(target, world, { skills: skillsDescribed(), keys: keyboardFirst() || pointerMode === 'mouse',
    ignored: target.kind === 'player' && !!ignored && ignored.has(target.being.name) });
  if (!does.length) return;
  closeLinkCard();
  closeCombatItems();
  const mode = byMouse ? 'ring' : settings.get('actionPlacement');
  const ring = $('action-ring');
  const name = target.kind === 'me' ? '' : target.kind === 'floorItem'
    ? data.item(world.floorItems.get(target.id).item).name : target.being.name || '';
  ring.setAttribute('aria-label', target.kind === 'me' ? t('ring.titleMe') : t('ring.title', { name }));
  const buttons = does.map((what) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ring-button';
    button.dataset.does = what;
    button.setAttribute('role', 'menuitem');
    const disc = document.createElement('span');
    disc.className = 'ring-disc';
    disc.append(hudIcon(what));
    const label = document.createElement('span');
    label.className = 'ring-label';
    label.textContent = t(`ring.${what}`);
    button.append(disc, label);
    if (target.kind === 'me') setKeyBadge(disc, ME_RING_KEYS[what] || null);
    // A click counts only after a press on this button, or from the keyboard (detail 0): the click a browser makes
    // of the tap that opened the ring, wherever it lands, presses nothing.
    button.addEventListener('pointerdown', (e) => { if (e.button === 0) button.dataset.pressed = '1'; });
    button.addEventListener('click', (e) => {
      if (e.detail > 0 && button.dataset.pressed !== '1') return;
      // A ring slid inside the screen may have put a button under the finger that opened it: right after, the
      // other half of a double tap there presses nothing.
      if (e.detail > 0 && deafRingButton(button)) return;
      pressRing(what);
    });
    return button;
  });
  ring.replaceChildren(...buttons);
  Object.assign(actionRing, { open: true, target, mode, openedAt: performance.now(), centre: null, buttons, anchor: centreAt,
    tapPoint, windows: shownWindows(), placedAt: null, kept: null, searches: 0, byMouse, placement: null,
    // How far the target is drawn around its middle at the zoom shown (placeRing): none around a point clicked.
    least: null,
    readyAtOpen: buttons.every((b) => [...b.querySelectorAll('img')].every((img) => img.complete && img.naturalWidth > 0)) });
  ring.hidden = false;
  placeRing(true);
  touchMe = false;
  // Opened from the keyboard (a focused control pressed with Enter or Space): the focus goes to its first button,
  // and back where it was when the ring closes.
  actionRing.focusBack = null;
  if (byKeyboard) {
    actionRing.focusBack = document.activeElement;
    buttons[0].focus();
  }
}

/** Puts the ring's buttons where they go now: around its target, which may walk (or around its fixed point), kept
 *  inside the screen; the fan beside the thumb button. Every frame; it moves only what changed. */
function placeRing(fresh = false) {
  if (!actionRing.open) return;
  const target = actionRing.target;
  // What it was about went away, or acting is not possible now (a dialog, a death): the ring closes.
  // The me ring stays for a dead player (its windows are within reach); every other ring needs a player who can act.
  const meWhileDead = target.kind === 'me' && world && world.localPlayer.dead && !world.offline && !world.viewing;
  if (!world || (!world.canAct() && !meWhileDead) || shownWindows() !== actionRing.windows || (target.kind === 'floorItem' && !world.floorItems.has(target.id))
    || ((target.kind === 'monster' || target.kind === 'npc' || target.kind === 'player')
      && (world.beings.get(target.id) !== target.being || target.being.dead))) {
    closeRing();
    return;
  }
  const size = ringButtonSize();
  let boxes, centre;
  if (actionRing.mode === 'fan') {
    if (!fresh) return;
    const thumb = $('thumb-button').getBoundingClientRect();
    boxes = fanLayout(actionRing.buttons.length, size, thumb, settings.get('thumbSide') === 'left');
    centre = { x: thumb.left + thumb.width / 2, y: thumb.top + thumb.height / 2 };
  } else {
    const at = actionRing.anchor || ringCentre(target);
    if (!at) return;
    const least = actionRing.byMouse ? 0 : targetReach(target);
    if (!fresh && actionRing.centre && Math.abs(at.x - actionRing.centre.x) < 0.5 && Math.abs(at.y - actionRing.centre.y) < 0.5
      && least === actionRing.least) return;
    actionRing.centre = { x: at.x, y: at.y };
    actionRing.laidAround = { x: at.x, y: at.y };      // the test API's: what the buttons keep their reach from
    // A zoom that changes its reach lays it out anew, and so does the arc it kept.
    if (least !== actionRing.least && actionRing.least !== null) actionRing.kept = null;
    actionRing.least = least;
    const placed = ringAround(at, actionRing.buttons.length, size, actionRing.least, actionRing.kept,
      actionRing.placement === 'slid');
    ({ boxes, centre } = placed);
    actionRing.kept = placed.layout;
    if (placed.searched) actionRing.searches++;
    actionRing.placementKept = actionRing.placement === placed.placement;   // the test API's: kept, not entered
    actionRing.placement = placed.placement;
  }
  actionRing.placedAt = centre;
  actionRing.buttons.forEach((button, i) => {
    const box = boxes[i];
    button.hidden = !box;
    if (!box) return;
    button.style.left = `${box.x}px`;
    button.style.top = `${box.y}px`;
  });
}

function closeRing() {
  if (!actionRing.open) return;
  const back = actionRing.focusBack;
  const focusInside = $('action-ring').contains(document.activeElement);
  actionRing.open = false;
  actionRing.buttons = [];
  actionRing.focusBack = null;
  $('action-ring').hidden = true;
  $('action-ring').replaceChildren();
  if (back && focusInside && document.contains(back)) back.focus();
}

/** A ring button pressed: does what it says to the ring's target, then the ring closes. */
function pressRing(what) {
  const target = actionRing.target;
  closeRing();
  if (!world || !target) return;
  if (target.kind === 'me') { doForMe(what); return; }
  if (target.kind === 'floorItem') {
    const item = world.floorItems.get(target.id);
    if (!item) return;
    if (what === 'pickUp') { world.tapFloorItem(target.id); pickTouchTarget(target); }
    else if (what === 'look') openLinkCard(String(item.item));
    return;
  }
  const being = world.beings.get(target.id);
  // The id must still be the being the ring was about (an id is reused once its being leaves the sight).
  if (!being || being.dead || being !== target.being) { showNotice(t('trade.notNear', { name: target.being.name || '' })); return; }
  if (what === 'attack') {
    if (being.type === 'player') { if (!world.attackPlayer(being)) showNotice(t('playerMenu.cannotAttack', { name: being.name })); }
    else world.attackBeing(being);
  } else if (what === 'talk') world.tapBeing(being);
  else if (what === 'look') {
    if (being.type === 'player') openPlayerMenu(being);
    else openLinkCard(`m${being.species}`);
  } else if (what === 'whisper') openWhisperTab(being.name);
  else if (what === 'trade') world.trade.request(being);
  else if (what === 'partyInvite') world.party.invite(being);
  else if (what === 'ignore' || what === 'unignore') { if (ignored) setIgnored(being.name, what === 'ignore'); }
}

/** Whether a ring button lies under the point that opened its ring, soon enough after to press nothing yet. */
function deafRingButton(button) {
  const at = actionRing.tapPoint;
  if (!at || performance.now() - actionRing.openedAt >= RING_DEAF_MS) return false;
  const box = button.getBoundingClientRect();
  return at.x >= box.left && at.x <= box.right && at.y >= box.top && at.y <= box.bottom;
}

/** How a ring button opens, from the style sheet: {duration (ms), from: {opacity, transform}} of its animation, or
 *  null without one. */
function testOpening(button) {
  const style = getComputedStyle(button);
  if (style.animationName === 'none') return null;
  for (const sheet of document.styleSheets) {
    let rules;
    try { rules = sheet.cssRules; } catch { continue; }
    for (const rule of rules) {
      if (rule.type !== CSSRule.KEYFRAMES_RULE || rule.name !== style.animationName) continue;
      const from = [...rule.cssRules].find((frame) => frame.keyText === '0%' || frame.keyText === 'from');
      return { duration: parseFloat(style.animationDuration) * (style.animationDuration.endsWith('ms') ? 1 : 1000),
        from: from ? { opacity: from.style.opacity, transform: from.style.transform } : null };
    }
  }
  return null;
}

/** What a button of the me ring does: the local player's own things. */
function doForMe(what) {
  if (what === 'sit' || what === 'stand') { if (!deadRefusal()) world.toggleSit(); return; }
  if (what === 'emotes') { hideWindows(); openChat(false); showEmotes(true); return; }
  if (panelInTheWay()) return;
  const windows = { bag: ['bag', drawBag], equipment: ['equipment', openedEquipment], skills: ['skills', openedSkills],
    status: ['status', drawStatus], quests: ['quests', drawQuests], settings: ['settings', drawSettings] };
  if (what === 'party') { $('open-party').click(); return; }
  if (what === 'keys') { toggleWindow('keys', drawKeys); return; }
  if (windows[what]) {
    if (!$('chat').hidden) closeChat();
    openWindow(...windows[what]);
  }
}

/** The local player's look standing and facing the camera, for its face: dressed again whenever the local
 *  player's look changes (gender, hair, what it wears), whichever way the local player itself faces. */
let faceBeing = null;
let faceLook = '';
let faceShown = null;            // the rows the face last drawn shows and the hat it was dressed with, for the test API

function faceOfLocalPlayer() {
  const me = world && world.localPlayer;
  if (!me) return null;
  const look = JSON.stringify([me.gender, me.hairStyle, me.hairColor, me.look]);
  if (!faceBeing || look !== faceLook) {
    faceLook = look;
    faceBeing = new Being(0, 'player', 0, 0, 0);
    faceBeing.gender = me.gender;
    faceBeing.hairStyle = me.hairStyle;
    faceBeing.hairColor = me.hairColor;
    faceBeing.look = { ...me.look };
    const being = faceBeing;
    dressBeing(being, data, resources).then((dressed) => { if (dressed !== false) being.dressedHat = being.look.hat || 0; });
  }
  return faceBeing;
}

/** The rows of the local player the face shows, in map pixels from its feet (negative upwards): FACE_SIZE of them,
 *  framed on the head. Bare-headed, from FACE_TOP_ROOM over the highest pixel it paints standing, its hair
 *  included, down to the shoulders. Under a hat the rows move up to show it, by FACE_HAT_ROWS at most (the
 *  shoulders go); a hat taller than that is cut at its top, so the face always shows. Where the head is, is told
 *  by what stands there without the hat, whichever sprite draws it (a body with its head, a head that comes with
 *  the hair). */
function faceRows(being) {
  let bare = null, top = null;
  for (const sprite of [being.sprite, ...being.extras]) {
    const box = sprite.paintedBox(['stand']);
    if (!box) continue;
    if (top === null || box.top < top) top = box.top;
    if (sprite !== being.hatSprite && (bare === null || box.top < bare)) bare = box.top;
  }
  if (bare === null) return null;
  const from = Math.max(top, bare - FACE_HAT_ROWS) - FACE_TOP_ROOM;
  return { from, to: from + FACE_SIZE, bare, top };
}

/** Draws the local player's face into a canvas: its head as it stands facing the camera, with its hair and what it
 *  wears on it (faceRows). */
function drawFace(canvasElement) {
  const me = faceOfLocalPlayer();
  const scale = 2;
  canvasElement.width = FACE_SIZE * scale;
  canvasElement.height = FACE_SIZE * scale;
  const g = canvasElement.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.clearRect(0, 0, canvasElement.width, canvasElement.height);
  faceShown = null;
  const rows = me && me.sprite ? faceRows(me) : null;
  if (!rows) return false;
  g.setTransform(scale, 0, 0, scale, scale * (FACE_SIZE / 2 - me.px), -scale * (me.py + rows.from));
  me.draw(g);
  g.setTransform(1, 0, 0, 1, 0, 0);
  faceShown = { ...rows, hat: me.dressedHat ?? null };
  return true;
}

/** The thumb button: what it does now, its icon and its label, looked at a few times a second. */
function drawThumb(now) {
  if (now < thumbNextTime) return;
  thumbNextTime = now + THUMB_EVERY_MS;
  thumbChoiceNow = thumbChoice(world, touchTarget(), now);
  const does = thumbChoiceNow.does;
  const icon = does === 'ring' ? 'look' : does;
  const button = $('thumb-button');
  const label = t(does === 'ring' ? 'ring.look' : `ring.${does}`);
  const shown = `${does}:${icon}:${label}`;
  if (shown === thumbShown && does !== 'me') return;
  thumbShown = shown;
  button.dataset.does = does;
  button.setAttribute('aria-label', t('thumb.title', { action: label }));
  $('thumb-label').textContent = label;
  setKeyBadge(button, THUMB_KEYS[does] || null);
  let picture;
  if (does === 'me' && !hudIcons.me) {
    // The local player's own face, drawn from its sprites; the client's icon until they have loaded.
    const face = $('thumb-icon').querySelector('canvas.hud-icon') || document.createElement('canvas');
    face.className = 'hud-icon';
    picture = drawFace(face) ? face : plainIcon('me');
  } else picture = hudIcon(icon);
  if ($('thumb-icon').firstChild !== picture) $('thumb-icon').replaceChildren(picture);
}

/** The thumb button pressed: what it does now. A press from the keyboard (detail 0) hands the focus to a ring it opens. */
function pressThumb(e) {
  const byKeyboard = !!e && e.detail === 0;
  // Pressed again while the me ring it opened shows: it closes it.
  if (actionRing.open && actionRing.target.kind === 'me') { closeRing(); return; }
  if (!world) return;
  // Dead, it opens the me ring still: the bag, the settings and the rest stay within reach (its sit is refused).
  if (world.localPlayer.dead && !world.offline) { openRing({ kind: 'me' }, null, null, byKeyboard); return; }
  if (!world.canAct()) return;
  const { does, target } = thumbChoice(world, touchTarget());
  closeRing();
  if (does === 'stand') { world.toggleSit(); return; }
  if (does === 'me') { openRing({ kind: 'me' }, null, null, byKeyboard); return; }
  if (does === 'pickUp') { world.tapFloorItem(target.id); return; }
  const being = target && target.being;
  if (!being) return;
  if (does === 'ring') { openRing(target, null, null, byKeyboard); return; }
  if (does === 'talk') { world.tapBeing(being); return; }
  if (does === 'attack') {
    world.selectTarget(being);
    if (being.type === 'player') world.attackPlayer(being);
    else world.tapBeing(being);
  }
}

function setUpThumb() {
  $('thumb-button').addEventListener('click', pressThumb);
  // A touch or a click anywhere but the ring (the map closes it in onTap) puts the ring away: what was pressed then
  // does its own thing.
  window.addEventListener('pointerdown', (e) => {
    if (!actionRing.open || !(e.target instanceof Element)) return;
    if (e.target.closest('#action-ring, #thumb-button') || e.target === canvas) return;
    closeRing();
  }, { capture: true });
}

// --- combat items ----------------------------------------------------------------------------------------
// During combat (world.js, inCombat) the HUD shows the combat items button beside the thumb button, on its inner
// side and level with it; in the mouse HUD, which has no thumb button, in that bottom corner itself. It opens the
// combat items: a strip of the usable items carried (combat-items.js chooses them, their order and their places),
// each used by one press. Only while the local player carries a usable item: a button that does nothing is not
// shown. The key C opens the strip out of combat too, with its button.

const COMBAT_ITEMS_EVERY_MS = 100;    // how often the button looks again at whether combat goes on
const COMBAT_ITEMS_FADE_MS = 400;     // how long the button takes to fade away (style.css, combat-items-out)
const COMBAT_ITEMS_GAP = 8;           // CSS px between the thumb button and the combat items button (style.css)
const COMBAT_ITEM_SIZE = 48;          // CSS px of a button of the strip, a finger wide
const COMBAT_ITEM_GAP = 6;            // and between two of them
const COMBAT_ITEM_ROWS = 4;           // buttons of the strip in a column, within the thumb's reach
const COMBAT_ITEM_COLUMNS = 2;
// What the strip keeps clear of: the rest of the HUD (the shortcut bar place by place).
const COMBAT_ITEMS_CLEAR_OF = ['thumb-button', 'open-chat', 'minimap', 'player-card', 'coins', 'party-list', 'carried-count'];

const combatItems = { shown: false, leaving: false, leaveTimer: 0, open: false, openedAt: 0, usedAt: -Infinity, nextTime: 0,
  byKeyboard: false, focusBack: null, cells: [], left: 0, builds: 0 };

/** The combat items button's size, from the style sheet (--combat-items-size). */
function combatItemsButtonSize() {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--combat-items-size')) || 44;
}

/** Where the combat items button goes beside the thumb button (its box on screen): on its inner side, level with
 *  its middle. */
function combatItemsButtonPlace(thumb, left) {
  const size = combatItemsButtonSize();
  return { x: left ? thumb.right + COMBAT_ITEMS_GAP : thumb.left - COMBAT_ITEMS_GAP - size,
    y: thumb.top + thumb.height / 2 - size / 2, width: size, height: size };
}

/** The combat items button's box on screen as the page lays it out: not as it is drawn while it grows in. */
function combatItemsButtonBox() {
  const button = $('combat-items-button');
  const screen = $('game-screen').getBoundingClientRect();
  return { x: screen.left + button.offsetLeft, y: screen.top + button.offsetTop, width: button.offsetWidth, height: button.offsetHeight };
}

/** The usable items the local player carries, in the strip's order. */
function combatItemsCarried() {
  if (!world || !lastUsedItems) return [];
  return combatItemsOf(world.inventory, (slot) => !!world.itemOptions(slot).use, lastUsedItems.items);
}

/** Whether a usable item is marked while item healing lasts: one the client data says gives HP. The server tells
 *  that a healing is under way, not which item gave it. */
function givesHp(item) {
  return data.item(item).facts.some(([name, raw]) => name === 'hp' && !String(raw).startsWith('-'));
}

/** Whether an open action ring has a button over the combat items button's place: the button gives way to it. */
function ringOverCombatItemsButton() {
  if (!actionRing.open || !combatItems.shown) return false;
  const box = combatItemsButtonBox();
  return actionRing.buttons.some((button) => {
    if (button.hidden) return false;
    const b = button.getBoundingClientRect();
    return b.left < box.x + box.width && box.x < b.right && b.top < box.y + box.height && box.y < b.bottom;
  });
}

/** Shows the combat items button, or takes it away: fading, or at once (atOnce, and where the device asks for
 *  reduced motion). A screen reader is told when it shows; gone with the focus on it, the focus goes to the thumb
 *  button. */
function showCombatItemsButton(on, atOnce = false) {
  const button = $('combat-items-button');
  if (on) {
    if (combatItems.shown && !combatItems.leaving) return;
    clearTimeout(combatItems.leaveTimer);
    combatItems.leaving = false;
    button.classList.remove('leaving');
    button.hidden = false;
    combatItems.shown = true;
    drawCombatItemsButton();
    $('combat-items-said').textContent = t('combatItems.shown');
    return;
  }
  if (!combatItems.shown) return;
  const gone = () => {
    clearTimeout(combatItems.leaveTimer);
    const focused = document.activeElement === button;
    combatItems.shown = false;
    combatItems.leaving = false;
    button.classList.remove('leaving');
    button.hidden = true;
    $('combat-items-said').textContent = '';
    if (focused) {
      if (testVisible($('thumb-button'))) giveFocus($('thumb-button'));
      else button.blur();
    }
    followHudTip();
  };
  if (atOnce || reducedMotion.matches) { gone(); return; }
  if (combatItems.leaving) return;
  combatItems.leaving = true;
  button.classList.add('leaving');       // it still takes a press, and does nothing with it: none falls to the map
  combatItems.leaveTimer = setTimeout(gone, COMBAT_ITEMS_FADE_MS);
}

/** The button's picture (the game's, else the client's), its name and its key badge, in the page's language. */
function drawCombatItemsButton() {
  const button = $('combat-items-button');
  const icon = hudIcons.combatItems || 'client';
  const place = $('combat-items-icon');
  if (place.dataset.icon !== icon || !place.firstChild) {
    place.replaceChildren(hudIcon('combatItems'));
    place.dataset.icon = icon;
  }
  button.setAttribute('aria-label', t('combatItems.button'));
  button.setAttribute('aria-expanded', String(combatItems.open));
  setKeyBadge(button, HUD_KEYS['combat-items-button']);
}

/** The combat items, looked at a few times a second: the button shows during combat, and while its strip is open,
 *  whenever the HUD's bottom row shows and the local player carries a usable item. */
function drawCombatItems(now) {
  if (!world || now < combatItems.nextTime) return;
  combatItems.nextTime = now + COMBAT_ITEMS_EVERY_MS;
  // Out of combat with nothing showing there is nothing to look at.
  if (!combatItems.shown && !combatItems.open && !world.inCombat(now)) return;
  const can = hudFree() && !placeChoice && !world.offline && !world.viewing && !world.localPlayer.dead;
  const carried = can ? combatItemsCarried() : [];
  if (combatItems.open && !carried.length) closeCombatItems();
  const wanted = carried.length > 0 && (combatItems.open || world.inCombat(now));
  // Away at once with the HUD's bottom row or the death; fading when combat ends. Under a ring that stands over its
  // place it is not drawn while that ring shows (the ring's buttons take the presses there).
  showCombatItemsButton(wanted, !can);
  $('combat-items-button').classList.toggle('under-ring', ringOverCombatItemsButton());
  if (combatItems.open) refreshCombatItemsStrip(carried);
}

/** Builds the strip, once as it opens: a button for each usable item carried that has room, the last one the
 *  bag's when some are left out. Its buttons then stay where they are until it closes (refreshCombatItemsStrip).
 *  Returns false where no button has room. */
function buildCombatItemsStrip() {
  const strip = $('combat-items');
  const button = combatItemsButtonBox();
  const screen = $('game-screen').getBoundingClientRect();
  const boxOf = (element) => { const b = element.getBoundingClientRect(); return { x: b.left, y: b.top, width: b.width, height: b.height }; };
  const obstacles = [...COMBAT_ITEMS_CLEAR_OF.map($), ...$('shortcut-bar').children].filter(testVisible).map(boxOf);
  const places = stripPlaces({ button, cell: COMBAT_ITEM_SIZE, gap: COMBAT_ITEM_GAP, margin: RING_MARGIN,
    rows: COMBAT_ITEM_ROWS, columns: COMBAT_ITEM_COLUMNS, screen: { width: innerWidth, height: innerHeight }, obstacles,
    // The second column over the thumb button, on the outer side; in the mouse HUD's corner, on the inner one.
    outward: button.x + button.width / 2 > innerWidth / 2 ? 1 : -1 });
  if (!places.length) return false;
  const carried = combatItemsCarried();
  const shown = carried.length <= places.length ? carried : carried.slice(0, places.length - 1);
  combatItems.left = carried.length - shown.length;
  const place = (element, box) => {
    element.style.left = `${box.x - screen.left}px`;
    element.style.top = `${box.y - screen.top}px`;
  };
  // A click counts only after a press on this button, or from the keyboard (detail 0): a finger that slides onto
  // it, or the click a browser makes of the tap that opened the strip, presses nothing.
  const pressed = (element, run) => {
    element.addEventListener('pointerdown', (e) => { if (e.button === 0) element.dataset.pressed = '1'; });
    element.addEventListener('click', (e) => { if (e.detail === 0 || element.dataset.pressed === '1') run(); });
    element.addEventListener('contextmenu', (e) => e.preventDefault());
    element.setAttribute('role', 'menuitem');
  };
  combatItems.cells = shown.map((entry, index) => {
    const element = createButton('', null, 'combat-item');
    element.append(createIcon(entry.item));
    const amount = document.createElement('span');
    amount.className = 'amount';
    element.append(amount);
    const cell = { item: entry.item, name: data.item(entry.item).name, element, amountShown: amount, slot: entry.slot, amount: 0,
      marked: false, out: false };
    pressed(element, () => useCombatItem(cell));
    place(element, places[index]);
    return cell;
  });
  const elements = combatItems.cells.map((cell) => cell.element);
  if (combatItems.left) {
    const more = createButton('', null, 'combat-item more');
    more.id = 'combat-items-more';
    more.append(hudIcon('bag'));
    const amount = document.createElement('span');
    amount.className = 'amount';
    amount.textContent = `+${combatItems.left}`;
    more.append(amount);
    more.setAttribute('aria-label', t('combatItems.more', { n: combatItems.left }));
    pressed(more, () => { closeCombatItems(); doForMe('bag'); });
    place(more, places[shown.length]);
    elements.push(more);
  }
  strip.replaceChildren(...elements);
  combatItems.builds++;
  refreshCombatItemsStrip(carried);
  return true;
}

/** The open strip's buttons brought up to date where they stand: how many of each item are carried now and
 *  whether item healing marks it. An item that ran out keeps its place, dimmed, and takes no press: nothing moves
 *  under the finger while the strip shows. */
function refreshCombatItemsStrip(carried = combatItemsCarried()) {
  const healing = world.itemHealing;
  for (const cell of combatItems.cells) {
    const held = carried.find((entry) => entry.item === cell.item);
    const amount = held ? held.amount : 0;
    const marked = !!held && healing && givesHp(cell.item);
    if (held) cell.slot = held.slot;
    if (amount === cell.amount && marked === cell.marked && cell.out === !held && cell.said) continue;
    cell.amount = amount;
    cell.marked = marked;
    cell.out = !held;
    cell.said = true;
    cell.amountShown.textContent = amount;
    cell.element.classList.toggle('healing', marked);
    cell.element.classList.toggle('out', !held);
    if (held) cell.element.removeAttribute('aria-disabled'); else cell.element.setAttribute('aria-disabled', 'true');
    cell.element.setAttribute('aria-label', t('combatItems.use', { name: cell.name, amount })
      + (marked ? `, ${t('combatItems.healing')}` : ''));
  }
}

/** Opens the combat items over their button. byKeyboard: the focus goes to the first, and back where it was when
 *  the strip closes. Returns whether they opened. */
function openCombatItems(byKeyboard = false) {
  if (!world || combatItems.open) return false;
  if (!hudFree() || placeChoice || world.offline || world.viewing) return false;
  if (deadRefusal()) return false;
  if (!combatItemsCarried().length) { showNotice(t('combatItems.none')); return false; }
  closeRing();
  closeLinkCard();
  hideHudTip();
  showCombatItemsButton(true);
  // No room for a single button (a screen a few fingers tall): the bag has them.
  if (!buildCombatItemsStrip()) { doForMe('bag'); return false; }
  combatItems.open = true;
  combatItems.openedAt = performance.now();
  combatItems.byKeyboard = byKeyboard;
  combatItems.focusBack = byKeyboard ? document.activeElement : null;
  $('combat-items').hidden = false;
  $('combat-items').setAttribute('aria-label', t('combatItems.title'));
  drawCombatItemsButton();
  if (byKeyboard && combatItems.cells.length) giveFocus(combatItems.cells[0].element);
  return true;
}

function closeCombatItems() {
  if (!combatItems.open) return;
  const strip = $('combat-items');
  const back = combatItems.focusBack;
  const focusInside = strip.contains(document.activeElement);
  combatItems.open = false;
  combatItems.byKeyboard = false;
  combatItems.cells = [];
  combatItems.left = 0;
  combatItems.focusBack = null;
  combatItems.nextTime = 0;         // the button is looked at again in this frame: out of combat, it goes
  strip.hidden = true;
  strip.replaceChildren();
  $('combat-items-button').setAttribute('aria-expanded', 'false');
  if (focusInside) {
    if (back && back !== document.body && document.contains(back)) giveFocus(back);
    else document.activeElement.blur();
  }
}

/** The button pressed, or its key: opens the strip, or closes it. A second press right after the one that opened it
 *  (the other half of a double tap) leaves it open; a press while the button fades away does nothing. */
function toggleCombatItems(byKeyboard = false) {
  if (panelInTheWay()) return false;
  if (!combatItems.open) return combatItems.leaving && !byKeyboard ? true : openCombatItems(byKeyboard);
  if (!byKeyboard && performance.now() - combatItems.openedAt < RING_DEAF_MS) return true;
  closeCombatItems();
  return true;
}

/** A button of the strip pressed: the item is used, as the bag's "Use" would, and the strip closes; one that ran
 *  out does nothing. For a moment after, the map takes no tap nor click: the second half of a double tap finds it
 *  where the button was (combatItemsJustUsed). */
function useCombatItem(cell) {
  if (cell.out) return;
  closeCombatItems();
  combatItems.usedAt = performance.now();
  if (!world || deadRefusal()) return;
  const entry = combatItemsCarried().find((held) => held.item === cell.item);
  if (entry) world.useItem(entry.slot);
}

/** Whether a combat item was used a moment ago, as long as a ring's target is deaf after it opens. */
function combatItemsJustUsed() { return performance.now() - combatItems.usedAt < RING_DEAF_MS; }

/** The keys of a strip opened with a key: the arrows go from one of its buttons to the next (up and right away from
 *  the combat items button, down and left back towards it), Enter and Space press the one with the focus. Escape
 *  closes it (closeTopWindow). Opened by finger or mouse, the arrows stay the walk's. Returns whether the key was
 *  the strip's. */
function combatItemsKeys(e, key) {
  if (!combatItems.open) return false;
  const cells = [...$('combat-items').children];
  const at = cells.indexOf(document.activeElement);
  if (ARROWS[key] && (combatItems.byKeyboard || at >= 0)) {
    const step = key === 'arrowup' || key === 'arrowright' ? 1 : -1;
    if (cells.length) giveFocus(cells[at < 0 ? 0 : Math.max(0, Math.min(cells.length - 1, at + step))]);
    return true;
  }
  if ((key === 'enter' || key === ' ') && at >= 0) {
    if (!e.repeat) cells[at].click();
    return true;
  }
  return false;
}

function setUpCombatItems() {
  const button = $('combat-items-button');
  button.addEventListener('click', (e) => toggleCombatItems(e.detail === 0));
  button.addEventListener('contextmenu', (e) => e.preventDefault());
  // A press by finger or mouse leaves the focus where it was: only Tab and the key give it to the button or the strip.
  for (const element of [button, $('combat-items')]) element.addEventListener('mousedown', (e) => e.preventDefault());
  // A touch or a click anywhere else puts the strip away (the map closes it in onTap): what was pressed then does
  // its own thing.
  window.addEventListener('pointerdown', (e) => {
    if (!combatItems.open || !(e.target instanceof Element)) return;
    if (e.target.closest('#combat-items, #combat-items-button') || e.target === canvas) return;
    closeCombatItems();
  }, { capture: true });
  // A screen that turns or changes size closes the strip: its buttons were placed for the other one.
  window.addEventListener('resize', closeCombatItems);
}

// --- hover card ------------------------------------------------------------------------------------------
// On a computer, resting the pointer on a being or a floor item shows what it is, as the Mana client's being
// popup (gui/beingpopup.cpp, from Viewport::mouseMoved): the name, and a player's party and level (above 1); a
// floor item's name and amount. Only a mouse's pointer: a finger has no resting place (the player menu carries
// the same facts). It is looked at again while the pointer rests, since the beings walk under it.

const HOVER_EVERY_MS = 100;
let hoverPoint = null;           // {x, y}: where a mouse's pointer rests over the map, or null
let hoverNextTime = 0;

/** A player's facts beyond its name: its party, its level and its PvP channel (1 or more), those the server told. */
function playerFacts(being) {
  const level = being === world.localPlayer ? world.status.level : being.level;
  const channel = being === world.localPlayer ? 0 : world.pvpChannels.get(being.id) || 0;
  // A member of the local player's party is in it whatever the server last said with its name.
  const party = world.party.isMemberBeing(being) ? world.party.current.name : being.party;
  return [party ? t('hover.party', { party }) : '', level > 1 ? t('hover.level', { level }) : '',
    channel >= 1 ? t('pvp.fact', { channel }) : ''].filter(Boolean);
}

/** The hover card's lines for what lies under the pointer; [] for nothing (or a being with no name yet). */
function hoverLines(thing) {
  if (!thing) return [];
  if (thing.being) {
    if (!thing.being.name) return [];
    return [thing.being.name, ...(thing.being.type === 'player' ? playerFacts(thing.being) : [])];
  }
  const item = world.floorItems.get(thing.floorItem);
  return item ? [item.amount > 1 ? `${data.item(item.item).name} x${item.amount}` : data.item(item.item).name] : [];
}

function hideHoverCard() {
  $('hover-card').hidden = true;
  $('hover-card').dataset.lines = '';
}

function updateHoverCard(now, force = false) {
  if (!force && now < hoverNextTime) return;
  hoverNextTime = now + HOVER_EVERY_MS;
  const card = $('hover-card');
  // A ring that shows (a right click's, by the pointer) has the pointer's attention: no card over it.
  if (!hoverPoint || finger || actionRing.open || !world || world.offline || !$('overlay').hidden) { hideHoverCard(); return; }
  const lines = hoverLines(thingAt(hoverPoint.x, hoverPoint.y, 0, true));
  if (!lines.length) { hideHoverCard(); return; }
  const key = lines.join('\n');
  if (card.dataset.lines !== key) {
    const title = document.createElement('strong');
    title.textContent = lines[0];
    card.replaceChildren(title, ...lines.slice(1).map((line) => {
      const span = document.createElement('span');
      span.textContent = line;
      return span;
    }));
    card.dataset.lines = key;
  }
  card.hidden = false;
  // Below and to the right of the pointer, as the Mana client places it, and always inside the screen.
  const screen = $('game-screen').getBoundingClientRect();
  const x = Math.min(hoverPoint.x - screen.left + 14, screen.width - card.offsetWidth - 4);
  const y = hoverPoint.y - screen.top + 18 + card.offsetHeight > screen.height
    ? hoverPoint.y - screen.top - card.offsetHeight - 8 : hoverPoint.y - screen.top + 18;
  card.style.left = `${Math.max(4, x)}px`;
  card.style.top = `${Math.max(4, y)}px`;
}

function setUpHoverCard() {
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    hoverPoint = { x: e.clientX, y: e.clientY };
    updateHoverCard(performance.now(), true);
  });
  canvas.addEventListener('pointerleave', () => { hoverPoint = null; hideHoverCard(); });
  canvas.addEventListener('pointerdown', () => hideHoverCard());
  // A touch or a pen anywhere (a laptop with a touch screen) means the mouse is not in use: the card does not come
  // back from where its pointer last rested until the mouse moves again.
  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    hoverPoint = null;
    hideHoverCard();
  }, { capture: true, passive: true });
}

// --- interface over the map ------------------------------------------------------------------------------

/**
 * The PvP sign on the player card, beside the status icons: while the local player can fight other players, on a
 * PvP map or in a PvP channel of 1 or more, as the server last told. The server keeps the channel for the whole
 * session and tells it again on every map entered (clif_spawnpc), so the sign comes back after a map change and
 * a respawn; a new connection is a new session, without one.
 */
function drawPvpSign() {
  if (!world) return;
  const channel = world.pvpChannels.get(world.localPlayer.id) || 0;
  const label = world.pvpMap ? t('pvp.signMap') : channel >= 1 ? t('pvp.signChannel', { channel }) : '';
  const sign = $('pvp-sign');
  sign.hidden = !label;
  sign.textContent = t('pvp.sign');
  sign.title = label;
  sign.setAttribute('aria-label', label);
  // The card is one button: its own name carries the sign's words.
  $('player-card').setAttribute('aria-label', label ? `${t('hud.status')}. ${label}` : t('hud.status'));
}

/** One bar of the player card: its fill, 0 to 100 % whatever the value (more than the maximum is a full bar),
 *  and what a screen reader is told of it. */
function hudBar(name, percent, valueText) {
  const share = Math.max(0, Math.min(100, percent));
  $(`${name}-fill`).style.width = `${share}%`;
  const bar = $(`${name}-bar`);
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', '100');
  bar.setAttribute('aria-valuenow', String(Math.round(share)));
  bar.setAttribute('aria-valuetext', valueText);
}

function drawHud() {
  const s = world.status;
  $('player-name').textContent = t('hud.nameLevel', { name: s.name, level: s.level });
  // The three bars, as the Mana client's mini status (ministatuswindow.cpp: HP, MP, experience; its job bar is
  // only in its status window). The numbers are the status window's: here only HP shows its own; a screen
  // reader is told each bar's.
  hudBar('hp', s.maxHp ? (100 * s.hp) / s.maxHp : 0, `${s.hp} / ${s.maxHp}`);
  $('hp-text').textContent = `${s.hp} / ${s.maxHp}`;
  // A maximum of 0 fills the bar, as there (statuswindow.cpp, updateMPBar and updateProgressBar): for the
  // experience it is the last level. Until the server tells the maximum the bar is empty.
  hudBar('mp', s.maxMp === null ? 0 : s.maxMp > 0 ? (100 * s.mp) / s.maxMp : 100, `${s.mp} / ${s.maxMp ?? 0}`);
  hudBar('experience', s.nextExperience === null ? 0 : s.nextExperience > 0 ? (100 * s.experience) / s.nextExperience : 100,
    s.nextExperience ? `${s.experience} / ${s.nextExperience}` : String(s.experience));
  drawHudCoins(s.coins);
  $('stat-points-badge').hidden = !canRaiseAny();
  $('stat-points-badge').textContent = '+';
  $('action-sit').textContent = t(world.localPlayer.sitting ? 'hud.stand' : 'hud.sit');
  drawPvpSign();
  if (!$('status').hidden) drawStatus();
  if (!$('skills').hidden) drawSkills();
  drawBag();
  drawShortcuts();
  drawEquipment();
  drawOutfits();
  if (world.shop) drawShop();          // the coins or the bag changed with the shop open
  if (!$('trade').hidden) drawTrade();
  if (!$('storage').hidden) drawStorage();
}

// --- bag -------------------------------------------------------------------------------------------------

/** The HUD's coins, written as the shop writes them: the coins' icon (the game's, or the client's), the figure. */
function drawHudCoins(n) {
  const box = $('coins');
  const icon = hudIcons.coins || 'client';
  if (box.dataset.icon !== icon || !box.querySelector('.money-figure')) {
    const figure = document.createElement('span');
    figure.className = 'money-figure';
    box.replaceChildren(hudIcon('coins'), figure);
    box.dataset.icon = icon;
  }
  box.querySelector('.money-figure').textContent = money(n);
}

function createButton(text, action, className = '') {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.className = className;
  b.onclick = action;
  return b;
}

/** Whether the HUD's bottom row shows: no window, dialog, shop, trade, storage nor chat takes up the bottom of the
 *  screen. In the mouse HUD the keys window leaves the HUD beside it. */
function hudFree() {
  const keysBeside = pointerMode === 'mouse' && !$('keys').hidden;
  return $('dialog').hidden && $('chat').hidden && $('shop').hidden && $('trade').hidden
    && $('storage').hidden && WINDOWS.every((id) => $(id).hidden || (id === 'keys' && keysBeside));
}

/** Chat and Bag can be opened when no other panel is taking up the bottom of the screen. */
function updateButtons() {
  // In the mouse HUD the keys window leaves the HUD beside it, its buttons showing their key badges.
  const keysBeside = pointerMode === 'mouse' && !$('keys').hidden;
  const free = hudFree();
  for (const id of ['open-chat', 'thumb-button', 'minimap']) $(id).hidden = !free;
  // The combat items go at once with the HUD's bottom row (a window, a dialog, the chat), without fading.
  if (!free || placeChoice) { closeCombatItems(); showCombatItemsButton(false, true); }
  // What the me ring offers is not a button of the HUD (the keys still open each): the HUD keeps what is looked at,
  // the chat and, in the touch HUD, the thumb button. The mouse HUD has none, nor makes room for it.
  for (const id of ['bottom-right', 'quests-row', 'settings-row']) $(id).hidden = true;
  if (pointerMode === 'mouse') $('thumb-button').hidden = true;
  $('game-screen').classList.toggle('thumb-left', pointerMode === 'touch' && settings.get('thumbSide') === 'left');
  $('minimap').setAttribute('aria-expanded', String(minimapOpen()));
  const beside = !$('bag').hidden && BESIDE_BAG.some((id) => !$(id).hidden);
  $('game-screen').classList.toggle('beside-bag', beside);
  $('equipment-bag').hidden = !BESIDE_ROOM.matches || !$('bag').hidden;
  $('outfits-bag').hidden = !BESIDE_ROOM.matches || !$('bag').hidden;
  // The party's place of the HUD: the party list while in a party, else the button of the party window.
  const inParty = !!world && !!world.party.current;
  $('open-party').hidden = true;
  $('party-list').hidden = !free || !inParty;
  $('game-screen').classList.toggle('in-party', !$('party-list').hidden);
  placeCards();
  placeChoiceTakenOver();
  $('game-screen').classList.toggle('choosing-place', !!placeChoice);
  $('shortcut-bar').hidden = placeChoice ? false : !free || keysBeside || !shownLength();
  // While an item is dragged the bar goes over the windows open, not on them: in the map above the highest one.
  const bar = $('shortcut-bar');
  bar.style.bottom = '';
  if (placeChoice?.dragging) {
    const top = Math.min(...WINDOWS.filter((id) => !$(id).hidden).map((id) => $(id).getBoundingClientRect().top));
    if (Number.isFinite(top) && bar.getBoundingClientRect().bottom > top) bar.style.bottom = `${Math.max(0, innerHeight - top + 8)}px`;
  }
  // The place choice's line goes over the bar, however many rows it has.
  if (placeChoice && !placeChoice.dragging) {
    $('place-choice-card').style.bottom = `${Math.max(0, innerHeight - $('shortcut-bar').getBoundingClientRect().top + 8)}px`;
  }
  // The chat log goes over the bar: style.css puts it over one row; a second row (a wide screen too narrow for
  // twelve in one) lifts it by that much more.
  const extra = $('shortcut-bar').hidden ? 0 : Math.max(0, $('shortcut-bar').offsetHeight - 46);
  $('chat-log').style.marginBottom = extra ? `${extra}px` : '';
  $('open-skills').hidden = true;
  placeKeyBadges();
  followHudTip();
}

function setUpActions() {
  $('action-sit').addEventListener('click', () => { if (!deadRefusal()) world.toggleSit(); });
  setUpThumb();
  setUpCombatItems();
}

// --- character status ------------------------------------------------------------------------------------

function canRaiseAny() {
  const s = world.status;
  return STATS.some((stat) => s.stats[stat].cost > 0 && s.statPoints >= s.stats[stat].cost);
}

function drawStatus() {
  const s = world.status;
  $('status-title').textContent = t('hud.nameLevel', { name: s.name, level: s.level });
  const row = (name, value) => {
    const dt = document.createElement('dt');
    dt.textContent = name;
    const dd = document.createElement('dd');
    dd.textContent = value;
    return [dt, dd];
  };
  $('status-bars').replaceChildren(
    ...row(t('status.hp'), `${s.hp} / ${s.maxHp}`),
    ...row(t('status.mana'), `${s.mp} / ${s.maxMp ?? 0}`),      // always there, as the HUD's bar and the Mana client's
    ...row(t('status.experience'), s.nextExperience ? `${s.experience} / ${s.nextExperience}` : String(s.experience)),
    // The job level and its experience, as the Mana client's status window has them (statuswindow.cpp), and the
    // skill points, which there are in the skills window only.
    ...row(t('status.jobLevel'), String(s.jobLevel)),
    ...row(t('status.jobExperience'), s.nextJobExperience ? `${s.jobExperience} / ${s.nextJobExperience}` : String(s.jobExperience)),
    ...row(t('status.skillPoints'), String(world.skills.points)),
    ...(s.maxWeight ? row(t('status.weight'), `${s.weight} / ${s.maxWeight}`) : []),
  );
  $('status-stat-points').textContent = s.statPoints > 0 ? t('status.statPoints', { n: s.statPoints }) : t('status.noStatPoints');
  $('status-stats').replaceChildren(...STATS.map((name) => {
    const stat = s.stats[name];
    const div = document.createElement('div');
    div.className = 'stat';
    const text = document.createElement('span');
    const title = document.createElement('strong');
    title.textContent = t(`stat.${name}`);
    const help = document.createElement('small');
    help.textContent = t(`stat.${name}.help`);
    text.append(title, help);
    const value = document.createElement('output');
    value.textContent = stat.bonus ? `${stat.base}+${stat.bonus}` : String(stat.base);
    const plus = createButton(stat.cost ? `+1 · ${stat.cost}` : '+1', () => world.raiseStat(name));
    plus.disabled = !stat.cost || s.statPoints < stat.cost;
    plus.setAttribute('aria-label', t('status.raise', { stat: t(`stat.${name}`), n: stat.cost }));
    div.append(text, value, plus);
    return div;
  }));
  $('status-derived').replaceChildren(...[
    [t('status.attack'), s.attack], [t('status.defense'), s.defense], [t('status.accuracy'), s.accuracy],
    [t('status.evasion'), s.evasion], [t('status.critical'), s.critical],
  ].map(([name, value]) => {
    const div = document.createElement('div');
    div.append(...row(name, value));
    return div;
  }));
}

// The windows that take each other's place.
const WINDOWS = ['bag', 'equipment', 'outfits', 'status', 'skills', 'quests', 'keys', 'settings', 'party', 'player-menu',
  'minimap-window'];
// The windows the bag may stay open beside, on a wide screen: an item is dragged from it onto them.
const BESIDE_BAG = ['equipment', 'outfits'];

/** Whether two windows may show together: the bag and one of BESIDE_BAG, on a wide screen. */
function besideEachOther(a, b) {
  return BESIDE_ROOM.matches && ((a === 'bag' && BESIDE_BAG.includes(b)) || (b === 'bag' && BESIDE_BAG.includes(a)));
}

function openWindow(id, draw) {
  closeRing();                                 // what it offered was about the map, which the window covers now
  if (id === 'party') partyKickFor = null;     // the kick's question belongs to the window that asked it
  if (id === 'outfits') outfitAdding = false;
  const opening = $(id).hidden;
  for (const other of WINDOWS) $(other).hidden = other !== id && ($(other).hidden || !besideEachOther(id, other));
  if (!$('item-card').hidden) closeLinkCard();  // what it offered belonged to the window before
  if (opening) $(id).scrollTop = 0;            // a window opens at its top, wherever it was left scrolled
  updateButtons();
  draw();
}

/** The title bars stay at the top of their windows while the rest scrolls under them (style.css): what is
 *  scrolled into view (a field that takes the focus, a key's choice) comes under the title bar, not behind it. */
function setUpTitleBars() {
  const bars = document.querySelectorAll(':is(#bag, #shop, #trade, #storage, .window, #item-card) > header');
  if (typeof ResizeObserver !== 'function') return;
  const observer = new ResizeObserver(() => {
    for (const bar of bars) bar.parentElement.style.scrollPaddingTop = `${bar.offsetHeight}px`;
  });
  for (const bar of bars) observer.observe(bar);
}

function setUpStatus() {
  $('player-card').addEventListener('click', () => { if (world && !panelInTheWay()) openWindow('status', drawStatus); });
  $('close-status').addEventListener('click', () => { $('status').hidden = true; updateButtons(); });
}

// --- settings --------------------------------------------------------------------------------------------
// The settings of this device: sound, the two volumes, the names and speech bubbles over the map, the smooth
// camera, the zoom step, and whether whisper tabs are kept on the device. Each control takes effect at once and is
// kept (settings.js).

const SETTING_INPUTS = { sound: 'setting-sound-input', music: 'setting-music-input', effects: 'setting-effects-input',
  names: 'setting-names-input', bubbles: 'setting-bubbles-input', smoothCamera: 'setting-camera-input',
  night: 'setting-night-input', weather: 'setting-weather-input',
  ambientLife: 'setting-ambient-life-input', livelyItems: 'setting-lively-items-input',
  keepWhispers: 'setting-keep-whispers-input', keepFighting: 'setting-keep-fighting-input' };

function drawSettings() {
  for (const [name, id] of Object.entries(SETTING_INPUTS)) {
    const input = $(id);
    if (input.type === 'checkbox') input.checked = settings.get(name);
    else input.value = String(settings.get(name));
  }
  for (const name of ['music', 'effects']) {
    $(`setting-${name}-value`).textContent = t('settings.volume', { n: settings.get(name) });
    $(SETTING_INPUTS[name]).disabled = !settings.get('sound');
  }
  $('settings-sound-note').hidden = sound.supported;
  // A game without a night or weather has none to turn off.
  $('setting-night').hidden = !dayNight.config;
  $('setting-weather').hidden = !weatherConfig;
  $('setting-ambient-life').hidden = !ambientLifeConfig;
  $('setting-lively-items').hidden = !livelyItemsConfig;
  drawZoomSetting();
  for (const [group, name] of SETTING_CHOICES) {
    for (const button of $(group).querySelectorAll('button[data-choice]')) {
      button.setAttribute('aria-pressed', String(button.dataset.choice === settings.get(name)));
    }
  }
}

// The settings of a few words: their group in the settings window, one button per word.
const SETTING_CHOICES = [['setting-placement', 'actionPlacement'], ['setting-thumb', 'thumbSide'],
  ['setting-key-badges', 'keyBadges']];

/** The zoom row of the settings window: the step shown on this screen ("Automatic" for 0), its buttons off at
 *  the screen's limits and Reset off at 0. */
function drawZoomSetting() {
  const step = zoomGoal - zoomLimits.automatic;
  $('setting-zoom-value').textContent = step === 0 ? t('settings.zoomAutomatic') : step > 0 ? `+${step}` : `−${-step}`;
  const focused = document.activeElement;
  $('setting-zoom-in').disabled = zoomGoal >= zoomLimits.most;
  $('setting-zoom-out').disabled = zoomGoal <= zoomLimits.least;
  $('setting-zoom-reset').disabled = step === 0;
  // A button that went off with the focus on it (zoom in at the most) hands it to one of the row that is on,
  // rather than leaving it on the page.
  if (focused && focused.disabled && focused.closest('#setting-zoom')) {
    const next = ['setting-zoom-out', 'setting-zoom-in', 'setting-zoom-reset'].map($).find((b) => b !== focused && !b.disabled);
    if (next) next.focus();
  }
}

/** Changes a setting as its control would, and applies it. */
function changeSetting(name, value) {
  settings.set(name, value);
  if (['sound', 'music', 'effects'].includes(name)) applySoundSettings();
  // Off, the account's kept whispers leave the device at once; on again, its whisper tabs are kept from now.
  if (name === 'keepWhispers' && keptWhispers) {
    if (settings.get('keepWhispers')) { saveKeptWhispers(); keptWhispers.flush(); } else keptWhispers.forget();
  }
  if (name === 'thumbSide' || name === 'actionPlacement') { closeRing(); updateButtons(); }
  if (name === 'keyBadges') placeKeyBadges();
  if (name === 'keepFighting' && world) world.keepFighting = settings.get('keepFighting');
  drawSettings();
}

function setUpSettings() {
  for (const [name, id] of Object.entries(SETTING_INPUTS)) {
    const input = $(id);
    input.addEventListener(input.type === 'checkbox' ? 'change' : 'input',
      () => changeSetting(name, input.type === 'checkbox' ? input.checked : Number(input.value)));
  }
  $('open-settings').addEventListener('click', () => {
    if (world && !panelInTheWay()) openWindow('settings', drawSettings);
  });
  $('close-settings').addEventListener('click', () => { $('settings').hidden = true; updateButtons(); });
  $('setting-zoom-in').addEventListener('click', () => chooseZoom(zoomGoal + 1));
  $('setting-zoom-out').addEventListener('click', () => chooseZoom(zoomGoal - 1));
  $('setting-zoom-reset').addEventListener('click', () => chooseZoom(zoomLimits.automatic));
  for (const [group, name] of SETTING_CHOICES) {
    for (const button of $(group).querySelectorAll('button[data-choice]')) {
      button.addEventListener('click', () => changeSetting(name, button.dataset.choice));
    }
  }
  $('change-character').addEventListener('click', changeCharacter);
  $('log-out').addEventListener('click', logOut);
  guardSettingsFromGestures();
}

/** A gesture of two fingers or more (a pinch) over the settings window changes no setting. Its first finger may
 *  land on a control, and a volume's slider takes a single finger where it lands, as a browser's does: once a
 *  second finger is down, what the settings were when the first one landed comes back, and no control of the
 *  window takes anything more until every finger is lifted (and a moment after, for the events of the lifting), the
 *  page goes away or a mouse or a pen is used. */
function guardSettingsFromGestures() {
  const names = [...Object.keys(SETTING_INPUTS), ...SETTING_CHOICES.map(([, name]) => name)];
  let gesture = null;            // while fingers are down from one that landed on the settings window: {before, many}
  let releasing = 0;             // a timer: the moment after the fingers of a gesture of several were lifted
  const inWindow = (target) => target instanceof Element && !!target.closest('#settings');
  const snapshot = () => Object.fromEntries(names.map((name) => [name, settings.get(name)]));
  window.addEventListener('touchstart', (e) => {
    if (e.touches.length === 1) {
      clearTimeout(releasing);
      gesture = inWindow(e.target) ? { before: snapshot(), many: false } : null;
      return;
    }
    // Fingers that land together come in one touchstart of two or more.
    if (!gesture && inWindow(e.target)) gesture = { before: snapshot(), many: false };
    if (!gesture || gesture.many) return;
    gesture.many = true;
    for (const name of names) {
      if (settings.get(name) !== gesture.before[name]) changeSetting(name, gesture.before[name]);
    }
    drawSettings();
  }, { capture: true, passive: true });
  const ended = (e) => {
    if (e.touches.length || !gesture) return;
    if (!gesture.many) { gesture = null; return; }
    clearTimeout(releasing);
    releasing = setTimeout(() => { gesture = null; }, 400);
  };
  window.addEventListener('touchend', ended, { capture: true, passive: true });
  window.addEventListener('touchcancel', ended, { capture: true, passive: true });
  // The end of a gesture may never be told (the system took the fingers, the page lost the focus): a gesture
  // left so blocks nothing once the page goes away or a mouse or a pen is used.
  const forget = () => { clearTimeout(releasing); gesture = null; };
  window.addEventListener('blur', forget);
  document.addEventListener('visibilitychange', forget);
  window.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'touch') forget(); }, { capture: true, passive: true });
  for (const kind of ['input', 'change', 'click']) {
    window.addEventListener(kind, (e) => {
      if (!gesture || !gesture.many || !inWindow(e.target)) return;
      e.stopImmediatePropagation();
      if (kind === 'click') e.preventDefault();
      drawSettings();              // the control shows the setting again, not where the finger left it
    }, { capture: true });
  }
}

// --- license notice ------------------------------------------------------------------------------------
// The client is under the GNU AGPL, version 3 or later, and is served to whoever plays: the login screen and the
// settings open a notice with its name and copyright, the license with its "no warranty" and its full text, the
// credits (CREDITS.md: what derives from which project) and how to get the source. The game adds its own credit
// lines and the address where it publishes the client's source as it runs it (game.json: credits, sourceUrl);
// without one, the notice links to where the client itself is published (CLIENT_SOURCE).

const WEB_ADDRESS = /^https?:\/\/[^\s"<>]+$/;

/** The license notice's part of the game file: sourceUrl (an http or https address; CLIENT_SOURCE without one)
 *  and credits (texts, or {text, url}). What does not fit is left out, with a warning. */
function readGameLicense(game) {
  const sourceUrl = typeof game.sourceUrl === 'string' && WEB_ADDRESS.test(game.sourceUrl) ? game.sourceUrl : CLIENT_SOURCE;
  if (game.sourceUrl !== undefined && sourceUrl !== game.sourceUrl) console.warn('game.json: sourceUrl must be an http or https address');
  const credits = (Array.isArray(game.credits) ? game.credits : []).map((entry) => {
    const credit = typeof entry === 'string' ? { text: entry, url: null } : entry && typeof entry.text === 'string'
      ? { text: entry.text, url: typeof entry.url === 'string' && WEB_ADDRESS.test(entry.url) ? entry.url : null } : null;
    if (!credit) console.warn('game.json: each of credits must be a text or {"text", "url"}');
    return credit;
  }).filter(Boolean);
  return { sourceUrl, credits };
}

/** Text with `code` and web addresses, as CREDITS.md writes it, turned into nodes (never into HTML). */
function markdownInline(text) {
  const nodes = [];
  for (const piece of text.split(/(`[^`]+`|https?:\/\/[^\s|)]+)/)) {
    if (!piece) continue;
    if (piece.startsWith('`')) {
      const code = document.createElement('code');
      code.textContent = piece.slice(1, -1);
      nodes.push(code);
    } else if (/^https?:\/\//.test(piece)) {
      const link = document.createElement('a');
      link.href = piece;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = piece;
      nodes.push(link);
    } else nodes.push(document.createTextNode(piece));
  }
  return nodes;
}

/**
 * CREDITS.md as the notice shows it: its copyright lines apart, its paragraphs as paragraphs and each row of its
 * table as a box with the first cell as title and the others under their column's name. The file is the one
 * source of the credits: what it says is what the notice says.
 */
function renderCredits(markdown) {
  const copyright = [];
  const blocks = [];
  let header = null;
  for (const line of markdown.split('\n').map((l) => l.trim())) {
    if (!line || line.startsWith('# ')) continue;
    if (line.startsWith('Copyright')) { copyright.push(line); continue; }
    if (line.startsWith('|')) {
      const cells = line.slice(1, line.endsWith('|') ? -1 : undefined).split('|').map((c) => c.trim());
      if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
      if (!header) { header = cells; continue; }
      const box = document.createElement('article');
      box.className = 'license-credit';
      const title = document.createElement('h4');
      title.append(...markdownInline(cells[0]));
      const list = document.createElement('dl');
      cells.slice(1).forEach((cell, i) => {
        const term = document.createElement('dt');
        term.textContent = header[i + 1] || '';
        const value = document.createElement('dd');
        value.append(...markdownInline(cell));
        list.append(term, value);
      });
      box.append(title, list);
      blocks.push(box);
      continue;
    }
    header = null;
    const paragraph = document.createElement(line.startsWith('#') ? 'h4' : 'p');
    paragraph.append(...markdownInline(line.replace(/^#+\s*/, '')));
    blocks.push(paragraph);
  }
  return { copyright, blocks };
}

let licenseReady = null;         // promise: the notice filled (once per page, unless it failed: see fillLicense)
let licenseOpener = null;        // the control that opened it: the focus goes back there

/** Fills the license notice: after the game file is read (its credits and source address), once per page; a
 *  fill whose credits could not be loaded is tried again at the next opening. */
function fillLicense() {
  if (!licenseReady) {
    const filling = (async () => {
      await gameReady;
      const { sourceUrl, credits } = gameLicense;
      $('license-source-url').href = sourceUrl;
      $('license-source-url').textContent = sourceUrl;
      $('license-game-title').hidden = $('license-game-credits').hidden = !credits.length;
      $('license-game-credits').replaceChildren(...credits.map(({ text, url }) => {
        const item = document.createElement('li');
        if (url) {
          const link = document.createElement('a');
          link.href = url;
          link.target = '_blank';
          link.rel = 'noopener';
          link.textContent = text;
          item.append(link);
        } else item.textContent = text;
        return item;
      }));
      // A failure to load the credits is tried again at the next opening.
      const credited = await fetch('CREDITS.md', { cache: 'no-cache' })
        .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((value) => ({ value }), (error) => ({ error }));
      if (credited.error) {
        const note = document.createElement('p');
        note.textContent = t('license.unavailable', { detail: credited.error.message });
        $('license-credits').replaceChildren(note);
      } else {
        const { copyright, blocks } = renderCredits(credited.value);
        $('license-copyright').textContent = copyright.join(' ');
        $('license-credits').replaceChildren(...blocks);
      }
      return !credited.error;
    })();
    licenseReady = filling;
    filling.then((complete) => { if (!complete && licenseReady === filling) licenseReady = null; },
      () => { if (licenseReady === filling) licenseReady = null; });
  }
  return licenseReady;
}

async function openLicense(opener) {
  if ($('license').open) return;
  licenseOpener = opener;
  $('license').showModal();
  $('license-body').scrollTop = 0;
  giveFocus($('close-license'));
  await fillLicense();
}

function setUpLicense() {
  $('login-license').addEventListener('click', () => openLicense($('login-license')));
  $('settings-license').addEventListener('click', () => openLicense($('settings-license')));
  $('close-license').addEventListener('click', () => $('license').close());
  // Escape closes it (the browser's own "cancel" of a dialog); however it closes, the focus goes back.
  $('license').addEventListener('close', () => {
    if (licenseOpener && licenseOpener.isConnected && !licenseOpener.closest('[hidden]')) giveFocus(licenseOpener);
    licenseOpener = null;
  });
}

// --- companion panel -------------------------------------------------------------------------------------
// A companion page (js/companion.js) shown over the game, which goes on under it: a modal <dialog> element, so
// that Escape (and a phone's back, where the browser gives it to one) closes it and nothing under it takes a
// tap or a key. The page lives in a page frame (an <iframe>) that may run scripts and send forms and nothing
// else: an origin of its own, no referrer, none of the page's permissions handed on. A page frame never says
// that its page failed, so the address is asked for first; only a page that answered is given to it.

const COMPANION_ANSWER_MS = 12000;   // a companion page has this long to answer
const COMPANION_LOAD_MS = 20000;     // and its frame this long to load it
const COMPANION_SANDBOX = 'allow-scripts allow-forms';

const companion = {
  prefixes: [],                    // the companion prefixes the game file declares
  address: null,                   // the page the panel shows: its path, query and fragment
  title: '',
  opener: null,                    // the link it was opened from, which takes the focus back
  phase: null,                     // 'loading', 'shown' or 'failed'
  tries: 0,                        // how many times the page was asked for since the panel opened
  ticket: 0,                       // a load under way that is no longer the panel's ends without a word
  frame: null,
  timer: 0,
};

/** The address of the companion page a link's target leads to, or null when it leads to none. */
function companionPage(target) { return companionAddress(target, companion.prefixes); }

function dropCompanionFrame() {
  clearTimeout(companion.timer);
  if (companion.frame) companion.frame.remove();
  companion.frame = null;
}

function setCompanionPhase(phase) {
  companion.phase = phase;
  $('companion-status').hidden = phase === 'shown';
  $('companion-status-text').textContent = phase === 'loading' ? t('companion.loading') : phase === 'failed' ? t('companion.failed') : '';
  $('companion-retry').hidden = phase !== 'failed';
}

/** Asks for the panel's page and, once it answers, gives it to a new frame. */
async function loadCompanion() {
  const ticket = ++companion.ticket;
  const address = companion.address;
  companion.tries++;
  dropCompanionFrame();
  setCompanionPhase('loading');
  let answered = false;
  const giveUp = new AbortController();
  const waiting = setTimeout(() => giveUp.abort(), COMPANION_ANSWER_MS);
  try {
    // Without credentials or a referrer, as the frame will ask. A redirect must stay a companion page.
    const answer = await fetch(address.split('#', 1)[0], { cache: 'no-store', credentials: 'omit',
      referrerPolicy: 'no-referrer', signal: giveUp.signal });
    const reached = new URL(answer.url);
    answered = answer.ok && reached.origin === location.origin && !!companionPage(reached.pathname + reached.search);
    if (answer.body) answer.body.cancel().catch(() => {});
  } catch { /* no answer */ }
  clearTimeout(waiting);
  if (ticket !== companion.ticket) return;
  if (!answered) { setCompanionPhase('failed'); return; }
  const frame = document.createElement('iframe');
  frame.id = 'companion-frame';
  // Before the address: what the frame's page may do is settled when it starts to load.
  frame.setAttribute('sandbox', COMPANION_SANDBOX);
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.setAttribute('allow', '');
  frame.title = companion.title;
  frame.addEventListener('load', () => {
    if (ticket !== companion.ticket || companion.phase !== 'loading') return;
    clearTimeout(companion.timer);
    setCompanionPhase('shown');
  });
  companion.timer = setTimeout(() => {
    if (ticket !== companion.ticket || companion.phase !== 'loading') return;
    dropCompanionFrame();
    setCompanionPhase('failed');
  }, COMPANION_LOAD_MS);
  companion.frame = frame;
  frame.src = address;
  $('companion-body').append(frame);
}

/** The panel's page ends with its frame, and a load under way with it. */
function endCompanion() {
  companion.ticket++;
  dropCompanionFrame();
  Object.assign(companion, { address: null, title: '', opener: null, phase: null });
  $('companion-title').textContent = '';
}

/** Opens the companion panel on the page a companion link leads to, with the link's label as its title. False
 *  when the target is no companion page's: nothing opens. */
function openCompanion(target, title, opener = null) {
  const address = companionPage(target);
  if (!address) return false;
  if ($('companion').open) endCompanion();     // another page in the panel that shows
  // A link without a label shows what it leads to (text-codes.js): an address is no title.
  const label = title.trim();
  Object.assign(companion, { address, title: label && label !== target ? label : t('companion.title'), opener, tries: 0 });
  $('companion-title').textContent = companion.title;
  if (!$('companion').open) $('companion').showModal();
  giveFocus($('companion-close'));
  loadCompanion();
  return true;
}

/** The panel closed: its page ends, and the focus goes back to the link it was opened from. */
function companionClosed() {
  if ($('companion').open || companion.address === null) return;
  const opener = companion.opener;
  endCompanion();
  if (opener && opener.isConnected && !opener.closest('[hidden]')) giveFocus(opener);
}

function closeCompanion() {
  if (!$('companion').open) return false;
  $('companion').close();
  companionClosed();
  return true;
}

function setUpCompanion() {
  $('companion-close').addEventListener('click', closeCompanion);
  $('companion-retry').addEventListener('click', () => {
    if (companion.phase !== 'failed') return;
    giveFocus($('companion-close'));           // "Try again" goes while the page loads: the focus stays in the panel
    loadCompanion();
  });
  // The one thing a companion page may tell the client: that its panel can close ({type: 'companion-close'},
  // posted to the page around it), as after a form went, or on Escape while the focus is in the page, where no
  // key reaches the client. Only from the panel's own frame; nothing in the message is read but its type.
  window.addEventListener('message', (e) => {
    if (!companion.frame || e.source !== companion.frame.contentWindow) return;
    if (e.data !== null && typeof e.data === 'object' && e.data.type === 'companion-close') closeCompanion();
  });
  // However else it closes (Escape, a phone's back), the browser tells of it a moment later: nothing then if
  // the panel shows again by that time.
  $('companion').addEventListener('close', companionClosed);
}

// --- install card --------------------------------------------------------------------------------------
// The login screen offers to install the game as an app on the device (js/install.js says which way this browser
// has): its install prompt, asked by the card's button, or the install steps, a dialog of the buttons to tap.

const install = {
  steps: installSteps(),         // this browser's install steps, or null
  notNow: new InstallNotNow(),
  asking: false,                 // the install prompt is out: the card waits for its answer
  opener: null,                  // the control that opened the install steps: the focus goes back there
};

/** How the card installs now: 'prompt' (the browser offered its install prompt, or it is out), 'steps', or null
 *  when it does not show (the installed app, "Not now", or no way to install). */
function installWay() {
  if (installPrompt.installed || isInstalledApp() || install.notNow.active()) return null;
  if (install.asking || installPrompt.offered) return 'prompt';
  return install.steps ? 'steps' : null;
}

function drawInstallCard() {
  const way = installWay();
  const card = $('install-card');
  const hiding = way === null && !card.hidden;
  if (hiding && card.contains(document.activeElement)) $('login-license').focus();   // the focus is not lost
  card.hidden = way === null;
  const button = $('install-button');
  button.disabled = install.asking;
  button.setAttribute('aria-busy', String(install.asking));
  if (way === 'steps') button.setAttribute('aria-haspopup', 'dialog'); else button.removeAttribute('aria-haspopup');
  if (way === null && $('install-steps').open) $('install-steps').close();
}

/** The card's button: the install prompt where the browser offered it, or else the install steps. */
async function onInstall() {
  const way = installWay();
  if (way === 'steps') { openInstallSteps($('install-button')); return; }
  if (way !== 'prompt' || install.asking) return;
  const offer = installPrompt.take();
  if (!offer) return;
  install.asking = true;
  drawInstallCard();
  let outcome = null;
  try {
    await offer.prompt();
    outcome = (await offer.userChoice)?.outcome ?? null;
  } catch (error) {
    log(`install prompt: ${error.message}`);
  }
  install.asking = false;
  log(`install prompt: ${outcome}`);
  // Declined in the browser's own question: as "Not now". Accepted: appinstalled follows; the offer is spent.
  if (outcome === 'dismissed') install.notNow.choose();
  drawInstallCard();
}

function openInstallSteps(opener) {
  if ($('install-steps').open || !install.steps) return;
  $('install-step-list').replaceChildren(...install.steps.steps.map(({ text, icon }) => {
    const step = document.createElement('li');
    step.className = 'install-step';
    const picture = document.createElement('span');
    picture.className = 'install-step-icon';
    picture.setAttribute('aria-hidden', 'true');
    if (icon) {
      picture.dataset.icon = icon;
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      use.setAttribute('href', `#install-icon-${icon}`);
      svg.append(use);
      picture.append(svg);
    }
    const words = document.createElement('span');
    words.className = 'install-step-text';
    words.dataset.text = text;
    words.textContent = t(text);
    step.append(picture, words);
    return step;
  }));
  install.opener = opener;
  $('install-steps').showModal();
  $('install-step-list').scrollTop = 0;
  giveFocus($('install-steps-done'));
}

function setUpInstall() {
  installPrompt.onChange(drawInstallCard);
  for (const query of installedModeQueries()) query.addEventListener?.('change', drawInstallCard);
  $('install-button').addEventListener('click', onInstall);
  $('install-not-now').addEventListener('click', () => {
    install.notNow.choose();
    drawInstallCard();
  });
  $('install-steps-close').addEventListener('click', () => $('install-steps').close());
  $('install-steps-done').addEventListener('click', () => $('install-steps').close());
  // Tab goes round inside it: past its last control to the first, and back (a modal dialog of the browser
  // would let it out to the browser's own bars).
  $('install-steps').addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey) return;
    const stops = ['install-steps-close', 'install-step-list', 'install-steps-done'].map($);
    const at = stops.indexOf(document.activeElement);
    const next = at < 0 ? (e.shiftKey ? stops.length - 1 : 0) : (at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length;
    e.preventDefault();
    stops[next].focus();
  });
  // Escape closes it (the browser's own "cancel" of a dialog); however it closes, the focus goes back.
  $('install-steps').addEventListener('close', () => {
    const opener = install.opener;
    install.opener = null;
    if (opener && opener.isConnected && !opener.closest('[hidden]')) giveFocus(opener);
  });
  drawInstallCard();
}

// --- quests ----------------------------------------------------------------------------------------------

function onQuestChange(id, value, previous) {
  if (id !== null) {
    const current = data.questState(id, value);
    if (current) {
      const before = data.questState(id, previous);
      // The Mana client plays an effect (and its sound) on the local player when a quest starts or is done.
      const effect = current.complete && !before?.complete ? data.questEffects.done : !before ? data.questEffects.new : null;
      if (effect !== null) onEffect(world.localPlayer, effect);
      showNotice(t(current.complete ? 'quests.done' : before ? 'quests.progress' : 'quests.new',
        { name: current.name }));
    }
  }
  drawQuests();
}

function drawQuests() {
  const list = [];
  for (const [id, value] of world.quests) {
    const state = data.questState(id, value);
    if (state) list.push(state);
  }
  const ongoing = list.filter((q) => !q.complete);
  $('open-quests').textContent = ongoing.length ? t('hud.questsCount', { n: ongoing.length }) : t('hud.quests');
  if ($('quests').hidden) return;
  $('quests-empty').hidden = list.length > 0;
  const group = (title, quests, open) => {
    if (!quests.length) return [];
    const h = document.createElement('h3');
    h.textContent = title;
    return [h, ...quests.map((q) => {
      const box = document.createElement('details');
      box.className = `quest${q.complete ? ' finished' : ''}`;
      box.open = open;
      const summary = document.createElement('summary');
      summary.textContent = q.name;
      const body = document.createElement('div');
      for (const f of q.rows) {
        if (f.type === 'name' || !f.text) continue;
        const paragraph = document.createElement('p');
        const label = { questgiver: 'quests.giver', giver: 'quests.giver', coordinates: 'quests.where',
          reward: 'quests.reward' }[f.type];
        if (label) paragraph.className = 'info';
        // A quest's text may carry text codes, painted as in a dialog (the Mana client's quest details are a
        // BrowserBox too); the short facts under a label show without them.
        if (label) paragraph.textContent = t(label, { text: cleanText(f.text, data) });
        else {
          const painted = paintedText(f.text, false);
          if (painted.separator) { body.append(document.createElement('hr')); continue; }
          paragraph.append(...painted.nodes);
        }
        body.append(paragraph);
      }
      box.append(summary, body);
      return box;
    })];
  };
  $('quests-list').replaceChildren(...group(t('quests.inProgress'), ongoing, true),
    ...group(t('quests.finished'), list.filter((q) => q.complete), false));
}

function setUpQuests() {
  $('open-quests').addEventListener('click', () => openWindow('quests', drawQuests));
  $('close-quests').addEventListener('click', () => { $('quests').hidden = true; updateButtons(); });
}

/** An item's icon, on a canvas of its own. */
function createIcon(item) {
  const icon = document.createElement('canvas');
  icon.width = icon.height = 32;
  data.icon(item).then((image) => {
    if (!image) return;
    const [width, height] = imageSize(image);
    icon.getContext('2d').drawImage(image, (32 - width) / 2, (32 - height) / 2);
  });
  return icon;
}

/** Slot with an item's icon and, if there are several, how many. Used by the bag and the shop. */
function createSlot(item, amount, onSelect, classes = '') {
  const b = createButton('', onSelect, `item-slot${classes}`);
  b.append(createIcon(item));
  if (amount > 1) {
    const count = document.createElement('span');
    count.className = 'amount';
    count.textContent = amount;
    b.append(count);
  }
  return b;
}

function drawBag() {
  // Equipped items first; then in the order the server keeps them.
  const entries = [...world.inventory].sort(([ia, a], [ib, b]) => (b.equipped ? 1 : 0) - (a.equipped ? 1 : 0) || ia - ib);
  $('open-bag').textContent = entries.length ? t('hud.bagCount', { n: entries.length }) : t('hud.bag');
  if ($('bag').hidden) { hideItemTip(); return; }
  if (!world.inventory.has(selectedSlot)) selectedSlot = null;
  $('bag-empty').hidden = entries.length > 0;
  $('bag-slots').replaceChildren(...entries.map(([index, entry]) => {
    const name = data.item(entry.item).name;
    const b = createSlot(entry.item, entry.amount, () => { selectedSlot = index; drawBag(); },
      `${entry.equipped ? ' equipped' : ''}${index === selectedSlot ? ' selected' : ''}`);
    b.setAttribute('aria-label', `${name}${entry.amount > 1 ? ` × ${entry.amount}` : ''}${entry.equipped ? `, ${t('bag.equipped')}` : ''}`);
    if (entry.equipped) b.dataset.label = t('bag.equipped');
    b.dataset.index = index;
    return b;
  }));
  followItemTip();
  const entry = world.inventory.get(selectedSlot);
  $('bag-detail').hidden = !entry;
  if (!entry) return;
  const item = data.item(entry.item);
  const action = mainAction(selectedSlot);
  const index = selectedSlot;
  $('bag-item-name').textContent = item.name + (entry.amount > 1 ? ` × ${entry.amount}` : '');
  $('bag-item-description').textContent = item.description;
  drawFacts($('bag-item-facts'), entry.item);
  // The shortcut button: for what can be used or equipped, and for whatever is on the shortcut bar already.
  const onBar = shortcutBar.has(entry.item);
  const shortcut = (action || onBar)
    && createButton(t(onBar ? 'bag.removeShortcut' : 'bag.addShortcut'), () => toggleShortcut(entry.item), 'secondary');
  if (shortcut) shortcut.id = 'bag-shortcut';
  // The client's own matter too, also for a dead player (who may chat): the item's link in the chat field.
  const show = createButton(t('bag.showInChat'), () => showInChat(entry.item), 'secondary');
  show.id = 'bag-show-in-chat';
  // Dead, the items show and none can be used, equipped or dropped (the server refuses each): the buttons
  // stay, unavailable, with a line that says why. The shortcut button is the client's own matter.
  const dead = world.localPlayer.dead;
  const act = (text, run, className = '') => {
    const button = createButton(text, run, className);
    button.dataset.action = 'item';
    button.disabled = dead;
    return button;
  };
  $('bag-note').hidden = !dead;
  $('bag-note').textContent = dead ? t('bag.dead') : '';
  $('bag-buttons').replaceChildren(...[
    action && act(t(ITEM_ACTIONS[action].text), () => ITEM_ACTIONS[action].run(index)),
    shortcut,
    show,
    // An undroppable item has neither (the client data's drop="false", or the server refused in this session).
    !entry.equipped && world.canDrop(entry.item) && act(t('bag.drop'), () => world.dropItem(index, 1), 'secondary'),
    !entry.equipped && world.canDrop(entry.item) && entry.amount > 1
      && act(t('bag.dropAll'), () => world.dropItem(index, entry.amount), 'secondary'),
  ].filter(Boolean));
}

/** The bag's "Show in chat", as the Mana client's ChatWindow::addItemText: "[Name] " at the caret of the chat
 *  field, which becomes the item's link when the line goes (item-links.js). An item whose name finds another item
 *  first, or holds a bracket, goes in as its link itself, "@@id|Name@@", so the link is always to this item. */
function showInChat(id) {
  const name = data.item(id).name;
  const text = data.itemByName(name) === id && !/[[\]]/.test(name) ? `[${name}]` : `@@${id}|${name}@@`;
  if (panelInTheWay()) return;
  hideWindows();
  openChat();
  const field = $('chat-input');
  const caret = field.selectionStart ?? field.value.length;
  field.value = `${field.value.slice(0, caret)}${text} ${field.value.slice(caret)}`;
  field.setSelectionRange(caret + text.length + 1, caret + text.length + 1);
  recall = null;
}

// --- what an item does ----------------------------------------------------------------------------------
// The facts the Mana client's item popup shows (gui/itempopup.cpp, from resources/itemdb.cpp's fields[]): what
// a piece of equipment adds (attack, defence, stats), what it needs, what a usable item heals, the free text of
// its effect and its weight. They come from the client data through /index/items.json.

// The attributes whose value the Mana client shows with its sign (+2); the others are plain numbers.
const UNSIGNED_FACTS = new Set(['attack-range', 'level', 'req-str', 'req-agi', 'req-vit', 'req-int', 'req-dex', 'req-luk']);

/** What an item does, in order: [{name, value, text}], name being the client data's attribute, 'effect' or
 *  'weight'. A usable item that gives HP or mana says that it heals that much. */
function itemFacts(id) {
  const item = data.item(id);
  const facts = item.facts.map(([name, raw]) => {
    const value = UNSIGNED_FACTS.has(name) || /^[+-]/.test(raw) ? raw : `+${raw}`;
    const heals = item.type === 'usable' && (name === 'hp' || name === 'mp') && !value.startsWith('-');
    return { name, value, text: t(heals ? `item.heals.${name}` : `item.fact.${name}`, { value: heals ? raw.replace(/^\+/, '') : value }) };
  });
  if (item.effect) facts.push({ name: 'effect', value: item.effect, text: item.effect });
  if (item.weight) facts.push({ name: 'weight', value: String(item.weight), text: t('item.weight', { value: item.weight }) });
  return facts;
}

/** Puts an item's facts in a list of the page (the bag's or the shop's detail). */
function drawFacts(list, id) {
  list.replaceChildren(...itemFacts(id).map((fact) => {
    const li = document.createElement('li');
    li.textContent = fact.text;
    li.dataset.fact = fact.name;
    if (fact.value.startsWith('-')) li.className = 'minus';
    return li;
  }));
}

// What the bag's main button does with an item, which is also what its shortcut does.
const ITEM_ACTIONS = {
  use: { text: 'bag.use', run: (slot) => world.useItem(slot) },
  equip: { text: 'bag.equip', run: (slot) => world.equipItem(slot) },
  unequip: { text: 'bag.unequip', run: (slot) => world.unequipItem(slot) },
};

/** The main thing to do with what is in an inventory slot: 'use', 'equip', 'unequip', or null for nothing. */
function mainAction(slot) {
  const options = world.itemOptions(slot);
  return options.use ? 'use' : options.equip ? 'equip' : options.unequip ? 'unequip' : null;
}

// --- skills ----------------------------------------------------------------------------------------------
// The skills window, as the Mana client's (gui/skilldialog.cpp): a tab per <set> of skills.xml, each skill the
// character has with its icon, name, level and the description of the level reached, the skill points and the
// button that raises the skill picked. Unlike there: a focus skill a script activated is marked (the server says
// so and the Mana client skips it), a skill the server stops listing goes, and a skill whose data gives a spell's
// line (ManaPlus's invokeCmd) always shows, with a button that puts that spell on the shortcut bar. Under the
// skills, the spell shortcuts, and a field to write the line of another one. Without skills.xml, the Mana
// client's one skill, "basic", in one tab.

const skillsShown = { tab: 0, picked: new Map(), drawn: '' };   // the tab shown, the skill picked in each, what was drawn
const testSkillTexts = new Map();    // the test API's names and descriptions in place of the data's
let testSkillSetNames = null;        // the test API's names of the skill sets in place of the data's
let testRealSkills = null;           // the game's skills while the test API shows another data's
const FALLBACK_SKILL = 1;            // the Mana client's skill without skills.xml (loadSkills, for tmwAthena)

/** Whether the client data describes skills: the skills window's button shows only then, as the Mana client's. */
function skillsDescribed() { return !!data && data.skillsRead && data.skillSets.some((set) => set.skills.length); }

/** The tabs of the skills window: [{name, ids}]. */
function skillTabs() {
  if (!data.skillsRead || !data.skillSets.length) return [{ name: t('skills.fallbackTab'), ids: [FALLBACK_SKILL] }];
  return data.skillSets.map((set, i) => ({ name: testSkillSetNames?.[i] || set.name || t('skills.setName', { n: i + 1 }),
    ids: set.skills }));
}

/** The rows of a tab: the skills the server lists, and the spells of the data; each with what it shows. */
function skillRows(tab) {
  const rows = [];
  for (const id of tab.ids) {
    const known = world.skills.known.get(id);
    const skill = data.skills.get(id);
    const fallback = !skill && id === FALLBACK_SKILL && !data.skillsRead;
    if (!known && !skill?.spellLine && !fallback) continue;     // level 0 and not raisable: hidden, as there
    const level = known ? known.level : 0;
    const entry = { name: fallback ? 'basic' : null, icon: null, description: '', ...(skill ? data.skillLevel(id, level) : {}),
      ...(testSkillTexts.get(id) || {}) };
    rows.push({ id, level, name: entry.name || t('skills.unnamed', { id }), icon: entry.icon, description: entry.description,
      focus: world.skills.isFocus(known), active: world.skills.isActive(known), spellLine: skill?.spellLine || null });
  }
  return rows;
}

/** A skill's icon (a picture of the data, such as graphics/skills/…), on a canvas of its own. */
function createSkillIcon(path) {
  const icon = document.createElement('canvas');
  icon.width = icon.height = 32;
  if (path) {
    resources.dyedImage(path, '').then((image) => {
      if (!image) return;
      const [width, height] = imageSize(image);
      const scale = Math.min(1, 32 / Math.max(width, height));
      icon.getContext('2d').drawImage(image, (32 - width * scale) / 2, (32 - height * scale) / 2, width * scale, height * scale);
      icon.dataset.drawn = '1';
    }).catch(() => null);
  }
  return icon;
}

/** The icon of a spell shortcut: the one of the skill that gave it, if any. */
function spellIcon(spell) {
  const skill = spell.skill !== null ? data.skills.get(spell.skill) : null;
  return skill ? [...skill.levels.values()].find((entry) => entry.icon)?.icon || null : null;
}

function drawSkills() {
  if ($('skills').hidden || !world) return;
  const tabs = skillTabs();
  skillsShown.tab = Math.min(skillsShown.tab, tabs.length - 1);
  const tab = tabs[skillsShown.tab];
  const rows = skillRows(tab);
  if (!rows.some((row) => row.id === skillsShown.picked.get(skillsShown.tab))) skillsShown.picked.delete(skillsShown.tab);
  const picked = skillsShown.picked.get(skillsShown.tab) ?? null;
  const spells = shortcutBar ? shortcutBar.spells : [];
  const drawn = JSON.stringify([tabs.map((x) => x.name), skillsShown.tab, rows, picked, spells, currentLanguage()]);
  if (drawn !== skillsShown.drawn) {
    skillsShown.drawn = drawn;
    $('skills-tabs').replaceChildren(...tabs.map((x, i) => {
      const b = createButton(x.name, () => { skillsShown.tab = i; drawSkills(); });
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(i === skillsShown.tab));
      return b;
    }));
    showSkillTab();
    $('skills-empty').hidden = rows.length > 0;
    $('skills-empty').textContent = t('skills.empty');
    $('skills-list').replaceChildren(...rows.map((row) => {
      const div = document.createElement('div');
      div.className = `skill-row${row.id === picked ? ' selected' : ''}${row.active ? ' active' : ''}`;
      div.dataset.skill = row.id;
      const pick = createButton('', () => { skillsShown.picked.set(skillsShown.tab, row.id); drawSkills(); }, 'skill-pick');
      pick.setAttribute('aria-pressed', String(row.id === picked));
      const text = document.createElement('span');
      text.className = 'skill-text';
      const name = document.createElement('strong');
      name.textContent = row.name;
      text.append(name);
      if (row.description) {
        const description = document.createElement('small');
        description.textContent = row.description;
        text.append(description);
      }
      const level = document.createElement('span');
      level.className = 'skill-level';
      level.textContent = row.level ? t('skills.level', { n: row.level }) : '';
      pick.append(createSkillIcon(row.icon), text, level);
      if (row.active) {
        const mark = document.createElement('span');
        mark.className = 'skill-active';
        mark.textContent = t('skills.active');
        text.append(mark);
      }
      pick.setAttribute('aria-label', [row.name, row.level ? t('skills.level', { n: row.level }) : '',
        row.active ? t('skills.active') : '', row.description].filter(Boolean).join('. '));
      div.append(pick);
      if (row.spellLine) {
        const spell = { spell: row.spellLine, skill: row.id };
        const on = !!shortcutBar && shortcutBar.has(spell);
        const toggle = createButton(t(on ? 'spells.onBar' : 'spells.put'), () => toggleSpellShortcut(spell), 'skill-shortcut');
        toggle.setAttribute('aria-pressed', String(on));
        toggle.setAttribute('aria-label', t(on ? 'spells.removeNamed' : 'spells.putNamed', { name: row.name }));
        div.append(toggle);
      }
      return div;
    }));
    $('spell-shortcuts').replaceChildren(...spells.map((spell) => {
      const li = document.createElement('li');
      const line = document.createElement('code');
      line.textContent = spell.spell;
      const remove = createButton('✕', () => toggleSpellShortcut(spell));
      remove.setAttribute('aria-label', t('spells.removeNamed', { name: spell.spell }));
      li.append(line, remove);
      return li;
    }));
    $('spell-none').hidden = spells.length > 0;
  }
  $('skills-job').textContent = t('skills.jobLevel', { n: world.status.jobLevel });
  $('skills-points').textContent = t('skills.points', { n: world.skills.points });
  const raise = $('skills-raise');
  raise.disabled = picked === null || !world.skills.canRaise(picked);
  const known = picked !== null ? world.skills.known.get(picked) : null;
  // A skill the server lets raise says what that costs (its level), also while the points do not reach.
  const raisable = !!known && known.canRaise && known.level > 0;
  raise.textContent = raisable ? t('skills.raiseCost', { n: known.level }) : t('skills.raise');
  raise.setAttribute('aria-label', known ? t('skills.raiseNamed', { name: rows.find((row) => row.id === picked).name, n: known.level })
    : t('skills.raise'));
}

/** The skills window just opened: drawn, with the tab shown in view. */
function openedSkills() {
  drawSkills();
  showSkillTab();
}

/** Keeps the tab shown in view in the row of tabs, and marks the sides with more tabs out of view. */
function showSkillTab() {
  const strip = $('skills-tabs');
  const shown = strip.children[skillsShown.tab];
  if (shown && strip.clientWidth) {
    const row = strip.getBoundingClientRect();
    const tab = shown.getBoundingClientRect();
    if (tab.left < row.left) strip.scrollLeft -= Math.ceil(row.left - tab.left);
    else if (tab.right > row.right) strip.scrollLeft += Math.ceil(tab.right - row.right);
  }
  markSkillTabs();
}

function markSkillTabs() {
  const strip = $('skills-tabs');
  strip.classList.toggle('more-left', strip.scrollLeft > 1);
  strip.classList.toggle('more-right', strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1);
}

/** Puts a spell on the shortcut bar, or takes it off if it is there. */
function toggleSpellShortcut(spell) {
  if (!shortcutBar) return;
  if (shortcutBar.has(spell)) shortcutBar.remove(spell);
  else { startPlaceChoice(spell); return; }
  drawHud();
  drawSkills();
}

/** The line written in the skills window becomes a spell shortcut. */
function addWrittenSpell() {
  const line = $('spell-line').value.replace(/\s+/g, ' ').trim();
  if (!line || !shortcutBar) return;
  // A chat command would go out as a line for everyone around: the chat field is where it runs.
  if (isChatCommand(line)) { showNotice(t('spells.command')); return; }
  if (shortcutBar.has({ spell: line })) { showNotice(t('spells.already')); return; }
  // Once placed, the field is emptied for the next one; a choice cancelled leaves the line written.
  startPlaceChoice({ spell: line, skill: null }, () => { $('spell-line').value = ''; });
}

function setUpSkills() {
  $('skills-tabs').addEventListener('scroll', markSkillTabs, { passive: true });
  $('open-skills').addEventListener('click', () => { if (world && !panelInTheWay()) openWindow('skills', openedSkills); });
  $('close-skills').addEventListener('click', () => { $('skills').hidden = true; updateButtons(); });
  $('skills-raise').addEventListener('click', () => {
    const picked = skillsShown.picked.get(skillsShown.tab);
    if (picked !== undefined) world.skills.raise(picked);
  });
  $('spell-form').addEventListener('submit', (e) => { e.preventDefault(); addWrittenSpell(); });
}

// --- shortcut bar ----------------------------------------------------------------------------------------
// A row of the HUD with the items the player put there from the bag. Tapping a shortcut does what the bag's
// main button would do for its item: use it, equip it, or unequip it if it is worn. As in the Mana client
// (itemshortcut.cpp, itemshortcutcontainer.cpp) a shortcut is set to an item, not to a slot, and stays set,
// dimmed, when the character has none left; and it keeps its place and its number key when another one is
// removed. The bar shows only while it has shortcuts, and an empty place only before a shortcut.

let shortcutsDrawn = '';         // what the bar shows: it is rebuilt only when this changes

/** A shortcut's item against the inventory: how many there are, whether one is worn, and what a tap does. A
 *  spell shortcut: its line, and the name it shows (its line, with the target's mark as the word for it). */
function shortcutState(item) {
  if (item && typeof item === 'object') {
    return { spell: item.spell, skill: item.skill, name: item.spell.split('<TARGET>').join(t('spells.target')),
      icon: spellIcon(item) };
  }
  let amount = 0, first = null, worn = null;
  for (const [slot, entry] of world.inventory) {
    if (entry.item !== item) continue;
    amount += entry.amount;
    if (first === null) first = slot;
    if (entry.equipped && worn === null) worn = slot;
  }
  const info = data.item(item);
  // With several pieces of the same equipment, the one that is worn is the one a tap takes off.
  const slot = worn !== null ? worn : first;
  const action = slot === null ? null : mainAction(slot);
  const held = slot === null ? null : world.inventory.get(slot);
  return {
    item, name: info.name, amount, equipped: worn !== null, slot, action,
    usable: held ? action === 'use' : info.type === 'usable',
    stacks: held ? !held.isEquipment : !info.type.startsWith('equip'),
  };
}

/** How many places of the shortcut bar show: all twelve on a wide screen, the first five on a narrow phone. The
 *  others keep their shortcuts, and show again on a wide screen. */
function shownPlaces() { return WIDE_SCREEN.matches ? SHORTCUTS : PHONE_SHORTCUTS; }

/** How many places are drawn: up to the last shortcut among those on screen (0: no bar). */
function shownLength() {
  if (!shortcutBar) return 0;
  let length = Math.min(shortcutBar.length, shownPlaces());
  while (length && shortcutBar.places[length - 1] === null) length--;
  return length;
}

function drawShortcuts() {
  const bar = $('shortcut-bar');
  if (!shortcutBar) return;
  // While a place is chosen, every place on screen shows, and each one takes the shortcut.
  const choosing = placeChoice ? (placeChoice.dragging ? 'dragging' : 'choosing') : '';
  const states = shortcutBar.places.slice(0, choosing ? shownPlaces() : shownLength())
    .map((item) => (item === null ? null : shortcutState(item)));
  const drawn = JSON.stringify([states.map((s) => s && (s.spell ? [s.spell, s.icon] : [s.item, s.amount, s.equipped, s.stacks])),
    currentLanguage(), choosing]);
  if (drawn !== shortcutsDrawn) {
    shortcutsDrawn = drawn;
    bar.replaceChildren(...states.map((state, place) => {
      if (!state && choosing) {
        const b = createButton('', () => endPlaceChoice(place), 'shortcut empty');
        b.dataset.place = place;
        b.dataset.key = SHORTCUT_KEYS[place];
        b.setAttribute('aria-label', t('shortcuts.emptyPlace', { n: place + 1 }));
        b.dataset.number = place + 1;
        return b;
      }
      if (!state) {
        // An empty place before a shortcut: it only keeps the later ones where they were.
        const gap = document.createElement('div');
        gap.className = 'shortcut empty';
        gap.dataset.place = place;
        gap.dataset.key = SHORTCUT_KEYS[place];
        gap.setAttribute('aria-hidden', 'true');
        return gap;
      }
      if (state.spell) {
        // A spell: the icon of the skill that gave it, or else its first word.
        const b = createButton('', () => (placeChoice ? endPlaceChoice(place) : triggerShortcut(place)), 'shortcut spell');
        if (state.icon) b.append(createSkillIcon(state.icon));
        else {
          const word = document.createElement('span');
          word.className = 'spell-word';
          word.textContent = state.spell.split(' ')[0];
          b.append(word);
        }
        b.dataset.place = place;
        b.dataset.key = SHORTCUT_KEYS[place];
        b.setAttribute('aria-label', choosing ? t('shortcuts.replace', { n: place + 1, name: state.name })
          : t('shortcuts.spell', { n: place + 1, line: state.name }));
        b.dataset.tip = state.name;
        b.setAttribute('aria-keyshortcuts', SHORTCUT_KEYS[place]);
        b.addEventListener('contextmenu', (e) => e.preventDefault());
        return b;
      }
      const b = createButton('', () => (placeChoice ? endPlaceChoice(place) : triggerShortcut(place)),
        `shortcut${state.amount ? '' : ' out'}${state.equipped ? ' equipped' : ''}`);
      b.append(createIcon(state.item));
      // The amount, for what stacks; and always a 0 for what ran out.
      if (state.stacks || state.amount !== 1) {
        const count = document.createElement('span');
        count.className = 'amount';
        count.textContent = state.amount;
        b.append(count);
      }
      if (state.equipped) b.dataset.label = t('bag.equipped');
      b.dataset.tip = state.name;
      b.setAttribute('aria-keyshortcuts', SHORTCUT_KEYS[place]);
      b.dataset.place = place;
      b.dataset.key = SHORTCUT_KEYS[place];
      b.setAttribute('aria-label', choosing ? t('shortcuts.replace', { n: place + 1, name: state.name })
        : t('shortcuts.shortcut', { n: place + 1, name: state.name, amount: state.amount })
        + (state.equipped ? `, ${t('bag.equipped')}` : ''));
      // A long touch is no gesture here: without this, a phone would answer it with its own menu.
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      return b;
    }));
  }
  updateButtons();
}

/** What a tap on a shortcut, or the number key of its place, does. An empty place does nothing. */
function triggerShortcut(place) {
  const item = shortcutBar.places[place];
  if (item == null) return;
  // A spell is cast as typing it would be (a dead player may chat; the script decides): only the player's tap
  // or key sends it, never sooner than the server takes a chat line.
  if (typeof item === 'object') { world.castSpell(item.spell); return; }
  const state = shortcutState(item);
  if (state.amount && deadRefusal()) return;
  // Out of the item, the bag no longer shows it: the notice is where the shortcut can be removed.
  if (!state.amount) {
    showNotice(t('shortcuts.out', { name: state.name }),
      { text: t('shortcuts.remove'), run: () => removeShortcut(item) });
  } else if (state.action) ITEM_ACTIONS[state.action].run(state.slot);
}

function removeShortcut(item) {
  if (!shortcutBar.remove(item)) return;
  showNotice(t('shortcuts.removed', { name: data.item(item).name }));
  drawHud();
}

/** The bag's shortcut button: the place choice for the item, or removes it if it is on the bar. */
function toggleShortcut(item) {
  if (shortcutBar.has(item)) shortcutBar.remove(item);
  else { startPlaceChoice(item); return; }
  drawHud();
}

// --- place choice -------------------------------------------------------------------------------------------
// Where an item or a spell asked onto the shortcut bar goes is the player's choice, as dragging it onto a place of
// the Mana client's shortcut window is: the windows step aside, the bar shows every place on screen, the empty
// ones too, under a line that names what is placed, and a tap on a place or its number key puts it there, in
// place of whatever it held. Escape, Cancel or a tap anywhere else puts nothing. Either way the windows come back
// as they were, and the keyboard's focus to where it was. While an item is dragged the bar shows the same way,
// over the windows, without the line (dragging, below).

let placeChoice = null;    // {shortcut, done, reopen: the windows to show again, focus: the id that had the focus}
                           // or, while an item is dragged, {shortcut, dragging: true}

/** What a shortcut is called on the place choice's line: an item's name, or a spell's line as the bar names it. */
function shortcutName(shortcut) {
  return typeof shortcut === 'object' ? shortcut.spell.split('<TARGET>').join(t('spells.target')) : data.item(shortcut).name;
}

/** Asks the player where an item (its id) or a spell ({spell, skill}) goes; done() runs once it is placed. */
function startPlaceChoice(shortcut, done = null) {
  if (!shortcutBar || !world) return;
  const reopen = WINDOWS.filter((id) => !$(id).hidden);
  const focus = document.activeElement && document.activeElement !== document.body ? document.activeElement.id || null : null;
  closeLinkCard();
  for (const id of WINDOWS) $(id).hidden = true;
  placeChoice = { shortcut, done, reopen, focus };
  $('place-choice-text').textContent = t('shortcuts.choose', { name: shortcutName(shortcut) });
  $('place-choice-text').title = $('place-choice-text').textContent;
  $('place-choice').hidden = false;
  drawShortcuts();
  updateButtons();
  $('shortcut-bar').querySelector('[data-place]')?.focus({ preventScroll: true });
}

/** Ends the place choice: the shortcut goes to `place`, or nowhere with null; the windows come back. */
function endPlaceChoice(place) {
  const choice = placeChoice;
  if (!choice || choice.dragging) return;
  placeChoice = null;
  $('place-choice').hidden = true;
  if (place !== null && shortcutBar.put(choice.shortcut, place) && choice.done) choice.done();
  if (!panelInTheWay() && $('chat').hidden) for (const id of choice.reopen) $(id).hidden = false;
  drawHud();
  updateButtons();
  if (!$('skills').hidden) drawSkills();
  if (choice.focus && $(choice.focus) && !$(choice.focus).closest('[hidden]')) $(choice.focus).focus({ preventScroll: true });
}

/** A place choice that something else took over (a dialog, the chat, a window opened by key) ends, putting nothing
 *  and opening nothing again. */
function placeChoiceTakenOver() {
  if (!placeChoice || placeChoice.dragging) return;
  const taken = !$('dialog').hidden || !$('chat').hidden || !$('shop').hidden || !$('trade').hidden
    || !$('storage').hidden || !$('overlay').hidden || WINDOWS.some((id) => !$(id).hidden);
  if (!taken) return;
  placeChoice = null;
  $('place-choice').hidden = true;
  drawShortcuts();
}

/** The keys of the place choice: a number key, - or = puts the shortcut on that place, Escape puts it nowhere.
 *  Returns whether the key was the choice's. */
function placeChoiceKeys(e, key) {
  if (!placeChoice || placeChoice.dragging) return false;
  if (key === 'escape') { if (!e.repeat) endPlaceChoice(null); return true; }
  // Enter and Space on the place with the focus choose it, whether or not the focus shows (a choice begun by a tap
  // puts it on the first place).
  const focused = document.activeElement?.closest?.('#shortcut-bar [data-place]');
  if ((key === 'enter' || key === ' ') && focused) {
    if (!e.repeat) endPlaceChoice(Number(focused.dataset.place));
    return true;
  }
  const place = SHORTCUT_KEYS.indexOf(key);
  if (place >= 0 && place < shownPlaces()) { if (!e.repeat) endPlaceChoice(place); return true; }
  return false;
}

function setUpPlaceChoice() {
  $('place-choice-cancel').addEventListener('click', () => endPlaceChoice(null));
  // A tap anywhere but the bar and the line: nothing is placed, and the tap does nothing else (no walk).
  $('place-choice').addEventListener('click', (e) => { if (e.target === $('place-choice')) endPlaceChoice(null); });
}

// --- equipment window --------------------------------------------------------------------------------------
// As the Mana client's (gui/equipmentwindow.cpp): the local player drawn among a box per equipment slot
// (equipment.js); a two-handed weapon also shows, faded, in the shield's box, and tapping that one is tapping the
// weapon. Any box opens its equipment choice (the Mana client has no such list: there one drags from the
// inventory, which a phone cannot, and its item popup shows an item's facts without comparing them): what the box
// holds first, marked equipped, with its facts; then what the bag holds that goes there, each with its
// differences against everything equipping it would unequip (equipment.js, takenOff and differences). A row
// tapped is selected and shows its button under it: Put on, or Take off for the one equipped. The client names
// no best item. On a computer, an item dragged from the bag onto the window is equipped, and one dragged out of a
// box is unequipped, as there. A narrow phone shows the boxes in a compact grid beside a small figure; a wide
// screen, around it, as the Mana client places them.

let equipmentChoice = null;        // the equipment slot whose choice shows, or null
let equipmentSelected = null;      // the inventory slot of the row selected in the choice, or null
let equipmentDrawn = '';           // what the boxes and the choice show: they are made anew only when it changes

/** What the boxes show now: equipment.js's boxes, each with the item's id. */
function equipmentState() {
  return equipmentBoxes(world.inventory).map((box) => ({ ...box, item: box.entry ? box.entry.item : 0,
    amount: box.entry ? box.entry.amount : 0 }));
}

function slotName(slot) { return t(`equipment.slot.${slot}`); }

/** A fact's name with its value, as the item facts say it ("Defense +3", "Weight 40"). */
function factText(fact, value) {
  return fact === 'weight' ? t('item.weight', { value }) : t(`item.fact.${fact}`, { value });
}

/** An item as differences() takes it: its facts and weight from the client data. */
function comparedItem(id) {
  const item = data.item(id);
  return { facts: item.facts, weight: item.weight };
}

/** What equipping the item of an inventory slot would change: its differences against everything it would
 *  unequip, each with its text (▲ or ▼, the fact and the signed difference, with its % for a percent; a value that
 *  is no number as written, or "without" it) and its words for a screen reader; and the inventory slots it would
 *  unequip. */
function equipDifferences(inventorySlot) {
  const entry = world.inventory.get(inventorySlot);
  const removed = takenOff(world.inventory, entry.positions).filter((s) => s !== inventorySlot);
  const found = differences(comparedItem(entry.item), removed.map((s) => comparedItem(world.inventory.get(s).item)))
    .map((d) => {
      if (d.better === null) {
        const shown = factText(d.fact, d.values.join(', '));
        const text = d.without ? t('equipment.without', { fact: shown }) : shown;
        return { ...d, text, words: t('equipment.changes', { difference: text }) };
      }
      const plain = factText(d.fact, `${d.difference > 0 ? '+' : ''}${d.difference}${d.unit}`);
      return { ...d, text: `${d.better ? '▲' : '▼'} ${plain}`,
        words: t(d.better ? 'equipment.better' : 'equipment.worse', { difference: plain }) };
    });
  return { differences: found, removed };
}

/** The level the client data asks of an item, when the local player does not have it: its text, or ''. The
 *  server also refuses an item of the other gender, which the client data does not say. */
function unmetLevel(id) {
  const raw = data.item(id).facts.find(([name]) => name === 'level')?.[1];
  const level = factNumber(raw);
  return level !== null && level > (world.status.level || 0) ? t('item.fact.level', { value: raw }) : '';
}

/** The rows of a slot's equipment choice: what the box holds first, then what fits it, in the inventory's
 *  order. Each {inventorySlot, item, name, equipped, facts (of the one equipped), differences, also (the names
 *  of what else equipping it unequips), reason (a level not reached), label (its accessible name)}. */
function choiceRows(slot) {
  const box = equipmentState().find((b) => b.slot === slot);
  const rows = [];
  if (box.entry) {
    // Everything its item card showed: its description and all its facts (what it needs, its effect, its weight).
    const { name, description } = data.item(box.item);
    const facts = itemFacts(box.item).map((f) => f.text);
    rows.push({ inventorySlot: box.inventorySlot, item: box.item, amount: box.amount, name, equipped: true, facts,
      description, differences: [], also: [], reason: '',
      label: [name, t('bag.equipped'), description, ...facts].filter(Boolean).join(', ') });
  }
  for (const inventorySlot of fitting(world.inventory, slot)) {
    const entry = world.inventory.get(inventorySlot);
    const name = data.item(entry.item).name;
    const { differences: found, removed } = equipDifferences(inventorySlot);
    const also = removed.filter((s) => s !== box.inventorySlot).map((s) => data.item(world.inventory.get(s).item).name);
    const reason = unmetLevel(entry.item);
    const said = found.length ? found.map((d) => d.words) : [t('equipment.noDifference')];
    rows.push({ inventorySlot, item: entry.item, amount: entry.amount, name, equipped: false, facts: [],
      description: '', differences: found, also, reason,
      label: [name, reason, ...said, also.length ? t('equipment.also', { names: also.join(', ') }) : ''].filter(Boolean).join(', ') });
  }
  return rows;
}

/** A row's differences or facts, as chips. */
function chipList(row) {
  const list = document.createElement('span');
  list.className = 'differences';
  if (row.equipped) {
    list.append(...row.facts.map((text) => Object.assign(document.createElement('span'), { className: 'difference', textContent: text })));
  } else if (!row.differences.length) {
    list.append(Object.assign(document.createElement('span'), { className: 'difference none', textContent: t('equipment.noDifference') }));
  } else {
    list.append(...row.differences.map((d) => {
      const chip = document.createElement('span');
      chip.className = `difference ${d.better === null ? 'unclear' : d.better ? 'better' : 'worse'}`;
      chip.dataset.fact = d.fact;
      chip.textContent = d.text;
      return chip;
    }));
  }
  return list;
}

function drawEquipment() {
  if ($('equipment').hidden || !world) return;
  const boxes = equipmentState();
  const rows = equipmentChoice ? choiceRows(equipmentChoice) : null;
  if (rows && !rows.some((row) => row.inventorySlot === equipmentSelected)) equipmentSelected = null;
  const dead = world.localPlayer.dead;
  const drawn = JSON.stringify([boxes.map((b) => [b.slot, b.item, b.amount, b.blocked]), equipmentChoice, equipmentSelected,
    rows, currentLanguage(), dead]);
  if (drawn === equipmentDrawn) return;
  equipmentDrawn = drawn;
  for (const element of [...$('equipment-boxes').querySelectorAll('.equipment-box')]) element.remove();
  $('equipment-boxes').append(...boxes.map((box) => {
    const b = createButton('', () => tapEquipmentBox(box.slot), `equipment-box${box.item ? ' filled' : ''}${box.blocked ? ' blocked' : ''}${equipmentChoice === box.slot ? ' selected' : ''}`);
    b.dataset.slot = box.slot;
    b.style.gridArea = box.slot;
    if (box.item) {
      b.append(createIcon(box.item));
      if (box.slot === 'ammunition') {
        const count = document.createElement('span');
        count.className = 'amount';
        count.textContent = box.amount;
        b.append(count);
      }
      const name = data.item(box.item).name;
      b.title = `${slotName(box.slot)}: ${name}`;
      b.setAttribute('aria-label', box.blocked ? t('equipment.blocked', { slot: slotName(box.slot), name })
        : box.slot === 'ammunition' ? t('equipment.boxAmount', { slot: slotName(box.slot), name, amount: box.amount })
          : t('equipment.box', { slot: slotName(box.slot), name }));
    } else {
      const label = document.createElement('span');
      label.className = 'equipment-slot-name';
      label.textContent = t(`equipment.short.${box.slot}`);     // a name short enough for the box
      b.append(label);
      b.setAttribute('aria-label', t('equipment.boxEmpty', { slot: slotName(box.slot) }));
    }
    b.setAttribute('aria-expanded', String(equipmentChoice === box.slot));
    b.setAttribute('aria-controls', 'equipment-choice');
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    return b;
  }));
  $('equipment-choice').hidden = !rows;
  if (!rows) return;
  // A row that had the keyboard's focus keeps it when the rows are made anew.
  const focused = document.activeElement?.closest?.('#equipment-choice-items .equipment-choice-item')?.dataset.index;
  const candidates = rows.filter((row) => !row.equipped).length;
  $('equipment-choice-title').textContent = t('equipment.choice', { slot: slotName(equipmentChoice) });
  $('equipment-choice-none').hidden = candidates > 0;
  $('equipment-choice-none').textContent = t(rows.length ? 'equipment.choiceNoneElse' : 'equipment.choiceNone');
  $('equipment-choice-items').replaceChildren(...rows.map((row) => {
    const selected = row.inventorySlot === equipmentSelected;
    const holder = document.createElement('div');
    holder.className = 'equipment-choice-row';
    const b = createSlot(row.item, row.equipped && equipmentChoice === 'ammunition' ? row.amount : 0,
      () => selectEquipmentRow(row.inventorySlot),
      ` equipment-choice-item${row.equipped ? ' equipped' : ''}${row.reason ? ' unmet' : ''}${selected ? ' selected' : ''}`);
    const text = document.createElement('span');
    text.className = 'equipment-choice-text';
    const name = document.createElement('span');
    name.className = 'equipment-choice-name';
    name.textContent = row.name;
    text.append(name);
    if (row.equipped) text.append(Object.assign(document.createElement('span'), { className: 'equipment-choice-mark', textContent: t('bag.equipped') }));
    if (row.description) text.append(Object.assign(document.createElement('span'), { className: 'equipment-choice-note', textContent: row.description }));
    if (row.reason) text.append(Object.assign(document.createElement('span'), { className: 'equipment-choice-note', textContent: row.reason }));
    if (row.also.length) {
      text.append(Object.assign(document.createElement('span'), { className: 'equipment-choice-note',
        textContent: t('equipment.also', { names: row.also.join(', ') }) }));
    }
    text.append(chipList(row));
    b.append(text);
    b.dataset.index = row.inventorySlot;
    b.setAttribute('aria-label', row.label);
    b.setAttribute('aria-expanded', String(selected));
    holder.append(b);
    if (selected) {
      const action = createButton(t(row.equipped ? 'equipment.takeOff' : 'equipment.putOn', { name: row.name }),
        () => equipmentRowAction(row.inventorySlot, row.equipped));
      action.id = 'equipment-choice-action';
      action.disabled = dead || !!row.reason;
      b.setAttribute('aria-controls', action.id);
      holder.append(action);
    }
    return holder;
  }));
  if (focused !== undefined) $('equipment-choice-items').querySelector(`.equipment-choice-item[data-index="${focused}"]`)?.focus({ preventScroll: true });
}

/** A tap on a box: its equipment choice, or, tapped again, none. */
function tapEquipmentBox(slot) {
  equipmentChoice = equipmentChoice === slot ? null : slot;
  equipmentSelected = null;
  drawEquipment();
  if (equipmentChoice) $('equipment-choice').scrollIntoView({ block: 'nearest' });
}

/** A row of the choice tapped: it is selected, its button shows under it (a second tap leaves it so). */
function selectEquipmentRow(inventorySlot) {
  equipmentSelected = inventorySlot;
  drawEquipment();
  $('equipment-choice-action')?.scrollIntoView({ block: 'nearest' });
}

/** The selected row's button: Put on equips its item, Take off unequips the one equipped; the choice closes. */
function equipmentRowAction(inventorySlot, equipped) {
  if (deadRefusal()) return;
  if (equipped) world.unequipItem(inventorySlot);
  else world.equipItem(inventorySlot);
  equipmentChoice = null;
  equipmentSelected = null;
  drawEquipment();
}

/** The arrow keys go from row to row of the choice (and walk no one). */
function equipmentChoiceKeys(e) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const rows = [...$('equipment-choice-items').querySelectorAll('.equipment-choice-item')];
  const at = rows.indexOf(document.activeElement);
  if (at < 0) return;
  e.preventDefault();
  e.stopPropagation();
  rows[Math.min(rows.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
}

/** The local player in the equipment window, as it stands and faces now (the Mana client's PlayerBox), as large
 *  as whole pixels allow: the canvas takes the room the equipment boxes leave it, with a pixel for each of the
 *  screen's, and what the local player paints standing, walking or sitting (its hat, the weapon in its hand),
 *  with FIGURE_ROOM around, is drawn in its middle enlarged by the most whole pixels that fit. One size while it
 *  moves; what an attack swings past that has the rest of the canvas. */
function drawEquipmentPreview() {
  const preview = $('equipment-preview'), me = world.localPlayer;
  const dpr = window.devicePixelRatio || 1;
  const width = Math.max(1, Math.round(preview.clientWidth * dpr)), height = Math.max(1, Math.round(preview.clientHeight * dpr));
  if (preview.width !== width || preview.height !== height) { preview.width = width; preview.height = height; }
  const c = preview.getContext('2d', PREVIEW_CONTEXT);
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, width, height);
  equipmentFigure = null;
  const painted = me.sprite ? me.paintedBox(FIGURE_ACTIONS) : null;
  if (!painted) return;
  const box = { left: painted.left - FIGURE_ROOM, top: painted.top - FIGURE_ROOM, right: painted.right + FIGURE_ROOM, bottom: painted.bottom + FIGURE_ROOM };
  const boxWidth = box.right - box.left, boxHeight = box.bottom - box.top;
  const scale = Math.max(1, Math.floor(Math.min(width / boxWidth, height / boxHeight)));
  c.imageSmoothingEnabled = false;
  const x = Math.floor((width - boxWidth * scale) / 2) - (box.left + Math.round(me.px)) * scale;
  const y = Math.floor((height - boxHeight * scale) / 2) - (box.top + Math.round(me.py)) * scale;
  c.setTransform(scale, 0, 0, scale, x, y);
  me.draw(c);
  c.setTransform(1, 0, 0, 1, 0, 0);
  equipmentFigure = { scale, box: { width: boxWidth, height: boxHeight }, room: { width, height } };
}

function setUpEquipment() {
  $('open-equipment').addEventListener('click', () => { if (world && !panelInTheWay()) openWindow('equipment', openedEquipment); });
  $('close-equipment').addEventListener('click', () => {
    $('equipment').hidden = true;
    equipmentChoice = null;
    equipmentSelected = null;
    updateButtons();
  });
  $('equipment-outfits').addEventListener('click', () => openWindow('outfits', drawOutfits));
  $('equipment-choice-items').addEventListener('keydown', equipmentChoiceKeys);
  $('equipment-preview').width = $('equipment-preview').height = PREVIEW_SIZE;
  // A screen that becomes narrow (a phone turned upright): five places of the bar, and the bag no longer beside.
  // A screen that changes (a phone turned, a window resized) may no longer have room for the bag beside a window,
  // nor show the same places of the bar: what shows is decided again.
  const changed = () => {
    if (!world) return;
    if (!BESIDE_ROOM.matches && !$('bag').hidden && BESIDE_BAG.some((id) => !$(id).hidden)) $('bag').hidden = true;
    drawHud();
    updateButtons();
  };
  WIDE_SCREEN.addEventListener('change', changed);
  BESIDE_ROOM.addEventListener('change', changed);
  window.addEventListener('resize', () => { if (world) updateButtons(); });
}

function openedEquipment() {
  equipmentChoice = null;
  equipmentSelected = null;
  equipmentDrawn = '';
  drawEquipment();
}

// --- outfits -----------------------------------------------------------------------------------------------
// As the Mana client's outfit window (gui/outfitwindow.cpp): one outfit at a time, 1 to 15 going round, its
// items, "Unequip first" and the button that puts it on; Right Ctrl with 1 to 0, -, =, Backspace, Insert or Home
// puts on the outfits 1 to 15 from anywhere. There items come in by dragging them from the inventory; here also
// by "Add", which lists what the bag holds that can be worn, and by "Take what I wear", which makes the outfit
// what is worn now. An item of the outfit tapped opens its card with "Take out of the outfit" (the Mana client
// takes it out when it is dragged away). Kept per account and server (outfits.js).

let outfits = null;                // the account's outfits (outfits.js), for the server played
let outfitShown = 1;               // the number of the outfit the window shows
let outfitAdding = false;          // the list of what can be added shows
let outfitsDrawn = '';

/** The item ids the bag holds that can be worn, once each, in the inventory's order. */
function wearableCarried() {
  const ids = [];
  for (const [, entry] of [...world.inventory].sort(([a], [b]) => a - b)) {
    if (wearable(entry) && !ids.includes(entry.item)) ids.push(entry.item);
  }
  return ids;
}

function carriedEntry(item) {
  let found = null;
  for (const entry of world.inventory.values()) {
    if (entry.item !== item) continue;
    if (!found) found = { amount: 0, equipped: false };
    found.amount += entry.amount;
    found.equipped ||= !!entry.equipped;
  }
  return found;
}

function drawOutfits() {
  if ($('outfits').hidden || !world || !outfits) return;
  const outfit = outfits.get(outfitShown);
  const adding = outfitAdding ? wearableCarried().filter((id) => !outfit.items.includes(id)) : null;
  const drawn = JSON.stringify([outfitShown, outfit, adding, outfit.items.map(carriedEntry), currentLanguage(),
    [...outfit.items, ...(adding || [])].map((id) => data.item(id).name)]);
  if (drawn === outfitsDrawn) return;
  outfitsDrawn = drawn;
  $('outfit-number').textContent = t('outfits.number', { n: outfitShown });
  $('outfit-empty').hidden = outfit.items.length > 0;
  $('outfit-items').replaceChildren(...outfit.items.map((item) => {
    const held = carriedEntry(item);
    const name = data.item(item).name;
    const number = outfitShown;
    const b = createSlot(item, 1, () => openLinkCard(String(item), [{ text: t('itemCard.outfitRemove'), run: () => {
      outfits.remove(number, item);
      closeLinkCard();
      drawOutfits();
    } }]), `${held ? '' : ' missing'}${held && held.equipped ? ' equipped' : ''}`);
    if (held && held.equipped) b.dataset.label = t('bag.equipped');
    b.setAttribute('aria-label', held ? name : t('outfits.missing', { name }));
    b.title = name;
    return b;
  }));
  $('outfit-unequip-first-input').checked = outfit.unequipFirst;
  $('outfit-put-on').disabled = !outfit.items.length;
  $('outfit-adding').hidden = !adding;
  $('outfit-add').setAttribute('aria-expanded', String(!!adding));
  if (!adding) return;
  $('outfit-adding-title').textContent = t('outfits.adding', { n: outfitShown });
  $('outfit-adding-none').hidden = adding.length > 0;
  $('outfit-adding-items').replaceChildren(...adding.map((item) => {
    const name = data.item(item).name;
    const b = createSlot(item, 1, () => { outfits.add(outfitShown, item); drawOutfits(); });
    b.dataset.item = item;
    b.setAttribute('aria-label', name);
    b.title = name;
    return b;
  }));
}

function stepOutfit(by) {
  closeLinkCard();                 // an item card of the outfit before
  outfitShown = ((outfitShown - 1 + by + OUTFITS) % OUTFITS) + 1;
  outfitAdding = false;
  drawOutfits();
}

/** Puts on an outfit: its items to wear (outfits.js, as the Mana client picks them), the rest first taken off
 *  if the outfit says so. One with nothing carried says so and sends nothing. */
function putOnOutfit(number) {
  if (!world || !outfits || deadRefusal()) return;
  const outfit = outfits.get(number);
  const items = itemsToWear(outfit.items, (id) => data.item(id).type || `#${id}`, carriedEntry, (id) => {
    const held = [...world.inventory.values()].find((entry) => entry.item === id);
    return held ? wearable(held) : data.item(id).type.startsWith('equip');
  });
  const carried = items.filter((id) => carriedEntry(id));
  if (!carried.length) { showNotice(t('outfits.nothing', { n: number })); return; }
  world.putOn(carried, outfit.unequipFirst);
}

function setUpOutfits() {
  $('close-outfits').addEventListener('click', () => { $('outfits').hidden = true; closeLinkCard(); updateButtons(); });
  $('outfit-previous').addEventListener('click', () => stepOutfit(-1));
  $('outfit-next').addEventListener('click', () => stepOutfit(1));
  $('outfit-unequip-first-input').addEventListener('change', (e) => {
    outfits.setUnequipFirst(outfitShown, e.target.checked);
    e.target.blur();               // the keys (O, Right Ctrl and a number) go on working once it is set
    drawOutfits();
  });
  $('outfit-put-on').addEventListener('click', () => putOnOutfit(outfitShown));
  $('outfit-add').addEventListener('click', () => { outfitAdding = !outfitAdding; drawOutfits(); });
  $('outfit-take-worn').addEventListener('click', () => {
    const worn = equipmentState().filter((box) => box.item && !box.blocked).map((box) => box.item);
    outfits.set(outfitShown, worn);
    outfitAdding = false;
    drawOutfits();
  });
}

// --- dragging ------------------------------------------------------------------------------------------------
// As the Mana client's (gui/dragndrop.h and the windows' handleDrop): an item of the bag dragged onto the equipment
// window is equipped, onto the outfits window added to the outfit shown; an item dragged out of an equipment box
// and let go outside the equipment window is unequipped; and an item dragged onto a place of the shortcut bar is
// put there, as the place choice would (the bar shows every place on screen over the windows meanwhile, on a wide
// screen). With a mouse, a press that moves a few pixels drags. With a finger, only where the bag has room beside
// the equipment window (a tablet): a hold, the finger kept still a moment, lifts the item, and a finger that moves
// at once scrolls as always; once lifted, the page does not scroll under it. A narrow phone, or one held sideways,
// has no dragging: there taps do all of it. What moves is a copy of the item's icon; the tap that ends a drag
// selects nothing.

const DRAG_AFTER_PX = 6;           // how far the mouse must move, button held, before a press becomes a drag
const LIFT_MS = 350;               // a finger kept still this long on an item lifts it
const HOLD_SLOP_PX = 10;           // a finger that moves farther before that is scrolling: it lifts nothing
let drag = null;                   // {from: 'bag' | 'equipment', inventorySlot, item, x, y, pointerId, touch, held,
                                   //  timer, ghost}
let dragEndedAt = -Infinity;
const DRAG_CLICK_MS = 100;         // a click this soon after a drag's release is the release's own

function onDragStart(e) {
  if (!world || !e.isPrimary) return;
  // A drag whose pointer was never let go here (it went up outside the page, or the browser lost it) ends.
  if (drag) stopDragging();
  const touch = e.pointerType !== 'mouse';
  if (touch ? !BESIDE_ROOM.matches : e.button !== 0) return;
  const bagSlot = e.target.closest?.('#bag-slots button');
  const box = e.target.closest?.('#equipment-boxes .equipment-box.filled');
  if (!bagSlot && !box) return;
  const found = bagSlot ? Number(bagSlot.dataset.index) : equipmentState().find((b) => b.slot === box.dataset.slot)?.inventorySlot;
  const entry = world.inventory.get(found);
  if (!entry) return;
  drag = { from: bagSlot ? 'bag' : 'equipment', inventorySlot: found, item: entry.item, x: e.clientX, y: e.clientY,
    pointerId: e.pointerId, touch, held: !touch, timer: null, ghost: null };
  if (touch) {
    const lifted = drag;
    drag.timer = setTimeout(() => { if (drag === lifted) { drag.held = true; lift(drag.x, drag.y); } }, LIFT_MS);
  }
  window.addEventListener('pointermove', onDragMove);
  window.addEventListener('pointerup', onDragEnd);
  window.addEventListener('pointercancel', stopDragging);
}

/** The item leaves its place: its icon follows the pointer, and the shortcut bar shows its places to take it. */
function lift(x, y) {
  drag.ghost = createIcon(drag.item);
  drag.ghost.id = 'drag-ghost';
  drag.ghost.style.left = `${x}px`;
  drag.ghost.style.top = `${y}px`;
  document.body.append(drag.ghost);
  const entry = world.inventory.get(drag.inventorySlot);
  if (shortcutBar && WIDE_SCREEN.matches && entry && (drag.from === 'equipment' || mainAction(drag.inventorySlot) || shortcutBar.has(entry.item))) {
    placeChoice = { shortcut: entry.item, dragging: true };
    drawShortcuts();
  }
}

function onDragMove(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  if (!drag.held) {
    // A finger that moves before the hold is up scrolls: no drag.
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > HOLD_SLOP_PX) stopDragging();
    return;
  }
  if (!drag.ghost) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_AFTER_PX) return;
    lift(e.clientX, e.clientY);
  }
  drag.ghost.style.left = `${e.clientX}px`;
  drag.ghost.style.top = `${e.clientY}px`;
}

/** Ends a drag without letting the item go anywhere; returns the drag that was. tap: it was a slow tap, whose
 *  click is the player's. */
function stopDragging(tap = false) {
  window.removeEventListener('pointermove', onDragMove);
  window.removeEventListener('pointerup', onDragEnd);
  window.removeEventListener('pointercancel', stopDragging);
  const dragged = drag;
  drag = null;
  if (!dragged) return null;
  clearTimeout(dragged.timer);
  if (dragged.ghost) { dragged.ghost.remove(); if (tap !== true) dragEndedAt = performance.now(); }
  if (placeChoice?.dragging) { placeChoice = null; drawShortcuts(); }
  return dragged;
}

function onDragEnd(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  // A finger lifted where it was put down was a slow tap: the tap's click goes on (it selects, it opens the card).
  if (drag.touch && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_AFTER_PX) { stopDragging(true); return; }
  const under = drag.ghost ? document.elementFromPoint(e.clientX, e.clientY) : null;
  // Asked before the bar goes back to what it shows without a drag, which draws its places anew.
  const place = placeChoice?.dragging ? under?.closest('#shortcut-bar [data-place]') : null;
  const dragged = stopDragging();
  if (!dragged.ghost) return;
  const into = (id) => !!under && !$(id).hidden && $(id).contains(under);
  const entry = world.inventory.get(dragged.inventorySlot);
  if (!entry || entry.item !== dragged.item) return;
  if (place) {
    shortcutBar.put(entry.item, Number(place.dataset.place));
    drawHud();
  } else if (dragged.from === 'bag') {
    if (into('equipment') && wearable(entry) && !entry.equipped && !deadRefusal()) world.equipItem(dragged.inventorySlot);
    else if (into('outfits') && wearable(entry)) { outfits.add(outfitShown, entry.item); drawOutfits(); }
  } else if (!into('equipment') && entry.equipped && !deadRefusal()) {
    world.unequipItem(dragged.inventorySlot);
  }
}

function setUpDragging() {
  $('game-screen').addEventListener('pointerdown', onDragStart);
  // The click that ends a drag is the drag's: it selects nothing and opens nothing. It comes right after the
  // release; a tap a moment later is the player's own.
  $('game-screen').addEventListener('click', (e) => {
    if (performance.now() - dragEndedAt < DRAG_CLICK_MS) { e.stopPropagation(); e.preventDefault(); dragEndedAt = -Infinity; }
  }, true);
  // A finger that lifted an item drags it: the page does not scroll under it, and its long touch opens no menu.
  // Not passive only where a drag starts (a touch's moves go to where it began), so that scrolling anywhere else
  // never waits for a script; those two hold their items, which are drawn anew inside them.
  for (const id of ['bag-slots', 'equipment-boxes']) {
    $(id).addEventListener('touchmove', (e) => { if (drag && drag.touch && drag.held) e.preventDefault(); }, { passive: false });
  }
  $('game-screen').addEventListener('contextmenu', (e) => { if (drag && drag.touch) e.preventDefault(); });
  // The bag beside the equipment or the outfits window, from that window, where there is room for both: on a
  // tablet nothing else opens it there (the HUD's bag button hides while a window is open).
  for (const id of ['equipment-bag', 'outfits-bag']) $(id).addEventListener('click', () => openWindow('bag', drawBag));
}

// --- night and weather ---------------------------------------------------------------------------------------
// The game's night (night.js) and weather (weather.js), where its game file has them, each under its setting.
// The address may force the game clock (?time=HH:MM) and the weather (?weather=rain,heavyRain,fog or none), for
// as long as the page lives, to see them on a device without waiting; so may the test API, which keeps what it
// forces for the tab, through reloads, unless the address forces it (the smoke test holds a clear day at each
// login, so the steps that compare the screen never meet the night of the real clock or a server's rain).

let dayNight = new DayNight(null);   // none until the game file is read
let weatherConfig = null;        // the game file's weather (readWeather), or null: none
let gameIndoorMaps = [];         // the game file's indoorMaps as written, for the test API
const weather = new Weather();
let weatherForced = null;        // {rain, fog} in place of the mask's, or null
let weatherForcedBy = null;      // 'address' or 'test', with weatherForced
let weatherMap = null;           // the map the weather was last updated for
let nightAmount = 0;             // how far into the night the last frame was drawn, 0 to 1 (the minimap follows it)
let minimapNightAmount = 0;      // and the minimap and the enlarged minimap, for the test API
let largeMinimapNightAmount = 0;
let nightWork = 0;               // ms the night took in this frame
let weatherWork = 0;             // ms the weather took in this frame
const HELD_SKY_KEY = 'heldSky';  // the tab's storage: {clock, weather} the test API forces

/** The game file's night and weather, and what the address or the tab force of them. */
function readSky(game) {
  dayNight = new DayNight(readDayNight(game.dayNight));
  dayNight.indoorMaps = readIndoorMaps(game.indoorMaps);
  gameIndoorMaps = Array.isArray(game.indoorMaps) ? game.indoorMaps.filter((n) => typeof n === 'string') : [];
  weatherConfig = readWeather(game.weather);
  let held = null;
  try { held = JSON.parse(sessionStorage.getItem(HELD_SKY_KEY) || 'null'); } catch { /* storage blocked or damaged */ }
  const clock = clockFromAddress(location.search);
  if (clock != null) [dayNight.forced, dayNight.forcedBy] = [clock, 'address'];
  else if (held && typeof held.clock === 'number') [dayNight.forced, dayNight.forcedBy] = [held.clock, 'test'];
  const forced = weatherFromAddress(location.search);
  if (forced) [weatherForced, weatherForcedBy] = [forced, 'address'];
  else if (held && held.weather) [weatherForced, weatherForcedBy] = [weatherOfWords(held.weather), 'test'];
}

/** Keeps for the tab what the test API forces: {clock: a minute or null, weather: words or null}. */
function keepHeldSky(clock, words) {
  try { sessionStorage.setItem(HELD_SKY_KEY, JSON.stringify({ clock, weather: words })); } catch { /* storage blocked */ }
}

/** {rain, fog} -> the words that force it ("heavyRain,fog", "none"). */
function weatherWordsOf(w) {
  const words = [...(w.rain >= 1 ? ['heavyRain'] : w.rain > 0 ? ['rain'] : []), ...(w.fog > 0 ? ['fog'] : [])];
  return words.join(',') || 'none';
}

/** The weather a map should have now, {rain, fog}: none indoors, with the setting off or without the game's. */
function wantedWeather(map) {
  if (!weatherConfig || !settings.get('weather') || !map || isIndoor(map, dayNight.indoorMaps)) return { rain: 0, fog: 0 };
  return weatherForced || weatherOfMask(weatherConfig, map.mask);
}

function updateWeather(ms) {
  const started = performance.now();
  const map = world.map;
  const wanted = wantedWeather(map);
  // Another map has its own weather at once: the rain of the street does not follow the player indoors.
  if (weatherMap !== map) { weatherMap = map; weather.clear(); weather.rain = wanted.rain; weather.fog = wanted.fog; }
  weather.update(ms, wanted, canvas.width / zoom, canvas.height / zoom, !reducedMotion.matches);
  weatherWork += performance.now() - started;
}

// --- lively floor items and ambient life ---------------------------------------------------------------------
// What a game's game file may switch on for the look only, each under its setting, which follows the device's
// "reduce motion" until the person chooses (settings.js): the lively floor items (livelyItems: the drop arc, the
// item sparkle and the pick-up flight) and the ambient life (ambientLife: butterflies; ambient-life.js). All of it
// is drawn into the map's canvas or in a layer that takes no tap, and none of it reaches the server. The test API
// may hold both for the tab (holdLively), so that the steps which compare the screen meet neither.

let livelyItemsConfig = false;   // the game file's livelyItems
let ambientLifeConfig = null;    // the game file's ambientLife (readAmbientLife), or null: none
const HELD_LIVELY_KEY = 'heldLively';
let livelyHeld = (() => { try { return sessionStorage.getItem(HELD_LIVELY_KEY) === '1'; } catch { return false; } })();
const ambientLife = new AmbientLife();
let lifeWork = 0;                // ms the ambient life took in this frame
let lifeCalm = 0;                // how much of the ambient life the last frame drew, 0 to 1 (none in the rain, at night)
// For the test API; the arcs, the sparkles and the short flights are counted where a frame draws them.
const livelyStats = { arcs: 0, sparkles: 0, flights: 0, highest: 0, shortFlightsDrawn: 0 };
const itemFlights = [];          // the short flights to another player under way: {item, icon, x, y, being, start}
let pickUpEffects = [];          // the parts of pick-up flights shown, for the test API (as shopEffects)
let pickUpEffectCount = 0;
let carriedCountTimer = 0;
let carriedFlying = 0;           // the icons on their way to the carried count

const DROP_ARC_MS = 380;
const DROP_ARC_HEIGHT = 10;      // map pixels the item rises at the top of its hop
const SPARKLE_MS = 460;
const SHORT_FLIGHT_MS = 300;     // another player's pick-up: the icon's flight to that player
const CARRIED_COUNT_STAYS_MS = 1500; // how long the HUD's carried count stays after the last icon landed on it
let carriedCountStays = CARRIED_COUNT_STAYS_MS;   // tests shorten it (setCarriedCountStays)
const CARRIED_COUNT_GAP = 6;         // CSS px between the coins and the carried count, and between it and what floats
const CARRIED_COUNT_FOOT = 10;       // CSS px between it and the notices under it: a notice rises 8 as it goes (style.css)

function readLively(game) {
  if (game.livelyItems !== undefined && typeof game.livelyItems !== 'boolean') console.warn('game.json: livelyItems must be true or false');
  livelyItemsConfig = game.livelyItems === true;
  ambientLifeConfig = readAmbientLife(game.ambientLife);
}

function livelyItemsOn() { return livelyItemsConfig && !livelyHeld && settings.get('livelyItems'); }
function ambientLifeOn() { return !!ambientLifeConfig && !livelyHeld && settings.get('ambientLife'); }

function updateAmbientLife(ms) {
  if (!ambientLifeConfig) return;
  const started = performance.now();
  const map = world.map;
  if (ambientLife.map !== map) ambientLife.setMap(map, ambientLifeOf(ambientLifeConfig, map.name, isIndoor(map, dayNight.indoorMaps)));
  if (ambientLifeOn() && ambientLife.entries.length) {
    ambientLife.update(ms, { x: camera.x, y: camera.y, width: canvas.width / zoom, height: canvas.height / zoom });
  } else ambientLife.clear();
  lifeWork += performance.now() - started;
}

/** The ambient life over the map and its beings, under the weather and the night: none in the rain nor at night
 *  (the butterflies go as either eases in). */
function drawAmbientLife() {
  if (!ambientLife.butterflies.length) { ambientLife.shown = 0; return; }
  const started = performance.now();
  lifeCalm = Math.max(0, 1 - weather.rain * 4) * Math.max(0, 1 - nightAmount * 2);
  ctx.save();
  ctx.setTransform(zoom, 0, 0, zoom, -camera.x * zoom, -camera.y * zoom);
  ambientLife.draw(ctx, theme, lifeCalm);
  ctx.restore();
  lifeWork += performance.now() - started;
}

/** How far a floor item just dropped is from its place now, by its drop arc: {dx, lift} in map pixels, or null
 *  once it lies (or for one that lay there already). */
function dropArc(item, now) {
  if (!item.dropped) return null;
  const age = now - item.appearedAt;
  if (age >= DROP_ARC_MS) return null;
  if (item.arcFrom === undefined) item.arcFrom = (Math.random() - 0.5) * 12;
  const f = Math.max(0, age) / DROP_ARC_MS;
  // A hop that ends at three quarters of the time, and a small second one.
  const hop = f < 0.75 ? Math.sin(Math.PI * f / 0.75) : 0.18 * Math.sin(Math.PI * (f - 0.75) / 0.25);
  return { dx: item.arcFrom * (1 - Math.min(1, f / 0.75)), lift: hop * DROP_ARC_HEIGHT };
}

/** The item sparkle, over the item's icon now and then: a small four-pointed star that grows and goes. */
function drawItemSparkle(item, x, y, now) {
  if (item.sparkleNext === undefined) { item.sparkleNext = now + 300 + Math.random() * 1500; return; }
  if (item.sparkleStart === undefined || now - item.sparkleStart >= SPARKLE_MS) {
    if (now < item.sparkleNext) return;
    item.sparkleStart = now;
    item.sparkleNext = now + SPARKLE_MS + 1800 + Math.random() * 2600;
    item.sparkleAt = [6 + Math.random() * 20, 6 + Math.random() * 16];
    item.sparkleCounted = false;
  }
  const f = (now - item.sparkleStart) / SPARKLE_MS;
  const r = 0.5 + Math.sin(Math.PI * f) * 2;
  const [sx, sy] = item.sparkleAt;
  ctx.globalAlpha = 0.85 * Math.sin(Math.PI * f);
  ctx.fillStyle = theme.itemSparkle;
  ctx.fillRect(x + sx - r, y + sy - 0.5, r * 2, 1);
  ctx.fillRect(x + sx - 0.5, y + sy - r, 1, r * 2);
  ctx.globalAlpha = 1;
  if (!item.sparkleCounted) { item.sparkleCounted = true; livelyStats.sparkles++; }   // counted once painted
}

/** Records a part of a pick-up flight for the test API. */
function pickUpEffect(kind, to, text, duration, being = null, item = null) {
  pickUpEffects.push({ n: ++pickUpEffectCount, kind, to, text, duration, being, item, at: Math.round(performance.now()),
    blocks: getComputedStyle($('pick-up-effects')).pointerEvents !== 'none' || getComputedStyle($('carried-count')).pointerEvents !== 'none' });
  if (pickUpEffects.length > SHOP_EFFECTS_KEPT) pickUpEffects.shift();
}

/** How many of an item the local player carries, in all its slots. */
function carriedAmount(item) {
  let amount = 0;
  for (const entry of world.inventory.values()) if (entry.item === item) amount += entry.amount;
  return amount;
}

/** Writes the carried count: the item's icon, its name and how many of it are carried. Returns whether it has
 *  room before the minimap or the screen's edge, with what floats beside it: with the name, else without it. */
function writeCarriedCount(chip, item, amount, floating) {
  if (Number(chip.dataset.item) !== item || !chip.firstChild) {
    const name = document.createElement('span'), figure = document.createElement('span');
    name.className = 'carried-name';
    name.textContent = data.item(item).name;
    figure.className = 'money-figure';
    chip.replaceChildren(createIcon(item), name, figure);
    chip.dataset.item = String(item);
  }
  chip.dataset.amount = String(amount);
  chip.querySelector('.money-figure').textContent = `×${amount}`;
  const name = chip.querySelector('.carried-name'), minimap = $('minimap').getBoundingClientRect();
  const most = () => (minimap.width && minimap.bottom > chip.getBoundingClientRect().top ? minimap.left : window.innerWidth);
  for (const named of [true, false]) {
    name.hidden = !named;
    const box = chip.getBoundingClientRect();
    if (box.width && box.right + CARRIED_COUNT_GAP + floatWidth(floating) <= most()) return true;
  }
  return false;
}

/** Shows the HUD's carried count beside the coins, saying that many of that item, and returns it; null where it
 *  has no place in sight: a window or a card covers that corner of the HUD, or the coins leave it no room before
 *  the minimap. While an icon flies to it, what it says stays until that icon lands. */
function showCarriedCount(item, amount, floating = '') {
  const chip = $('carried-count'), coinsBox = $('coins');
  const was = chip.hidden;
  const waited = !was && carriedFlying > 0;
  chip.hidden = false;
  chip.style.left = `${coinsBox.offsetLeft + coinsBox.offsetWidth + CARRIED_COUNT_GAP}px`;
  chip.style.top = `${coinsBox.offsetTop}px`;
  chip.style.height = `${coinsBox.offsetHeight}px`;
  const fits = waited || writeCarriedCount(chip, item, amount, floating);
  const box = chip.getBoundingClientRect();
  const under = box.width ? document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) : null;
  const clear = under === canvas || (!!under && $('hud').contains(under));
  if (!box.width || !clear || !fits) {
    if (!waited) { chip.hidden = true; chip.classList.remove('shown'); $('game-screen').classList.remove('carried-count-shown'); }
    return null;
  }
  chip.classList.add('shown');
  // The notices go under it meanwhile (style.css), wherever the theme's borders put its foot.
  const screen = $('game-screen');
  screen.style.setProperty('--carried-count-foot', `${Math.ceil(box.bottom - screen.getBoundingClientRect().top + CARRIED_COUNT_FOOT)}px`);
  screen.classList.add('carried-count-shown');
  clearTimeout(carriedCountTimer);
  return chip;
}

/** How wide a text floats beside the carried count (CSS px), measured as it is written. */
function floatWidth(text) {
  if (!text) return 0;
  const probe = document.createElement('span');
  probe.className = 'shop-float pick-up-float';
  probe.style.visibility = 'hidden';
  probe.textContent = text;
  $('pick-up-effects').append(probe);
  const width = probe.offsetWidth;
  probe.remove();
  return width + CARRIED_COUNT_GAP;
}

/** What a screen reader is told of pick-up flights, one after another: the words their notices would have said. */
const pickUpWords = [];
let pickUpWordsTimer = 0;
function sayPickUp(text) {
  pickUpWords.push(text);
  if (pickUpWordsTimer) return;
  const next = () => {
    const said = $('pick-up-said');
    said.textContent = '';         // the same words twice in a row are said twice
    if (!pickUpWords.length) { pickUpWordsTimer = 0; return; }
    const words = pickUpWords.shift();
    requestAnimationFrame(() => { said.textContent = words; });
    pickUpWordsTimer = setTimeout(next, 900);
  };
  next();
}

/** The carried count goes a while after the last icon landed on it. */
function hideCarriedCountLater() {
  clearTimeout(carriedCountTimer);
  carriedCountTimer = setTimeout(() => {
    const chip = $('carried-count');
    chip.classList.remove('shown');
    $('game-screen').classList.remove('carried-count-shown');
    carriedCountTimer = setTimeout(() => { chip.hidden = true; }, 200);
  }, carriedCountStays);
}

function hideCarriedCount() {
  clearTimeout(carriedCountTimer);
  $('carried-count').classList.remove('shown');
  $('game-screen').classList.remove('carried-count-shown');
  $('carried-count').hidden = true;
  carriedFlying = 0;
  $('pick-up-effects').replaceChildren();
  itemFlights.length = 0;
  clearTimeout(pickUpWordsTimer);
  pickUpWordsTimer = 0;
  pickUpWords.length = 0;
  $('pick-up-said').textContent = '';
}

/** The server granted the local player's pick-up of a floor item, which brought `amount` (text: what its notice
 *  would say). The pick-up flight: the icon flies from where the item lay to the HUD's carried count, which bumps as it
 *  lands, and how many came floats beside it. Returns whether it showed: without it the notice says it. */
function onPickedUp(item, amount, text) {
  if (!livelyItemsOn() || !$('overlay').hidden) return false;
  // While the icon flies the carried count says how many there were; as it lands, how many there are.
  const carried = carriedAmount(item.item);
  const chip = showCarriedCount(item.item, Math.max(0, carried - amount), `+${amount}`);
  if (!chip) return false;
  const layer = $('pick-up-effects');
  const dpr = window.devicePixelRatio || 1;
  const from = centreIn(layer, null, mapToScreen(item.x * TILE + TILE / 2, item.y * TILE + TILE / 2));
  const to = centreIn(layer, chip);
  const flying = createIcon(item.item);
  flying.classList.add('shop-flying');
  flying.dataset.piece = 'item';
  layer.append(flying);
  livelyStats.flights++;
  carriedFlying++;
  pickUpEffect('flight', 'carriedCount', `×${chip.dataset.amount}`, FLIGHT_MS, null, Number(chip.dataset.item));
  const lies = zoom / dpr;         // the icon as large as it lay on the map
  const place = (p, scale) => `translate(${p.x - 16}px, ${p.y - 16}px) scale(${scale})`;
  const top = { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - FLIGHT_ARC / 2 };
  const flight = flying.animate([
    { transform: place(from, lies), opacity: 1 },
    { transform: place(top, Math.max(1, lies) * 1.15), opacity: 1, offset: 0.45 },
    { transform: place(to, 0.5), opacity: 1 },
  ], { duration: FLIGHT_MS, easing: 'cubic-bezier(.4,0,.6,1)' });
  const landed = () => {
    flying.remove();
    carriedFlying = Math.max(0, carriedFlying - 1);
    if (chip.hidden) return;
    writeCarriedCount(chip, item.item, carried, `+${amount}`);
    chip.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }],
      { duration: BUMP_MS, easing: 'ease-out' });
    pickUpEffect('bump', 'carriedCount', `×${carried}`, BUMP_MS, null, item.item);
    pickUpFloat(layer, chip, `+${amount}`);
    hideCarriedCountLater();
  };
  flight.onfinish = landed;
  flight.oncancel = () => { flying.remove(); carriedFlying = Math.max(0, carriedFlying - 1); };
  // A screen reader is told what the notice would have said.
  sayPickUp(text);
  return true;
}

/** How many came, floating up beside the carried count. */
function pickUpFloat(layer, chip, text) {
  const float = document.createElement('span');
  float.className = 'shop-float pick-up-float';
  float.dataset.piece = 'float';
  float.textContent = text;
  layer.append(float);
  const box = chip.getBoundingClientRect(), l = layer.getBoundingClientRect();
  const x = box.right - l.left + CARRIED_COUNT_GAP;
  const y = box.top - l.top + box.height / 2 - float.offsetHeight / 2;
  float.style.transform = `translate(${x}px, ${y - 12}px)`;   // where it ends, should a frame show it without its animation
  float.style.opacity = '0';
  float.animate([
    { transform: `translate(${x}px, ${y + 10}px)`, opacity: 0 },
    { transform: `translate(${x}px, ${y + 2}px)`, opacity: 1, offset: 0.2 },
    { transform: `translate(${x}px, ${y - 6}px)`, opacity: 1, offset: 0.7 },
    { transform: `translate(${x}px, ${y - 12}px)`, opacity: 0 },
  ], { duration: FLOAT_MS, easing: 'ease-out' }).onfinish = () => float.remove();
  pickUpEffect('float', 'carriedCount', text, FLOAT_MS);
}

/** Another player in sight picked a floor item up: its icon makes a short flight to that player. */
function onPickedUpBy(item, being) {
  if (!livelyItemsOn()) return;
  itemFlights.push({ icon: item.icon, x: item.x * TILE + TILE / 2, y: item.y * TILE + TILE / 2, being, start: performance.now(), drawn: false });
}

/** The short flights under way, drawn into the map: each icon goes to its player's middle in a low arc, smaller
 *  as it goes, and fades as it arrives. */
function drawItemFlights(now) {
  for (let i = itemFlights.length - 1; i >= 0; i--) {
    const f = itemFlights[i];
    const k = (now - f.start) / SHORT_FLIGHT_MS;
    if (k >= 1 || !world.beings.has(f.being.id)) { itemFlights.splice(i, 1); continue; }
    const e = k * k;
    const x = f.x + (f.being.px - f.x) * e;
    const y = f.y + (f.being.py - TILE / 2 - f.y) * e - Math.sin(Math.PI * k) * 8;
    const scale = 1 - 0.6 * k;
    ctx.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
    if (f.icon) {
      const [width, height] = imageSize(f.icon);
      ctx.drawImage(f.icon, x - (width * scale) / 2, y - (height * scale) / 2, width * scale, height * scale);
    } else {
      ctx.fillStyle = theme.floorItem;
      ctx.fillRect(x - 4 * scale, y - 4 * scale, 8 * scale, 8 * scale);
    }
    if (!f.drawn) {
      f.drawn = true;
      livelyStats.shortFlightsDrawn++;
      pickUpEffect('shortFlight', 'player', '', SHORT_FLIGHT_MS, f.being.id);
    }
  }
  ctx.globalAlpha = 1;
}

// --- equipment glows -----------------------------------------------------------------------------------------
// As the Mana client's sprite particles (being.cpp addSpriteParticles, setSprite): an item a player wears whose
// client data gives it a <particlefx> shows that effect, travelling with the player, for the local player and
// every player in sight; it goes when the item does. By what each equipment slot holds, before any
// replacement hides it, as there. A glow of a player far off screen spawns nothing until it comes near, as a
// map effect: the particles alive are capped, and what cannot be seen must not take them.

const EQUIPMENT_GLOWS_EVERY_MS = 200;   // how often what is worn is compared with the glows shown
const EQUIPMENT_GLOW_MARGIN = 64;       // map pixels around the screen within which a glow spawns
let equipmentGlowsNextTime = 0;

function updateEquipmentGlows(now) {
  if (now < equipmentGlowsNextTime) return;
  equipmentGlowsNextTime = now + EQUIPMENT_GLOWS_EVERY_MS;
  const x0 = camera.x - EQUIPMENT_GLOW_MARGIN, y0 = camera.y - EQUIPMENT_GLOW_MARGIN;
  const x1 = camera.x + canvas.width / zoom + EQUIPMENT_GLOW_MARGIN, y1 = camera.y + canvas.height / zoom + EQUIPMENT_GLOW_MARGIN;
  for (const being of world.beings.values()) {
    if (being.type !== 'player') continue;
    const wanted = new Map();
    for (const [slot, item] of Object.entries(being.look)) {
      if (!item) continue;
      for (const file of data.item(item).particles || []) wanted.set(`${slot}:${item}:${file}`, { slot, item, file });
    }
    being.equipmentGlows ||= new Map();
    for (const [key, shown] of being.equipmentGlows) {
      if (wanted.has(key)) continue;
      shown.cancelled = true;
      for (const root of shown.roots) root.kill();
      being.equipmentGlows.delete(key);
    }
    const near = being.px >= x0 && being.px <= x1 && being.py >= y0 && being.py <= y1;
    for (const [key, glow] of wanted) {
      const shown = being.equipmentGlows.get(key);
      if (shown) { for (const root of shown.roots) root.paused = !near; continue; }
      const started = { ...glow, roots: [], cancelled: false };
      being.equipmentGlows.set(key, started);
      const playing = world;
      attachEffect(being, glow.file, true).then((roots) => {
        if (world !== playing) return;
        if (started.cancelled) roots.forEach((root) => root.kill());
        else started.roots = roots;
      }).catch((error) => log(`equipment glow ${glow.file}: ${error.message}`));
    }
  }
}

/** A being's equipment glows as the tests read them: [{slot, item, file, shown, paused}]. */
function testEquipmentGlows(being) {
  return [...(being.equipmentGlows?.values() || [])].map((g) => ({ slot: g.slot, item: g.item, file: g.file,
    shown: g.roots.some((root) => root.isAlive()), paused: g.roots.some((root) => root.paused) }));
}

// --- shop ------------------------------------------------------------------------------------------------
// A window with two tabs: what the shopkeeper sells and what it buys from the bag, a row per item with its icon,
// name, price and how many are carried. One is picked, then how many (the amount buttons), and the button says
// what it costs (or pays) before accepting. Its top shows the bag count and the coins, which the shop answer
// moves: the button turns green or red and says what happened, and a purchase that went through flies the item's
// icon to the bag count, the coins counting down (a sale, a coin to the coins); all of it under a second, none
// where the device asks for reduced motion, and none of it takes a tap.

// key: item (when buying) or bag slot (when selling); last: the offer last selected, with its tab's mode
const shopSelection = { key: null, amount: 1, last: null };
const MAX_BUY = 99;              // the most offered at once, whatever the coins (the Mana client has no limit)
const SHOP_DONE_MS = 1100;       // how long the button shows a shop answer that went through
const SHOP_REFUSED_MS = 2600;    // and one refused: long enough to read why
const FLIGHT_MS = 560;           // one thing's flight; the last starts FLIGHT_STAGGER_MS after the one before
const FLIGHT_STAGGER_MS = 70;
const FLIGHT_ICONS_MOST = 5;     // the most icons of the item bought that fly, one per unit
const COIN_FLIGHTS_MOST = 3;     // and of coins
const FLIGHT_ARC = 60;           // CSS px the arc of a flight rises over the higher of its two ends
const SPARKS = 10;
const SPARK_REACH = 26;          // CSS px the sparks burst out to
const FLOAT_RISE = 30;           // CSS px what the coins changed by rises
const BUMP_MS = 240;
const COUNT_MS = 600;
const FLOAT_MS = 800;
const SPARKS_MS = 450;
const SHAKE_MS = 320;
const SHOP_EFFECTS_KEPT = 40;    // the last parts of flights, for the test API
const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)');

// The shop answer the button shows ({kind: 'done' | 'refused', text, until}), or null.
let shopAnswer = null;
let shopAnswerTimer = 0;
let shopShake = false;           // a refusal to shake the button for, once it is drawn saying why
let shopRows = { signature: null, rows: new Map() };   // the rows drawn: their list, and each one's element by key
const shopShown = { coins: null, taken: null };          // the figures the bag count and the coins show now
let shopEffects = [];            // the parts of flights shown, for the test API: {n, kind, to, text, duration, at, blocks}
let shopEffectCount = 0;

function coins(n) { return t('coin', { n }); }

/** How the client writes an amount of coins, in the shop and on the HUD alike: the figure in the language's way. */
function money(n) { return Number(n).toLocaleString(currentLanguage()); }

/** An amount of coins as an element: the coin's icon (the game's, or the client's), then the figure. */
function moneyElement(n, className = 'money') {
  const span = document.createElement('span');
  span.className = className;
  const figure = document.createElement('span');
  figure.className = 'money-figure';
  figure.textContent = money(n);
  span.append(hudIcon('coin'), figure);
  return span;
}

/** Puts the icon each placeholder names (data-icon) inside it, the game's or the client's. */
function placeIcons(root) {
  for (const place of root.querySelectorAll('.icon-place[data-icon]')) place.replaceChildren(hudIcon(place.dataset.icon));
}

/** How many of an item the inventory holds, in every slot. */
function carriedOf(item) { return world.carriedOf(item); }

/** What the shopkeeper buys from the inventory: [slot, price per unit] pairs; what is equipped is left out. */
function sellable(shop) {
  return [...shop.prices].filter(([index]) => world.inventory.has(index) && !world.inventory.get(index).equipped);
}

/** The most of an item that can be bought now, and what holds it there: {most, by: 'coins' | 'weight' | 'room' |
 *  'stack' | null}. What the coins pay, what the weight left allows (as the Mana client's BuyDialog, by the client data's
 *  weight), what the free slots hold and what a stack takes (as the server's npc_buylist checks), never more
 *  than MAX_BUY. */
function mostToBuy(item, price) {
  const s = world.status;
  let most = MAX_BUY;
  let by = null;
  const hold = (n, why) => { if (n < most) { most = Math.max(0, n); by = why; } };
  if (price > 0) hold(Math.floor(s.coins / price), 'coins');
  const weight = data.item(item).weight;
  if (weight > 0 && s.maxWeight > 0) hold(Math.floor((s.maxWeight - s.weight) / weight), 'weight');
  if (world.slotsFor(item, 2) === 2) hold(world.freeSlots, 'room');            // equipment: a slot each
  else if (world.slotsFor(item, 1) === 1 && world.freeSlots < 1) hold(0, 'room');  // a new stack: one slot
  hold(MAX_STACK - carriedOf(item), 'stack');                    // a stack holds 30000 at most
  return { most, by };
}

/** Draws the shop. change: what the world says changed; with an answer of the open shop
 *  ({mode, done, refusal, item, amount, total}), the shop answer is shown, and after one that went through the
 *  amount goes back to 1 (as the Mana client's BuyDialog and SellDialog). */
function drawShop(change = null) {
  const shop = world.shop;
  const box = $('shop');
  if (!shop) {
    if (!box.hidden) { box.hidden = true; updateButtons(); }
    endShopAnswer();
    shopRows = { signature: null, rows: new Map() };
    $('shop-effects').replaceChildren();
    return;
  }
  if (box.hidden) {
    box.hidden = false;
    $('bag').hidden = true;
    $('minimap-window').hidden = true;      // the enlarged minimap would cover it
    shopSelection.key = null;
    shopSelection.amount = 1;
    shopSelection.last = null;
    endShopAnswer();
    placeIcons(box);
    shopShown.coins = shopShown.taken = null;
    updateButtons();
    world.shopRequest('buy');               // it opens showing what there is to buy
  }
  const answer = change?.answer || null;
  const before = { coins: shopShown.coins, taken: shopShown.taken };
  if (answer) showShopAnswer(answer);

  const shopkeeper = world.beings.get(shop.npc);
  const name = shopkeeper && shopkeeper.name ? shopkeeper.name : t('shop.title');   // an NPC's, cut at its #
  $('shop-title').textContent = name;
  $('shop-title').title = name;
  const owned = world.status.coins;
  // While a purchase or a sale waits for its answer the figures stay: the server sends the coins and the
  // inventory changed just before its answer, which then moves them.
  const waiting = shop.pending && !shop.answered;
  if (!waiting || shopShown.coins === null) drawShopCounts(answer);
  const selling = shop.mode === 'sell';
  $('shop-buy').setAttribute('aria-selected', String(shop.mode === 'buy'));
  $('shop-sell').setAttribute('aria-selected', String(selling));

  // What is offered in this tab: {key, item, price, limit (how many at most), by (what holds the limit), owned}.
  let offers = [];
  if (selling) {
    offers = sellable(shop).map(([index, price]) => {
      const entry = world.inventory.get(index);
      return { key: index, item: entry.item, price, limit: entry.amount, by: null, owned: entry.amount };
    });
  } else if (shop.mode === 'buy') {
    offers = shop.offer.map(({ item, price }) => {
      const { most, by } = mostToBuy(item, price);
      return { key: item, item, price, limit: most, by, owned: carriedOf(item) };
    });
  }
  const empty = $('shop-empty');
  empty.hidden = offers.length > 0 || shop.mode === 'choose';
  empty.textContent = t(selling ? 'shop.nothingToSell' : 'shop.nothingForSale');

  let chosen = offers.find((o) => o.key === shopSelection.key) || null;
  if (chosen) shopSelection.last = { ...chosen, mode: shop.mode };
  else shopSelection.key = null;
  // A sale of all a slot held takes its row away: the detail stays while the button says the shop answer.
  if (!chosen && shopAnswer && shopSelection.last?.mode === shop.mode) chosen = { ...shopSelection.last, limit: 0, gone: true };
  drawShopRows(offers, selling, owned);

  $('shop-detail').hidden = !chosen;
  if (!chosen) return;
  const item = data.item(chosen.item);
  shopSelection.amount = Math.max(1, Math.min(shopSelection.amount, Math.max(1, chosen.limit)));
  const amount = shopSelection.amount;
  const total = amount * chosen.price;
  $('shop-item-name').textContent = item.name;
  $('shop-item-description').textContent = item.description;
  drawFacts($('shop-item-facts'), chosen.item);
  $('shop-count').textContent = amount;
  const set = (n) => { shopSelection.amount = Math.max(1, Math.min(n, Math.max(1, chosen.limit))); endShopAnswer(); drawShop(); };
  const amounts = { 'shop-less': amount - 1, 'shop-more': amount + 1, 'shop-five': 5, 'shop-ten': 10, 'shop-max': chosen.limit };
  for (const [id, n] of Object.entries(amounts)) {
    $(id).disabled = n < 1 || n > Math.max(1, chosen.limit) || n === amount;
    $(id).onclick = () => set(n);
  }
  $('shop-total').replaceChildren(...moneyElement(total).childNodes);
  $('shop-left-label').textContent = t(selling ? 'shop.after' : 'shop.left');
  $('shop-left').replaceChildren(...moneyElement(selling ? owned + total : owned - total).childNodes);
  const s = world.status;
  const weighs = !selling && item.weight > 0 && s.maxWeight > 0;
  $('shop-weight-line').hidden = !weighs;
  if (weighs) {
    const after = s.weight + amount * item.weight;
    $('shop-weight').textContent = `${money(after)}/${money(s.maxWeight)}`;
    $('shop-weight-line').setAttribute('aria-label', t('shop.weightAfter', { n: after, max: s.maxWeight }));
  }
  drawShopButton(shop, chosen, selling, amount, total, owned);
  if (answer?.done) shopFlight(answer, before);
}

/** The bag count and the coins of the shop's top: counted to their new figures after an answer that went
 *  through (the bag's once the flying icon lands on it, buying; the coins' once the coin does, selling), else
 *  written at once. */
function drawShopCounts(answer) {
  const taken = world.inventory.size;
  const owned = world.status.coins;
  const bag = (n) => `${n}/${INVENTORY_SLOTS}`;
  $('shop-bag').setAttribute('aria-label', t('shop.bagCount', { n: taken, total: INVENTORY_SLOTS }));
  $('shop-coins').setAttribute('aria-label', `${t('hud.coins')}: ${coins(owned)}`);
  const counted = answer?.done && shopShown.coins !== null;
  const buying = answer?.mode !== 'sell';
  rollFigure($('shop-bag-count'), counted ? shopShown.taken : null, taken, bag, 'bag', buying ? FLIGHT_MS : 0);
  rollFigure($('shop-coins-count'), counted ? shopShown.coins : null, owned, money, 'coins', buying ? 0 : FLIGHT_MS);
  shopShown.taken = taken;
  shopShown.coins = owned;
}

/** Writes a figure, counting from `from` to `to` in COUNT_MS after `delay` ms when `from` is given (what: the
 *  bag count or the coins, for the test API). A count under way to the same figure is left to end. */
function rollFigure(element, from, to, write, what, delay = 0) {
  const now = performance.now();
  if (from === null && element._rollTo === to && now < (element._rollUntil || 0)) return;
  cancelAnimationFrame(element._roll || 0);
  clearTimeout(element._rollDelay);
  element._rollTo = to;
  element._rollUntil = 0;
  if (from === null || from === to || REDUCED_MOTION.matches) {
    element.textContent = write(to);
    return;
  }
  element.textContent = write(from);
  element._rollUntil = now + delay + COUNT_MS;
  shopEffect('count', what, '', COUNT_MS);
  element._rollDelay = setTimeout(() => {
    const began = performance.now();
    const step = (time) => {
      const k = Math.min(1, (time - began) / COUNT_MS);
      element.textContent = write(Math.round(from + (to - from) * (1 - (1 - k) ** 3)));
      element._roll = k < 1 ? requestAnimationFrame(step) : 0;
    };
    element._roll = requestAnimationFrame(step);
  }, delay);
}

/** The rows of the list, kept from one drawing to the next while the list is the same (their icons are not
 *  drawn again, and the focus stays). */
function drawShopRows(offers, selling, owned) {
  const signature = `${selling ? 'sell' : 'buy'}:${offers.map((o) => `${o.key}/${o.item}`).join(',')}`;
  if (signature !== shopRows.signature) {
    shopRows = { signature, rows: new Map() };
    $('shop-slots').replaceChildren(...offers.map((o) => {
      const row = createButton('', null, 'shop-row');
      const text = document.createElement('span');
      text.className = 'shop-row-text';
      const name = document.createElement('span');
      name.className = 'shop-row-name';
      name.textContent = data.item(o.item).name;
      const carried = document.createElement('span');
      carried.className = 'shop-row-owned';
      text.append(name, carried);
      row.append(createIcon(o.item), text, moneyElement(o.price));
      row.dataset.key = o.key;
      shopRows.rows.set(o.key, row);
      return row;
    }));
  }
  for (const o of offers) {
    const row = shopRows.rows.get(o.key);
    const affordable = selling || o.price <= owned;
    row.classList.toggle('selected', o.key === shopSelection.key);
    row.classList.toggle('unaffordable', !affordable);
    row.querySelector('.money-figure').textContent = money(o.price);
    const carried = row.querySelector('.shop-row-owned');
    carried.textContent = o.owned > 0 ? t('shop.owned', { n: o.owned }) : '';
    carried.hidden = o.owned < 1;
    row.dataset.owned = o.owned;
    row.setAttribute('aria-label', t('shop.price', { name: data.item(o.item).name, total: coins(o.price) })
      + (o.owned > 0 ? `, ${t('shop.owned', { n: o.owned })}` : ''));
    row.onclick = () => {
      if (shopSelection.key !== o.key) { shopSelection.key = o.key; shopSelection.amount = 1; endShopAnswer(); }
      drawShop();
    };
  }
}

/** The button that buys or sells: what and for how much; while pending, a turning coin and "Buying…"; the shop
 *  answer once it came; or why it cannot (coins short, too heavy, no room). The same button is kept from one
 *  drawing to the next, and marked off rather than disabled, so the focus a keyboard or a screen reader gave it
 *  stays on it. */
function drawShopButton(shop, chosen, selling, amount, total, owned) {
  const waiting = shop.pending && !shop.answered;
  const blocked = !selling && chosen.limit < 1;
  const off = blocked || Boolean(shop.pending) || Boolean(chosen.gone);
  let button = $('shop-buttons').querySelector('button');
  if (!button) {
    button = createButton('', null);
    $('shop-buttons').replaceChildren(button);
  }
  const icon = document.createElement('span');
  icon.className = 'icon-place';
  const label = document.createElement('span');
  label.className = 'label';
  const parts = [icon, label];
  let aria;
  let state = '';
  if (waiting) {
    icon.append(hudIcon('coin'));
    label.textContent = aria = t(shop.pending === 'sell' ? 'shop.selling' : 'shop.buying');
  } else if (shopAnswer) {
    state = shopAnswer.kind;
    icon.append(hudIcon(shopAnswer.kind === 'done' ? 'success' : 'failure'));
    label.textContent = aria = shopAnswer.text;
  } else if (blocked) {
    parts.shift();
    label.textContent = aria = chosen.by === 'weight' ? t('shop.refused.weight')
      : chosen.by === 'room' ? t('shop.refused.room') : chosen.by === 'stack' ? t('shop.refused.stack')
        : t('shop.short', { total: coins(chosen.price - owned) });
  } else {
    icon.append(hudIcon(selling ? 'sell' : 'buy'));
    label.textContent = t(selling ? 'shop.sellAmount' : 'shop.buyAmount', { n: amount });
    parts.push(moneyElement(total));
    aria = t(selling ? 'shop.sellCount' : 'shop.buyCount', { n: amount, total: coins(total) });
  }
  const look = `${state}|${waiting}|${aria}`;
  if (button.dataset.look !== look) {
    button.replaceChildren(...parts);
    button.dataset.look = look;
  }
  // A refusal shakes the button once it says why: here, after the drawing that wrote it.
  if (shopShake && state === 'refused') {
    shopShake = false;
    shakeShopButton(button);
  }
  button.classList.toggle('done', state === 'done');
  button.classList.toggle('refused', state === 'refused');
  button.setAttribute('aria-label', aria);
  button.setAttribute('aria-disabled', String(off));
  if (waiting) button.setAttribute('aria-busy', 'true');
  else button.removeAttribute('aria-busy');
  button.onclick = () => {
    if (off) return;
    if (!(selling ? world.shopSell(chosen.key, amount, total) : world.shopBuy(chosen.key, amount, total))) return;
    endShopAnswer();
    drawShop();
  };
}

/** Shows a shop answer on the button, with its tone, until it goes back by itself. */
function showShopAnswer(answer) {
  clearTimeout(shopAnswerTimer);
  if (answer.done) {
    shopSelection.amount = 1;
    shopAnswer = { kind: 'done', text: t(answer.mode === 'sell' ? 'shop.sold' : 'shop.bought', { n: answer.amount }) };
    sound.tone(answer.mode === 'sell' ? 'sell' : 'buy');
  } else {
    shopAnswer = { kind: 'refused', text: answer.refusal.text };
    sound.tone('refused');
    shopShake = !REDUCED_MOTION.matches;     // drawShopButton shakes it once it says why
  }
  // A screen reader is told: politely when it went through, at once when refused.
  $('shop-said').textContent = shopAnswer.kind === 'done' ? shopAnswer.text : '';
  $('shop-said-now').textContent = shopAnswer.kind === 'refused' ? shopAnswer.text : '';
  shopAnswerTimer = setTimeout(() => {
    endShopAnswer();
    if (world?.shop) drawShop();
  }, answer.done ? SHOP_DONE_MS : SHOP_REFUSED_MS);
}

/** The shop answer goes: the button plain again, no shake owed, and the screen reader's regions emptied, so that
 *  the next answer (run in another task: a press, the server's answer) is a new text there, the same words too. */
function endShopAnswer() {
  clearTimeout(shopAnswerTimer);
  shopAnswer = null;
  shopShake = false;
  $('shop-said').textContent = $('shop-said-now').textContent = '';
}

/** Shakes the button once (a refusal), recording what it says meanwhile for the test API. */
function shakeShopButton(button) {
  button.classList.remove('shaking');
  void button.offsetWidth;          // the animation starts again
  button.classList.add('shaking');
  shopEffect('shake', 'button', button.querySelector('.label')?.textContent ?? '', SHAKE_MS);
  setTimeout(() => button.classList.remove('shaking'), SHAKE_MS);
}

/** Records a part of a flight for the test API. */
function shopEffect(kind, to, text, duration) {
  const layer = $('shop-effects');
  shopEffects.push({ n: ++shopEffectCount, kind, to, text, duration, at: Math.round(performance.now()),
    blocks: getComputedStyle(layer).pointerEvents !== 'none' });
  if (shopEffects.length > SHOP_EFFECTS_KEPT) shopEffects.shift();
}

/** The flight of an answer that went through. Buying: the item's icon flies whole from the button to the bag count,
 *  in an arc, one per unit bought up to FLIGHT_ICONS_MOST, one after another, and the bag count bumps as the last
 *  lands; coins fly from the coins to the button, which bump; sparks burst from the button; what was paid floats
 *  up under the coins. Selling: coins fly from the button to the coins, which bump as the last lands, and what was
 *  paid floats there; sparks burst from the button. All of it under a second; nothing with reduced motion (the
 *  figures change at once). */
function shopFlight(answer, before) {
  if (REDUCED_MOTION.matches) return;
  const button = $('shop-buttons').querySelector('button');
  const buying = answer.mode !== 'sell';
  const bag = $('shop-bag'), coinsChip = $('shop-coins');
  const layer = $('shop-effects');
  if (!button || !bag || !coinsChip) return;
  const units = Math.max(1, answer.amount || 1);
  const changed = Math.abs(world.status.coins - (before.coins ?? world.status.coins)) || answer.total;
  const floatIt = () => shopFloat(layer, coinsChip, `${buying ? '−' : '+'}${money(changed)}`, buying);
  shopSparks(layer, centreIn(layer, button), 'button');
  if (buying) {
    const icons = Math.min(units, FLIGHT_ICONS_MOST);
    for (let i = 0; i < icons; i++) {
      const icon = answer.item !== null ? createIcon(answer.item) : hudIcon('coin');
      shopFly(layer, icon, 'item', button, bag, i * FLIGHT_STAGGER_MS, i === icons - 1 ? () => shopBump(bag, 'bag') : null);
    }
    const paid = Math.min(units, COIN_FLIGHTS_MOST);
    for (let i = 0; i < paid; i++) shopFly(layer, hudIcon('coin'), 'coin', coinsChip, button, i * FLIGHT_STAGGER_MS, null);
    shopBump(coinsChip, 'coins');
    floatIt();
  } else {
    const paid = Math.min(units, COIN_FLIGHTS_MOST);
    for (let i = 0; i < paid; i++) {
      shopFly(layer, hudIcon('coin'), 'coin', button, coinsChip, i * FLIGHT_STAGGER_MS,
        i === paid - 1 ? () => { shopBump(coinsChip, 'coins'); floatIt(); } : null);
    }
  }
}

/** One thing flying, from the middle of one element to the middle of another, over an arc FLIGHT_ARC px above the
 *  higher of the two: whole at the start, larger at the top of the arc, half its size as it lands; then landed(). */
function shopFly(layer, flying, piece, fromElement, toElement, delay, landed) {
  const from = centreIn(layer, fromElement), to = centreIn(layer, toElement);
  flying.classList.add('shop-flying');
  flying.dataset.piece = piece;
  flying.style.opacity = '0';                  // until its turn comes
  layer.append(flying);
  shopEffect('flight', piece === 'item' ? 'bag' : toElement === $('shop-coins') ? 'coins' : 'button', '', delay + FLIGHT_MS);
  const place = (p, scale) => `translate(${p.x - 16}px, ${p.y - 16}px) scale(${scale})`;
  const top = { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - FLIGHT_ARC };
  const flight = flying.animate([
    { transform: place(from, 1), opacity: 1 },
    { transform: place(top, 1.25), opacity: 1, offset: 0.5 },
    { transform: place(to, 0.5), opacity: 1 },
  ], { duration: FLIGHT_MS, delay, easing: 'cubic-bezier(.4,0,.6,1)' });
  flight.onfinish = () => {
    flying.remove();
    if (landed && !$('shop').hidden) landed();     // a shop closed meanwhile has nothing to bump nor float under
  };
}

/** The bag count or the coins bump. */
function shopBump(target, to) {
  target.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }],
    { duration: BUMP_MS, easing: 'ease-out' });
  shopEffect('bump', to, '', BUMP_MS);
}

/** The middle of an element (or a point of the screen), from the corner of the layer (CSS px). */
function centreIn(layer, element, point = null) {
  const l = layer.getBoundingClientRect();
  if (point) return { x: point.x - l.left, y: point.y - l.top };
  const r = element.getBoundingClientRect();
  return { x: r.left - l.left + r.width / 2, y: r.top - l.top + r.height / 2 };
}

/** What the coins changed by, floating up under them. */
function shopFloat(layer, coinsChip, text, minus) {
  if ($('shop').hidden) return;
  const float = document.createElement('span');
  float.className = `shop-float ${minus ? 'minus' : 'plus'}`;
  float.dataset.piece = 'float';
  float.textContent = text;
  layer.append(float);
  const chip = coinsChip.getBoundingClientRect(), l = layer.getBoundingClientRect();
  const x = chip.left - l.left + chip.width / 2 - float.offsetWidth / 2;
  const y = chip.bottom - l.top + FLOAT_RISE - 4;
  float.style.transform = `translate(${x}px, ${y - FLOAT_RISE}px)`;   // where it ends, should a frame show it without its animation
  float.style.opacity = '0';
  float.animate([
    { transform: `translate(${x}px, ${y}px)`, opacity: 0 },
    { transform: `translate(${x}px, ${y - 8}px)`, opacity: 1, offset: 0.2 },
    { transform: `translate(${x}px, ${y - 18}px)`, opacity: 1, offset: 0.7 },
    { transform: `translate(${x}px, ${y - FLOAT_RISE}px)`, opacity: 0 },
  ], { duration: FLOAT_MS, easing: 'ease-out' }).onfinish = () => float.remove();
  shopEffect('float', 'coins', text, FLOAT_MS);
}

/** SPARKS squares bursting SPARK_REACH px from a point, one of each color in turn. */
function shopSparks(layer, at, to) {
  for (let i = 0; i < SPARKS; i++) {
    const spark = document.createElement('span');
    spark.className = i % 2 ? 'shop-spark light' : 'shop-spark';
    spark.dataset.piece = 'spark';
    layer.append(spark);
    const angle = (i / SPARKS) * Math.PI * 2 + Math.PI / SPARKS;
    const reach = SPARK_REACH - (i % 2) * 6;
    spark.animate([
      { transform: `translate(${at.x}px, ${at.y}px) scale(1.5)`, opacity: 1 },
      { transform: `translate(${at.x + Math.cos(angle) * reach}px, ${at.y + Math.sin(angle) * reach}px) scale(0.5)`, opacity: 0 },
    ], { duration: SPARKS_MS, easing: 'ease-out' }).onfinish = () => spark.remove();
  }
  shopEffect('sparks', to, '', SPARKS_MS);
}

function setUpShop() {
  const tab = (mode) => { shopSelection.key = null; endShopAnswer(); world.shopRequest(mode); };
  $('shop-buy').addEventListener('click', () => tab('buy'));
  $('shop-sell').addEventListener('click', () => tab('sell'));
  $('close-shop').addEventListener('click', () => world.shopClose());
}

// --- player menu -----------------------------------------------------------------------------------------
// Tapping (or clicking) another player on the map opens it: what can be done with that player, as the Mana
// client's menu of a being (gui/popupmenu.cpp): trade, whisper, ignore.

let playerMenuFor = null;        // {id, name} of the player the menu is about
// The menu opens under the finger that tapped the player: the second tap of a double tap would press the button
// it finds there. Right after opening it takes no tap, as the trade window takes no key.
const PLAYER_MENU_TAPS_AFTER_MS = 500;
let playerMenuOpenedAt = 0;

function openPlayerMenu(being) {
  playerMenuFor = { id: being.id, name: being.name };
  world.pickTarget(being);         // a spell shortcut names it
  if (!$('chat').hidden) closeChat();
  if ($('player-menu').hidden) playerMenuOpenedAt = performance.now();
  openWindow('player-menu', drawPlayerMenu);
}

function closePlayerMenu() {
  $('player-menu').hidden = true;
  updateButtons();
}

function drawPlayerMenu() {
  if (!playerMenuFor || !world) return;
  const { name } = playerMenuFor;
  $('player-menu-name').textContent = name;
  $('player-menu').setAttribute('aria-label', t('playerMenu.title', { name }));
  // What the hover card says of a player on a computer, under its name: a phone has no hover card.
  const being = world.beings.get(playerMenuFor.id);
  const facts = being && being.name === name ? playerFacts(being) : [];
  $('player-menu-facts').textContent = facts.join(' · ');
  $('player-menu-facts').hidden = !facts.length;
  const isIgnored = !!ignored && ignored.has(name);
  $('player-menu-ignore').textContent = t(isIgnored ? 'playerMenu.unignore' : 'playerMenu.ignore');
  $('player-menu-ignore').setAttribute('aria-pressed', String(isIgnored));
  // Attack only where the server allows it (a PvP map, or the same PvP channel): elsewhere it does not show.
  $('player-menu-attack').hidden = !world.canAttackPlayer(being && being.name === name ? being : null);
  $('player-menu-trade').hidden = !world.trade.enabled;
  $('player-menu-trade').disabled = !!world.trade.current;
  // Any party member may invite (the server asks for no leader); not who is in the party already.
  $('player-menu-invite').hidden = !!being && being.name === name && world.party.isMemberBeing(being);
  $('player-menu-invite').disabled = !!world.party.starting;
}

function setUpPlayerMenu() {
  $('player-menu').addEventListener('click', (e) => {
    if (performance.now() - playerMenuOpenedAt >= PLAYER_MENU_TAPS_AFTER_MS) return;
    e.stopPropagation();
    e.preventDefault();
  }, { capture: true });
  $('close-player-menu').addEventListener('click', closePlayerMenu);
  $('player-menu-trade').addEventListener('click', () => {
    const being = playerMenuFor && world.beings.get(playerMenuFor.id);
    closePlayerMenu();
    // The id must still be the player the menu names (an id is reused once its player leaves the sight).
    if (!being || being.dead || being.type !== 'player' || being.name !== playerMenuFor.name) showNotice(t('trade.notNear', { name: playerMenuFor ? playerMenuFor.name : '' }));
    else world.trade.request(being);
  });
  $('player-menu-invite').addEventListener('click', () => {
    const being = playerMenuFor && world.beings.get(playerMenuFor.id);
    closePlayerMenu();
    if (!being || being.type !== 'player' || being.name !== playerMenuFor.name) showNotice(t('party.notNear', { name: playerMenuFor ? playerMenuFor.name : '' }));
    else world.party.invite(being);
  });
  $('player-menu-attack').addEventListener('click', () => {
    const being = playerMenuFor && world.beings.get(playerMenuFor.id);
    closePlayerMenu();
    if (!being || being.name !== playerMenuFor.name || !world.attackPlayer(being)) {
      showNotice(t('playerMenu.cannotAttack', { name: playerMenuFor ? playerMenuFor.name : '' }));
    }
  });
  $('player-menu-whisper').addEventListener('click', () => {
    if (!playerMenuFor) return;
    const name = playerMenuFor.name;
    closePlayerMenu();
    openWhisperTab(name);
  });
  $('player-menu-ignore').addEventListener('click', () => {
    if (!playerMenuFor || !ignored) return;
    setIgnored(playerMenuFor.name, !ignored.has(playerMenuFor.name));
    drawPlayerMenu();
  });
}

// --- party -----------------------------------------------------------------------------------------------
// While the local player is in a party, the party list of the HUD shows the other party members, a few rows at
// most: each one's name and, when the server tells it, its HP. Touching it opens the party window: every member,
// the sharing, leaving, and for the party leader the kick, asked first. An invitation shows as a trade request
// does, without taking the focus from what the player is doing. party.js has the rules.

const PARTY_ROWS = 4;            // rows of the party list; beyond them it says how many more
const PARTY_LIST_EVERY_MS = 500; // who is in sight changes without a word of the server
let partyListDrawn = '';         // what the party list shows: it is rebuilt only when this changes
let partyListNextTime = 0;
let partyKickFor = null;         // {id, name}: the member the party window asks about kicking
let cardsTop = 0;                // where the trade request and the party invitation were last put, in px

/** The party list's rows: {name, hp: percent or null, state: 'here' | 'elsewhere' | 'offline', stale: its HP
 *  is the last told, the member being out of sight} and how many more members there are. */
function partyRows() {
  const others = world.party.others();
  return {
    rows: others.slice(0, PARTY_ROWS).map((m) => {
      const hp = world.party.hpOf(m);
      return { name: m.name, hp: hp === null ? null : Math.round(hp * 100), state: world.party.place(m),
        stale: hp !== null && !world.beings.has(m.id), dead: world.party.isDead(m) };
    }),
    more: Math.max(0, others.length - PARTY_ROWS),
  };
}

/** Puts the trade request and the party invitation under the party's place of the HUD, wherever it ends now
 *  (the party list grows with its rows). While a window hides that place, they stay where they were. */
function placeCards() {
  const anchor = [$('party-list'), $('coins')].find((element) => !element.hidden);
  const box = anchor ? anchor.getBoundingClientRect() : null;
  if (!box || !box.height) return;
  const top = Math.round(box.bottom + 8);
  if (top === cardsTop) return;
  cardsTop = top;
  $('game-screen').style.setProperty('--cards-top', `${top}px`);
}

function drawPartyList(now = Infinity) {
  if (!world || now < partyListNextTime) return;
  partyListNextTime = performance.now() + PARTY_LIST_EVERY_MS;
  placeCards();
  const c = world.party.current;
  const { rows, more } = c ? partyRows() : { rows: [], more: 0 };
  const signature = JSON.stringify([c && c.name, rows, more]);
  if (signature === partyListDrawn) return;
  partyListDrawn = signature;
  $('party-list').setAttribute('aria-label', c ? t('party.listLabel', { party: c.name }) : '');
  $('party-rows').replaceChildren(...rows.map((row) => {
    const span = document.createElement('span');
    span.className = `party-row ${row.state}${row.stale ? ' stale' : ''}${row.dead ? ' dead' : ''}`;
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = row.name;
    if (row.dead) {
      // In words, beside the name: an empty bar says little, and a color alone says nothing to some. On the
      // name's own line, so that the row is as tall as it was and nothing under the party list moves.
      const line = document.createElement('span');
      line.className = 'line';
      const mark = document.createElement('span');
      mark.className = 'dead-mark';
      mark.textContent = t('party.dead');
      line.append(name, mark);
      span.append(line);
    } else span.append(name);
    if (row.hp !== null) {
      const bar = document.createElement('span');
      bar.className = 'bar';
      const fill = document.createElement('span');
      fill.className = 'fill';
      fill.style.width = `${row.hp}%`;
      bar.append(fill);
      span.append(bar);
    }
    return span;
  }));
  $('party-more').hidden = !more;
  $('party-more').textContent = more ? t('party.more', { n: more }) : '';
  placeCards();
}

function drawPartyInvitation() {
  const invitation = world.party.invitation;
  $('party-invitation').hidden = !invitation;
  if (!invitation) return;
  // From a party, or while one is being created, an invitation can only be declined: the server would take
  // the yes and leave the player in neither. Who invites can be ignored from here, when it has a name.
  $('party-accept').hidden = !world.party.canAccept;
  $('party-decline-ignore').hidden = !invitation.from;
  $('party-invitation-text').textContent = invitation.from
    ? t('party.invites', { name: invitation.from, party: invitation.party })
    : t('party.invitesSomeone', { party: invitation.party });
}

/** The party window's member rows, in the server's order: {id, name, leader, state, map, kick: whether the
 *  local player can kick it}. */
function partyWindowRows() {
  const party = world.party;
  if (!party.current) return [];
  return party.current.members.map((m) => ({ id: m.id, name: m.name, leader: m.leader, map: m.map,
    state: party.place(m) === 'here' ? 'online' : party.place(m), dead: party.isDead(m),
    kick: party.isLeader && m.id !== world.localPlayer.id }));
}

function drawPartyWindow() {
  const party = world.party;
  const c = party.current;
  $('party-title').textContent = c ? c.name : t('party.title');
  const naming = !c && !!party.naming;
  $('party-none').hidden = !!c || naming;
  $('party-naming').hidden = !naming;
  $('party-start').disabled = !!party.starting;
  for (const id of ['party-members', 'party-sharing', 'party-leave']) $(id).hidden = !c;
  if (partyKickFor && !(party.isLeader && party.isMember(partyKickFor.id))) partyKickFor = null;
  $('party-kick').hidden = !partyKickFor;
  if (partyKickFor) $('party-kick-text').textContent = t('party.kickAsk', { name: partyKickFor.name });
  if (!c) return;
  $('party-members').replaceChildren(...partyWindowRows().map((row) => {
    const li = document.createElement('li');
    li.className = `${row.state}${row.dead ? ' dead' : ''}`;
    const who = document.createElement('span');
    const name = document.createElement('strong');
    name.textContent = row.id === world.localPlayer.id ? t('party.self', { name: row.name }) : row.name;
    who.append(name);
    if (row.dead) {
      const mark = document.createElement('small');
      mark.textContent = t('party.dead');
      who.append(mark);
    } else if (row.state !== 'online') {
      const where = document.createElement('small');
      where.textContent = row.state === 'offline' ? t('party.offline') : t('party.onMap', { map: row.map });
      who.append(where);
    }
    li.append(who);
    if (row.leader) {
      const leader = document.createElement('span');
      leader.className = 'leader';
      leader.textContent = t('party.leader');
      li.append(leader);
    }
    if (row.kick) {
      const kick = createButton(t('party.kick'), () => { partyKickFor = { id: row.id, name: row.name }; drawPartyWindow(); }, 'kick');
      kick.setAttribute('aria-label', t('party.kickName', { name: row.name }));
      li.append(kick);
    }
    return li;
  }));
  // The switches show what the server last said; only who may change the sharing can move them.
  $('party-share-experience-input').checked = !!c.experience;
  $('party-share-items-input').checked = !!c.items;
  $('party-share-experience-input').disabled = !party.canShare;
  $('party-share-items-input').disabled = !party.canShare;
  $('party-sharing-note').hidden = party.canShare;
  $('party-leave').disabled = party.leaving;
}

/** The party, its invitation or its creation changed. Who the next chat lines go to stays as the player chose
 *  it: after a lost connection the server tells the party again. */
function onParty() {
  if (!world) return;
  drawPartyList();
  drawPartyInvitation();
  if (!$('party').hidden) drawPartyWindow();
  if (!$('player-menu').hidden) drawPlayerMenu();
  drawChatBar();
  updateButtons();
}

/** The local player left the party or was taken out of it: the party tab goes with its lines, as the Mana
 *  client's; when it was open the general tab opens, and the line being written for the party is held back once
 *  (submitChat). */
function onPartyEnded() {
  const open = chatTabs.open === 'party';
  chatTabs.unread.delete('party');
  if (open) chatTabs.open = 'general';
  world.forgetChatTab('party', true);
  if (open) { openChatTab('general'); heldLine = 'party.notInParty'; } else drawChatBar();
}

/** The player asks to type a name for a party: the party window, with the focus in its name field. */
function namePartyInWindow() {
  if (!world || panelInTheWay()) return;
  if (!$('chat').hidden) closeChat();
  openWindow('party', drawPartyWindow);
  $('party-name-input').value = '';
  $('party-name-input').focus();
}

function setUpParty() {
  const open = () => { if (world && !panelInTheWay()) { if (!$('chat').hidden) closeChat(); openWindow('party', drawPartyWindow); } };
  $('open-party').addEventListener('click', open);
  $('party-list').addEventListener('click', open);
  $('close-party').addEventListener('click', () => { $('party').hidden = true; updateButtons(); });
  $('party-accept').addEventListener('click', () => world.party.respond(true));
  $('party-decline').addEventListener('click', () => world.party.respond(false));
  $('party-decline-ignore').addEventListener('click', () => {
    const from = world.party.invitation && world.party.invitation.from;
    world.party.respond(false);
    if (from && ignored && !ignored.has(from)) setIgnored(from, true);
  });
  $('party-naming').addEventListener('submit', (e) => {
    e.preventDefault();
    if (world.party.createNamed($('party-name-input').value)) $('party-name-input').blur();
  });
  $('party-leave').addEventListener('click', () => world.party.leave());
  $('party-kick-confirm').addEventListener('click', () => {
    if (partyKickFor) world.party.kick(partyKickFor.id);
    partyKickFor = null;
    drawPartyWindow();
  });
  $('party-kick-cancel').addEventListener('click', () => { partyKickFor = null; drawPartyWindow(); });
  // A switch asks the server and goes back to what the server last said: its answer moves it.
  for (const [id, key] of [['party-share-experience-input', 'experience'], ['party-share-items-input', 'items']]) {
    $(id).addEventListener('change', () => { world.party.share({ [key]: $(id).checked }); drawPartyWindow(); });
  }
}

// --- death card ------------------------------------------------------------------------------------------
// While the local player is dead a small card says so and offers the respawn, where the trade request and the
// party invitation show; the map stays in view (who comes near is seen), and so do the chat and the windows.
// What a dead player cannot do is not asked of the server (world.js; clif.cpp's pc_isdead checks), and a tap
// that would be lost says why. In a party the respawn is asked about first, in the card, as the kick is in the
// party window: a party member may be on its way. The card takes no key, as the other cards: Enter goes on
// writing in the chat, and never respawns; Escape, with nothing else to close, takes the question back.

const DEAD_NOTICE_EVERY_MS = 2500;      // "you cannot do that while dead" is not said at every tap
const RESPAWN_AGAIN_MS = 3000;          // a respawn the server did not answer can be asked again after this
// A button that respawns takes no tap for this long after it comes under the finger without the player's doing:
// the card showing (a tap on its way to the map), the question showing (the second tap of a double tap), the
// question going with the party (a tap on its way to "Wait"). The player menu does the same.
const DEATH_TAPS_AFTER_MS = 500;
const deathCard = { asking: false, askedAt: -Infinity, drawn: '', noticeAt: -Infinity, deafSince: -Infinity };

function deathCardDeaf() { return performance.now() - deathCard.deafSince < DEATH_TAPS_AFTER_MS; }

/** Whether the local player is dead, which the death card shows: not during a reconnection, whose overlay
 *  says what matters then (the server brings a dead player back alive, on its save point). */
function localDead() { return !!world && world.localPlayer.dead && !world.offline; }

/** The local player is dead and asks for something the server refuses the dead: says so (not at every tap)
 *  and returns true. */
function deadRefusal() {
  if (!localDead()) return false;
  const now = performance.now();
  if (now - deathCard.noticeAt >= DEAD_NOTICE_EVERY_MS) {
    deathCard.noticeAt = now;
    showNotice(t('game.deadCannot'));
  }
  return true;
}

/** The server told the local player's death (also when it tells it again). */
function onDied() {
  // What the player was about to do with another player is over: a dead player trades with nobody.
  if (!$('player-menu').hidden) closePlayerMenu();
  drawDeathCard();
}

/** Puts the death card in line with the local player: shown while it is dead, asking or not. Every frame:
 *  the death ends in several ways (a map change, a resurrection, a reconnection) and the party comes and goes. */
function drawDeathCard() {
  const dead = localDead();
  const inParty = dead && !!world.party.current;
  if (deathCard.asking && dead && !inParty) deathCard.deafSince = performance.now();   // the party went: so does the question
  if (!dead || !inParty) deathCard.asking = false;
  const waiting = dead && performance.now() - deathCard.askedAt < RESPAWN_AGAIN_MS;
  const drawn = `${dead}|${deathCard.asking}|${waiting}`;
  if (drawn === deathCard.drawn) return;
  const was = deathCard.drawn.startsWith('true');
  deathCard.drawn = drawn;
  $('game-screen').classList.toggle('local-dead', dead);
  $('death-card').hidden = !dead;
  if (dead !== was) {
    if (!dead) deathCard.askedAt = -Infinity;
    else deathCard.deafSince = performance.now();
    placeDialog();                 // a dialog waits out of sight while dead
    // The bag's buttons and the shortcuts follow: unavailable while dead.
    if (world) drawHud();
  }
  if (!dead) return;
  // Both texts are laid in the same place and the card keeps the taller one's height either way, whatever the
  // font, its size or the language: the buttons stay put when it asks.
  $('death-said').textContent = t(deathCard.asking ? 'game.respawnAsk' : 'game.dead');
  $('death-unsaid').textContent = t(deathCard.asking ? 'game.dead' : 'game.respawnAsk');
  $('death-respawn').hidden = deathCard.asking;
  $('death-respawn').disabled = waiting;
  $('death-confirm').hidden = !deathCard.asking;
  $('death-cancel').hidden = !deathCard.asking;
}

function respawn() {
  if (!localDead()) return;
  deathCard.asking = false;
  deathCard.askedAt = performance.now();
  world.respawn();
  drawDeathCard();
}

function setUpDeathCard() {
  $('death-respawn').addEventListener('click', () => {
    if (!localDead()) return;
    // In a party, the question first; with no party, one tap respawns.
    if (deathCardDeaf()) return;
    if (world.party.current) { deathCard.asking = true; deathCard.deafSince = performance.now(); drawDeathCard(); } else respawn();
  });
  $('death-confirm').addEventListener('click', () => { if (!deathCardDeaf()) respawn(); });
  $('death-cancel').addEventListener('click', () => { deathCard.asking = false; drawDeathCard(); });
}

// --- trade -----------------------------------------------------------------------------------------------
// A trade request shows as a card under the minimap, with no focus taken from what the player is doing (a
// dialog, a shop, the chat); its buttons answer it. The trade window shows the other player's offer first,
// then the local player's, the bag to pick from, and the buttons. Once both offers are confirmed it says, in
// words, what each side gives, and marks what the other player changed after the local player confirmed.

const tradePick = { slot: null, amount: 1 };   // the bag slot picked to offer, and how many
const TRADE_KEYS_AFTER_MS = 500; // the trade window's keys wait this long after it opens
let tradeOpenedAt = 0;

function onTrade() {
  drawTrade();
  if (!$('player-menu').hidden) drawPlayerMenu();
  updateButtons();
}

/** "2 Manzana, Sombrero y 10 monedas", or "nada". */
function offerWords(offer) {
  const parts = offer.items.map((i) => (i.amount > 1 ? t('trade.itemAmount', { n: i.amount, name: data.item(i.item).name })
    : data.item(i.item).name));
  if (offer.coins) parts.push(coins(offer.coins));
  if (!parts.length) return t('trade.nothingWord');
  return parts.length === 1 ? parts[0] : t('trade.listAnd', { list: parts.slice(0, -1).join(', '), last: parts[parts.length - 1] });
}

/** The rows of an offer: icon, name, amount; what came after the local player confirmed is marked. */
function drawOffer(list, offer) {
  const rows = offer.items.map((i) => {
    const li = document.createElement('li');
    li.append(createIcon(i.item));
    const name = document.createElement('span');
    name.textContent = data.item(i.item).name;
    li.append(name);
    if (i.amount > 1) {
      const amount = document.createElement('b');
      amount.textContent = `× ${i.amount}`;
      li.append(amount);
    }
    if (i.late) { li.classList.add('late'); li.dataset.label = t('trade.late'); }
    return li;
  });
  const money = document.createElement('li');
  money.className = `coins${offer.coinsLate ? ' late' : ''}`;
  if (offer.coinsLate) money.dataset.label = t('trade.late');
  money.textContent = offer.coins ? coins(offer.coins) : t('trade.noCoins');
  if (!offer.items.length && !offer.coins) money.textContent = t('trade.nothing');
  list.replaceChildren(...rows, money);
}

function drawTradeRequest(c) {
  const show = !!c && c.state !== 'open';
  $('trade-request').hidden = !show;
  if (!show) return;
  const asked = c.state === 'asked';
  $('trade-request-text').textContent = t(asked ? 'trade.asks' : 'trade.waiting', { name: c.partner });
  $('trade-accept').hidden = !asked;
  $('trade-accept').disabled = !!c.accepted;
  $('trade-decline').hidden = !asked;
  $('trade-request-cancel').hidden = asked;
}

/** What of the bag can go into the offer: what is not worn nor already in it, in slot order. */
function tradeBag(c) {
  return [...world.inventory].filter(([slot, entry]) => !entry.equipped
    && !c.mine.items.some((i) => i.slot === slot) && !c.adding.some((a) => a.slot === slot))
    .sort(([a], [b]) => a - b);
}

function drawTrade() {
  const c = world ? world.trade.current : null;
  drawTradeRequest(c);
  const box = $('trade');
  if (!c || c.state !== 'open') {
    if (!box.hidden) { box.hidden = true; tradePick.slot = null; updateButtons(); }
    return;
  }
  if (box.hidden) {
    hideWindows();
    closeChat();
    box.hidden = false;
    tradeOpenedAt = performance.now();
    tradePick.slot = null;
    $('trade-coins-input').value = '';
    updateButtons();
  }
  const name = c.partner;
  const both = c.mine.confirmed && c.theirs.confirmed;
  $('trade-title').textContent = t('trade.title', { name });
  $('trade-theirs-title').textContent = t('trade.theyOffer', { name });
  $('trade-mine-title').textContent = t('trade.youOffer');
  for (const [side, offer] of [['theirs', c.theirs], ['mine', c.mine]]) {
    $(`trade-${side}`).classList.toggle('confirmed', offer.confirmed);
    $(`trade-${side}-state`).textContent = t(offer.confirmed ? 'trade.confirmedState' : 'trade.openState');
    drawOffer($(`trade-${side}-items`), offer);
  }
  $('trade-warning').hidden = !c.changedAfterConfirm;
  $('trade-warning').textContent = t('trade.changedAfterConfirm', { name });
  $('trade-summary').hidden = !both;
  $('trade-summary').textContent = both ? t('trade.summary', { give: offerWords(c.mine), get: offerWords(c.theirs) }) : '';

  // Picking what to offer, until the local player taps "Confirm".
  const frozen = c.mine.confirmed || c.confirming;
  $('trade-pick').hidden = frozen;
  if (!frozen) {
    const bag = tradeBag(c);
    if (!bag.some(([slot]) => slot === tradePick.slot)) tradePick.slot = null;
    $('trade-bag-empty').hidden = bag.length > 0;
    $('trade-bag').replaceChildren(...bag.map(([slot, entry]) => {
      const b = createSlot(entry.item, entry.amount, () => { tradePick.slot = slot; tradePick.amount = 1; drawTrade(); },
        slot === tradePick.slot ? ' selected' : '');
      b.dataset.slot = slot;
      b.setAttribute('aria-label', `${data.item(entry.item).name}${entry.amount > 1 ? ` × ${entry.amount}` : ''}`);
      return b;
    }));
    const entry = world.inventory.get(tradePick.slot);
    $('trade-pick-detail').hidden = !entry;
    if (entry) {
      tradePick.amount = Math.max(1, Math.min(tradePick.amount, entry.amount));
      $('trade-pick-name').textContent = data.item(entry.item).name;
      $('trade-count').textContent = tradePick.amount;
      $('trade-less').disabled = tradePick.amount <= 1;
      $('trade-more').disabled = tradePick.amount >= entry.amount;
      $('trade-all').disabled = tradePick.amount >= entry.amount;
      $('trade-add').textContent = t('trade.add', { n: tradePick.amount });
    }
    $('trade-coins-input').placeholder = t('trade.coinsHave', { n: world.status.coins });
    $('trade-coins-input').max = String(world.status.coins);
  }

  // The main button: confirm, wait for the other, agree, wait again.
  const confirm = $('trade-confirm'), agree = $('trade-agree');
  confirm.hidden = both;
  agree.hidden = !both;
  if (c.confirming) {
    confirm.textContent = t('trade.confirming');
    confirm.disabled = true;
  } else if (!c.mine.confirmed) {
    confirm.textContent = t('trade.confirm');
    confirm.disabled = c.adding.length > 0;
  } else if (!c.theirs.confirmed) {
    confirm.textContent = t('trade.waitingConfirm', { name });
    confirm.disabled = true;
  }
  agree.textContent = c.agreed ? t('trade.agreed', { name }) : t('trade.agree');
  agree.disabled = !world.trade.canAgree();
}

/** Tells the reason a trade action could not be done, if there is one. */
function tradeRefusal(reason) { if (reason) showNotice(t(reason)); }

function setUpTrade() {
  $('trade-accept').addEventListener('click', () => world.trade.respond(true));
  $('trade-decline').addEventListener('click', () => world.trade.respond(false));
  $('trade-request-cancel').addEventListener('click', () => world.trade.cancel());
  $('close-trade').addEventListener('click', () => world.trade.cancel());
  $('trade-cancel').addEventListener('click', () => world.trade.cancel());
  $('trade-confirm').addEventListener('click', () => world.trade.confirm());
  $('trade-agree').addEventListener('click', () => world.trade.agree());
  $('trade-less').addEventListener('click', () => { tradePick.amount--; drawTrade(); });
  $('trade-more').addEventListener('click', () => { tradePick.amount++; drawTrade(); });
  $('trade-all').addEventListener('click', () => {
    const entry = world.inventory.get(tradePick.slot);
    if (entry) { tradePick.amount = entry.amount; drawTrade(); }
  });
  $('trade-add').addEventListener('click', () => {
    if (tradePick.slot === null) return;
    const reason = world.trade.addItem(tradePick.slot, tradePick.amount);
    tradeRefusal(reason);
    if (!reason) tradePick.slot = null;
  });
  $('trade-coins-form').addEventListener('submit', (e) => {
    e.preventDefault();
    tradeRefusal(world.trade.setCoins($('trade-coins-input').value));
    $('trade-coins-input').blur();
  });
}

function setUpBag() {
  $('open-bag').addEventListener('click', () => openWindow('bag', drawBag));
  $('close-bag').addEventListener('click', () => {
    $('bag').hidden = true;
    updateButtons();
  });
}

// --- storage ---------------------------------------------------------------------------------------------
// The storage window, open while the server holds the storage open (storage.js): what is stored over what the
// character carries, as the trade window puts the offers over the bag, and a search field that narrows both
// lists by name, as the Mana client's storage window has one (gui/inventorywindow.cpp). An item touched goes
// to the other list: one at a tap; of an item with an amount above one, how many is chosen first. What is
// equipped is listed too, with its mark: the server unequips what is stored. A dialog that waits for the
// storage to close (a banker's) stays out of sight behind the window and shows again when it closes.

const storagePick = { from: null, slot: null, amount: 1 };   // the item picked ('stored' or 'bag', its slot), and how many
// A move makes the lists flow anew under the finger: for a moment after one they take no tap, or the second
// tap of a double tap would move whatever came to stand there. The player menu and the death card do the same.
const STORAGE_TAPS_AFTER_MS = 350;
let storageMovedAt = -Infinity;  // when a move was asked, or the lists last flowed anew (the server's answer came)
let storageOrder = '';           // the slots the two lists show, in order
let storageDrawn = null;         // what the window was last drawn from: nothing is done again while it holds
const storageCost = { draws: 0, made: 0, ms: 0 };   // for the test API: draws done, slots made, the last draw's cost

/** What the storage window lists, as [slot, entry] pairs: the storage by slot, and the inventory as the bag
 *  orders it (what is equipped first); with a search, only the items whose name holds what was typed. */
function storageLists() {
  const query = $('storage-search').value.trim().toLowerCase();
  const named = ([, entry]) => !query || data.item(entry.item).name.toLowerCase().includes(query);
  return {
    stored: [...world.storage.items].sort(([a], [b]) => a - b).filter(named),
    bag: [...world.inventory].sort(([ia, a], [ib, b]) => (b.equipped ? 1 : 0) - (a.equipped ? 1 : 0) || ia - ib).filter(named),
  };
}

/** The entry picked and how many of it can be moved at most; null when nothing is picked. */
function storagePicked() {
  if (!storagePick.from) return null;
  const stored = storagePick.from === 'stored';
  const entry = stored ? world.storage.items.get(storagePick.slot) : world.inventory.get(storagePick.slot);
  if (!entry) return null;
  return { entry, most: stored ? entry.amount : world.storage.storeLimit(storagePick.slot) };
}

/** Puts a list of the storage window in line with its entries: {slot, item, amount, classes, label, name}. A
 *  slot drawn already stays as it is and where it is: with hundreds of slots, a move draws again only what it
 *  changed, and the list stays scrolled where the player left it. */
function drawStorageSlots(list, entries, from) {
  const drawn = new Map([...list.children].map((b) => [b.dataset.drawn, b]));
  const wanted = entries.map((e) => {
    const signature = [e.slot, e.item, e.amount, e.classes, e.label, e.name].join('|');
    let b = drawn.get(signature);
    if (!b) {
      b = createSlot(e.item, e.amount, () => storageTap(from, e.slot), e.classes);
      storageCost.made++;
      b.dataset.drawn = signature;
      b.setAttribute('aria-label', e.name);
      if (e.label) b.dataset.label = e.label;
    }
    return b;
  });
  const keep = new Set(wanted);
  for (const b of [...list.children]) if (!keep.has(b)) b.remove();
  wanted.forEach((b, i) => { if (list.children[i] !== b) list.insertBefore(b, list.children[i] || null); });
}

/** What the storage window is drawn from, as one text: the storage, the inventory, the search and the pick. */
function storageShows() {
  return [world.storage.version, $('storage-search').value, storagePick.from, storagePick.slot, storagePick.amount,
    ...[...world.inventory].map(([slot, entry]) => `${slot}:${entry.item}:${entry.amount}:${entry.equipped}`)].join('|');
}

function drawStorage() {
  const storage = world ? world.storage : null;
  const box = $('storage');
  const open = !!storage && storage.open;
  $('game-screen').classList.toggle('storage-open', open);
  if (!open) {
    if (box.hidden) return;
    // A dialog that waited behind the window comes under the finger: it takes no tap for a moment.
    talk.deafSince = performance.now();
    // A field of the window that has the focus lets go of it: hidden with it, it would keep a phone's keyboard up.
    if (box.contains(document.activeElement)) document.activeElement.blur();
    box.hidden = true;
    storageDrawn = null;
    storagePick.from = null;
    $('storage-search').value = '';
    $('storage-stored').replaceChildren();
    $('storage-bag').replaceChildren();
    updateButtons();
    return;
  }
  if (box.hidden) {
    hideWindows();
    closeChat();
    box.hidden = false;
    talk.answered = -Infinity;     // what a dialog says after the storage no longer follows the player's answer
    storagePick.from = null;
    storageMovedAt = -Infinity;
    storageOrder = '';
    storageDrawn = null;
    $('storage-search').value = '';
    updateButtons();
  }
  // The HUD asks for this at every change of the character (its HP, its coins): nothing is done again unless
  // the storage, the inventory, the search or the pick changed.
  const from = storageShows();
  if (from === storageDrawn) return;
  const started = performance.now();
  const lists = storageLists();
  // The lists flow anew (the server's answer to a move came, or the search changed): for a moment they take no
  // tap, whatever stands now where the finger was.
  const order = `${lists.stored.map(([slot]) => slot).join(',')}|${lists.bag.map(([slot]) => slot).join(',')}`;
  if (storageOrder && order !== storageOrder) storageMovedAt = performance.now();
  storageOrder = order || ' ';
  // What a search hides, or the server took away, is no longer picked.
  if (storagePick.from && !lists[storagePick.from].some(([slot]) => slot === storagePick.slot)) storagePick.from = null;
  let picked = storagePicked();
  if (picked && picked.most < 1) { storagePick.from = null; picked = null; }
  const used = { used: storage.used, max: storage.max };
  $('storage-used').textContent = t('storage.used', used);
  $('storage-used').setAttribute('aria-label', t('storage.usedLabel', used));
  const amountOf = (entry) => (entry.amount > 1 ? ` × ${entry.amount}` : '');
  const chosen = (from, slot) => (storagePick.from === from && storagePick.slot === slot ? ' selected' : '');
  drawStorageSlots($('storage-stored'), lists.stored.map(([slot, entry]) => ({
    slot, item: entry.item, amount: entry.amount, classes: chosen('stored', slot), label: '',
    name: t('storage.retrieveItem', { name: `${data.item(entry.item).name}${amountOf(entry)}` }),
  })), 'stored');
  drawStorageSlots($('storage-bag'), lists.bag.map(([slot, entry]) => {
    const refused = storage.refused.has(entry.item);
    const marks = [entry.equipped && t('bag.equipped'), refused && t('storage.notStorable')].filter(Boolean);
    return {
      slot, item: entry.item, amount: entry.amount, label: entry.equipped ? t('bag.equipped') : '',
      classes: `${entry.equipped ? ' equipped' : ''}${refused ? ' refused' : ''}${chosen('bag', slot)}`,
      name: t('storage.storeItem', { name: [`${data.item(entry.item).name}${amountOf(entry)}`, ...marks].join(', ') }),
    };
  }), 'bag');
  const searching = $('storage-search').value.trim() !== '';
  $('storage-stored-empty').hidden = lists.stored.length > 0;
  $('storage-stored-empty').textContent = t(searching && storage.items.size ? 'storage.noMatch' : 'storage.storedEmpty');
  $('storage-bag-empty').hidden = lists.bag.length > 0;
  $('storage-bag-empty').textContent = t(searching && world.inventory.size ? 'storage.noMatch' : 'storage.carriedEmpty');
  // The place of the amount is always there, with a hint while nothing is picked: picking an item moves
  // nothing under the finger.
  $('storage-hint').hidden = !!picked;
  $('storage-pick-detail').hidden = !picked;
  if (picked) {
    storagePick.amount = Math.max(1, Math.min(storagePick.amount, picked.most));
    $('storage-pick-name').textContent = data.item(picked.entry.item).name;
    // The amount can be written: while it is being typed the field is left alone, unless it holds a number
    // that is not the amount (more than can be moved).
    const count = $('storage-count');
    count.max = String(picked.most);
    if (document.activeElement !== count || (count.value !== '' && Number(count.value) !== storagePick.amount)) {
      count.value = String(storagePick.amount);
    }
    $('storage-less').disabled = storagePick.amount <= 1;
    $('storage-more').disabled = storagePick.amount >= picked.most;
    $('storage-all').disabled = storagePick.amount >= picked.most;
    $('storage-move').textContent = t(storagePick.from === 'stored' ? 'storage.retrieve' : 'storage.store', { n: storagePick.amount });
  }
  // The pick may have been taken away or its amount brought within what can be moved: drawn from what it is now.
  storageDrawn = storageShows();
  storageCost.draws++;
  storageCost.ms = performance.now() - started;
}

/** Asks the server to move the amount and takes the pick away; what cannot be moved is said by storage.js. */
function storageSend(from, slot, amount) {
  const sent = from === 'stored' ? world.storage.retrieve(slot, amount) : world.storage.store(slot, amount);
  if (sent) storageMovedAt = performance.now();
  storagePick.from = null;
  drawStorage();
}

/** A tap on an item of the storage window: one goes to the other list at once; of several, it is picked and
 *  the amount is chosen. What the storage would take none of is asked for all the same, which says why. */
function storageTap(from, slot) {
  if (!world || performance.now() - storageMovedAt < STORAGE_TAPS_AFTER_MS) return;
  const entry = from === 'stored' ? world.storage.items.get(slot) : world.inventory.get(slot);
  if (!entry) return;
  const most = from === 'stored' ? entry.amount : world.storage.storeLimit(slot);
  if (entry.amount > 1 && most > 0) {
    Object.assign(storagePick, { from, slot, amount: 1 });
    drawStorage();
  } else storageSend(from, slot, 1);
}

function setUpStorage() {
  $('close-storage').addEventListener('click', () => world.storage.close());
  $('storage-search').addEventListener('input', () => drawStorage());
  $('storage-less').addEventListener('click', () => { storagePick.amount--; drawStorage(); });
  $('storage-more').addEventListener('click', () => { storagePick.amount++; drawStorage(); });
  $('storage-count').addEventListener('input', () => {
    const picked = storagePicked();
    if (!picked) return;
    const typed = Math.trunc(Number($('storage-count').value));
    storagePick.amount = Number.isFinite(typed) ? Math.max(1, Math.min(typed, picked.most)) : 1;
    drawStorage();
  });
  // Left empty or at 0, the field says the amount again once the focus leaves it.
  $('storage-count').addEventListener('blur', () => { storageDrawn = null; drawStorage(); });
  $('storage-all').addEventListener('click', () => {
    const picked = storagePicked();
    if (picked) { storagePick.amount = picked.most; drawStorage(); }
  });
  $('storage-move').addEventListener('click', () => {
    if (storagePicked()) storageSend(storagePick.from, storagePick.slot, storagePick.amount);
  });
}

// Notices (coins, experience, items) appear at the top for a few seconds. If a dialog is open, or opens right
// after, they are also written inside it: that is where the player is looking when an NPC pays.
// A notice may carry one action, { text, run }: it then shows a button with that text, stays long enough to be
// read and tapped, and leaves when the button is tapped. Only one such notice shows at a time.
const NOTICE_MS = 2700;
const NOTICE_ACTION_MS = 7000;
const recentNotices = [];
const noticeLog = [];            // for the test API: the last notices shown, {n, text}, n counted from the page's start
let noticeCount = 0;

function showNotice(text, action = null) {
  recentNotices.push({ text, time: performance.now() });
  noticeLog.push({ n: ++noticeCount, text });
  if (noticeLog.length > 60) noticeLog.shift();
  while (recentNotices.length > 8) recentNotices.shift();
  // Not in a dialog that waits behind the storage window: what is said there is about the storage.
  if (!$('dialog').hidden && $('storage').hidden) {
    talk.changes = mergeNotices([...talk.changes, text]);
    drawChanges();
  }
  const div = document.createElement('div');
  div.className = 'notice';
  if (action) {
    for (const earlier of $('notices').querySelectorAll('.notice.action')) earlier.remove();
    div.classList.add('action');
    const words = document.createElement('span');
    words.textContent = text;
    const button = createButton(action.text, () => { div.remove(); action.run(); });
    button.id = 'notice-button';
    div.append(words, button);
  } else {
    div.textContent = text;
  }
  $('notices').append(div);
  setTimeout(() => div.remove(), action ? NOTICE_ACTION_MS : NOTICE_MS);
}

// --- announcements ---------------------------------------------------------------------------------------
// What the server tells every player shows apart from chat for a few seconds, whether the chat is open or not,
// besides its line in the chat history: small lines low on the screen, over the chat log (over the chat window
// while it is open), the newest lowest, never over the local player and the fight around it. Not in the chat
// log itself.

const ANNOUNCEMENT_MS = 6000;           // on screen; a long one stays longer, up to ANNOUNCEMENT_MAX_MS
const ANNOUNCEMENT_MAX_MS = 12000;
const ANNOUNCEMENT_MS_PER_LETTER = 60;  // beyond the first 40 letters
const ANNOUNCEMENTS_SHOWN = 3;          // at most on screen at once; a new one pushes out the oldest
const ANNOUNCEMENT_GAP = 6;             // CSS pixels between them and what they stand on, or the local player
// How long they stay, in ms. Tests shorten it (setAnnouncementTimes).
const ANNOUNCEMENT_TIMES = { base: ANNOUNCEMENT_MS, most: ANNOUNCEMENT_MAX_MS, perLetter: ANNOUNCEMENT_MS_PER_LETTER };
let announcementTimes = { ...ANNOUNCEMENT_TIMES };
const ANNOUNCEMENT_LEAST_WIDTH = 200;   // narrower than this beside the local player, they make way instead

function announcedBy(line) { return line.speaker ? t('announcement.from', { name: line.speaker }) : t('announcement.title'); }

function showAnnouncement(line) {
  const box = $('announcements');
  while (box.children.length >= ANNOUNCEMENTS_SHOWN) box.firstChild.remove();
  const div = document.createElement('div');
  div.className = 'announcement';
  if (line.speaker) div.dataset.from = line.speaker;
  const label = document.createElement('b');
  label.textContent = announcedBy(line);
  const text = document.createElement('span');
  text.className = 'announcement-text';
  text.textContent = line.text;
  div.append(label, ' ', text);
  box.append(div);
  const ms = Math.min(announcementTimes.most,
    announcementTimes.base + Math.max(0, Array.from(line.text).length - 40) * announcementTimes.perLetter);
  div.style.animationDuration = `${ms}ms`;
  setTimeout(() => div.remove(), ms);
  placeAnnouncements();
}

/** A point of the map (map pixels) on screen (CSS pixels). */
function mapToScreen(px, py) {
  const box = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  return { x: box.left + ((px - camera.x) * zoom) / dpr, y: box.top + ((py - camera.y) * zoom) / dpr };
}

/** The box (CSS pixels) of the local player on screen, from its drawing top to its name under its feet, as wide as
 *  its tile (a character's drawing keeps within it; its frames are wider, mostly empty) or its name. */
function localPlayerOnScreen() {
  const me = world && world.localPlayer;
  if (!me || !me.sprite) return null;
  const dpr = window.devicePixelRatio || 1;
  const feet = mapToScreen(me.px, me.py), head = mapToScreen(me.px, me.py + (me.drawingTop() ?? -48));
  const half = Math.max((TILE / 2) * zoom / dpr, me.nameBox ? me.nameBox.width / dpr / 2 : 0);
  return { left: feet.x - half, top: head.y, right: feet.x + half, bottom: feet.y + 18 };   // the name: a line under the feet
}

let announcementsBase = '';        // what the announcements' place was last worked out for
let announcementPlacements = 0;      // how many times it was worked out (the test API counts them)

/** What the announcements' place depends on: the screen, the chat window (open, its emote picker, its height) and
 *  the chat log, the shortcut bar (shown, its height), the announcements and notices and cards shown, the party
 *  list, and the local player on screen (where, to 8 CSS pixels, and whether it sits). Read without laying the
 *  page out but for two heights, which cost nothing when nothing changed since the last frame. */
function announcementsBaseNow() {
  const me = world && world.localPlayer;
  const dpr = window.devicePixelRatio || 1;
  const at = me ? [Math.round(((me.px - camera.x) * zoom) / dpr / 8), Math.round(((me.py - camera.y) * zoom) / dpr / 8)] : [];
  const cards = [...$('cards').children].filter((card) => !card.hidden).length;
  return [innerWidth, innerHeight, $('chat').hidden, $('emote-picker').hidden, $('chat').offsetHeight,
    $('chat-log').childElementCount, $('chat-history').childElementCount, $('shortcut-bar').hidden,
    $('shortcut-bar').offsetHeight, $('announcements').childElementCount, $('notices').childElementCount, cards,
    $('party-list').hidden, $('party-rows').childElementCount, zoom, me ? me.sitting : false, ...at].join();
}

/** Puts the announcements over the highest of what lies at the bottom of the screen (the chat log with its lines,
 *  the chat window, the shortcut bar, the chat button), under the HUD and the notices and cards at the top, and
 *  never over the local player: at full width where they clear it, else beside it where that leaves room (a phone
 *  held sideways). The oldest that do not fit go out of sight, and so does the newest when even it does not fit:
 *  they stay in the chat history, and a screen reader still reads them. Worked out again only when what it
 *  depends on changes (announcementsBaseNow): first the one write that puts them back at full width, then every
 *  reading, then the writes. */
function placeAnnouncements() {
  const box = $('announcements');
  if (!box.firstChild || $('game-screen').hidden) { announcementsBase = ''; return; }
  const base = announcementsBaseNow();
  if (base === announcementsBase) return;
  announcementsBase = base;
  announcementPlacements++;
  const items = [...box.children];
  box.style.right = '';
  for (const item of items) item.classList.remove('out-of-room');
  // Readings.
  let floor = innerHeight;
  for (const id of ['chat-log', 'chat', 'shortcut-bar', 'open-chat']) {
    const element = $(id);
    if (element.hidden) continue;
    const r = element.getBoundingClientRect();
    if (r.height > 0) floor = Math.min(floor, r.top);
  }
  let ceiling = 0;
  const above = ['player-card', 'coins', 'party-list', 'minimap'].map($)
    .concat([...$('notices').children], [...$('cards').children]);
  for (const element of above) {
    if (element.hidden) continue;
    const r = element.getBoundingClientRect();
    if (r.height > 0) ceiling = Math.max(ceiling, r.bottom + ANNOUNCEMENT_GAP);
  }
  const me = localPlayerOnScreen();
  const gap = parseFloat(getComputedStyle(box).rowGap) || 0;
  const whole = box.getBoundingClientRect();
  const bottom = floor - ANNOUNCEMENT_GAP;
  // How many of the newest fit between the ceiling and the floor, each clear of the local player where it lies:
  // each is as wide as its own lines (they start at the left), so a short one under the player's side stays.
  const fitting = (boxes) => {
    let top = bottom;
    let count = 0;
    for (let i = boxes.length - 1; i >= 0; i--) {
      const itemBottom = top - (count ? gap : 0);
      const itemTop = itemBottom - boxes[i].height;
      const overPlayer = me && itemTop < me.bottom + ANNOUNCEMENT_GAP && itemBottom > me.top - ANNOUNCEMENT_GAP
        && boxes[i].left < me.right + ANNOUNCEMENT_GAP && boxes[i].right > me.left - ANNOUNCEMENT_GAP;
      if (itemTop < ceiling || overPlayer) break;
      top = itemTop;
      count++;
    }
    return count;
  };
  let shown = fitting(items.map((item) => item.getBoundingClientRect()));
  let right = '';
  const besideRight = me ? me.left - ANNOUNCEMENT_GAP : 0;
  if (shown < items.length && me && besideRight - whole.left >= ANNOUNCEMENT_LEAST_WIDTH) {
    box.style.right = `${innerWidth - besideRight}px`;
    const beside = fitting(items.map((item) => item.getBoundingClientRect()));
    if (beside > shown) { shown = beside; right = box.style.right; }
  }
  // Writes.
  box.style.right = right;
  box.style.bottom = `${Math.max(0, innerHeight - floor + ANNOUNCEMENT_GAP)}px`;
  items.forEach((item, i) => item.classList.toggle('out-of-room', i < items.length - shown));
}

// --- chat ------------------------------------------------------------------------------------------------
// Over the map, the last few lines show for a while and fade, of every tab. The chat window shows the chat tabs,
// as the Mana client's (gui/chatwindow.cpp, widgets/chattab.cpp, widgets/whispertab.cpp, net/tmwa/gui/
// partytab.cpp): the general tab, the party tab while in a party and a whisper tab per player whispered with;
// the open one shows its lines (world.chatHistory) and decides who the next line goes to. A line that starts
// with "/" is a command of the client; one that starts with "@" is a command of the server and travels as it is.

const CHAT_LOG_LINES = 5;        // lines over the map
const CHAT_LOG_MS = 15000;       // how long each one stays
const chatTabs = {
  open: 'general',               // the open tab: 'general', 'party' or a whisper tab (whisperTab(name))
  whispers: [],                  // the whisper tabs, in the order they opened: [{key, name}]
  unread: new Set(),             // the tabs with a line the player has not seen
};
let keptWhispers = null;         // the account's kept whispers (whispers.js)
let heldLine = null;             // the tab the next line was being written for went (the party ended, the whisper
                                 // tab was closed): that line is not sent elsewhere, but held once with this chat note
let onlineShown = false;         // the chat window shows who is online in place of the history

/** The tabs in the strip's order: [{key, kind: 'general' | 'party' | 'whisper', name}]. The party tab shows
 *  while in a party, and stays open through a lost connection, after which the server tells the party again. */
function chatTabList() {
  const list = [{ key: 'general', kind: 'general', name: '' }];
  if (world && (world.party.current || chatTabs.open === 'party')) list.push({ key: 'party', kind: 'party', name: '' });
  for (const tab of chatTabs.whispers) list.push({ key: tab.key, kind: 'whisper', name: tab.name });
  return list;
}

function whisperTabOf(key) { return chatTabs.whispers.find((tab) => tab.key === key) || null; }

/** The player the open tab whispers to, or null. */
function chatRecipient() { return whisperTabOf(chatTabs.open)?.name || null; }

/** The whisper tab of a player, opened (at the end of the strip) when it is not there yet. Returns its key. */
function ensureWhisperTab(name) {
  if (!String(name || '').trim()) return 'general';      // nobody's tab: never one without a name
  const key = whisperTab(name);
  if (!whisperTabOf(key)) chatTabs.whispers.push({ key, name });
  return key;
}

/** The chat note: why the line written was not sent, right above the chat field, where the player looks; it
 *  stays until the player types or sends again, or opens another tab (showChatNote(null)). A notice would go by
 *  itself at the top of the screen, unseen. */
function showChatNote(text) {
  $('chat-note').textContent = text || '';
  $('chat-note').hidden = !text;
}

/** Opens a tab: its lines show, its mark goes, and the next lines go to whom it says. */
function openChatTab(key) {
  if (!chatTabList().some((tab) => tab.key === key)) key = 'general';
  chatTabs.open = key;
  chatTabs.unread.delete(key);
  heldLine = null;
  showChatNote(null);
  if (onlineShown) showOnline(false);
  drawChatBar(true);
  if (!$('chat').hidden) drawChatHistory(true);
}

/** The tab of a player, asked for by the player (/w name, a line or a name tapped, the player menu): opened in
 *  the chat, with the focus in the field. Not for the local player's own name. */
function openWhisperTab(name) {
  const to = String(name || '').trim();
  if (!to) return;
  if (to.toLowerCase() === world.status.name.toLowerCase()) { showNotice(t('chat.whisperSelf')); return; }
  const key = ensureWhisperTab(to);
  saveKeptWhispers();
  if ($('chat').hidden) { if (panelInTheWay()) return; hideWindows(); openChat(); }
  openChatTab(key);
  $('chat-input').focus();
}

/** Closes a whisper tab with its lines, as the Mana client deletes one; the next whisper opens it again. The tab
 *  before it opens when it was the open one. */
function closeWhisperTab(key) {
  const wasOpen = chatTabs.open === key;   // asked first: forgetting the lines draws the strip, which opens another
  const list = chatTabList();
  const at = list.findIndex((tab) => tab.key === key);
  if (at < 0 || list[at].kind !== 'whisper') return;
  chatTabs.whispers = chatTabs.whispers.filter((tab) => tab.key !== key);
  chatTabs.unread.delete(key);
  world.forgetChatTab(key);
  saveKeptWhispers();
  if (wasOpen) {
    openChatTab(list[at - 1].key);
    // What was being written to that player is not said to whom the tab before speaks.
    if ($('chat-input').value.trim()) heldLine = 'chat.tabClosedHeld';
  } else drawChatBar();
}

/** [ and ]: the tab before or after the open one, going round, as the Mana client's prevTab and nextTab. */
function stepChatTab(by) {
  const list = chatTabList();
  const at = Math.max(0, list.findIndex((tab) => tab.key === chatTabs.open));
  openChatTab(list[(at + by + list.length) % list.length].key);
}

/** The kept whispers: every whisper tab and its whispers, for this account of this server. */
function saveKeptWhispers() {
  if (!keptWhispers || !world) return;
  const playing = world;
  keptWhispers.save(() => chatTabs.whispers.map((tab) => ({ name: tab.name,
    lines: playing.chatHistory.filter((line) => line.tab === tab.key && ['whisper', 'whisperSent'].includes(line.kind)) })));
}

/** On entering the game: the account's whisper tabs and their lines, as they were kept. */
function restoreKeptWhispers() {
  const kept = keptWhispers ? keptWhispers.load() : [];
  const lines = [];
  for (const tab of kept) {
    ensureWhisperTab(tab.name);
    lines.push(...tab.lines);
  }
  if (lines.length) world.restoreChatLines(lines);
}

/** A line came from someone else (a whisper received, a line said nearby, an announcement…): it marks its tab
 *  when the player is not looking at it. Not the local player's own lines nor the client's. */
function markedLine(line) {
  if (['local', 'whisperSent', 'info'].includes(line.kind)) return false;
  return !(line.kind === 'party' && line.speaker === world.status.name);
}

/** What a link of a text leads to, when the client follows it: an item's id, or a monster's after "m". */
function followedLink(target) { return /^m?\d+$/.test(target) && Number(target.replace('m', '')) > 0; }

/** The same where companion links are read too (a dialog): also a companion page's address. */
function followedDialogLink(target) { return followedLink(target) || !!companionPage(target); }

/**
 * Nodes for runs of painted text (text-codes.js): a text node per plain run, a span per run with a color
 * (text-code-N) or bold (text-bold), and the runs of a link the client follows inside one element of class
 * text-link: a button to tap where `tap` says so (the item card or the monster card opens), a span elsewhere.
 * With `companions` (a dialog), a companion link is one too, marked as such (data-companion): its tap opens
 * the companion panel. What a script or a player wrote is only ever text, never markup.
 */
function paintRuns(runs, tap = true, companions = false) {
  const nodes = [];
  let holder = null;
  for (const run of runs) {
    let node = document.createTextNode(run.text);
    if (run.color !== null || run.bold) {
      node = document.createElement('span');
      node.className = [run.color === null ? '' : `text-code-${run.color}`, run.bold ? 'text-bold' : ''].filter(Boolean).join(' ');
      node.textContent = run.text;
    }
    const page = companions && run.link ? companionPage(run.link) : null;
    const link = run.link && (page || followedLink(run.link)) ? run.link : null;
    if (!link) { holder = null; nodes.push(node); continue; }
    if (!holder || holder.dataset.link !== link) {
      holder = document.createElement(tap ? 'button' : 'span');
      if (tap) holder.type = 'button';
      holder.className = 'text-link';
      holder.dataset.link = link;
      if (page) holder.dataset.companion = '';
      nodes.push(holder);
    }
    holder.append(node);
  }
  return nodes;
}

/** One line of chat as a list item: time (in the history), who, and the text, its codes painted as the Mana
 *  client's chat does (no names of keys; a player's line read as typed). In the history a whisper tab and the
 *  party tab name who said each line, as the Mana client's; over the map, where every kind shows, a line says
 *  its kind too. */
function createChatLine(line, inHistory) {
  const li = document.createElement('li');
  li.className = `chat-${line.kind}${line.status === 'failed' ? ' failed' : ''}`;
  if (inHistory) {
    const time = document.createElement('time');
    const date = new Date(line.time);
    time.dateTime = date.toISOString();
    time.textContent = date.toLocaleTimeString(currentLanguage(), { hour: '2-digit', minute: '2-digit' });
    li.append(time);
  }
  const inTab = inHistory && ['whisper', 'whisperSent', 'party'].includes(line.kind);
  const who = inTab ? line.speaker || t('chat.party')
    : line.kind === 'whisper' ? t('hud.whisper', { name: line.speaker })
      : line.kind === 'whisperSent' ? t('chat.toName', { name: line.to })
        : line.kind === 'announcement' ? announcedBy(line)
          : line.kind === 'party' ? (line.speaker ? t('chat.partyFrom', { name: line.speaker }) : t('chat.party'))
            : line.kind === 'messageOfTheDay' ? t('chat.server') : line.speaker;
  if (who) {
    const b = document.createElement('b');
    b.textContent = `${who}: `;
    li.append(b);
  }
  const text = document.createElement('span');
  text.className = 'chat-text';
  if (line.kind === 'info') text.textContent = line.text;      // the client's own words: no codes in them
  else {
    text.append(...paintRuns(chatRuns(line.raw ?? line.text, { link: codeNames.link, links: true, follows: followedLink,
      typed: TYPED_KINDS.has(line.kind) }), inHistory));
  }
  li.append(text);
  if (line.status === 'failed') li.title = t('chat.notDelivered');
  // A line another player said (nearby, or in the party chat) can be tapped to open that player's tab.
  const name = line.kind === 'player' || (line.kind === 'party' && line.speaker && line.speaker !== world.status.name)
    ? line.speaker : '';
  if (inHistory && name) {
    li.dataset.name = name;
    // A line that holds links to tap is no button itself (a button inside a button is none): it still takes the tap.
    if (!text.querySelector('button')) {
      li.tabIndex = 0;
      li.setAttribute('role', 'button');
      li.setAttribute('aria-label', `${li.textContent} · ${t('chat.writeTo', { name })}`);
    }
  }
  return li;
}

/** A new line of the history (or, with null, a history that changed in another way). */
function onChat(line) {
  // A whisper that arrives sounds, as in the Mana client (chattab.cpp, playNotification), unless the person is
  // typing in the chat.
  if (line && line.kind === 'whisper' && document.activeElement !== $('chat-input')) sound.play(WHISPER_SOUND);
  // Only a whisper opens a whisper tab; a line of the client's in an open one adds none.
  if (line && line.kind === 'whisper' && line.speaker) ensureWhisperTab(line.speaker);
  if (line && line.kind === 'whisperSent' && line.to) ensureWhisperTab(line.to);
  if (line && markedLine(line) && (line.tab !== chatTabs.open || $('chat').hidden)) chatTabs.unread.add(line.tab);
  if (!line) $('chat-log').replaceChildren(...[...$('chat-log').children].filter((li) => world.chatHistory.includes(li.line)));
  else if (!['info', 'announcement', 'messageOfTheDay'].includes(line.kind)) {
    // An announcement shows apart (showAnnouncement); the message of the day stays in the history only.
    const li = createChatLine(line, false);
    li.line = line;
    $('chat-log').append(li);
    while ($('chat-log').children.length > CHAT_LOG_LINES) $('chat-log').firstChild.remove();
    setTimeout(() => li.remove(), CHAT_LOG_MS);
  }
  if (!line || line.tab.startsWith('whisper:')) saveKeptWhispers();
  if (!$('chat').hidden) {
    drawChatBar();
    if (!line || line.tab === chatTabs.open) {
      drawChatHistory(!line || line.kind === 'local' || line.kind === 'whisperSent' || line.kind === 'info'
        || (line.kind === 'party' && line.speaker === world.status.name));
    }
  }
}

/** Draws the open tab's lines. It stays at the newest line if it was there (or if toEnd says so). */
function drawChatHistory(toEnd = false) {
  const list = $('chat-history');
  const atEnd = toEnd || list.scrollHeight - list.scrollTop - list.clientHeight < 24;
  list.replaceChildren(...world.chatHistory.filter((line) => line.tab === chatTabs.open)
    .map((line) => createChatLine(line, true)));
  if (atEnd) list.scrollTop = list.scrollHeight;
}

/** The tab strip, the field's placeholder and, on a whisper tab, the button that ignores its player. With
 *  reveal, the open tab is brought into the strip's view. */
function drawChatBar(reveal = false) {
  if (!world) return;
  const list = chatTabList();
  if (!list.some((tab) => tab.key === chatTabs.open)) chatTabs.open = 'general';
  const strip = $('chat-tabs');
  const scrolled = strip.scrollLeft;   // drawn again, the strip stays where the player swiped it
  strip.replaceChildren(...list.map((tab) => {
    const box = document.createElement('div');
    box.className = `chat-tab chat-tab-${tab.kind}`;
    box.dataset.key = tab.key;
    const unread = chatTabs.unread.has(tab.key);
    const label = tab.kind === 'general' ? t('chat.tab.general') : tab.kind === 'party' ? t('chat.party') : tab.name;
    // On a touch screen the focus stays out of the field, so the on-screen keyboard does not cover the lines the
    // player opened the tab to read.
    const button = createButton('', () => { openChatTab(tab.key); if (keyboardFirst()) $('chat-input').focus(); }, 'chat-tab-name');
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(tab.key === chatTabs.open));
    button.dataset.unread = String(unread);
    const name = document.createElement('span');
    name.textContent = label;
    button.append(name);
    if (unread) {
      const mark = document.createElement('span');
      mark.className = 'unread-mark';
      mark.setAttribute('aria-hidden', 'true');
      button.append(mark);
      button.setAttribute('aria-label', t('chat.tab.unread', { name: label }));
    }
    box.append(button);
    if (tab.kind === 'whisper') {
      const close = createButton('✕', () => closeWhisperTab(tab.key), 'chat-tab-close');
      close.setAttribute('aria-label', t('chat.tab.close', { name: tab.name }));
      box.append(close);
    }
    return box;
  }));
  strip.scrollLeft = scrolled;
  if (reveal) {
    const open = strip.querySelector(`[data-key="${CSS.escape(chatTabs.open)}"]`);
    if (open && open.offsetLeft < strip.scrollLeft) strip.scrollLeft = open.offsetLeft;
    else if (open && open.offsetLeft + open.offsetWidth > strip.scrollLeft + strip.clientWidth) {
      strip.scrollLeft = open.offsetLeft + open.offsetWidth - strip.clientWidth;
    }
  }
  markHiddenUnread();
  const to = chatRecipient();
  $('chat-input').placeholder = chatTabs.open === 'party' ? t('chat.inputParty')
    : to === null ? t('hud.chatInput') : t('chat.inputTo', { name: to });
  // The player of the whisper tab can be ignored from here, without typing.
  const ignore = $('chat-ignore');
  ignore.hidden = to === null;
  if (to !== null && ignored) {
    const isIgnored = ignored.has(to);
    ignore.setAttribute('aria-pressed', String(isIgnored));
    ignore.setAttribute('aria-label', t(isIgnored ? 'chat.unignoreName' : 'chat.ignoreName', { name: to }));
    ignore.title = ignore.getAttribute('aria-label');
  }
}

/** A marked tab scrolled out of the strip's view marks the strip's edge on that side, so it is not missed. */
function markHiddenUnread() {
  const strip = $('chat-tabs');
  let left = false, right = false;
  for (const box of strip.children) {
    if (!chatTabs.unread.has(box.dataset.key)) continue;
    if (box.offsetLeft < strip.scrollLeft - 1) left = true;
    if (box.offsetLeft + box.offsetWidth > strip.scrollLeft + strip.clientWidth + 1) right = true;
  }
  strip.classList.toggle('unread-left', left);
  strip.classList.toggle('unread-right', right);
}

function showOnline(shown) {
  onlineShown = shown;
  if (shown) showEmotes(false);
  $('chat-online').hidden = !shown;
  $('chat-history').hidden = shown;
  if (!shown) drawChatHistory(true);
}

/** The server's answer to "who is online": names to tap, in the chat window, each opening that player's tab. */
function onOnlineList(players) {
  if ($('chat').hidden) return;
  $('chat-online-title').textContent = t('chat.online', { n: players.length });
  $('chat-online-list').replaceChildren(...players.map((player) => {
    const b = createButton(player.name, () => {
      showOnline(false);
      openWhisperTab(player.name);
    });
    const level = document.createElement('small');
    level.textContent = t('chat.level', { level: player.level });
    b.append(level);
    b.disabled = player.name === world.status.name;      // nobody whispers to themselves
    return b;
  }));
  showOnline(true);
}

// --- link cards -------------------------------------------------------------------------------------------
// What a link of a text opens when tapped, as the Mana client's ItemLinkHandler (gui/widgets/itemlinkhandler.cpp)
// does: an item's link, the item card (its icon, name, description and facts, as the bag shows them, with nothing
// to do with the item: the Mana client's ItemPopup); a monster's, the monster card (the monster standing, facing
// down, and its name: its MonsterPopup). Links of the chat history, a dialog and a quest's text.

let linkCardFor = null;          // what the card shows: {kind: 'item' | 'monster', id}
const ITEM_CARD_TAPS_AFTER_MS = 300;   // how long the card's buttons take no tap after it opens
let linkCardOpenedAt = -Infinity;
let monsterCardTicket = 0;       // the monster card drawn last, so a slow sprite does not draw over the next card
const MONSTER_CARD_SCALE = 2;    // how much bigger than its sprite the monster card draws the monster

/** actions: the buttons the card offers for the item, [{text, run}] (an equipment box's Unequip, an outfit's
 *  item's "Take out of the outfit"); none for a link, whose card is to read only. */
function openLinkCard(target, actions = []) {
  monsterCardTicket++;
  // Its buttons take no tap for a moment, as the player menu's: a second tap of what opened it may land on one.
  const opened = performance.now();
  linkCardOpenedAt = opened;
  $('item-card-actions').replaceChildren(...actions.map((action) => createButton(action.text, () => {
    if (performance.now() - opened < ITEM_CARD_TAPS_AFTER_MS) return;
    action.run();
  })));
  $('item-card-actions').hidden = !actions.length;             // a monster still loading for the card before draws nothing now
  const monster = /^m(\d+)$/.exec(target);
  const id = Number(monster ? monster[1] : target);
  linkCardFor = { kind: monster ? 'monster' : 'item', id, drawn: false };
  const card = $('item-card');
  card.classList.toggle('monster', !!monster);
  $('item-card-icon').hidden = !!monster;
  $('monster-card-picture').hidden = !monster;
  $('item-card-facts').hidden = !!monster;
  $('item-card-description').hidden = !!monster;
  if (monster) drawMonsterCard(id);
  else {
    const item = data.item(id);
    $('item-card-name').textContent = item.name;
    $('item-card-description').textContent = item.description;
    $('item-card-description').hidden = !item.description;
    drawFacts($('item-card-facts'), id);
    const icon = $('item-card-icon');
    icon.getContext('2d').clearRect(0, 0, icon.width, icon.height);
    const shown = linkCardFor;
    data.icon(id).then((image) => {
      if (!image || linkCardFor !== shown) return;
      const [width, height] = imageSize(image);
      icon.getContext('2d').drawImage(image, (32 - width) / 2, (32 - height) / 2);
      shown.drawn = true;
    });
  }
  card.hidden = false;
  $('close-item-card').focus({ preventScroll: true });
}

async function drawMonsterCard(id) {
  const ticket = ++monsterCardTicket;
  const shown = linkCardFor;
  const picture = $('monster-card-picture');
  picture.getContext('2d').clearRect(0, 0, picture.width, picture.height);
  const known = data.monster(id);
  $('item-card-name').textContent = known?.name || t('monster.unnamed');
  const info = await data.monsterInfo(id);
  if (ticket !== monsterCardTicket) return;
  $('item-card-name').textContent = info?.name || t('monster.unnamed');
  const being = new Being(0, 'monster', id, 0, 0);
  await dressBeing(being, data, resources);
  if (ticket !== monsterCardTicket || !being.sprite) return;
  // The whole monster, standing and facing down: the canvas takes the size its sprites take.
  const box = being.boundsInto({ x: 0, y: 0, width: 0, height: 0 });
  picture.width = Math.max(1, Math.ceil(box.width));
  picture.height = Math.max(1, Math.ceil(box.height));
  picture.style.width = `${picture.width * MONSTER_CARD_SCALE}px`;   // pixels kept whole, as the map draws them
  const c = picture.getContext('2d');
  c.imageSmoothingEnabled = false;
  c.setTransform(1, 0, 0, 1, -being.px - box.x, -being.py - box.y);
  being.draw(c);
  c.setTransform(1, 0, 0, 1, 0, 0);
  shown.drawn = true;
}

function closeLinkCard() {
  if ($('item-card').hidden) return false;
  $('item-card').hidden = true;
  $('item-card-actions').replaceChildren();
  linkCardFor = null;
  monsterCardTicket++;
  return true;
}

/** A tap on a link of a text: its card, and nothing else (the line around it is not tapped). */
function onLinkTap(e) {
  const link = e.target instanceof Element ? e.target.closest('button.text-link') : null;
  if (!link || !world) return;
  e.stopPropagation();
  e.preventDefault();
  if ('companion' in link.dataset) openCompanion(link.dataset.link, link.textContent, link);
  else openLinkCard(link.dataset.link);
}

// --- emotes ---------------------------------------------------------------------------------------------
// The Mana client's emotes (emotes.xml): Alt + a number key on a computer; on a phone, the emote picker of the
// chat, which shows them all. An emote is played over the being as the effect emotes.xml names for it.

function sendEmote(id) { return world.sendEmote(id); }

/** The emote a being shows now, or null. */
function currentEmote(being) {
  if (!being.emote || performance.now() - being.emote.since >= EMOTE_MS) return null;
  const emote = data.emote(being.emote.id);
  return { id: being.emote.id, name: emote ? emote.name : String(being.emote.id) };
}

let emotesDrawn = false;

/** The emote picker, in the chat window in place of the history. */
function showEmotes(shown) {
  $('emote-picker').hidden = !shown;
  $('chat-emotes').setAttribute('aria-pressed', String(shown));
  if (!shown) {
    if (!onlineShown) $('chat-history').hidden = false;
    return;
  }
  if (onlineShown) showOnline(false);
  $('chat-history').hidden = true;
  if (emotesDrawn) return;
  emotesDrawn = true;
  $('emote-list').replaceChildren(...data.emotes.map((emote, i) => {
    const b = createButton('', () => { if (world.sendEmote(emote.id)) closeChat(); }, 'emote');
    const picture = document.createElement('canvas');
    picture.width = emote.width || 32;
    picture.height = emote.height || 32;
    if (emote.image) {
      resources.dyedImage(emote.image, '').then((image) => {
        picture.getContext('2d').drawImage(image, 0, 0, picture.width, picture.height, 0, 0, picture.width, picture.height);
      }).catch(() => {});
    }
    b.append(picture);
    b.setAttribute('aria-label', emote.name);
    b.title = emote.name;
    if (i < EMOTE_KEY_NAMES.length) b.dataset.key = EMOTE_KEY_NAMES[i];
    return b;
  }));
}

/** Opens the chat window on the open tab, whose mark goes. focus: with the focus in its field (not when [ or ]
 *  opened it, so that the next [ or ] goes on through the tabs). */
function openChat(focus = true) {
  $('chat').hidden = false;
  $('chat-log').hidden = true;
  chatTabs.unread.delete(chatTabs.open);
  showOnline(false);
  showEmotes(false);
  drawChatBar(true);
  updateButtons();
  if (focus) $('chat-input').focus();
}

function closeChat() {
  $('chat').hidden = true;
  $('chat-log').hidden = false;
  updateButtons();
  $('chat-input').blur();
}

/** A line for everyone nearby. The chat closes so the map and the bubble are seen; a whisper leaves it open,
 *  since a whisper has no bubble and its answer comes to the history. */
function sayToEveryone(text) {
  world.say(text);
  closeChat();
}

/** Whether a line the player typed may go whole: one too long for what the server takes (world.js, chatBytes;
 *  with its item links, if it got any) is not sent, neither cut nor dropped by the server, and the player is
 *  told. The line stays in the field. kind: 'map', 'whisper' or 'party'. */
function fitsChat(text, linked, kind) {
  if (world.fitsChat(text, kind)) return true;
  showNotice(t(linked ? 'chat.linksTooLong' : 'chat.tooLong'));
  return false;
}

/** "name text" or '"name with spaces" text', as the Mana client reads it (commandhandler.cpp, handleMsg). */
function parseWhisper(args) {
  if (args.startsWith('"')) {
    const end = args.indexOf('"', 1);
    if (end > 0) return { name: args.slice(1, end).trim(), text: args.slice(end + 1).trim() };
  }
  const space = args.indexOf(' ');
  return space < 0 ? { name: args, text: '' } : { name: args.slice(0, space), text: args.slice(space + 1).trim() };
}

// The client's commands, by the word after the "/". The Mana client's names for them (commandhandler.cpp). Each
// gets what follows the command and whether item links were put in the line; one that returns false did not
// send what the player wrote, which stays in the field.
const CHAT_COMMANDS = {
  w: (args, linked) => {
    const { name, text } = parseWhisper(args);
    if (!name) showNotice(t('chat.whisperNoName'));
    else if (text) { if (!fitsChat(text, linked, 'whisper')) return false; world.whisper(name, text); }
    else openWhisperTab(name);                             // a name alone: that player's tab
    return true;
  },
  who: () => world.requestOnlineList(),
  // As the Mana client's /where (commandhandler.cpp, handleWhere): the map played and the local player's tile.
  where: () => world.chatInfo(t('chat.where', { map: world.map.name, x: world.localPlayer.x, y: world.localPlayer.y })),
  // An action, as the Mana client sends it: the text between asterisks, in map chat.
  me: (args, linked) => {
    if (!args) return true;
    if (!fitsChat(`*${args}*`, linked, 'map')) return false;
    sayToEveryone(`*${args}*`);
    return true;
  },
  // As the Mana client's /clear: empties the open tab.
  clear: () => world.clearChat(chatTabs.open),
  // Ignoring a player, as the Mana client does (commandhandler.cpp, handleIgnore): kept by this client only.
  ignore: (args) => {
    const name = parseName(args);
    if (!name) { world.chatInfo(ignored.list().length ? t('chat.ignoredList', { names: ignored.list().join(', ') }) : t('chat.ignoredNobody')); return; }
    setIgnored(name, true);
  },
  unignore: (args) => {
    const name = parseName(args);
    if (!name) showNotice(t('chat.ignoreNoName'));
    else setIgnored(name, false);
  },
  // Not one of the Mana client's commands (it trades from the menu of a player): asks a player in sight.
  trade: (args) => {
    const name = parseName(args);
    if (!name) { showNotice(t('trade.noName')); return; }
    const being = playerInSight(name);
    if (!being) { showNotice(t('trade.notNear', { name })); return; }
    if (deadRefusal()) return;
    closeChat();
    world.trade.request(being);
  },
  // The Mana client's /party: invites a player in sight (here it also starts the party, when there is none).
  party: (args) => {
    const name = parseName(args);
    if (!name) { showNotice(t('party.noName')); return; }
    const being = playerInSight(name);
    if (!being) { showNotice(t('party.notNear', { name })); return; }
    world.party.invite(being);
  },
  // Not one of the Mana client's commands (it has the party tab for it): one line to the party from any tab;
  // alone, the party tab.
  p: (args, linked) => {
    if (args) { if (!fitsChat(args, linked, 'party')) return false; world.partySay(args); }
    else if (world.party.current) openChatTab('party');
    else showNotice(t('party.notInParty'));
    return true;
  },
  help: () => {
    for (const name of ['title', 'w', 'who', 'where', 'me', 'trade', 'party', 'p', 'ignore', 'unignore', 'clear', 'help']) world.chatInfo(t(`chat.help.${name}`));
  },
};
CHAT_COMMANDS.whisper = CHAT_COMMANDS.w;
CHAT_COMMANDS.msg = CHAT_COMMANDS.w;

/** The player of that name in sight (without regard to case), or null. */
function playerInSight(name) {
  const lower = name.toLowerCase();
  for (const being of world.beings.values()) {
    if (being.type === 'player' && being !== world.localPlayer && being.name.toLowerCase() === lower) return being;
  }
  return null;
}

/** A name alone, as a command takes it: 'name' or '"name with spaces"'. */
function parseName(args) {
  const text = args.trim();
  return (text.startsWith('"') && text.endsWith('"') && text.length > 1 ? text.slice(1, -1) : text).trim();
}

/** Ignores a player, or stops ignoring it, and says so in the chat history. */
function setIgnored(name, ignore) {
  if (ignore && name.toLowerCase() === world.status.name.toLowerCase()) { showNotice(t('chat.ignoreSelf')); return; }
  const changed = ignore ? ignored.add(name) : ignored.remove(name);
  world.chatInfo(t(ignore ? (changed ? 'chat.ignoring' : 'chat.alreadyIgnored') : (changed ? 'chat.unignored' : 'chat.notIgnored'), { name }));
  if (ignore && changed) world.forgetSpeechOf(name);
  drawChatBar();
}

// --- what was typed, and completing a word ---------------------------------------------------------------
// As in the Mana client (gui/widgets/textfield.cpp): Up and Down in the chat field go through the lines typed
// in this session (kept only in memory), and Tab completes the word before the caret. Here Tab completes the
// names of the players and NPCs in sight and of whoever was heard in the chat, and after a "/" at the start, the
// commands; a second Tab goes to the next match (the Mana client completes to what the matches share).

const TYPED_LINES = 50;          // lines kept to recall
const typedLines = [];           // oldest first
let recall = null;               // while going through them: {index, draft}
let completion = null;           // after a Tab: {start, matches, index, text} to go on with the next one

function rememberTyped(text) {
  if (text && typedLines[typedLines.length - 1] !== text) typedLines.push(text);
  while (typedLines.length > TYPED_LINES) typedLines.shift();
  recall = null;
}

function recallTyped(by) {
  const field = $('chat-input');
  if (!recall) {
    if (by > 0 || !typedLines.length) return;
    recall = { index: typedLines.length, draft: field.value };
  }
  const index = Math.max(0, Math.min(typedLines.length, recall.index + by));
  recall.index = index;
  field.value = index === typedLines.length ? recall.draft : typedLines[index];
  if (index === typedLines.length) recall = null;
  field.setSelectionRange(field.value.length, field.value.length);
}

/** The names Tab can complete: players and NPCs in sight and the speakers of the chat history. */
function completableNames() {
  const names = new Set();
  for (const being of world.beings.values()) {
    if (being !== world.localPlayer && being.name && being.type !== 'monster') names.add(being.name);   // an NPC's as shown: cut at its #, none for #Sign
  }
  for (const line of world.chatHistory) {
    for (const name of [line.speaker, line.to]) if (name && name !== world.status.name && line.kind !== 'announcement') names.add(name);
  }
  names.delete('');
  return [...names];
}

function completeWord() {
  const field = $('chat-input');
  const text = field.value;
  if (completion && completion.text === text && completion.matches.length > 1) {
    completion.index = (completion.index + 1) % completion.matches.length;
  } else {
    const caret = field.selectionStart ?? text.length;
    const before = text.slice(0, caret);
    const start = before.search(/\S*$/);
    const word = before.slice(start);
    if (!word) return;
    const command = start === 0 && word.startsWith('/');
    const lower = (command ? word.slice(1) : word).toLowerCase();
    const pool = command ? Object.keys(CHAT_COMMANDS).map((c) => `/${c}`) : completableNames();
    const matches = pool.filter((option) => (command ? option.slice(1) : option).toLowerCase().startsWith(lower))
      .sort((a, b) => a.localeCompare(b));
    if (!matches.length) return;
    completion = { start, end: caret, after: text.slice(caret), matches, index: 0, text: '', command: text.startsWith('/') };
  }
  const c = completion;
  let chosen = c.matches[c.index];
  if (!chosen.startsWith('/') && c.command && /\s/.test(chosen)) chosen = `"${chosen}"`;
  const head = `${field.value.slice(0, c.start)}${chosen} `;
  field.value = head + c.after.replace(/^ /, '');
  field.setSelectionRange(head.length, head.length);
  c.text = field.value;
}

/** Keys in the chat field: Up and Down recall, Tab completes. */
function onChatFieldKey(e) {
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    recallTyped(e.key === 'ArrowUp' ? -1 : 1);
  } else if (e.key === 'Tab' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    completeWord();
  }
}

/** What the player wrote in the chat field: a command, or a line for whom the open tab says. Item names between
 *  square brackets become item links first, as the Mana client does (item-links.js). Returns false when the line
 *  was not sent and stays in the field: one too long once its links are in, or one written for the party with no
 *  party to hear it (the player was kicked while writing, or the server has not told the party again after a
 *  lost connection), which never goes to everyone instead. */
function submitChat(typed) {
  const text = typed.trim();
  if (!text) return true;
  showChatNote(null);
  const toParty = chatTabs.open === 'party';
  if (heldLine && !/^[/@]/.test(text)) {
    showChatNote(t(heldLine));
    heldLine = null;
    return false;
  }
  if (toParty && !world.party.current && !/^[/@]/.test(text)) {
    if (!world.offline) openChatTab('general');
    showChatNote(t('party.notInParty'));
    drawChatBar();
    return false;
  }
  rememberTyped(text);
  const line = linkItemNames(text, (name) => data.itemByName(name));
  const linked = line !== text;
  if (line.startsWith('/')) {
    const space = line.indexOf(' ');
    const command = (space < 0 ? line.slice(1) : line.slice(1, space)).toLowerCase();
    const run = Object.hasOwn(CHAT_COMMANDS, command) ? CHAT_COMMANDS[command] : null;
    if (!run) { showNotice(t('chat.unknownCommand', { command: `/${command}` })); return true; }
    // What the command answers goes to the tab it was typed in, as in the Mana client.
    world.infoTab = chatTabs.open;
    try {
      if (run(space < 0 ? '' : line.slice(space + 1).trim(), linked) === false) return false;
    } finally {
      if (world) world.infoTab = 'general';
    }
    return true;
  }
  const to = chatRecipient();
  if (!fitsChat(line, linked, toParty && !line.startsWith('@') ? 'party' : to !== null && !line.startsWith('@') ? 'whisper' : 'map')) return false;
  if (toParty && !line.startsWith('@')) world.partySay(line);
  else if (to !== null && !line.startsWith('@')) world.whisper(to, line);
  else sayToEveryone(line);
  return true;
}

/** The overlay: a text, a main button (none with null), and optionally a detail line under the text (with
 *  error, shown as one) and a second button. */
function showOverlay(text, buttonText, action, { detail = '', error = false, second = null } = {}) {
  $('overlay-text').textContent = text;
  $('overlay-detail').textContent = detail;
  $('overlay-detail').hidden = !detail;
  $('overlay-detail').classList.toggle('error', error);
  $('overlay-button').hidden = !buttonText;
  $('overlay-button').textContent = buttonText || '';
  $('overlay-button').onclick = action && (() => { if (!overlayDeaf()) action(); });
  $('overlay-second-button').hidden = !second;
  $('overlay-second-button').textContent = second ? second.text : '';
  $('overlay-second-button').onclick = second ? () => { if (!overlayDeaf()) second.action(); } : null;
  $('overlay').hidden = false;
}

// Dialog with an NPC. The server sends loose lines and then says what it expects: "next", a choice or the
// close.
// made: how many lines were made since the dialog's text was last emptied (each is made once: the test API tells).
// mainButton: Next or Close, for Space and Enter. choice: the buttons of a choice, its options and then "Leave"
// (leaveButton); highlight: the one Enter or Space picks. field: a prompt's input.
const talk = { made: 0, changes: [], clearOnNext: false, mainButton: null, choice: null, leaveButton: null,
  highlight: 0, field: null, open: false, answered: -Infinity, deafSince: -Infinity };
// The buttons of a dialog take no tap for this long after they come under the finger without the player's
// doing: a dialog a script opens by itself, one that goes on when the server closes the storage window that
// covered it, one that shows again after a resurrection. A tap on its way to what was there would answer it.
// Not after the player's own answer to the dialog (Next, an option, a prompt's Accept): what follows it takes
// a tap at once. Keys are not held back. The death card, the player menu and the storage window do the same.
const DIALOG_TAPS_AFTER_MS = 350;
const DIALOG_ANSWER_MS = 2000;       // what comes this long after the player's answer no longer follows it

function dialogDeaf() { return performance.now() - talk.deafSince < DIALOG_TAPS_AFTER_MS; }

/** Shows the dialog or not: one that is open waits out of sight while the local player is dead (the server
 *  holds the NPC through a death and a resurrection in place; a respawn ends the dialog). */
function placeDialog() {
  const hidden = !talk.open || localDead();
  if ($('dialog').hidden === hidden) return;
  $('dialog').hidden = hidden;
  if (!hidden) {
    talk.deafSince = performance.now();     // back in sight without the player's doing
    $('bag').hidden = true;
    $('minimap-window').hidden = true;      // the enlarged minimap would cover it
  }
  updateButtons();
}

/** The dialog is open, or over, from now on. */
function openDialog(open) {
  talk.open = open;
  placeDialog();
  if (open && !$('dialog').hidden) $('bag').hidden = true;
  updateButtons();
}

/** Whether the screen is used with a mouse and a keyboard rather than a finger: its main pointer is a mouse or
 *  a touchpad, or it has no touch pointer at all. body has the class "keyboard-first" while it is. */
const FINE_POINTER = matchMedia('(pointer: fine)');
const TOUCH_POINTER = matchMedia('(any-pointer: coarse)');
function keyboardFirst() { return FINE_POINTER.matches || !TOUCH_POINTER.matches; }
function markKeyboardFirst() { document.body.classList.toggle('keyboard-first', keyboardFirst()); }

// --- key badges -----------------------------------------------------------------------------------------
// The key that does what a button of the HUD, of the me ring or of the chat does, as the keys window lists it (the
// Mana client's own), shown over it as a small badge of plain text. When it shows is the style sheet's, from the
// setting keyBadges (body's data-key-badges), the pointer mode (data-pointer) and #game-screen's keys-open.

// The HUD's buttons that have a key: the id of the button and the key (a text key, or the key's own name).
const HUD_KEYS = { 'player-card': 'F2', minimap: 'F6', 'open-chat': 'keys.enter', 'party-list': 'F11', 'chat-send': 'keys.enter',
  'combat-items-button': 'C' };
// The me ring's buttons that have one, by what they do.
const ME_RING_KEYS = { sit: 'S', stand: 'S', bag: 'F3', equipment: 'F4', skills: 'F5', status: 'F2', party: 'F11',
  settings: 'F9', keys: 'F1' };
// What the thumb button does now that a key does as well (KEY_ACTIONS: X, T, Z, S).
const THUMB_KEYS = { attack: 'X', talk: 'T', pickUp: 'Z', stand: 'S' };

function keyName(key) { return key.startsWith('keys.') ? t(key) : key; }

/** The key as aria-keyshortcuts writes it (Enter, F2, S), whatever the page's language. */
function ariaKey(key) { return key === 'keys.enter' ? 'Enter' : key; }

/** Puts a key badge on an element (a button, or a ring button's disc), or takes it away (key null); the button
 *  says its key to a screen reader (aria-keyshortcuts), since the badge is hidden from it. */
function setKeyBadge(element, key) {
  let badge = element.querySelector(':scope > .key-badge');
  const button = element.closest('button');
  if (button) {
    if (key) button.setAttribute('aria-keyshortcuts', ariaKey(key));
    else button.removeAttribute('aria-keyshortcuts');
  }
  if (!key) { badge?.remove(); return; }
  if (!badge) {
    badge = document.createElement('span');
    badge.className = 'key-badge';
    badge.setAttribute('aria-hidden', 'true');
    element.append(badge);
  }
  const text = keyName(key);
  if (badge.textContent !== text) badge.textContent = text;
}

/** The HUD's key badges, in the language of the page; the setting and whether the keys window shows, for the
 *  style sheet. */
function placeKeyBadges() {
  for (const [id, key] of Object.entries(HUD_KEYS)) setKeyBadge($(id), key);
  document.body.dataset.keyBadges = settings.get('keyBadges');
  $('game-screen').classList.toggle('keys-open', !$('keys').hidden);
}

// --- HUD tips ---------------------------------------------------------------------------------------------
// In the mouse HUD, the pointer resting on a button of the HUD shows its name and its key beside it, above it (a
// button in the lower half of the screen) or below it, inside the screen: never over the button, so never under the
// pointer. A shortcut's names its item or spell and its place's key.

const HUD_TIP_MS = 350;          // how long the pointer rests on a button before its tip shows
const HUD_TIP_GAP = 10;          // CSS px between a button and its tip, clear of its key badge
const HUD_TIP_MARGIN = 4;        // CSS px a tip keeps from the screen's edges
// The HUD's buttons that have a tip: the id and the name's text key (their keys are HUD_KEYS').
// The send button has none: its title, "Send", is the browser's own tip.
const HUD_TIPS = { 'player-card': 'ring.status', minimap: 'hud.minimapTip', 'open-chat': 'hud.chat', 'party-list': 'ring.party',
  'combat-items-button': 'combatItems.button' };
let hudTipFor = null;            // the button the pointer rests on, or null
let hudTipTimer = 0;
let hudTipPoint = null;          // where the mouse's pointer was last seen over the game screen: {x, y}

/** What a button's tip says: {name, key}, or null for one that has none. */
function hudTipOf(button) {
  if (Object.hasOwn(HUD_TIPS, button.id)) return { name: t(HUD_TIPS[button.id]), key: keyName(HUD_KEYS[button.id]) };
  if (button.matches('#shortcut-bar .shortcut') && button.dataset.tip) return { name: button.dataset.tip, key: button.dataset.key };
  return null;
}

/** A button with a tip drawn anew under the resting pointer (a shortcut whose amount changed) hands its tip to the
 *  one now there; a button gone, or hidden, takes its tip away. */
function followHudTip() {
  if (!hudTipFor || (hudTipFor.isConnected && testVisible(hudTipFor))) return;
  const now = hudTipPoint && document.elementFromPoint(hudTipPoint.x, hudTipPoint.y)?.closest('button');
  if (!now || !hudTipOf(now) || !testVisible(now)) { hideHudTip(); return; }
  hudTipFor = now;
  if (!$('hud-tip').hidden) showHudTip(now);
}

function hideHudTip() {
  clearTimeout(hudTipTimer);
  if (hudTipFor) hudTipFor.removeAttribute('aria-describedby');
  hudTipFor = null;
  $('hud-tip').hidden = true;
}

function showHudTip(button) {
  const said = hudTipOf(button);
  if (!said || !testVisible(button) || pointerMode !== 'mouse') { hideHudTip(); return; }
  const tip = $('hud-tip');
  $('hud-tip-name').textContent = said.name;
  $('hud-tip-key').textContent = said.key || '';
  $('hud-tip-key').hidden = !said.key;
  tip.hidden = false;
  for (const other of document.querySelectorAll('[aria-describedby="hud-tip"]')) if (other !== button) other.removeAttribute('aria-describedby');
  button.setAttribute('aria-describedby', 'hud-tip');
  const box = button.getBoundingClientRect();
  const screen = $('game-screen').getBoundingClientRect();
  const width = tip.offsetWidth, height = tip.offsetHeight;
  const above = box.top + box.height / 2 > innerHeight / 2;
  const top = above ? box.top - height - HUD_TIP_GAP : box.bottom + HUD_TIP_GAP;
  const left = Math.min(Math.max(HUD_TIP_MARGIN, box.left + box.width / 2 - width / 2), innerWidth - width - HUD_TIP_MARGIN);
  tip.style.left = `${left - screen.left}px`;
  tip.style.top = `${Math.min(Math.max(HUD_TIP_MARGIN, top), innerHeight - height - HUD_TIP_MARGIN) - screen.top}px`;
}

function setUpHudTips() {
  const screen = $('game-screen');
  screen.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse' || !(e.target instanceof Element)) return;
    hudTipPoint = { x: e.clientX, y: e.clientY };
    const button = e.target.closest('button');
    if (!button || button === hudTipFor) return;
    hideHudTip();
    if (!hudTipOf(button)) return;
    hudTipFor = button;
    hudTipTimer = setTimeout(() => { if (hudTipFor === button) { followHudTip(); if (hudTipFor) showHudTip(hudTipFor); } }, HUD_TIP_MS);
  });
  screen.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') hudTipPoint = { x: e.clientX, y: e.clientY }; },
    { passive: true });
  screen.addEventListener('pointerout', (e) => {
    if (!hudTipFor || (e.relatedTarget instanceof Node && hudTipFor.contains(e.relatedTarget))) return;
    if (e.target instanceof Node && hudTipFor.contains(e.target)) hideHudTip();
  });
  window.addEventListener('pointerdown', hideHudTip, { capture: true, passive: true });
  window.addEventListener('keydown', hideHudTip, { capture: true, passive: true });
}

// --- item tip ------------------------------------------------------------------------------------------------
// On a computer, the pointer resting on an item of the bag shows its item tip beside it, above or below as the HUD
// tips go, never over it: the item's name and, for an item that can be equipped and is not, its differences as the
// equipment choice shows them; for any other item, its item facts (what the Mana client's item popup shows there).
// A finger shows none.

let itemTipSlot = null;          // the inventory slot of the item the tip is for, or null
let itemTipTimer = 0;

/** Whether the item tip of an inventory slot compares it: something that can be equipped, not equipped now. */
function itemTipCompares(inventorySlot) {
  const entry = world?.inventory.get(inventorySlot);
  return !!entry && wearable(entry) && !entry.equipped;
}

function hideItemTip() {
  clearTimeout(itemTipTimer);
  document.querySelector('[aria-describedby="item-tip"]')?.removeAttribute('aria-describedby');
  itemTipSlot = null;
  $('item-tip').hidden = true;
}

/** Shows the item tip of an inventory slot beside its slot of the bag (drawn anew, it follows the new one). */
function showItemTip(inventorySlot) {
  const button = $('bag-slots').querySelector(`button[data-index="${inventorySlot}"]`);
  const entry = world?.inventory.get(inventorySlot);
  if (!button || !entry || $('bag').hidden || pointerMode !== 'mouse' || !testVisible(button)) { hideItemTip(); return; }
  itemTipSlot = inventorySlot;
  $('item-tip-name').textContent = data.item(entry.item).name;
  const list = $('item-tip-list');
  if (itemTipCompares(inventorySlot)) {
    list.replaceChildren(...chipList({ equipped: false, differences: equipDifferences(inventorySlot).differences }).childNodes);
  } else {
    list.replaceChildren(...itemFacts(entry.item).map((fact) => Object.assign(document.createElement('span'),
      { className: 'difference', textContent: fact.text })));
  }
  const tip = $('item-tip');
  tip.hidden = false;
  button.setAttribute('aria-describedby', 'item-tip');
  const box = button.getBoundingClientRect();
  const screen = $('game-screen').getBoundingClientRect();
  const width = tip.offsetWidth, height = tip.offsetHeight;
  const below = box.bottom + HUD_TIP_GAP + height <= innerHeight - HUD_TIP_MARGIN;
  const above = !below && box.top - HUD_TIP_GAP - height >= HUD_TIP_MARGIN;
  const top = below ? box.bottom + HUD_TIP_GAP : above ? box.top - height - HUD_TIP_GAP
    : Math.min(Math.max(HUD_TIP_MARGIN, box.top), innerHeight - height - HUD_TIP_MARGIN);
  // With no room above or below, beside it: on the side with more room.
  let left = Math.min(Math.max(HUD_TIP_MARGIN, box.left + box.width / 2 - width / 2), innerWidth - width - HUD_TIP_MARGIN);
  if (!below && !above) {
    left = box.right + HUD_TIP_GAP + width <= innerWidth - HUD_TIP_MARGIN ? box.right + HUD_TIP_GAP
      : Math.max(HUD_TIP_MARGIN, box.left - width - HUD_TIP_GAP);
  }
  tip.style.left = `${left - screen.left}px`;
  tip.style.top = `${top - screen.top}px`;
}

/** The bag drawn anew under a resting pointer: the tip follows its item's new slot, or goes with it. */
function followItemTip() {
  if (itemTipSlot !== null && !$('item-tip').hidden) showItemTip(itemTipSlot);
}

function setUpItemTip() {
  const slots = $('bag-slots');
  slots.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse' || !(e.target instanceof Element)) return;
    const button = e.target.closest('button[data-index]');
    if (!button) return;
    const inventorySlot = Number(button.dataset.index);
    if (inventorySlot === itemTipSlot) return;
    hideItemTip();
    itemTipSlot = inventorySlot;
    itemTipTimer = setTimeout(() => { if (itemTipSlot === inventorySlot) showItemTip(inventorySlot); }, HUD_TIP_MS);
  });
  slots.addEventListener('pointerout', (e) => {
    if (e.relatedTarget instanceof Element && e.relatedTarget.closest('#bag-slots button[data-index]')
      ?.dataset.index === String(itemTipSlot)) return;
    hideItemTip();
  });
  window.addEventListener('pointerdown', hideItemTip, { capture: true, passive: true });
  window.addEventListener('keydown', hideItemTip, { capture: true, passive: true });
}

/** The pointer mode: 'touch' (the touch HUD: the thumb button, taps and holds) or 'mouse' (the mouse HUD: no thumb
 *  button, the left click as the Mana client's, the right click's action ring). It follows the pointer used last,
 *  at once: a finger's or a pen's press gives the touch HUD, a mouse's press or a mouse that moves the mouse HUD. A
 *  browser tells a still mouse again where it rests when what lies under it changes: a mouse event at the place
 *  the mouse was last seen, or just after a touch, is no move. The keyboard changes nothing. The page starts with
 *  the HUD of the screen's main pointer, and takes it again when the device's pointers change. body carries it as
 *  data-pointer. */
const MOUSE_AFTER_TOUCH_MS = 500;   // a mouse event this soon after a touch is the browser's, not the mouse's
let pointerMode = keyboardFirst() ? 'mouse' : 'touch';
let mouseSeenAt = null;             // where the mouse's pointer was last told: 'screenX,screenY'
let touchedAt = -Infinity;          // when a finger or a pen last pressed or lifted

function usePointer(mode) {
  if (mode === pointerMode) return;
  pointerMode = mode;
  document.body.dataset.pointer = mode;
  // A fan goes by the thumb button, which the mouse HUD hides: it goes too.
  if (mode === 'mouse' && actionRing.open && actionRing.mode === 'fan') closeRing();
  thumbNextTime = 0;
  if (world) updateButtons();
}

// The focus the client gives a control (the ✕ of a panel that opens, the link a panel goes back to) shows the
// focus ring only when the person's last input was a key. A browser decides by itself what a script's focus
// shows, and some show the ring after a tap once any key was pressed before (a name typed in the chat).
let lastInputKey = false;

/** Gives a control the focus: with the focus ring when the last input was a key, else without it until a key is
 *  pressed or the focus leaves. */
function giveFocus(element) {
  element.focus();
  if (lastInputKey || document.activeElement !== element) return;
  element.dataset.quietFocus = '';
  element.addEventListener('blur', () => { delete element.dataset.quietFocus; }, { once: true });
}

function setUpGivenFocus() {
  window.addEventListener('keydown', () => {
    lastInputKey = true;
    for (const quiet of document.querySelectorAll('[data-quiet-focus]')) delete quiet.dataset.quietFocus;
  }, { capture: true, passive: true });
  window.addEventListener('pointerdown', () => { lastInputKey = false; }, { capture: true, passive: true });
}

function setUpPointerMode() {
  document.body.dataset.pointer = pointerMode;
  document.body.dataset.keyBadges = settings.get('keyBadges');
  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') {
      mouseSeenAt = `${e.screenX},${e.screenY}`;
      usePointer('mouse');
    } else if (e.pointerType === 'touch' || e.pointerType === 'pen') {
      touchedAt = performance.now();
      usePointer('touch');
    }
  }, { capture: true, passive: true });
  window.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'touch' || e.pointerType === 'pen') touchedAt = performance.now();
  }, { capture: true, passive: true });
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const at = `${e.screenX},${e.screenY}`;
    const moved = at !== mouseSeenAt && performance.now() - touchedAt >= MOUSE_AFTER_TOUCH_MS;
    mouseSeenAt = at;
    if (moved) usePointer('mouse');
  }, { capture: true, passive: true });
  const followDevice = () => usePointer(keyboardFirst() ? 'mouse' : 'touch');
  FINE_POINTER.addEventListener('change', followDevice);
  TOUCH_POINTER.addEventListener('change', followDevice);
}

/** Marks the button of a choice that Enter or Space would pick. */
function highlightOption(index) {
  talk.highlight = index;
  talk.choice.forEach((b, i) => b.classList.toggle('highlighted', i === index));
}

/** Of several "you reached level N" in a row only the last one stays. */
function mergeNotices(texts) {
  // The level notice is recognised by the fixed part of its text, whatever the language.
  const fixed = t('notice.levelUp', { level: '\u0000' }).split('\u0000')[0];
  const isLevel = (text) => fixed.length > 0 && text.startsWith(fixed);
  const last = texts.findLast(isLevel);
  return texts.filter((text) => !isLevel(text) || text === last);
}

function drawChanges() {
  $('dialog-changes').replaceChildren(...talk.changes.map((text) => {
    const li = document.createElement('li');
    li.textContent = text;
    return li;
  }));
}

// The keys the Mana client names in a script's text ("###keyTalk;", keyboardconfig.cpp) that this client has,
// each as the keys window writes it: a text key, or the key's own name.
const SCRIPT_KEYS = {
  MoveUp: '↑', MoveDown: '↓', MoveLeft: '←', MoveRight: '→', Attack: 'keys.leftCtrl', TargetAttack: 'X',
  Talk: 'T', Target: 'keys.leftShift', TargetMonster: 'A', TargetNPC: 'N', TargetPlayer: 'Q', Pickup: 'Z',
  HideWindows: 'H', BeingSit: 'S', WindowHelp: 'F1', WindowStatus: 'F2', WindowInventory: 'F3',
  WindowMinimap: 'F6', WindowChat: 'F7', WindowSetup: 'F9', WindowSocial: 'F11', Chat: 'keys.enter',
  OK: 'keys.space',
};

/** What the text codes of a text stand for here: the names of items and monsters, and of keys. */
const codeNames = {
  link: (target) => (data ? data.linkName(target) : ''),
  key: (action) => {
    const key = Object.hasOwn(SCRIPT_KEYS, action) ? SCRIPT_KEYS[action] : '';
    return key.startsWith('keys.') ? t(key) : key;
  },
};

/**
 * A text with its text codes painted (text-codes.js), as the Mana client's BrowserBox paints an NPC's line or a
 * quest's: {separator, text, nodes}. keys: whether "###keyTalk;" is read as a key's name, which the Mana client
 * does in a dialog and not in a quest's text. The nodes are made by paintRuns: text nodes, a span per run that
 * has a color (class text-code-N, whose color is the theme variable --text-code-N) or is bold (text-bold), and a
 * button per link to an item or a monster, which opens its card: what a script or a player wrote is only ever
 * text, never markup. companions: whether a companion link is read as one (a dialog's text; not a quest's).
 */
function paintedText(text, keys = true, companions = false) {
  const names = { link: codeNames.link, links: true, follows: companions ? followedDialogLink : followedLink };
  if (keys) names.key = codeNames.key;
  const { separator, runs } = parseTextCodes(text, names);
  return { separator, text: runs.map((run) => run.text).join(''), nodes: paintRuns(runs, true, companions) };
}

/** Empties the dialog's text. */
function clearDialogText() {
  talk.made = 0;
  $('dialog-text').replaceChildren();
}

function onDialog(event) {
  const box = $('dialog');
  if (event.type === 'end') {
    // The server dropped the dialog without notice (a map change, a respawn's too), or the script ended it: it
    // is closed without answering.
    clearDialogText();
    talk.changes = [];
    drawChanges();
    $('dialog-speaker').textContent = '';
    $('dialog-buttons').replaceChildren();
    talk.answered = -Infinity;
    openDialog(false);
    return;
  }
  if (event.type === 'clear') {
    clearDialogText();
    return;
  }
  if (event.type === 'text') {
    if (talk.clearOnNext) { clearDialogText(); talk.clearOnNext = false; }
    // The line is painted once and added under those already drawn: a long run of lines is not made again.
    const painted = paintedText(event.text.trim(), true, true);
    const speaker = painted.separator ? null : /^\[(.+)\]$/.exec(painted.text.trim());   // the "[Name]" line that the script's mesn command writes
    if (speaker) $('dialog-speaker').textContent = speaker[1];
    else if (painted.separator || painted.text.trim()) {
      const line = document.createElement(painted.separator ? 'hr' : 'p');
      line.append(...painted.nodes);
      $('dialog-text').append(line);
      talk.made++;
    }
    $('dialog-buttons').replaceChildren();
    if (!talk.open) {
      // The script pays before speaking: what was received just before the dialog opened is shown in it too.
      const now = performance.now();
      talk.changes = mergeNotices(recentNotices.filter((n) => now - n.time < 1500).map((n) => n.text));
      drawChanges();
    }
    openDialog(true);
    return;
  }
  // The buttons take no tap for a moment unless they follow the player's own answer; a key is not a tap (the
  // click a key makes has no detail).
  if (performance.now() - talk.answered > DIALOG_ANSWER_MS) talk.deafSince = performance.now();
  talk.answered = -Infinity;
  const button = (text, action, className) => createButton(text, (e) => {
    if (e && e.detail > 0 && dialogDeaf()) return;
    action();
  }, className);
  talk.mainButton = null;
  talk.choice = null;
  talk.leaveButton = null;
  talk.field = null;
  if (event.type === 'next') {
    talk.mainButton = button(t('dialog.next'), () => {
      talk.clearOnNext = true;
      talk.answered = performance.now();
      $('dialog-buttons').replaceChildren();
      world.dialogNext();
    });
    $('dialog-buttons').replaceChildren(talk.mainButton);
  } else if (event.type === 'choice') {
    // Up and Down move the highlight through the options (and "Leave"); Enter or Space picks it; the number
    // keys pick an option directly, and on a computer's screen each option shows its number.
    const options = event.options.map((option, i) => {
      const b = button(cleanText(option, data), () => {
        talk.clearOnNext = true;
        talk.answered = performance.now();
        $('dialog-buttons').replaceChildren();
        world.dialogChoose(i);
      }, i === 0 ? '' : 'secondary');
      if (i < 9) b.dataset.key = i + 1;
      return b;
    });
    talk.leaveButton = button(t('dialog.leave'), () => world.dialogCancel(), 'secondary leave');
    talk.choice = [...options, talk.leaveButton];
    $('dialog-buttons').replaceChildren(...talk.choice);
    highlightOption(0);
  } else if (event.type === 'numberPrompt' || event.type === 'textPrompt') {
    // The script asks for a value: a field and a button. Enter in the field counts as "Accept".
    const isNumber = event.type === 'numberPrompt';
    const field = document.createElement('input');
    field.id = 'dialog-input';
    field.type = isNumber ? 'number' : 'text';
    field.inputMode = isNumber ? 'numeric' : 'text';
    field.maxLength = 100;
    field.autocomplete = 'off';
    field.setAttribute('aria-label', t(isNumber ? 'dialog.number' : 'dialog.answer'));
    if (isNumber) field.value = '0';
    const accept = () => {
      talk.clearOnNext = true;
      talk.answered = performance.now();
      $('dialog-buttons').replaceChildren();
      if (isNumber) world.dialogNumber(field.value); else world.dialogText(field.value);
    };
    field.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); accept(); } });
    $('dialog-buttons').replaceChildren(field, button(t('dialog.accept'), accept));
    talk.field = field;
    // On a computer the field takes the focus, so the answer is typed and sent with Enter at once. Not on a
    // touch screen: there the focus would raise the on-screen keyboard before the player chose to answer.
    if (keyboardFirst()) { field.focus(); field.select(); }
  } else if (event.type === 'close') {
    talk.mainButton = button(t('dialog.close'), () => {
      world.dialogClose();
      clearDialogText();
      talk.changes = [];
      drawChanges();
      $('dialog-speaker').textContent = '';
      openDialog(false);
    });
    $('dialog-buttons').replaceChildren(talk.mainButton);
  }
  openDialog(true);
}

function setUpChat() {
  drawSendButton();
  $('open-chat').addEventListener('click', () => openChat());
  $('close-chat').addEventListener('click', closeChat);
  $('chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (submitChat($('chat-input').value)) $('chat-input').value = '';
  });
  $('chat-who').addEventListener('click', () => world.requestOnlineList());
  $('chat-tabs').addEventListener('scroll', markHiddenUnread, { passive: true });
  $('chat-ignore').addEventListener('click', () => {
    const to = chatRecipient();
    if (to !== null) setIgnored(to, !ignored.has(to));
  });
  $('chat-input').addEventListener('keydown', onChatFieldKey);
  $('chat-emotes').addEventListener('click', () => showEmotes($('emote-picker').hidden));
  $('close-emotes').addEventListener('click', () => showEmotes(false));
  $('chat-input').addEventListener('input', () => { recall = null; showChatNote(null); });
  $('close-chat-online').addEventListener('click', () => showOnline(false));
  const choose = (e) => {
    const li = e.target instanceof Element && e.target.closest('li[data-name]');
    if (!li) return;
    openWhisperTab(li.dataset.name);
  };
  $('chat-history').addEventListener('click', choose);
  $('chat-history').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('li')) choose(e); });
  // The links of the chat history, of a dialog and of a quest's text open their card (before the line takes the tap).
  document.addEventListener('click', onLinkTap, true);
  // What waits to be kept is written before the page goes (a reload, a closed tab, a phone that hides it).
  const keepNow = () => { if (keptWhispers) keptWhispers.flush(); };
  window.addEventListener('pagehide', keepNow);
  document.addEventListener('visibilitychange', () => { if (document.hidden) keepNow(); });
  $('close-item-card').addEventListener('click', closeLinkCard);
}

// --- start-up --------------------------------------------------------------------------------------------

function init() {
  canvas = $('game-canvas');
  ctx = canvas.getContext('2d', { alpha: false });
  readTheme();
  // The form is hooked up before any wait: that way it is never submitted on its own.
  setUpLogin();
  setUpServerChoice();
  setUpGameWorldChoice();
  setUpSelection();
  setUpCreation();
  applyTexts();
  // The login screen stays hidden until the game file has said its language and name, so a game never
  // shows the client's own wording for an instant.
  gameReady = loadGame().catch((error) => console.warn(`game file: ${error.message}`));
  gameReady.finally(() => document.body.classList.remove('loading'));
  configReady = loadConfig().then((d) => { deployment = d; useServer(rememberedServer()); enable(d.log); });
  // The server choice waits for the game file too: its texts are in the game's language.
  // Until it is there the form cannot be sent: the person sees which server a password goes to before it goes.
  $('login-button').disabled = true;
  serversReady = Promise.all([configReady, gameReady]).then(() => {
    if (!$('login-screen').hidden && loginFilled === null) loginFilled = loginFields();
    buildServerChoice();
    checkServers();
    $('login-button').disabled = false;
  });
  setUpTouches();
  setUpZoom();
  setUpHoverCard();
  setUpKeyboard();
  setUpSound();
  setUpSettings();
  setUpLicense();
  setUpCompanion();
  setUpInstall();
  setUpNews();
  markKeyboardFirst();
  FINE_POINTER.addEventListener('change', markKeyboardFirst);
  TOUCH_POINTER.addEventListener('change', markKeyboardFirst);
  setUpPointerMode();
  setUpGivenFocus();
  setUpHudTips();
  setUpItemTip();
  setUpChat();
  setUpBag();
  setUpEquipment();
  setUpOutfits();
  setUpDragging();
  setUpPlaceChoice();
  setUpShop();
  setUpTrade();
  setUpStorage();
  setUpParty();
  setUpPlayerMenu();
  setUpMinimap();
  setUpDeathCard();
  setUpActions();
  setUpStatus();
  setUpTitleBars();
  setUpSkills();
  setUpQuests();
  setUpVersion();
  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('orientationchange', resizeCanvas);
  document.addEventListener('visibilitychange', onBackToPage);
  window.addEventListener('pageshow', onBackToPage);
  window.addEventListener('online', onBackToPage);
  // For automated tests: minimal state in view of whoever inspects the page.
  window.webClientDebug = { get world() { return world; }, get zoom() { return zoom; }, get camera() { return camera; },
    get data() { return data; }, get creation() { return creation; }, effect: (being, number) => onEffect(being, number) };
}

init();

// --- test API --------------------------------------------------------------------------------------------
// A small, stable surface for automated tests (tools/smoke_test.py). It describes the game in plain terms
// and says where things are on screen, so a test can read state and tap like a player would without knowing
// the names used inside the client. Keep its shape unchanged when the internals are renamed or refactored.

const TEST_TYPES = { player: 'player', npc: 'npc', monster: 'monster' };
const TEST_CONTROLS = {
  gameScreen: 'game-screen', gameCanvas: 'game-canvas', shortcutBar: 'shortcut-bar',
  announcements: 'announcements', chatLog: 'chat-log', bag: 'open-bag', closeBag: 'close-bag', status: 'player-card', hpBar: 'hp-bar', mpBar: 'mp-bar', experienceBar: 'experience-bar', closeStatus: 'close-status', statusIcons: 'status-icons',
  quests: 'open-quests', closeQuests: 'close-quests', chat: 'open-chat', sit: 'action-sit',
  minimap: 'minimap', minimapWindow: 'minimap-window', minimapMap: 'minimap-map',
  closeMinimap: 'close-minimap', minimapZoomIn: 'minimap-zoom-in', minimapZoomOut: 'minimap-zoom-out',
  minimapCentre: 'minimap-centre', minimapInfo: 'minimap-info', closeShop: 'close-shop', shopTitle: 'shop-title',
  shopFive: 'shop-five', shopTen: 'shop-ten', shopMax: 'shop-max', shopBag: 'shop-bag', shopCoins: 'shop-coins',
  shopBuyTab: 'shop-buy', shopSellTab: 'shop-sell', shopMore: 'shop-more', shopLess: 'shop-less', overlayButton: 'overlay-button',
  settings: 'open-settings', closeSettings: 'close-settings', settingSound: 'setting-sound',
  settingMusic: 'setting-music-input', settingEffects: 'setting-effects-input', settingNames: 'setting-names',
  settingBubbles: 'setting-bubbles', settingCamera: 'setting-camera', settingNight: 'setting-night', settingWeather: 'setting-weather',
  settingAmbientLife: 'setting-ambient-life', settingLivelyItems: 'setting-lively-items', carriedCount: 'carried-count', settingsWindow: 'settings', settingZoomIn: 'setting-zoom-in',
  settingZoomOut: 'setting-zoom-out', settingZoomReset: 'setting-zoom-reset', settingZoomValue: 'setting-zoom-value', chatInput: 'chat-input', chatSend: 'chat-send', closeChat: 'close-chat', chatTabs: 'chat-tabs', chatNote: 'chat-note',
  chatWho: 'chat-who', closeChatOnline: 'close-chat-online', chatIgnore: 'chat-ignore', chatEmotes: 'chat-emotes', closeEmotes: 'close-emotes',
  creationName: 'creation-name', creationWalk: 'creation-walk', creationSurprise: 'creation-surprise', creationBigView: 'creation-preview',
  creationCreate: 'creation-create', creationBack: 'creation-back', bagShortcut: 'bag-shortcut', equipmentBag: 'equipment-bag', outfitsBag: 'outfits-bag', placeChoice: 'place-choice-card', placeChoiceCancel: 'place-choice-cancel',
  noticeButton: 'notice-button', closeKeys: 'close-keys', overlaySecondButton: 'overlay-second-button',
  changeCharacter: 'change-character', logOut: 'log-out', loginLicense: 'login-license',
  settingsLicense: 'settings-license', closeLicense: 'close-license', licenseBody: 'license-body',
  companionPanel: 'companion', companionClose: 'companion-close', companionRetry: 'companion-retry',
  installCard: 'install-card', installButton: 'install-button', installNotNow: 'install-not-now',
  installSteps: 'install-steps', installStepsClose: 'install-steps-close', installStepsDone: 'install-steps-done',
  installStepList: 'install-step-list',
  newsNotice: 'news', newsBody: 'news-body', newsContinue: 'news-continue', newsOpen: 'news-open', newsCancel: 'news-cancel',
  newsAddress: 'news-address', selectionNews: 'selection-news', settingsNews: 'settings-news', newAccount: 'new-account', loginPassword: 'password',
  loginButton: 'login-button', loginUser: 'user', serverCheck: 'server-check', gameWorldBack: 'game-world-back',
  selectionEnter: 'selection-enter', selectionNew: 'selection-new', selectionDelete: 'selection-delete',
  selectionBack: 'selection-back', deleteName: 'selection-delete-name', deleteConfirm: 'selection-delete-confirm',
  deleteCancel: 'selection-delete-cancel', selectionPassword: 'selection-password',
  passwordCurrent: 'selection-password-current', passwordNew: 'selection-password-new',
  passwordRepeat: 'selection-password-repeat', passwordConfirm: 'selection-password-confirm',
  passwordCancel: 'selection-password-cancel',
  playerMenuTrade: 'player-menu-trade', playerMenuWhisper: 'player-menu-whisper', playerMenuIgnore: 'player-menu-ignore',
  playerMenuAttack: 'player-menu-attack', playerMenuInvite: 'player-menu-invite',
  party: 'open-party', partyList: 'party-list', coins: 'coins', closeParty: 'close-party', partyLeave: 'party-leave',
  partyShareExperience: 'party-share-experience', partyShareItems: 'party-share-items',
  partyKickConfirm: 'party-kick-confirm', partyKickCancel: 'party-kick-cancel', partyAccept: 'party-accept',
  partyDecline: 'party-decline', partyDeclineIgnore: 'party-decline-ignore', partyInvitationText: 'party-invitation-text',
  itemCard: 'item-card', closeItemCard: 'close-item-card', bagShowInChat: 'bag-show-in-chat', partyName: 'party-name-input', partyStart: 'party-start',
  closePlayerMenu: 'close-player-menu', playerMenuWindow: 'player-menu', tradeAccept: 'trade-accept', tradeDecline: 'trade-decline',
  tradeRequestCancel: 'trade-request-cancel', tradeLess: 'trade-less', tradeMore: 'trade-more', tradeAll: 'trade-all',
  tradeAdd: 'trade-add', tradeCoins: 'trade-coins-input', tradeCoinsSet: 'trade-coins-set', tradeConfirm: 'trade-confirm',
  tradeAgree: 'trade-agree', tradeCancel: 'trade-cancel', closeTrade: 'close-trade', tradeRequestText: 'trade-request-text',
  newVersion: 'new-version', newVersionReload: 'new-version-reload', newVersionLater: 'new-version-later',
  thumb: 'thumb-button', combatItemsButton: 'combat-items-button', combatItemsStrip: 'combat-items',
  combatItemsMore: 'combat-items-more', actionRing: 'action-ring', settingPlacementRing: 'setting-placement-ring',
  settingPlacementFan: 'setting-placement-fan', settingThumbLeft: 'setting-thumb-left', settingThumbRight: 'setting-thumb-right',
  settingKeepFighting: 'setting-keep-fighting', settingKeyBadges: 'setting-key-badges',
  settingKeyBadgesNever: 'setting-key-badges-never', settingKeyBadgesHover: 'setting-key-badges-hover',
  settingKeyBadgesAlways: 'setting-key-badges-always',
  keysWindow: 'keys', deathCard: 'death-card', deathRespawn: 'death-respawn', deathConfirm: 'death-confirm',
  deathCancel: 'death-cancel', cards: 'cards', dialogWindow: 'dialog', shopWindow: 'shop', tradeWindow: 'trade',
  chatWindow: 'chat', bagWindow: 'bag', statusWindow: 'status', questsWindow: 'quests', settingsWindow: 'settings',
  partyWindow: 'party', storageWindow: 'storage', closeStorage: 'close-storage', storageSearch: 'storage-search',
  storageUsed: 'storage-used', storagePick: 'storage-pick', storageLess: 'storage-less', storageMore: 'storage-more',
  storageCount: 'storage-count',
  storageAll: 'storage-all', storageMove: 'storage-move',
  skills: 'open-skills', closeSkills: 'close-skills', skillsWindow: 'skills', skillsRaise: 'skills-raise', skillsTabs: 'skills-tabs',
  skillsPoints: 'skills-points', spellLine: 'spell-line', spellAdd: 'spell-add',
  equipment: 'open-equipment', closeEquipment: 'close-equipment', equipmentWindow: 'equipment', equipmentChoiceAction: 'equipment-choice-action', itemTip: 'item-tip',
  equipmentPreview: 'equipment-preview', equipmentOutfits: 'equipment-outfits', outfitsWindow: 'outfits',
  closeOutfits: 'close-outfits', outfitPrevious: 'outfit-previous', outfitNext: 'outfit-next',
  outfitUnequipFirst: 'outfit-unequip-first', outfitPutOn: 'outfit-put-on', outfitAdd: 'outfit-add',
  outfitTakeWorn: 'outfit-take-worn',
};
const TEST_LISTS = {
  serverOption: '#server-list .server-option', gameWorld: '#game-world-list button',
  dialogButton: '#dialog-buttons button', newsLink: '#news-body button.news-link', shopItem: '#shop-slots button', shopConfirm: '#shop-buttons button',
  ringButton: '#action-ring .ring-button', combatItem: '#combat-items .combat-item', bagItem: '#bag-slots button', bagButton: '#bag-buttons button', statButton: '.stat button', notice: '#notices .notice',
  chatLine: '#chat-history li', chatTab: '#chat-tabs .chat-tab-name', chatLink: '#chat-history .text-link',
  dialogLink: '#dialog-text .text-link', questLink: '#quests-list .text-link', emote: '#emote-list button', onlinePlayer: '#chat-online-list button', creationColor: '#creation-colors button',
  creationStyle: '#creation-styles button', creationDirection: '#creation-directions button',
  characterCard: '#selection-list button', tradeBagItem: '#trade-bag button',
  storageItem: '#storage-stored button', storageBagItem: '#storage-bag button',
  partyRow: '#party-rows .party-row', partyMember: '#party-members li', partyKick: '#party-members button.kick',
  skillTab: '#skills-tabs button', skillRow: '#skills-list .skill-pick', skillShortcut: '#skills-list button.skill-shortcut',
  spellShortcut: '#spell-shortcuts button',
  equipmentBox: '#equipment-boxes .equipment-box', equipmentChoice: '#equipment-choice-items .equipment-choice-item',
  outfitItem: '#outfit-items button', outfitAddItem: '#outfit-adding-items button', itemCardAction: '#item-card-actions button',
};
const testErrors = [];
let testLanguage = null;             // the language the page had before useLanguage changed it
const testItemTexts = new Map();     // the data's names and descriptions of items the test API renamed
let testThemeColor = null;          // the game file's theme color while the test API gives another: {color}
let testHud = null;                 // the game's HUD icons while the test API gives others: {icons, pictures}
const testItemFacts = new Map();     // the data's facts and weights of items the test API changed
const testItemDroppable = new Map(); // the data's word on dropping the items the test API said another of
window.addEventListener('error', (e) => testErrors.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => testErrors.push(String((e.reason && e.reason.message) || e.reason)));

function testElement(name) {
  const [kind, index] = name.split(':');
  // shortcut:N is the place N of the shortcut bar, whether it holds a shortcut or is drawn empty.
  if (kind === 'announcement') return document.querySelector('#announcements .announcement:last-child');
  // titleBar:<window control> is that window's title bar (settingsWindow: the settings window's).
  if (kind === 'titleBar') return testElement(index)?.querySelector(':scope > header') || null;
  if (kind === 'shortcut') return document.querySelector(`#shortcut-bar [data-place="${Number(index) || 0}"]`);
  // chatTabClose:N is the ✕ of the tab N of the strip (only a whisper tab has one).
  if (kind === 'chatTabClose') return document.querySelectorAll('#chat-tabs .chat-tab')[Number(index) || 0]?.querySelector('.chat-tab-close') || null;
  if (TEST_LISTS[kind]) return document.querySelectorAll(TEST_LISTS[kind])[Number(index) || 0] || null;
  return TEST_CONTROLS[kind] ? $(TEST_CONTROLS[kind]) : null;
}

function testVisible(element) {
  if (!element) return false;
  for (let e = element; e; e = e.parentElement) if (e.hidden) return false;
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.height > 0;
}

/** Lines of painted text as drawn (paragraphs and separators): each a separator, or its text, its own color and
 *  its runs, each with its text, the text code that colors it (0 to 9, or null), and the color and weight it is
 *  drawn with. */
function testPaintedLines(lines) {
  return lines.map((line) => ({
    separator: line.tagName === 'HR', text: line.textContent, color: getComputedStyle(line).color,
    runs: testRuns(line),
  }));
}

/** The runs of a painted text as drawn: each with its text, the text code that colors it (0 to 9, or null), the
 *  color and weight it is drawn with, and the link it is the label of (what the link leads to), or null. */
function testRuns(holder) {
  const runs = [];
  const read = (node, parent, link) => {
    if (node.nodeType === Node.ELEMENT_NODE && node.classList.contains('text-link')) {
      for (const inner of node.childNodes) read(inner, node, node.dataset.link);
      return;
    }
    const element = node.nodeType === Node.ELEMENT_NODE ? node : parent;
    const code = /(?:^| )text-code-(\d)(?: |$)/.exec(node.nodeType === Node.ELEMENT_NODE ? node.className : '');
    const style = getComputedStyle(element);
    runs.push({ text: node.textContent, code: code ? Number(code[1]) : null, color: style.color,
      // Bold: heavier than what holds it (a theme may set the body at 600, a label at 800).
      bold: Number(style.fontWeight) > Number(getComputedStyle(element === holder ? holder.parentElement || holder : element.parentElement || holder).fontWeight),
      link: link || null });
  };
  for (const node of holder.childNodes) read(node, holder, null);
  return runs;
}

function testSpeech(being) {
  const speech = being.currentSpeech();
  return speech ? speech.text : null;
}

/** Where a being's speech bubble was last drawn, in screen points, with its lines; null if it shows none. */
function testSpeechBox(being) { return being.currentSpeech() && being.speechBox ? being.speechBox : null; }

/** The look of a player as the tests read it: gender 'F', 'M', null for neutral or 'unset' when the being was
 *  given none; the sprite of the client
 *  data drawn as its body and those drawn for its equipment slots ({slot: sprite}, the head's being its hair),
 *  as the data writes them, each with its dye. */
function testLook(being) {
  return { gender: testGender(being.gender), hairStyle: being.hairStyle ?? null, hairColor: being.hairColor ?? null,
    body: being.drawn?.body ?? null, pieces: { ...(being.drawn?.pieces || {}) } };
}

/** What a player's equipment slots show once the pieces that hide or change others are applied, by slot, only
 *  those that show something: an item id, or a hair style as its negative. Also the direction it faces. */
function testShown(being) {
  return { dir: being.dir, shown: Object.fromEntries(Object.entries(shownLook(being, data)).filter(([, id]) => id)) };
}

/** A being's status effects as the tests read them: [{id, particle}], particle: whether its particle shows now. */
function testStatusEffects(being) {
  return [...being.statusEffects].map((id) => {
    const shown = being.statusParticles && being.statusParticles.get(id);
    return { id, particle: !!shown && shown.roots.some((root) => root.isAlive()) };
  });
}

/** What the tests may change of a status effect of the data, and the values it had before (null puts one back). */
const TEST_STATUS_FIELDS = { startMessage: ['start', 'message'], endMessage: ['end', 'message'],
  startAudio: ['start', 'audio'], endAudio: ['end', 'audio'] };
const testStatusOriginals = new Map();

function testGender(gender) { return gender === 0 ? 'F' : gender === 1 ? 'M' : Number.isInteger(gender) ? null : 'unset'; }
// What the test API said the char server will say of the character at the next reconnection, or null.
let testReconnectionLook = null;
let testAmbientHidden = false;
let testDressingDelay = 0;       // ms the test API adds to every dressing of a being   // the test API turned the ambient layers off

/** The screen box a ring's target is drawn in (CSS px): a being from its drawing top to its feet, as wide as any of
 *  its frames reaches; a floor item's tile. */
function testTargetBox(target) {
  let left, top, right, bottom;
  if (target.kind === 'floorItem') {
    const item = world.floorItems.get(target.id);
    if (!item) return null;
    [left, top, right, bottom] = [item.x * TILE, item.y * TILE, (item.x + 1) * TILE, (item.y + 1) * TILE];
  } else {
    const being = target.kind === 'me' ? world.localPlayer : world.beings.get(target.id);
    if (!being || !being.sprite) return null;
    const half = being.drawingHalfWidth();
    [left, top, right, bottom] = [being.px - half, being.py + being.drawingTop(), being.px + half, being.py];
  }
  const a = testScreenPoint(left, top), b = testScreenPoint(right, bottom);
  return { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y };
}

/** Whether a preview shows its whole drawing: `clipped` when something is painted on the canvas's outer rows or
 *  columns (the drawing goes on past them), the painted part's `top` row of the canvas's `height`, and whether the
 *  canvas lies inside the card that holds it (`inCard`). */
function testPreviewFit(preview, card) {
  const { width, height } = preview;
  const pixels = preview.getContext('2d', PREVIEW_CONTEXT).getImageData(0, 0, width, height).data;
  const painted = (x, y) => pixels[(y * width + x) * 4 + 3] > 0;
  let clipped = false, top = null;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!painted(x, y)) continue;
      if (top === null) top = y;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) clipped = true;
    }
  }
  const box = preview.getBoundingClientRect(), holder = card.getBoundingClientRect();
  const inCard = box.left >= holder.left - 0.5 && box.top >= holder.top - 0.5 && box.right <= holder.right + 0.5
    && box.bottom <= holder.bottom + 0.5;
  // How many of the screen's pixels each map pixel takes: the page's scaling of the canvas times what it draws by
  // (drawnScale, the code's own, 1 where it draws map pixels one to one).
  const scale = ((box.width * (window.devicePixelRatio || 1)) / width) * (Number(preview.dataset.drawnScale) || 1);
  return { clipped, top, height, inCard, scale, side: width };
}

/** How the equipment window draws the local player: `scale`, the screen's pixels a map pixel takes; `box`, the map
 *  pixels it is sized for (what it paints standing, walking or sitting, with a little room); `room`, the canvas
 *  in the screen's pixels; `clipped`, whether something is painted on the canvas's outer rows or columns;
 *  `smoothed`, whether the page scales the canvas or the drawing is smoothed. */
function testEquipmentFigure() {
  const preview = $('equipment-preview');
  if (!equipmentFigure || $('equipment').hidden) return {};
  const { width, height } = preview;
  const c = preview.getContext('2d', PREVIEW_CONTEXT);
  const pixels = c.getImageData(0, 0, width, height).data;
  let clipped = false;
  for (let x = 0; x < width && !clipped; x++) clipped = pixels[x * 4 + 3] > 0 || pixels[((height - 1) * width + x) * 4 + 3] > 0;
  for (let y = 0; y < height && !clipped; y++) clipped = pixels[y * width * 4 + 3] > 0 || pixels[(y * width + width - 1) * 4 + 3] > 0;
  const box = preview.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  const smoothed = c.imageSmoothingEnabled || Math.abs(box.width * dpr - width) > 0.5 || Math.abs(box.height * dpr - height) > 0.5;
  return { ...equipmentFigure, clipped, smoothed };
}

/** A number that changes when the pixels of the preview change. */
function testPreviewChecksum() { return testCanvasChecksum($('creation-preview')); }

/** A number that changes when the pixels of a canvas change (0 for a blank one). */
function testCanvasChecksum(preview) {
  const pixels = preview.getContext('2d', PREVIEW_CONTEXT).getImageData(0, 0, preview.width, preview.height).data;
  if (!pixels.some((v) => v !== 0)) return 0;
  let sum = 0;
  for (let i = 0; i < pixels.length; i++) sum = (Math.imul(sum, 31) + pixels[i]) >>> 0;
  return sum;
}

/** An inventory entry as the tests read it. usable: its main button uses it; equipment: it equips or unequips it;
 *  droppable: it is no undroppable item. */
function testInventoryEntry(slot, entry) {
  const action = mainAction(slot);
  return { slot, item: entry.item, name: data.item(entry.item).name, amount: entry.amount, equipped: !!entry.equipped,
    usable: action === 'use', equipment: action === 'equip' || action === 'unequip', droppable: world.canDrop(entry.item), facts: testFacts('bag-item-facts', slot === selectedSlot) };
}

/** The facts an item's detail shows (in a list of the page), as {name, value, text}; [] when it shows none. */
function testFacts(list, shown) {
  if (!shown || !testVisible($(list))) return [];
  const id = list === 'bag-item-facts' ? world.inventory.get(selectedSlot)?.item : null;
  const facts = id != null ? itemFacts(id) : null;
  return [...$(list).children].map((li, i) => ({ name: li.dataset.fact, value: facts ? facts[i].value : '', text: li.textContent }));
}

/** A rectangle in the canvas's own pixels as the screen shows it, in CSS pixels (null stays null). */
function testCanvasBox(box) {
  if (!box) return null;
  const screen = canvas.getBoundingClientRect();
  const sx = screen.width / canvas.width, sy = screen.height / canvas.height;
  return { x: screen.left + box.x * sx, y: screen.top + box.y * sy, width: box.width * sx, height: box.height * sy };
}

/** The box of the pixels a being's sprites paint now, drawn alone and read back, in CSS pixels on screen; with
 *  `every`, of those they paint in any frame of any of their actions but dead, each sprite drawn frame by frame
 *  on its own. null for a being that is not there, has no sprite or paints nothing. */
function testBeingDrawing(being, every = false) {
  if (!being || !being.sprite) return null;
  const found = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  // Reads what draw() paints over a box (relative to the being) into `found`, in map pixels.
  const read = (box, draw) => {
    const left = Math.floor(being.px + box.x) - 1, top = Math.floor(being.py + box.y) - 1;
    const width = Math.ceil(box.width) + 3, height = Math.ceil(box.height) + 3;
    const picture = document.createElement('canvas');
    picture.width = width; picture.height = height;
    const c = picture.getContext('2d', { willReadFrequently: true });
    c.setTransform(1, 0, 0, 1, -left, -top);
    draw(c);
    const pixels = c.getImageData(0, 0, width, height).data;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!pixels[(y * width + x) * 4 + 3]) continue;
        found.x0 = Math.min(found.x0, left + x); found.x1 = Math.max(found.x1, left + x + 1);
        found.y0 = Math.min(found.y0, top + y); found.y1 = Math.max(found.y1, top + y + 1);
      }
    }
  };
  if (!every) read(being.boundsInto({}), (c) => being.draw(c));
  else {
    for (const layer of [being.sprite, ...being.extras]) {
      const one = new Sprite(layer.def);
      for (const [action, byDirection] of layer.def.actions) {
        if (action === 'dead') continue;
        for (const anim of byDirection.values()) {
          for (let frame = 0; frame < anim.frames.length; frame++) {
            one.anim = anim; one.frame = frame;
            read(one.bounds(), (c) => one.draw(c, being.px, being.py));
          }
        }
      }
    }
  }
  if (found.x0 === Infinity) return null;
  const from = testScreenPoint(found.x0, found.y0), to = testScreenPoint(found.x1, found.y1);
  return { x: from.x, y: from.y, width: to.x - from.x, height: to.y - from.y };
}

function testScreenPoint(px, py) { return mapToScreen(px, py); }

/** For the test API: what a layer of flights shows now, each piece as it is drawn at `at` of its animation (see
 *  shopLayer). */
function testLayerPieces(layer, at) {
  const kind = (e) => e.dataset.piece || (e.classList.contains('shop-float') ? 'float'
    : e.classList.contains('shop-spark') ? 'spark' : e.tagName === 'CANVAS' ? 'item' : 'coin');
  const pieces = [];
  const blocking = layer.style.pointerEvents;
  layer.style.pointerEvents = 'auto';
  for (const element of layer.children) {
    const animation = element.getAnimations()[0];
    const was = animation ? animation.currentTime : null;
    if (animation && at !== 'now') {
      const timing = animation.effect.getComputedTiming();
      animation.currentTime = (timing.delay || 0) + Math.max(0, Math.min(timing.duration - 1, at * timing.duration));
    }
    const box = element.getBoundingClientRect();
    const x = box.left + box.width / 2, y = box.top + box.height / 2;
    const held = element.style.pointerEvents;
    element.style.pointerEvents = 'auto';
    const top = document.elementFromPoint(x, y);
    element.style.pointerEvents = held;
    pieces.push({ piece: kind(element), x, y, width: box.width, height: box.height,
      onTop: !!top && (top === element || element.contains(top)) });
    if (animation && at !== 'now') animation.currentTime = was;
  }
  layer.style.pointerEvents = blocking;
  return pieces;
}

window.webClient = {
  /** True once the player is inside the game world. */
  ready: () => !!world,
  state: () => ({
    map: world.map.name, music: world.map.music, frames: frameCount, connected: !world.offline && !world.connection.closed, canAct: world.canAct(),
    language: currentLanguage(), title: document.title, particles: particles ? particles.particleCount : 0,
    particleRoots: particles ? particles.particles.length : 0, blowRoots: particles ? particles.fleeting.size : 0,
    pvpMap: world.pvpMap,
    pvpSign: $('pvp-sign').hidden ? null : { text: $('pvp-sign').textContent, label: $('pvp-sign').getAttribute('aria-label') },
    frameMs: frameCosts.length ? frameCosts.reduce((sum, c) => sum + c.work, 0) / frameCosts.length : 0,
    particleMs: frameCosts.length ? frameCosts.reduce((sum, c) => sum + c.particles, 0) / frameCosts.length : 0,
    // What the covered beings took of that: finding them among the beings in view and drawing them again.
    coveredMs: frameCosts.length ? frameCosts.reduce((sum, c) => sum + c.covered, 0) / frameCosts.length : 0,
    coveredRows,                 // how many rows of beings of several sprites the last frame put together
    loginStatus: $('login-status').textContent,
  }),
  player: () => {
    const s = world.status, me = world.localPlayer;
    return { id: me.id, ...testLook(me), ...testShown(me), emote: currentEmote(me), speech: testSpeech(me), speechBox: testSpeechBox(me), name: s.name, x: me.x, y: me.y, dead: me.dead, covered: !!me.covered, hp: s.hp, maxHp: s.maxHp, mp: s.mp, maxMp: s.maxMp, nextExperience: s.nextExperience, level: s.level, coins: s.coins,
      experience: s.experience, statPoints: s.statPoints, sitting: me.sitting, moving: me.isMoving(),
      jobLevel: s.jobLevel, jobExperience: s.jobExperience, nextJobExperience: s.nextJobExperience,
      skillPoints: world.skills.points, attackRange: world.attackRange,
      pendingAction: world.pendingAction ? world.pendingAction.type : null, pickUpsAsked: world.pickUpsAsked.length,
      attackingId: world.attacking ? world.target : null,
      statusEffects: testStatusEffects(me), pvpChannel: world.pvpChannels.get(me.id) || 0, equipmentGlows: testEquipmentGlows(me),
      weight: s.weight, maxWeight: s.maxWeight,
      stats: Object.fromEntries(Object.entries(s.stats).map(([name, stat]) => [name, stat.base])) };
  },
  beings: () => [...world.beings.values()].filter((b) => b !== world.localPlayer).map((b) => ({
    id: b.id, type: TEST_TYPES[b.type] || b.type, name: b.name, x: b.x, y: b.y, hp: b.hp, maxHp: b.maxHp,
    dead: b.dead, sitting: b.sitting, covered: !!b.covered, target: b.id === world.target, attacked: b.id === world.target && world.attacking,
    sprites: (b.sprite ? 1 : 0) + b.extras.length, nameBox: testCanvasBox(b.nameBox), hpBarBox: testCanvasBox(b.hpBarBox), dir: b.dir,
    action: b.sprite ? b.sprite.action : null, actionShown: b.sprite ? b.sprite.shown : null,
    drawnDir: b.sprite ? b.sprite.dir : null,
    nameColor: b.nameBox ? b.nameColor : null,
    ...(b.type === 'player' ? { ...testLook(b), ...testShown(b), gm: !!b.gm, pvpChannel: world.pvpChannels.get(b.id) || 0,
      equipmentGlows: testEquipmentGlows(b) } : {}), emote: currentEmote(b), speech: testSpeech(b), speechBox: testSpeechBox(b),
    statusEffects: testStatusEffects(b) })),
  /** Reads the catalogs of a set of client data kept in `folder` of the data, as entering a game with it would,
   *  then looks for those monster and NPC classes, all at once: {start: what was known before looking, found:
   *  {monsters: {class: name or null}, npcs: {class: how many sprites}}, effects, files: every file read, in
   *  order, reads: {file: how many times it was asked for}}; null when the data has no such folder. options:
   *  failOnce: files that do not arrive the first time they are asked for, as when the network fails (`found`
   *  is then the look made once the data's wait after a failure is over, and `first` the one before it);
   *  items: ids whose worn sprite for each gender is told in `pieces` ({id: {F, M, N}}) and whether each may be
   *  dropped in `droppable` ({id: false for an undroppable item}); links: targets of
   *  links whose names are told in `links`, as read before looking for anything. For the tests of how catalog
   *  files include others and of what each gender wears. */
  catalogs: async (folder, monsters = [], npcs = [], options = {}) => {
    const base = `${resources.base}${folder}/`;
    const files = new Resources(base);
    const reads = {};
    const failing = new Set(options.failOnce || []);
    const fetched = files._once.bind(files);
    // Every time a file is really asked of the server (what is kept is not asked for again).
    files._once = (key, factory) => fetched(key, key.startsWith('t:') ? () => {
      const path = key.slice(2);
      reads[path] = (reads[path] || 0) + 1;
      return failing.delete(path) ? Promise.reject(new TypeError('Failed to fetch')) : factory();
    } : factory);
    const read = new GameData(files, `${base}index/items.json`);
    if (!await read.load().then(() => true, () => false)) return null;
    const start = { monsters: Object.fromEntries([...read.monsters].map(([id, m]) => [id, m.name])),
      npcs: [...read.npcs.keys()], files: [...read.filesRead] };
    const links = Object.fromEntries((options.links || []).map((target) => [target, read.linkName(target)]));
    const look = async () => {
      const [foundMonsters, foundNpcs] = await Promise.all([
        Promise.all(monsters.map(async (id) => [id, (await read.monsterInfo(id))?.name ?? null])),
        Promise.all(npcs.map(async (id) => [id, (await read.npcSprites(id)).length]))]);
      return { monsters: Object.fromEntries(foundMonsters), npcs: Object.fromEntries(foundNpcs) };
    };
    let found = await look();
    let first = null;
    if (options.failOnce) {
      first = found;
      const wait = Math.max(read.deferred.monster.retryAt, read.deferred.npc.retryAt) - Date.now();
      if (wait > 0) await new Promise((resolve) => { setTimeout(resolve, wait + 20); });
      found = await look();
    }
    const pieces = Object.fromEntries((options.items || []).map((id) => [id,
      { F: read.equipmentSprite(id, 0), M: read.equipmentSprite(id, 1), N: read.equipmentSprite(id, 3) }]));
    const droppable = Object.fromEntries((options.items || []).map((id) => [id, read.item(id).droppable !== false]));
    return { start, first, found, links, pieces, droppable, effects: [...read.effects.keys()], files: [...read.filesRead], reads,
      skillSets: read.skillSets.map((set) => set.name), skillsRead: read.skillsRead };
  },
  /** What the char server will say of the character at the next reconnection, in place of some of what it
   *  says ({gender: 0, 1 or 3, hairStyle, hairColor}): a look changed while the connection was lost. */
  feedReconnectionLook: (look) => { testReconnectionLook = look; },
  /** Draws the map without its ambient layers (false) or with them again (true): a test that compares pixels
   *  must not have clouds drifting over them. */
  showAmbientLayers: (on) => { testAmbientHidden = !on; },
  /** The text of a file of the client data, or null when it has none. */
  /** The night: the game file's (its time zone, dusk, dawn, twilight in minutes and light items by id), the
   *  minute of the day the game clock reads and what forces it, whether this map darkens, the setting, how far
   *  into the night the last frame drew the map, the minimap and the enlarged minimap (0 to 1), the map lights of
   *  this map ({x, y in map pixels, radius in tiles, color, flicker, strength, kind}), the lights the last frame
   *  drew ({x, y, radius, power, flicker, kind: 'tile', 'object' or 'item', being, color}) and its mean cost per
   *  frame (ms). */
  night: () => {
    const c = dayNight.config, map = world && world.map;
    return { configured: !!c, timeZone: c ? c.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone : null,
      dusk: c ? c.dusk : null, dawn: c ? c.dawn : null, twilight: c ? c.twilight : null,
      lightItems: c ? Object.fromEntries(c.lightItems) : {},
      minute: c ? dayNight.minuteOfDay(performance.now()) : null, forced: dayNight.forced, forcedBy: dayNight.forcedBy,
      darkens: !!map && dayNight.darkens(map), indoor: isIndoor(map, dayNight.indoorMaps), setting: settings.get('night'),
      indoorMaps: gameIndoorMaps,
      amount: nightAmount, minimapAmount: minimapNightAmount, largeMinimapAmount: largeMinimapNightAmount,
      lights: c && map ? dayNight.lightsOf(map).lights.map((l) => ({ x: l.x, y: l.y, radius: l.radius, color: l.color,
        flicker: l.flicker, strength: l.strength, kind: l.kind })) : [],
      lit: dayNight.lit(), sky: dayNight.drawn,
      ms: frameCosts.length ? frameCosts.reduce((sum, f) => sum + f.night, 0) / frameCosts.length : 0 };
  },
  /** Puts the game clock at a time of day ("HH:MM") for this tab, kept through reloads unless the address forces
   *  one; null: the device's clock again. Returns the minute forced. */
  setGameClock: (time) => {
    const minute = time == null ? null : minuteOf(time);
    [dayNight.forced, dayNight.forcedBy] = minute == null ? [null, null] : [minute, 'test'];
    keepHeldSky(minute, weatherForcedBy === 'test' ? weatherWordsOf(weatherForced) : null);
    return dayNight.forced;
  },
  /** The weather: the game file's bits, the map's mask, the weather wanted now ({rain, fog}, 0 to 1) and what
   *  forces it, the rain and fog drawn now (eased), the drops falling, how long the fog has drifted (ms), how long
   *  it takes to come and go (easeMs), the setting and its mean cost per frame (ms). */
  weather: () => ({ configured: !!weatherConfig, bits: weatherConfig ? { ...weatherConfig.bits } : null,
    mask: world ? world.map.mask : null, wanted: world ? wantedWeather(world.map) : { rain: 0, fog: 0 },
    ...weather.state(), forced: weatherForced, forcedBy: weatherForcedBy, setting: settings.get('weather'),
    ms: frameCosts.length ? frameCosts.reduce((sum, f) => sum + f.weather, 0) / frameCosts.length : 0 }),
  /** Forces the weather for this tab ("rain", "heavyRain", "fog", joined by commas, or "none"), kept through
   *  reloads unless the address forces one; null: the map's mask again. */
  setWeather: (words) => {
    const forced = words == null ? null : weatherOfWords(words);
    [weatherForced, weatherForcedBy] = forced ? [forced, 'test'] : [null, null];
    keepHeldSky(dayNight.forcedBy === 'test' ? dayNight.forced : null, forced ? String(words) : null);
    return weatherForced;
  },
  /** How long the weather takes to come and go fully, in ms, for a test that only needs it there (null: the
   *  client's own 2.5 s again); weather() tells it as easeMs. */
  setWeatherEase: (ms) => weather.setEase(ms),
  /** Holds a clear day for this tab (the game clock at noon, no weather), unless the address forces either. */
  holdClearDay: () => {
    if (dayNight.forcedBy !== 'address') [dayNight.forced, dayNight.forcedBy] = [12 * 60, 'test'];
    if (weatherForcedBy !== 'address') [weatherForced, weatherForcedBy] = [{ rain: 0, fog: 0 }, 'test'];
    keepHeldSky(dayNight.forcedBy === 'test' ? dayNight.forced : null, weatherForcedBy === 'test' ? weatherWordsOf(weatherForced) : null);
  },
  dataFile: (path) => resources.text(String(path)).catch(() => null),
  /** The catalog files of the client data read so far in this game, in order. */
  catalogFiles: () => (data ? [...data.filesRead] : []),
  /** The missiles: those in `flying` ({from, to: the beings' ids, file, x, y, z where it is, frame: the picture a
   *  rotation particle shows, as its index in the sheet, or null}), how many `arrived` at their victim and how
   *  many were `lost` (their time ran out). */
  missiles: () => ({
    flying: missiles.filter((m) => m.missile.isAlive()).map((m) => ({ from: m.from, to: m.to, file: m.file,
      x: Math.round(m.missile.x), y: Math.round(m.missile.y), z: Math.round(m.missile.z),
      frame: m.missile.rotationFrame() })),
    arrived: missilesArrived, lost: missilesLost, fired: missilesFired.slice() }),
  /** The last blows the client was told of (up to 16): who struck (null when unknown), whom, and the damage; of
   *  a monster's, also the id of the monster attack it was drawn as (`attack`: 1, or a distance attack's) and the
   *  tiles between the two (`distance`); both null for another's. */
  blows: () => testBlows.slice(),
  /** The local player's status icons by the player card, in order: the effect's id and name, and whether its
   *  sprite is drawn (its pixels are not blank). */
  statusIcons: () => [...statusIcons].map(([id, entry]) => ({ id, name: data.statusEffects.get(id)?.name ?? '',
    drawn: testVisible(entry.canvas) && entry.canvas.width > 0 && testCanvasChecksum(entry.canvas) !== 0 })),
  /** Gives a status effect of the client data what a game's data could give it, to test what is said and heard:
   *  {startMessage, endMessage, startAudio, endAudio} (a file under sfx/); null puts the data's own back. */
  /** Changes what a monster class's attack 1 says ({action, missile, effect, hitEffect, criticalHitEffect}), as
   *  if its data said so; a value null puts back the data's own. False when the class is not known yet. */
  setMonsterAttack: (species, changes) => {
    const monster = data.monster(species);
    if (!monster) return false;
    for (const [name, value] of Object.entries(changes)) {
      const key = `${species}:${name}`;
      if (!testAttackOriginals.has(key)) testAttackOriginals.set(key, monster.attack[name]);
      monster.attack[name] = value === null ? testAttackOriginals.get(key) : value;
    }
    return true;
  },
  /** Reads a <monsters> file given as text (its offset, its <monster> elements) into the client data as if a
   *  catalog file said it, over the classes it names; returns their ids, or null when it is no such file. null
   *  puts back what each class written over had: only where the test's is still there (a file of the data read
   *  since, which wins, is kept), and a class that was not known is forgotten again, to be looked for anew. */
  setMonsterData: (text) => {
    if (text === null) {
      for (const [id, { own, written }] of testMonsterOriginals) {
        if (data.monsters.get(id) !== written) continue;
        if (own) {
          data.monsters.set(id, own);
        } else {
          data.monsters.delete(id);
          data.deferred.monster.reading.delete(id);
          data.deferred.monster.missing.delete(id);
        }
      }
      testMonsterOriginals.clear();
      return [];
    }
    const root = new DOMParser().parseFromString(String(text), 'application/xml').documentElement;
    if (!root || root.tagName !== 'monsters') return null;
    const offset = parseInt(root.getAttribute('offset') || '0', 10) || 0;
    const ids = [...root.children].filter((n) => n.tagName === 'monster')
      .map((n) => parseInt(n.getAttribute('id'), 10) + offset).filter(Number.isInteger);
    const own = new Map(ids.map((id) => [id, testMonsterOriginals.has(id) ? testMonsterOriginals.get(id).own
      : data.monsters.get(id) ?? null]));
    data._readCatalog(root, offset);
    for (const id of ids) testMonsterOriginals.set(id, { own: own.get(id), written: data.monsters.get(id) });
    return ids;
  },
  setMonsterSpriteOrder: (species, order) => {
    const monster = data.monster(species);
    if (!monster) return false;
    if (!testSpriteOrders.has(species)) testSpriteOrders.set(species, monster.sprites);
    const own = testSpriteOrders.get(species);
    if (order && (order.length !== own.length || order.some((i) => !own[i]))) return false;
    monster.sprites = order ? order.map((i) => own[i]) : own;
    if (!order) testSpriteOrders.delete(species);
    return true;
  },
  setStatusEffectData: (id, changes) => {
    const effect = data.statusEffects.get(id);
    if (!effect) return false;
    for (const [name, value] of Object.entries(changes)) {
      const field = TEST_STATUS_FIELDS[name];
      if (!field) continue;
      const key = `${id}:${name}`;
      if (!testStatusOriginals.has(key)) testStatusOriginals.set(key, effect[field[0]][field[1]]);
      effect[field[0]][field[1]] = value === null ? testStatusOriginals.get(key) : String(value);
    }
    return true;
  },
  /** The floating texts rising now, oldest first: text, kind (hitByLocalPlayer, hitByOther, hitOnPlayer,
   *  critical, dodge, missByLocalPlayer, miss) and color ('#rrggbb', or 'rainbow' for one that cycles the hues). */
  floatingTexts: () => world.floatingTexts.map((f) => ({ text: f.text, kind: f.kind || null, color: theme[f.kind] || null })),
  floorItems: () => [...world.floorItems].map(([id, item]) => ({ id, item: item.item, x: item.x, y: item.y })),
  inventory: () => [...world.inventory].map(([slot, entry]) => testInventoryEntry(slot, entry)),
  /** The bag window: whether it is open, what it lists (in the order of bagItem:N), the entry selected (or
   *  null) and what the bagShortcut control offers for it: 'add', 'remove', or null when it is not there.
   *  available: whether its items can be used, equipped and dropped (not while the local player is dead);
   *  note: the line that says why not, or ''; the selected entry carries its buttons, in the order of
   *  bagButton:N ({text, disabled, action: it uses, equips, unequips or drops the item}). */
  bag: () => {
    const open = !$('bag').hidden;
    const items = open ? [...document.querySelectorAll(TEST_LISTS.bagItem)].map((b) => Number(b.dataset.index))
      .filter((slot) => world.inventory.has(slot)).map((slot) => testInventoryEntry(slot, world.inventory.get(slot))) : [];
    const selected = open && world.inventory.has(selectedSlot)
      ? { ...testInventoryEntry(selectedSlot, world.inventory.get(selectedSlot)),
        buttons: [...document.querySelectorAll(TEST_LISTS.bagButton)].map((b) => ({ text: b.textContent, disabled: b.disabled, action: b.dataset.action === 'item' })),
        note: $('bag-note').hidden ? '' : $('bag-note').textContent } : null;
    return { open, items, selected, available: !world.localPlayer.dead,
      shortcut: selected && $('bag-shortcut') ? (shortcutBar.has(selected.item) ? 'remove' : 'add') : null };
  },
  /** The shortcut bar: always one entry per place, in the order of shortcut:N, null for an empty place. Per
   *  shortcut its item and name, how many the character has (0: it ran out and the shortcut stays), whether
   *  one is equipped, and whether a tap uses the item (true) or equips and unequips it (false). */
  /** The place choice: whether it shows (open, also while an item is dragged, then with dragging true), what is
   *  being placed (name), how many places it offers (places: those on screen) and its line (text, '' while
   *  dragging). */
  placeChoice: () => ({ open: !!placeChoice, dragging: !!placeChoice?.dragging,
    name: placeChoice ? shortcutName(placeChoice.shortcut) : '', places: placeChoice ? shownPlaces() : 0,
    text: placeChoice && !placeChoice.dragging ? $('place-choice-text').textContent : '' }),
  shortcuts: () => (shortcutBar ? shortcutBar.places : new Array(SHORTCUTS).fill(null)).map((item) => {
    if (item === null) return null;
    const s = shortcutState(item);
    if (s.spell) return { spell: s.spell, skill: s.skill, name: s.name };
    return { item: s.item, name: s.name, amount: s.amount, equipped: s.equipped, usable: s.usable };
  }),
  quests: () => [...world.quests].map(([id, value]) => ({ id, value })),
  /** The skills window as drawn: whether it is open, its tabs and the one shown, the rows of that tab (id, name,
   *  level: the number in its words, description, whether its icon is drawn, marked active, picked, and the words
   *  of its spell's button or null), the skill points (the server's) and their words, whether the raise is on;
   *  and the skills the server listed (id, level, canRaise, focus, active). */
  skills: () => {
    const tabs = [...document.querySelectorAll('#skills-tabs button')];
    const rows = [...document.querySelectorAll('#skills-list .skill-row')].map((row) => {
      const level = row.querySelector('.skill-level')?.textContent ?? '';
      const icon = row.querySelector('canvas');
      const toggle = row.querySelector('button.skill-shortcut');
      return { id: Number(row.dataset.skill), name: row.querySelector('strong')?.textContent ?? '',
        level: Number((level.match(/\d+/) || ['0'])[0]), description: row.querySelector('small')?.textContent ?? '',
        active: !!row.querySelector('.skill-active'), selected: row.classList.contains('selected'),
        spell: toggle ? toggle.textContent : null, icon: !!icon && icon.dataset.drawn === '1' };
    });
    return { open: !$('skills').hidden, described: skillsDescribed(), tabs: tabs.map((b) => b.textContent),
      tab: Math.max(0, tabs.findIndex((b) => b.getAttribute('aria-selected') === 'true')), rows,
      points: world ? world.skills.points : 0, pointsText: $('skills-points').textContent, jobText: $('skills-job').textContent,
      raiseText: $('skills-raise').textContent, canRaise: !$('skills-raise').disabled,
      known: world ? [...world.skills.known.values()].map((k) => ({ id: k.id, level: k.level, canRaise: k.canRaise,
        focus: world.skills.isFocus(k), active: world.skills.isActive(k) })) : [] };
  },
  /** Gives the skill sets other names, in order (a game's, longer), to test how the row of tabs holds them; null
   *  gives back the data's. */
  setSkillSetNames: (names) => {
    testSkillSetNames = Array.isArray(names) ? names.map(String) : null;
    drawSkills();
  },
  /** Gives a skill another name and description, {name, description}, to test how the window holds long texts;
   *  null gives back the data's. */
  setSkillData: (id, texts) => {
    if (texts) testSkillTexts.set(id, texts); else testSkillTexts.delete(id);
    drawSkills();
  },
  setSpellLine: (text) => { $('spell-line').value = String(text); },
  /** Shows the skills of another set of client data kept in that folder of the data (read as entering a game with
   *  it would: one without skills.xml gives the fallback), in place of the game's; null gives back the game's. */
  skillsDataFrom: async (folder) => {
    if (testRealSkills) { Object.assign(data, testRealSkills); testRealSkills = null; }
    if (folder) {
      const base = `${resources.base}${folder}/`;
      const read = new GameData(new Resources(base), `${base}index/items.json`);
      if (!await read.load().then(() => true, () => false)) return false;
      testRealSkills = { skillSets: data.skillSets, skills: data.skills, skillsRead: data.skillsRead };
      Object.assign(data, { skillSets: read.skillSets, skills: read.skills, skillsRead: read.skillsRead });
    }
    skillsShown.drawn = '';
    updateButtons();
    drawSkills();
    return true;
  },
  dialog: () => ({
    open: !$('dialog').hidden, covered: talk.open && $('dialog').hidden, deaf: !$('dialog').hidden && dialogDeaf(), speaker: $('dialog-speaker').textContent, text: $('dialog-text').innerText,
    // The lines as drawn: a separator, or the runs of a line, each with its text, the text code that colors it
    // (0 to 9, or null), and the color and weight it is drawn with; and every element the text holds.
    lines: testPaintedLines([...$('dialog-text').children]),
    // What each link to tap leads to, in the order of dialogLink:N.
    links: [...document.querySelectorAll(TEST_LISTS.dialogLink)].map((b) => b.dataset.link),
    elements: [...$('dialog-text').querySelectorAll('*')].map((element) => element.tagName.toLowerCase()),
    // Whether each line drawn was made once: a new line is added to those there, which are not made again.
    linesKept: $('dialog-text').children.length > 0 && talk.made === $('dialog-text').children.length,
    buttons: [...document.querySelectorAll(TEST_LISTS.dialogButton)].map((b) => b.textContent),
    input: $('dialog-input') ? $('dialog-input').type : null,
    inputFocused: !!$('dialog-input') && document.activeElement === $('dialog-input'),
    highlighted: talk.choice && talk.choice[0].isConnected ? talk.highlight : null,
    optionKeys: [...document.querySelectorAll(TEST_LISTS.dialogButton)].map((b) => getComputedStyle(b, '::before').content)
      .filter((content) => content && content !== 'none' && content !== 'normal').map((content) => content.replace(/"/g, '')) }),
  /** Types into the dialog's input field (number or text prompts). */
  setDialogInput: (value) => { if ($('dialog-input')) $('dialog-input').value = String(value); },
  /** The open shop. items are what the current tab lists, in the order of shopItem:N: the offer, or when
   *  selling, what the shopkeeper buys from the inventory, each with how its row shows: priceText, owned (the
   *  figure it says, 0 when it says none), whether it is dimmed and its price in the unaffordable color, whether
   *  its icon shows and how large (iconSize) and whether its price has the coin's icon. amount: how many the
   *  detail says (null with nothing selected); most: what Max gives; total and left: the figures under the
   *  amount buttons; bag and coins: the figures of the window's top; icons: by name, the address of the game's
   *  picture each shown icon is, or 'client'; confirm: the button that buys or sells, its text (the words it
   *  shows), its label (what a screen reader is told), whether it is disabled (or marked so) and busy (a
   *  purchase or a sale pending), whether it has the focus and whether its text fits it; answer: the shop answer
   *  it shows ({kind: 'done' or 'refused', text, successColor, dangerColor}), or {}. */
  shop: () => {
    if (!world.shop) return null;
    const list = world.shop.mode === 'sell'
      ? sellable(world.shop).map(([index, price]) => ({ item: world.inventory.get(index).item, price }))
      : world.shop.offer;
    const rows = [...document.querySelectorAll(TEST_LISTS.shopItem)];
    const selected = rows.findIndex((b) => b.classList.contains('selected'));
    const chosen = selected < 0 ? null : list[selected];
    const facts = chosen && testVisible($('shop-item-facts')) ? itemFacts(chosen.item) : [];
    const shown = [...$('shop-item-facts').children].map((li) => li.textContent);
    const confirm = $('shop-buttons').querySelector('button');
    const color = (element) => (element ? getComputedStyle(element).color : null);
    const themeColor = (name) => {       // a theme variable's color as the page computes it
      const probe = document.createElement('span');
      probe.style.color = `var(${name})`;
      $('shop').append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    };
    const source = (icon) => (icon.tagName === 'IMG' ? icon.src : 'client');
    const icons = {};
    for (const place of $('shop').querySelectorAll('.icon-place[data-icon]')) {
      const icon = place.querySelector('.hud-icon');
      if (icon) icons[place.dataset.icon] = source(icon);
    }
    const coin = document.querySelector('#shop-slots .money .hud-icon');
    if (coin) icons.coin = source(coin);
    // A shop answer's icons show only for a moment: the ones the button would show.
    for (const name of ['success', 'failure']) icons[name] = hudIcons[name] || 'client';
    const confirmLook = confirm ? getComputedStyle(confirm).backgroundColor : null;
    return { mode: world.shop.mode, selected: selected < 0 ? null : selected,
      amount: chosen ? Number($('shop-count').textContent) : null,
      most: !chosen ? null : world.shop.mode === 'sell' ? world.inventory.get(sellable(world.shop)[selected][0]).amount
        : mostToBuy(chosen.item, chosen.price).most,
      total: chosen ? $('shop-total').textContent : null,
      left: chosen ? $('shop-left').textContent : null,
      bag: $('shop-bag-count').textContent, coins: $('shop-coins-count').textContent,
      icons,
      confirm: confirm ? { text: confirm.querySelector('.label')?.textContent ?? confirm.textContent,
        label: confirm.getAttribute('aria-label'),
        disabled: confirm.disabled || confirm.getAttribute('aria-disabled') === 'true',
        busy: confirm.getAttribute('aria-busy') === 'true', focused: document.activeElement === confirm,
        fits: confirm.scrollWidth <= confirm.clientWidth + 1 && confirm.scrollHeight <= confirm.clientHeight + 1 } : null,
      announced: { polite: $('shop-said').textContent, assertive: $('shop-said-now').textContent },
      answer: shopAnswer && confirm ? { kind: shopAnswer.kind, text: shopAnswer.text,
        successColor: confirmLook === themeColor('--success'), dangerColor: confirmLook === themeColor('--danger') } : {},
      facts: facts.filter((f, i) => shown[i] === f.text),
      items: list.map((o, i) => {
        const row = rows[i];
        const icon = row?.querySelector('canvas');
        const price = row?.querySelector('.money');
        const carried = row?.querySelector('.shop-row-owned');
        return { item: o.item, name: data.item(o.item).name, price: o.price,
          usable: data.item(o.item).type === 'usable',
          priceText: price?.querySelector('.money-figure')?.textContent ?? null,
          owned: carried && !carried.hidden ? Number(row.dataset.owned) : 0,
          dimmed: !!icon && Number(getComputedStyle(icon).opacity) < 1,
          priceColor: color(price), priceUnaffordable: !!price && color(price) === themeColor('--price-unaffordable'),
          iconShown: !!icon && testVisible(icon), iconSize: icon ? icon.getBoundingClientRect().width : null,
          coinIcon: !!price?.querySelector('.hud-icon') };
      }) };
  },
  /** How the client writes an amount of coins (the shop, the HUD): the figure, without the icon. */
  money: (n) => money(n),
  /** The parts of the shop's flights shown lately, oldest first: {n (counted from the page's start), kind
   *  ('flight', 'bump', 'count', 'float', 'sparks', 'shake'), to ('bag', 'coins', 'button'), text (what floated),
   *  duration (ms), at (performance.now()), blocks (whether the layer they show in takes taps)}. */
  shopEffects: () => shopEffects.map((e) => ({ ...e })),
  /** What the shop's answer shows over the screen now, each piece as it is drawn at `at` of its animation (0 its first
   *  frame, 1 its last, 'now' as it is): {piece: item | coin | spark | float, x, y (its middle, CSS px), width,
   *  height, onTop: whether nothing covers it there}. The animations are put back where they were. */
  shopLayer: (at = 'now') => testLayerPieces($('shop-effects'), at),
  /** The parts of the pick-up flights shown lately, oldest first, as shopEffects: kind ('flight', 'bump', 'float',
   *  or 'shortFlight', another player's), to ('carriedCount' or 'player'), text (what floated), being (the player a
   *  short flight went to, or null), duration, at, blocks. */
  pickUpEffects: () => pickUpEffects.map((e) => ({ ...e })),
  /** What a pick-up flight shows over the screen now, as shopLayer: pieces `item` and `float`. */
  pickUpLayer: (at = 'now') => testLayerPieces($('pick-up-effects'), at),
  /** The HUD's carried count: whether it shows, what it says (text: the item's name, where it has room, and
   *  "×N"), the item it is of and how many of it it says (amount), whether it shows the item's icon and its name
   *  (named), and its box (CSS px), or null. */
  /** Shortens how long the HUD's carried count stays after the last icon landed on it (ms), until the page is
   *  loaded again; with null, the client's own time again. */
  setCarriedCountStays: (ms) => { carriedCountStays = ms ?? CARRIED_COUNT_STAYS_MS; },
  carriedCount: () => {
    const chip = $('carried-count');
    const shown = testVisible(chip) && chip.classList.contains('shown');
    const box = shown ? chip.getBoundingClientRect() : null;
    const name = chip.querySelector('.carried-name');
    const named = !!name && !name.hidden;
    return { shown, text: `${named ? `${name.textContent} ` : ''}${chip.querySelector('.money-figure')?.textContent ?? ''}`,
      item: chip.dataset.item ? Number(chip.dataset.item) : null, amount: chip.dataset.amount ? Number(chip.dataset.amount) : null,
      icon: !!chip.querySelector('canvas'), named, box: box && { x: box.left, y: box.top, width: box.width, height: box.height } };
  },
  /** The lively floor items: whether the game file has them, the tab holds them, their setting, whether they show
   *  now (on), how many drop arcs and sparkles the frames drew and pick-up flights started since the page loaded, the
   *  highest a frame drew an item over its tile (map pixels), the short flights under way and those a frame drew
   *  (shortFlightsDrawn), and each floor item: {id, dropped (the server said it was just dropped), arc: {dx, lift}
   *  as the last frame drew it, or null once it lies}. */
  livelyItems: () => {
    const on = livelyItemsOn();
    return { configured: livelyItemsConfig, held: livelyHeld, setting: settings.get('livelyItems'), on, ...livelyStats,
      shortFlights: itemFlights.length,
      items: world ? [...world.floorItems].map(([id, item]) => ({ id, dropped: !!item.dropped, arc: on && item.arcDrawn ? { ...item.arcDrawn } : null })) : [] };
  },
  /** The ambient life: whether the game file has any, the tab holds it, its setting, whether it shows now (on), the
   *  entries of the map drawn ([{kind, count}]), the most a map shows, the butterflies alive ({x, y} in
   *  map pixels), how many the last frame drew (shown) and how much of them (calm, 0 to 1: none in the rain nor at
   *  night), the view in map pixels and its mean cost per frame (ms). */
  ambientLife: () => ({ configured: !!ambientLifeConfig, held: livelyHeld, setting: settings.get('ambientLife'), on: ambientLifeOn(),
    entries: ambientLife.entries.map((e) => ({ ...e })), most: LIFE_MOST,
    butterflies: ambientLife.butterflies.map((c) => ({ x: c.x, y: c.y })), shown: ambientLife.shown, calm: lifeCalm,
    view: { x: camera.x, y: camera.y, width: canvas.width / zoom, height: canvas.height / zoom },
    ms: frameCosts.length ? frameCosts.reduce((sum, f) => sum + f.life, 0) / frameCosts.length : 0 }),
  /** Holds the ambient life and the lively floor items for this tab (true: neither shows, as in a game without
   *  them), kept through reloads, or lets them go (false). */
  holdLively: (on) => {
    livelyHeld = !!on;
    try { sessionStorage.setItem(HELD_LIVELY_KEY, livelyHeld ? '1' : '0'); } catch { /* storage blocked */ }
    if (livelyHeld) hideCarriedCount();
  },
  /** The chat: whether its window is open, who the next line goes to (null: everyone nearby; toParty: the party),
   *  the history of every tab (oldest first) and, while the window lists who is online, that list (in the order
   *  of onlinePlayer:N). kind: local, player, npc, whisper, whisperSent, party, announcement, messageOfTheDay,
   *  server, script, info. speaker is who said it (of an announcement, the administrator, or ''); to, the
   *  recipient of a whisper sent; status, of a whisper sent: sent, delivered or failed; tab, the tab it belongs
   *  to ({kind: general, party or whisper, name: the player's of a whisper tab, else ''}); links, its links to
   *  items and monsters ({target, label}). tab is the open tab; tabs, every tab in the strip's order (chatTab:N),
   *  each with its unread mark, whether it is open, whether it is in the strip's view and whether it carries the
   *  whisper tab's own mark (mark); strip, the strip's
   *  widths (it scrolls sideways when scrollWidth is the larger) and whether a marked tab out of its view marks its left or
   *  right edge. shown: the open tab's lines as drawn, in the
   *  order of chatLine:N, each with its runs (as dialog() gives them) and its color. log is what shows over the
   *  map right now. */
  chat: () => {
    const strip = $('chat-tabs').getBoundingClientRect();
    const tabOf = (key) => {
      const whisper = whisperTabOf(key);
      return whisper ? { kind: 'whisper', name: whisper.name } : key.startsWith('whisper:') ? { kind: 'whisper', name: key.slice(8) }
        : { kind: key, name: '' };
    };
    // Runs side by side of one link are one link, as paintRuns draws them.
    const linksOf = (line) => {
      if (line.kind === 'info') return [];
      const list = [];
      let previous = null;
      for (const run of chatRuns(line.raw ?? line.text, { link: codeNames.link, links: true, follows: followedLink,
        typed: TYPED_KINDS.has(line.kind) })) {
        const link = run.link && followedLink(run.link) ? run.link : null;
        if (link && link === previous) list[list.length - 1].label += run.text;
        else if (link) list.push({ target: link, label: run.text });
        previous = link;
      }
      return list;
    };
    return {
      open: !$('chat').hidden, recipient: chatRecipient(), toParty: chatTabs.open === 'party', input: $('chat-input').value,
      typing: document.activeElement === $('chat-input'),
      note: $('chat-note').hidden ? '' : $('chat-note').textContent,
      tab: tabOf(chatTabs.open),
      tabs: chatTabList().map((tab) => {
        const box = $('chat-tabs').querySelector(`[data-key="${CSS.escape(tab.key)}"]`);
        const at = box ? box.getBoundingClientRect() : null;
        const before = box ? getComputedStyle(box.querySelector('.chat-tab-name'), '::before') : null;
        return { kind: tab.kind, name: tab.name, unread: chatTabs.unread.has(tab.key), open: tab.key === chatTabs.open,
          mark: !!before && before.content !== 'none' && parseFloat(before.width) > 0,
          inView: !!at && !$('chat').hidden && at.left >= strip.left - 0.5 && at.right <= strip.right + 0.5 };
      }),
      // The server's chat_maxline the client follows, and the bytes a line of each kind may have with it.
      chatMaxLine: world.chatMaxLine,
      chatBytes: { map: world.chatBytes('map'), whisper: world.chatBytes('whisper'), party: world.chatBytes('party') },
      strip: { scrollWidth: $('chat-tabs').scrollWidth, clientWidth: $('chat-tabs').clientWidth,
        unreadLeft: $('chat-tabs').classList.contains('unread-left'), unreadRight: $('chat-tabs').classList.contains('unread-right') },
      lines: world.chatHistory.map((line) => ({ kind: line.kind, speaker: line.speaker, to: line.to || null,
        text: line.text, time: line.time, status: line.status || null, tab: tabOf(line.tab), links: linksOf(line) })),
      shown: [...document.querySelectorAll(TEST_LISTS.chatLine)].map((li) => {
        const line = world.chatHistory.filter((l) => l.tab === chatTabs.open)[[...li.parentElement.children].indexOf(li)];
        const text = li.querySelector('.chat-text');
        return { kind: line ? line.kind : null, speaker: line ? line.speaker : null, text: text.textContent,
          color: getComputedStyle(text).color, runs: testRuns(text),
          links: [...text.querySelectorAll('.text-link')].map((b) => ({ target: b.dataset.link, label: b.textContent })) };
      }),
      online: onlineShown && world.online ? world.online.map((p) => ({ name: p.name, level: p.level })) : null,
      ignored: ignored ? ignored.list() : [],
      log: $('chat-log').hidden ? [] : [...$('chat-log').children].map((li) => li.textContent),
    };
  },
  /** The whisper tabs this account keeps in the browser for this server, as kept: [{name, lines}]. */
  keptWhispers: () => (keptWhispers ? (keptWhispers.flush(), keptWhispers.load()).map((tab) => ({ name: tab.name, lines: tab.lines.length })) : []),
  /** The item card (or the monster card): whether it shows, what for (kind item or monster, its id), the name,
   *  description and facts it shows, the buttons it has besides its ✕ (none: it is to read only), whether the
   *  item's icon is drawn, and of a monster whether its picture is drawn. */
  itemCard: () => {
    const open = !$('item-card').hidden && !!linkCardFor;
    return { open, kind: open ? linkCardFor.kind : null, id: open ? linkCardFor.id : null,
      name: open ? $('item-card-name').textContent : null,
      description: open && !$('item-card-description').hidden ? $('item-card-description').textContent : '',
      facts: open && !$('item-card-facts').hidden ? [...$('item-card-facts').children].map((li) => li.textContent) : [],
      buttons: [...$('item-card').querySelectorAll('button')].filter((b) => b !== $('close-item-card')).map((b) => b.textContent),
      icon: open && linkCardFor.kind === 'item' && linkCardFor.drawn, drawn: open && !!linkCardFor.drawn };
  },
  /** An item's facts as the bag and the item card list them (their texts). */
  itemFacts: (id) => itemFacts(id).map((fact) => fact.text),
  /** Gives an item another name and description for the client ({name, description}), as a game's longer texts
   *  would; null puts the data's back. */
  setItemText: (id, texts) => {
    const item = data.items.get(id);
    if (!item) return;
    if (texts === null) {
      if (testItemTexts.has(id)) data.setItem(id, { ...item, ...testItemTexts.get(id) });
      testItemTexts.delete(id);
      return;
    }
    if (!testItemTexts.has(id)) testItemTexts.set(id, { name: item.name, description: item.description });
    data.setItem(id, { ...item, ...texts });
  },
  /** The emote picker: whether it shows, and the emotes it offers, in the order of emote:N. */
  emotes: () => ({ open: !$('emote-picker').hidden && !$('chat').hidden,
    emotes: data.emotes.map((e) => ({ id: e.id, name: e.name })) }),
  /** Writes in the chat field, as typing would leave it (the focus does not move). */
  setChatInput: (text) => { $('chat-input').value = String(text); },
  /** How many packets of each name the client has sent to the map server, as {name: count}: lets a test see
   *  that something sent nothing. */
  packetsSent: () => ({ ...world.connection.sent }),
  packetTimes: (name) => [...(world.connection.sentTimes[name] || [])],
  /** The texts of the notices on screen right now, oldest first. The button a notice may carry is the
   *  control noticeButton. */
  /** The last notices shown (60 at most), oldest first, those gone from the screen too: {n, text}, n counted from
   *  the page's start. */
  noticeLog: () => noticeLog.map((n) => ({ ...n })),
  notices: () => [...$('notices').children].map((e) => (e.querySelector('span') || e).textContent),
  windows: () => ({
    login: !$('login-screen').hidden, characterCreation: !$('creation-screen').hidden,
    game: !$('game-screen').hidden, dialog: !$('dialog').hidden, bag: !$('bag').hidden,
    status: !$('status').hidden, quests: !$('quests').hidden, shop: !$('shop').hidden, chat: !$('chat').hidden,
    overlay: !$('overlay').hidden, minimapLarge: minimapOpen(), keys: !$('keys').hidden,
    settings: !$('settings').hidden, characterSelection: !$('selection-screen').hidden, trade: !$('trade').hidden,
    gameWorldChoice: !$('game-world-screen').hidden,
    tradeRequest: !$('trade-request').hidden, playerMenu: !$('player-menu').hidden, license: $('license').open, news: $('news').open,
    companion: $('companion').open,
    party: !$('party').hidden, partyInvitation: !$('party-invitation').hidden, deathCard: !$('death-card').hidden,
    storage: !$('storage').hidden, skills: !$('skills').hidden, equipment: !$('equipment').hidden,
    outfits: !$('outfits').hidden, newVersion: !$('new-version').hidden, installSteps: $('install-steps').open }),
  /** The client version: the page's own (null when it was served without one), the one the last version check
   *  was answered with, and how many answers came. */
  /** Says the page's data is of another version (null: its own again), as if the data changed while it was open. */
  setOwnDataVersion: (version) => { dataVersionSet = version == null ? null : String(version); },
  version: () => ({ own: ownVersion, served: versionCheck ? versionCheck.served : null,
    data: { own: ownDataVersion(), served: dataServed },
    checks: versionCheck ? versionCheck.checks : 0, deaf: !$('new-version').hidden && newVersionDeaf() }),
  /** The time between two version checks, in ms (5 minutes by default); the next check comes after it. */
  setVersionCheckEvery: (ms) => { if (versionCheck) versionCheck.setEvery(Math.max(100, Number(ms) || 0)); },
  /** The equipment window: whether it is open, its boxes in the order of equipmentBox:N (slot, the item's id or
   *  0, its name, the amount for the ammunition, and whether a two-handed weapon blocks it), the equipment choice
   *  (open, the slot, its rows in the order of equipmentChoice:N: inventory slot, item, name, whether it is the one
   *  equipped (with its facts' texts), selected, dimmed with the reason (a level not reached), its differences
   *  [{fact, difference, better, text}], what else it unequips (names) and its accessible name; the line that says
   *  nothing (else) fits, or ''; and the selected row's button: open, row, text, disabled), whether the local
   *  player is drawn in it (preview: drawn, checksum) and whether the bag shows beside it. */
  equipment: () => {
    const open = !$('equipment').hidden;
    const choiceOpen = open && !$('equipment-choice').hidden;
    const rows = choiceOpen ? choiceRows(equipmentChoice) : [];
    const shown = choiceOpen ? [...document.querySelectorAll(TEST_LISTS.equipmentChoice)] : [];
    const action = choiceOpen ? $('equipment-choice-action') : null;
    return {
      open,
      boxes: world ? equipmentState().map((b) => ({ slot: b.slot, item: b.item, name: b.item ? data.item(b.item).name : null,
        amount: b.slot === 'ammunition' && b.item ? b.amount : null, blocked: b.blocked })) : [],
      choice: { open: choiceOpen, slot: choiceOpen ? equipmentChoice : null,
        items: shown.map((b) => {
          const row = rows.find((r) => r.inventorySlot === Number(b.dataset.index));
          return { inventorySlot: Number(b.dataset.index), item: row?.item ?? null, name: row?.name ?? null,
            equipped: !!row?.equipped, selected: b.classList.contains('selected'), dimmed: b.classList.contains('unmet'),
            reason: row?.reason ?? '', description: b.querySelector('.equipment-choice-note')?.textContent && row?.equipped ? row.description : '',
            facts: row?.equipped ? [...b.querySelectorAll('.difference')].map((c) => c.textContent) : [],
            differences: (row?.differences ?? []).map((d, i) => ({ fact: d.fact, unit: d.unit, difference: d.difference, better: d.better,
              text: b.querySelectorAll('.difference')[i]?.textContent ?? null })),
            also: row?.also ?? [], label: b.getAttribute('aria-label') };
        }),
        none: choiceOpen && !$('equipment-choice-none').hidden ? $('equipment-choice-none').textContent : '',
        action: { open: !!action, row: action ? shown.indexOf(action.previousElementSibling) : null,
          text: action ? action.textContent : null, disabled: !!action && action.disabled } },
      // Drawn: its pixels are not those of an empty canvas (whose checksum is 0).
      preview: { drawn: open && testCanvasChecksum($('equipment-preview')) !== 0, checksum: testCanvasChecksum($('equipment-preview')),
        ...testEquipmentFigure() },
      beside: $('game-screen').classList.contains('beside-bag'),
    };
  },
  /** The item tip: whether it shows, for which item (its id and name), the differences it shows ({fact,
   *  difference, better, text}) and the facts it shows (their texts). */
  itemTip: () => {
    const open = !$('item-tip').hidden && itemTipSlot !== null;
    const id = open ? world.inventory.get(itemTipSlot)?.item ?? null : null;
    const found = open && id !== null && itemTipCompares(itemTipSlot) ? equipDifferences(itemTipSlot).differences : [];
    return { open, item: id, name: open ? $('item-tip-name').textContent : null,
      differences: found.map((d, i) => ({ fact: d.fact, unit: d.unit, difference: d.difference, better: d.better,
        text: $('item-tip-list').querySelectorAll('.difference')[i]?.textContent ?? null })),
      facts: open && !found.length ? [...$('item-tip-list').children].filter((c) => !c.classList.contains('none')).map((c) => c.textContent) : [] };
  },
  /** Gives an item other item facts and weight for the client ({facts: [[attribute, value]…], weight}), as other
   *  client data would; null puts the data's back. */
  setItemFacts: (id, given) => {
    const item = data.items.get(id);
    if (!item) return;
    if (given === null) {
      if (testItemFacts.has(id)) data.setItem(id, { ...item, ...testItemFacts.get(id) });
      testItemFacts.delete(id);
    } else {
      if (!testItemFacts.has(id)) testItemFacts.set(id, { facts: item.facts, weight: item.weight });
      data.setItem(id, { ...item, facts: given.facts ?? item.facts, weight: given.weight ?? item.weight });
    }
    drawEquipment();
  },
  /** Says whether an item may be dropped (false: an undroppable item), as other client data would with
   *  drop="false"; null puts the data's word back. */
  setItemDroppable: (id, droppable) => {
    const item = data.items.get(id);
    if (!item) return;
    if (droppable === null) {
      if (testItemDroppable.has(id)) data.setItem(id, { ...item, droppable: testItemDroppable.get(id) });
      testItemDroppable.delete(id);
    } else {
      if (!testItemDroppable.has(id)) testItemDroppable.set(id, item.droppable);
      data.setItem(id, { ...item, droppable });
    }
    drawBag();
  },
  /** Asks to drop some of what is in an inventory slot, as anything of the page but the bag's buttons would;
   *  returns whether the server was asked (never for an undroppable item). */
  askDrop: (slot, amount = 1) => world.dropItem(slot, amount),
  /** The outfits window and the outfits kept: whether it is open, the number shown, its items in the order of
   *  outfitItem:N (item, name, whether it is carried and worn), its unequipFirst, the list of what can be added
   *  (adding: open, items in the order of outfitAddItem:N), the outfits kept for this account ({number, items,
   *  unequipFirst}) and the server they are kept under (as outfits.js's Outfits takes it). */
  outfits: () => {
    const outfit = outfits ? outfits.get(outfitShown) : { items: [], unequipFirst: true };
    const adding = !$('outfit-adding').hidden && !$('outfits').hidden;
    return {
      open: !$('outfits').hidden, number: outfitShown, unequipFirst: outfit.unequipFirst,
      items: outfit.items.map((item) => { const held = world ? carriedEntry(item) : null;
        return { item, name: data.item(item).name, carried: !!held, worn: !!held && held.equipped }; }),
      // Whether each item listed can be worn, from the inventory itself (a piece of equipment, or ammunition).
      adding: { open: adding, items: adding ? [...document.querySelectorAll(TEST_LISTS.outfitAddItem)].map((b) => {
        const id = Number(b.dataset.item);
        return { item: id, name: data.item(id).name, equipment: [...world.inventory.values()]
          .some((entry) => entry.item === id && (entry.isEquipment || entry.positions === 0x8000)) };
      }) : [] },
      kept: outfits ? new Outfits(`${config.gameHost}:${config.gamePort}`, account?.user ?? '').list() : [],
      server: config ? `${config.gameHost}:${config.gamePort}` : null,
    };
  },
  /** How many root particles of effects started on beings from that file are alive (a status effect's, an
   *  equipment glow's, a level up's…). */
  effectsAlive: (file) => attachedEffects.filter((a) => a.file === file)
    .reduce((n, a) => n + a.roots.filter(({ root }) => root.isAlive()).length, 0),
  /** The last 32 effects started on beings, oldest first: [{n: how many were started before it, being: its id,
   *  file, rotation: the degrees it was turned by (an attack effect, to where its attacker faces)}]. */
  effectsStarted: () => testEffectsStarted.slice(),
  /** Shows the page in that language ('es', 'en'), as a game file asking for it would; null puts back the one
   *  the page started in. */
  useLanguage: (code) => {
    testLanguage ??= currentLanguage();
    useLanguage(code ?? testLanguage);
    if (code === null) testLanguage = null;
    equipmentDrawn = '';
    outfitsDrawn = '';
    if (world) drawHud();
    placeKeyBadges();
    return currentLanguage();
  },
  /** Takes every outfit of this account off the device and out of the session. */
  forgetOutfits: () => { if (outfits) outfits.forget(); outfitsDrawn = ''; drawOutfits(); return true; },
  /** The minimap: whether it is enlarged (`large`), and what the minimap showing (the small one, or the enlarged
   *  one while open) last drew: its dots, each with its kind (localPlayer, npc, monster, player or party), the
   *  being's or the member's id and name, its color, the tile it stands for (x, y; with fractions while a being
   *  walks), whether it falls inside what the minimap shows (shown), where it is on screen (at, in CSS pixels)
   *  and, for a party dot, whether the member is in sight (seen); its `signs`, each with its kind (portal or
   *  landmark), name, tile (x, y), whether it is drawn (shown), where (at) and whether it is drawn as its `icon`;
   *  the landmarks' names on the enlarged minimap (`labels`: name, its box on screen, whether it is drawn: one
   *  with no room is not) and how many times they were laid out (`layouts`); the enlarged minimap's `view`
   *  (`scale`: CSS pixels a tile, its limits `least` (the whole map) and `most`, the `opening` one, the tile at its
   *  middle `x`, `y` with their limits `xLeast`, `xMost`, `yLeast`, `yMost`, whether it is `gliding`, and the
   *  map's `mapWidth` and `mapHeight`), and the text of the card of the sign touched (`info`), or null. */
  minimap: () => {
    const open = minimapOpen();
    const screenAt = (canvasElement, at) => {
      if (!at) return null;
      const box = canvasElement.getBoundingClientRect();
      return { x: box.left + at.x * box.width / canvasElement.width, y: box.top + at.y * box.height / canvasElement.height };
    };
    const v = minimapView;
    const largeBox = $('minimap-map').getBoundingClientRect();
    // What was drawn, as it was drawn: at most a redraw old (MINI_EVERY_MS).
    return { large: open,
      dots: miniDots.map((d) => ({ kind: d.kind, id: d.id, name: d.name, color: d.color, shown: d.shown, seen: d.seen ?? null,
        x: d.px / TILE - 0.5, y: d.py / TILE - 1, at: screenAt(d.canvas, d.at) })),
      signs: miniSigns.map(({ sign, at, canvas: drawnOn }) => ({ kind: sign.kind, name: sign.name, x: Math.floor(sign.x),
        y: Math.floor(sign.y), shown: !!at, at: screenAt(drawnOn, at),
        icon: !!(sign.icon && landmarkIcons.get(sign.icon)?.naturalWidth) })),
      labels: open ? largeLabels.map((l) => ({ name: l.name, shown: l.shown,
        box: l.box && { x: largeBox.left + l.box.x, y: largeBox.top + l.box.y, width: l.box.width, height: l.box.height } })) : [],
      layouts: names.layouts,
      view: open ? { scale: v.scale, least: v.least, most: v.most, opening: v.opening, x: v.x, y: v.y, ...v.limits(),
        gliding: !!v.glide, mapWidth: v.mapWidth, mapHeight: v.mapHeight } : null,
      info: open && !$('minimap-info').hidden ? $('minimap-info').textContent : null };
  },
  /** The walk marker: the tile it is on (x, y), whether it is crossed out (`refused`), how long it has shown (`age`,
   *  ms) and how far it is shaken from its place (`offset`, map pixels), or null. */
  walkMarker: () => (walkMarker ? { x: walkMarker.x, y: walkMarker.y, refused: !!walkMarker.refused, age: walkMarker.age,
    offset: walkMarker.offset || 0 } : null),
  /** The leg the client would ask the server for on a map of walls `rows` ('#' a wall, anything else free), from
   *  (x0, y0) towards (x1, y1): {steps: the client's path, legSteps: the leg's, leg: {x, y}, legAccepted: whether the
   *  server's search finds the leg's end, wholeAccepted: and the path's}. */
  legFor: (rows, x0, y0, x1, y1) => {
    const map = Object.create(GameMap.prototype);
    map.width = rows[0].length;
    map.height = rows.length;
    map.blocked = Uint8Array.from(rows.join(''), (c) => (c === '#' ? 1 : 0));
    const from = { x: x0, y: y0 }, path = map.findPath(from, { x: x1, y: y1 });
    if (!path) return null;
    const legSteps = map.legOf(from, path, 40);
    const leg = legSteps ? path[legSteps - 1] : null;
    return { steps: path.length, legSteps, leg, legAccepted: !!leg && map.serverPath(from, leg) !== null,
      wholeAccepted: map.serverPath(from, path[path.length - 1]) !== null };
  },
  /** The death card: whether it shows, its text, whether it asks before respawning (in a party), and whether
   *  the respawn was asked of the server and its answer is awaited. Its controls: deathCard, deathRespawn,
   *  deathConfirm and deathCancel. */
  death: () => ({ shown: !$('death-card').hidden, text: $('death-card').hidden ? '' : $('death-said').textContent,
    asking: deathCard.asking, waiting: !$('death-card').hidden && $('death-respawn').disabled }),
  /** The license notice: whether it is filled (`ready`), all its text, the copyright, the address of the full
   *  license, those of the other licenses' texts (`otherLicenses`), the source address it links to, the
   *  titles of the credits' boxes and the game's credit lines ({text, url}). */
  /** The companion panel: whether it shows (`open`), its `title`, the `address` of its page, its `phase`
   *  (loading, shown, failed; null when closed), how many `tries` the page took, what it says in the page's
   *  place (`status`) and whether "Try again" shows (`retry`); where the panel, its title and its ✕ are
   *  (`rect`, `titleRect`, `closeRect`); its `frame` (what the page may do, `sandbox`, `referrerPolicy` and
   *  `allow`, the address it was given, `src`, and its `rect`), or null while there is none; and the companion
   *  `prefixes` the game file declares. */
  companion: () => {
    const rect = (element) => { const b = element.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: b.width, height: b.height }; };
    const frame = companion.frame;
    return {
      open: $('companion').open, title: $('companion-title').textContent, address: companion.address, phase: companion.phase,
      tries: companion.tries, status: $('companion-status').hidden ? '' : $('companion-status-text').textContent,
      retry: testVisible($('companion-retry')), rect: rect($('companion')), titleRect: rect($('companion-title')),
      closeRect: rect($('companion-close')), prefixes: companion.prefixes.slice(),
      frame: frame ? { sandbox: frame.getAttribute('sandbox'), referrerPolicy: frame.getAttribute('referrerpolicy'),
        allow: frame.getAttribute('allow'), src: frame.getAttribute('src'), rect: rect(frame) } : null,
    };
  },
  /** Opens the companion panel on an address with a title, as a tap on a companion link does; false when the
   *  address is under no companion prefix (nothing opens). */
  openCompanion: (target, title) => openCompanion(String(target), String(title)),
  license: () => ({
    ready: !!licenseReady && $('license-credits').childElementCount > 0, text: $('license-body').textContent,
    copyright: $('license-copyright').textContent, license: $('license-text').href,
    otherLicenses: [...document.querySelectorAll('#license-body a.license-other')].map((a) => a.href),
    sourceUrl: $('license-source-url').textContent || null,
    credits: [...document.querySelectorAll('#license-credits .license-credit h4')].map((e) => e.textContent),
    gameCredits: [...$('license-game-credits').children].map((e) => ({ text: e.textContent, url: e.querySelector('a')?.href ?? null })),
  }),
  /** What the keys window lists, whether it shows or not: per row, the keys (as written there) and the action. */
  keys: () => keysHelp(),
  /** The install card: whether it shows, how it installs ('prompt', 'steps' or null), the browser's install
   *  steps (`device`: iphone or ipad, `browser`: safari, chrome or other, or null where it has none), whether
   *  the page is the `installed` app, whether the install prompt is `offered` or out (`asking`), until when
   *  "Not now" keeps it away (`notNowUntil`, ms since 1970, or null), and whether the install steps are open
   *  (`stepsOpen`) with each step as shown (`steps`: `text`, `icon`: share, addToHomeScreen, safari or null). */
  install: () => ({
    shown: testVisible($('install-card')), way: installWay(), device: install.steps?.device ?? null,
    browser: install.steps?.browser ?? null, installed: installPrompt.installed || isInstalledApp(),
    offered: installPrompt.offered, asking: install.asking, notNowUntil: install.notNow.until,
    stepsOpen: $('install-steps').open,
    steps: [...$('install-step-list').children].map((step) => ({
      text: step.querySelector('.install-step-text').textContent,
      icon: step.querySelector('.install-step-icon').dataset.icon ?? null })),
  }),
  /** Until when "Not now" keeps the install card away (ms since 1970), or null to forget it; kept as "Not now"
   *  keeps it, and the card drawn again. */
  setInstallNotNow: (until) => { install.notNow.set(until === null ? null : Number(until)); drawInstallCard(); },
  /** Screen position (CSS pixels) of the centre of a map tile, of a being, or of a named control. */
  tilePoint: (x, y) => testScreenPoint(x * TILE + TILE / 2, y * TILE + TILE / 2),
  /** The screen point (CSS pixels) of a point of the map, in map pixels. */
  mapPoint: (x, y) => testScreenPoint(x, y),
  /** The sky's layer at a point of the map (map pixels) as the last frame drew it, [r, g, b, a] 0 to 255, or
   *  null when it drew no layer (night.js, drawSky). */
  skyPixel: (x, y) => dayNight.layerPixel(x, y),
  /** Whether a being can stand on a tile of the current map. */
  walkable: (x, y) => world.map.walkable(x, y),
  beingPoint: (id) => { const b = world.beings.get(id); return b ? testScreenPoint(b.px, b.py - 14) : null; },
  beingDrawing: (id, every = false) => testBeingDrawing(world.beings.get(id), every),
  monsterSprites: async (species) => (await data.monsterInfo(species))?.sprites.map((sprite) => sprite.reference) || null,
  /** The middle of the part of a named control that shows (CSS pixels): a control partly scrolled out of a row
   *  that scrolls (a tab of the skills window) is tapped where a finger would, on the part in view. */
  controlPoint: (name) => {
    const element = testElement(name);
    if (!testVisible(element)) return null;
    const box = element.getBoundingClientRect();
    let left = Math.max(0, box.left), top = Math.max(0, box.top);
    let right = Math.min(innerWidth, box.right), bottom = Math.min(innerHeight, box.bottom);
    for (let up = element.parentElement; up && up !== document.body; up = up.parentElement) {
      const style = getComputedStyle(up);
      if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
      const clip = up.getBoundingClientRect();
      left = Math.max(left, clip.left); right = Math.min(right, clip.right);
      top = Math.max(top, clip.top); bottom = Math.min(bottom, clip.bottom);
    }
    // Nothing of it in view: its middle, as before (a test that taps it fails on what is there).
    if (right <= left || bottom <= top) return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    return { x: (left + right) / 2, y: (top + bottom) / 2 };
  },
  /** Scrolls a named control into view inside what scrolls around it (a long window), as a finger would before
   *  tapping it. */
  scrollToControl: (name) => { testElement(name)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); },
  /** The phone's safe areas as the page has them, in CSS px: {top, right, bottom, left} (0 where there is none). */
  safeArea: () => {
    const probe = document.createElement('div');
    probe.style.cssText = 'position: fixed; visibility: hidden; padding: env(safe-area-inset-top, 0px) '
      + 'env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px)';
    document.body.append(probe);
    const style = getComputedStyle(probe);
    const sides = { top: parseFloat(style.paddingTop), right: parseFloat(style.paddingRight),
      bottom: parseFloat(style.paddingBottom), left: parseFloat(style.paddingLeft) };
    probe.remove();
    return sides;
  },
  /** The rectangle a named control takes on screen (CSS pixels), or null if it does not show. */
  controlBox: (name) => {
    const element = testElement(name);
    if (!testVisible(element)) return null;
    const box = element.getBoundingClientRect();
    return { x: box.left, y: box.top, width: box.width, height: box.height };
  },
  /** Whether a touch anywhere on a control would reach it: at every point of a grid over it (five by five,
   *  clear of its rounded corners, and only where it is on screen) what the page has on top is the control
   *  itself or something inside it (null when the control does not show). */
  controlOnTop: (name) => {
    const element = testElement(name);
    if (!testVisible(element)) return null;
    const box = element.getBoundingClientRect();
    const inset = Math.min(16, box.width / 4, box.height / 4);
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 5; j++) {
        const x = box.left + inset + ((box.width - 2 * inset) * i) / 4, y = box.top + inset + ((box.height - 2 * inset) * j) / 4;
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
        const top = document.elementFromPoint(x, y);
        if (!top || !(top === element || element.contains(top))) return false;
      }
    }
    return true;
  },
  /** Whether the first control is drawn over the second where both are, shown or not: by their places in the
   *  stacking of the game screen, of which both are parts (a later part of the page wins a tie). */
  stacksOver: (name, other) => {
    const level = (element) => {
      let e = element;
      while (e.parentElement && e.parentElement !== $('game-screen')) e = e.parentElement;
      return { e, z: Number(getComputedStyle(e).zIndex) || 0 };
    };
    const a = level(testElement(name)), b = level(testElement(other));
    return a.z !== b.z ? a.z > b.z : !!(b.e.compareDocumentPosition(a.e) & Node.DOCUMENT_POSITION_FOLLOWING);
  },
  /** Makes every window at least that tall (px), as a game's longer texts and extra controls do; null puts
   *  their own height back. */
  stretchWindows: (height) => {
    for (const id of [...WINDOWS, 'shop', 'trade', 'storage', 'dialog']) $(id).style.minHeight = height === null ? '' : `${height}px`;
  },
  /** Lengthens what every window holds by that much (px), with a spacer at its end, as a game's long texts and
   *  long lists do, so that it scrolls; null takes the spacers away. */
  lengthenWindows: (height) => {
    for (const spacer of document.querySelectorAll('.test-spacer')) spacer.remove();
    if (height === null) return;
    for (const id of [...WINDOWS, 'shop', 'trade', 'storage', 'item-card']) {
      const spacer = document.createElement('div');
      spacer.className = 'test-spacer';
      spacer.style.cssText = `display: block; flex: none; height: ${Number(height) || 0}px`;
      $(id).append(spacer);
    }
  },
  /** Puts the focus on a named control, as a keyboard's Tab would: the browser scrolls it into view. */
  focusControl: (name) => { testElement(name)?.focus(); },
  /** Scrolls a named control that scrolls (a long window) to its 'top' or its 'bottom', as a finger would, and
   *  says whether it moved. */
  scrollControlTo: (name, end) => {
    const element = testElement(name);
    if (!element) return false;
    const before = element.scrollTop;
    element.scrollTop = end === 'top' ? 0 : element.scrollHeight;
    return element.scrollTop !== before;
  },
  /** How opaque a control is drawn, with what holds it (1: fully; null when it does not show): what the
   *  client dims says it cannot be used now. */
  controlOpacity: (name) => {
    const element = testElement(name);
    if (!testVisible(element)) return null;
    let opacity = 1;
    for (let e = element; e; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
    return opacity;
  },
  controlText: (name) => { const element = testElement(name); return element ? element.textContent : null; },
  /** Whether a named control is disabled (a button that takes no tap); null when there is no such control. */
  controlDisabled: (name) => { const element = testElement(name); return element ? !!element.disabled : null; },
  /** A text as the page shows it now, in its language and with the game's changes: text('password.unknown'). */
  text: (key, values = {}) => t(key, values),
  /** Raw keys still visible on the page: a text that was never translated shows up as "group.key". */
  untranslated: () => [...document.querySelectorAll('body *')]
    .filter((e) => e.children.length === 0 && /^[a-z]+(\.[a-zA-Z0-9#]+)+$/.test(e.textContent.trim()))
    .map((e) => e.textContent.trim()),
  /** The server list: whether the login screen shows the server choice (`shown`), the name of the server
   *  `chosen` and the `description` shown for it, whether it can be changed now (`canChange`: on the login
   *  screen, with no login under way), the `servers` in the order of serverOption:N (name, description, game
   *  host and port, bridge, data folder, trade switch, whether it is the chosen one and its server state:
   *  'checking', 'online', 'notAnswering', or null when it was never checked), the option that has the `focused`
   *  (its index, or null) and how many server `checks` went out since the page loaded. */
  servers: () => {
    const shown = testVisible($('server-choice'));
    const options = [...$('server-list').querySelectorAll('input')];
    const focused = options.indexOf(document.activeElement);
    return {
      shown, chosen: config ? config.name : null, description: shown ? $('server-description').textContent : '',
      canChange: shown && !$('server-choice').disabled, focused: focused < 0 ? null : focused, checks: serverChecks,
      servers: deployment.servers.map((server) => ({ name: server.name, description: server.description,
        gameHost: server.gameHost, gamePort: server.gamePort, bridge: server.bridge, data: server.data,
        trade: server.trade, chosen: server === config, state: serverStates.get(server) || null })),
    };
  },
  /** Forgets the server the browser remembers as the last one chosen: the next page load starts on the first. */
  forgetServer: () => { try { localStorage.removeItem(SERVER_KEY); } catch { /* storage blocked */ } },
  /** The game worlds: whether the game world choice shows (`open`), the `worlds` it offers in the order of
   *  gameWorld:N (name and players), the one that has the `focused` (index or null), its `status` line (text,
   *  and `busy` once one was picked), the name of the game world the session is on (`entered`; null before a
   *  login) and how many the login server `listed` when it was settled. */
  gameWorlds: () => {
    const form = account || (choosing.pending && choosing.pending.form) || (creation.pending && creation.pending.form) || null;
    const options = [...$('game-world-list').children];
    const focused = options.indexOf(document.activeElement);
    const open = !$('game-world-screen').hidden;
    return {
      open, worlds: open ? gameWorldChoice.worlds.map((world) => ({ name: world.name, players: world.players })) : [],
      focused: open && focused >= 0 ? focused : null,
      status: { text: $('game-world-status').textContent, busy: gameWorldChoice.busy },
      entered: form && form.world ? form.world.name : null, listed: form && form.world ? form.world.listed : null,
    };
  },
  /** From now on every answer of the login server is read as if it listed these game worlds ([{name, players,
   *  ip, port}]; without ip or port, those of the first one it really lists); null ends it. */
  feedGameWorlds: (worlds) => feedGameWorlds(worlds),
  /** The login screen's status line: its text, whether it reports an error, and whether a login is under way. */
  loginStatus: () => ({ text: $('login-status').textContent, error: $('login-status').classList.contains('error'),
    busy: $('login-button').disabled }),
  /** Fills the login form as a player with an account would ("new account" not ticked) and submits it. */
  login: (user, password, { news: withNews = false } = {}) => {
    $('user').value = user;
    $('password').value = password;
    if ($('new-account').checked) $('new-account').click();
    newsUnseen = !withNews;
    $('login-form').requestSubmit();
  },
  /** Fills the form as a new player would (ticks "new account") and submits it. */
  createAccount: (user, password, { news: withNews = false } = {}) => {
    $('user').value = user;
    $('password').value = password;
    if (!$('new-account').checked) $('new-account').click();
    newsUnseen = !withNews;
    $('login-form').requestSubmit();
  },
  /** The news and its notice. open, mode ('new': a login waits for it; 'again': asked for), loading (no text
   *  yet), status (what it says in place of a text), text (all of it, as drawn), lines (as dialog().lines),
   *  elements (every element its text holds), links (the labels that can be tapped, in the order of newsLink:N),
   *  asking (the link question: {href, site, address and siteLine as shown} or null), deaf (its buttons take no
   *  tap yet), focused (the id of the element with the focus), button (the text of its one button). Outside
   *  the notice: known (the session has news, so the "News" links show), source ({kind: 'game' or 'updateHost',
   *  url}) and updateHost (what the login server announced, fed or not), reads (news files asked for so far),
   *  lastRead ('text' or 'none': what the last one gave) and mark (what this browser remembers for the server). */
  news: () => ({
    open: $('news').open, mode: news.mode, loading: $('news').open && news.shown === null && news.mode === 'new',
    status: $('news-status').hidden ? '' : $('news-status').textContent,
    text: $('news-body').innerText, lines: testPaintedLines([...$('news-body').children]),
    elements: [...new Set([...$('news-body').querySelectorAll('*')].map((element) => element.tagName.toLowerCase()))],
    links: [...document.querySelectorAll(TEST_LISTS.newsLink)].map((b) => b.textContent),
    asking: news.asking && { ...news.asking, address: $('news-address').textContent, siteLine: $('news-site').textContent },
    deaf: newsDeaf(), focused: document.activeElement ? document.activeElement.id : null,
    button: $('news-continue').textContent,
    known: news.text !== null, source: news.source, updateHost: news.updateHost, reads: news.reads, waited: news.waited,
    lastRead: news.lastRead, mark: config ? newsRead.get(config.name) : null,
  }),
  /** The game file's "news" as a test wants it: a path inside the game's folder, null for a game that names no
   *  news file, undefined for the game's own again. It also sets aside a server's own news file. */
  setNewsFile: (path) => { news.override = path; },
  /** Forgets what this browser remembers of the server's news: the next login finds it new. */
  forgetNews: () => { if (config) newsRead.set(config.name, null); },
  /** The address news.txt would be asked for at an update host, by a page served from {protocol, hostname}
   *  (this page's when not given); null when that host is never asked. */
  newsFileAt: (host, page) => hostNewsFile(host, page || location),
  /** Where the news would be read from with that update host announced ({kind, url} or null), and the game
   *  file's switch for the update host's news (updateHostNews) as a test wants it. */
  newsSourceFor: (host) => newsSource(host),
  setUpdateHostNews: (on) => { news.fromUpdateHost = !!on; },
  /** The update host of every login server from now on (null: none; undefined: what each announces). */
  feedUpdateHost: (host) => feedUpdateHost(host),
  /** The character creation screen: whether it shows, the name typed, the look chosen, what there is to choose
   *  from (hairStyles in the order of creationStyle:N, hairColors in the order of creationColor:N), its status
   *  line (text, whether it reports an error, whether a creation is under way) and the preview: whether it shows
   *  the look chosen, a checksum of the big view's pixels, and the gender of the body it draws, as player()
   *  reports it ('F', 'M' or null). Then the views (the big one and the direction views, each with where it
   *  faces, its checksum and how it fits, as a character card's preview), Walk (walking, walkPressed), the hair
   *  style samples and hair color swatches (each with its look, name, label, role, whether it is checked; a
   *  sample's checksum, a swatch's number of tones; samplesReady once all are drawn in the hair color chosen),
   *  what is shown beside their titles (styleShown, colorShown), the names of their groups, the name hint and
   *  whether "Create and enter" takes a tap (canCreate), the control with the focus (a name of controlPoint), and
   *  the layout: wide or not, and where the preview (stage), the choices and the buttons (actions) are. */
  characterCreation: () => {
    const box = (e) => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, width: b.width, height: b.height }; };
    const listed = (name) => [...document.querySelectorAll(TEST_LISTS[name])];
    const active = document.activeElement;
    let focused = active === $('creation-name') ? 'creationName' : null;
    for (const name of ['creationStyle', 'creationColor', 'creationDirection']) {
      const index = listed(name).indexOf(active);
      if (index >= 0) focused = `${name}:${index}`;
    }
    const [big, ...directions] = creation.views;
    const label = (id) => $(id).textContent.trim();
    return {
      open: !$('creation-screen').hidden, name: $('creation-name').value,
      hairStyle: creation.look.hairStyle, hairColor: creation.look.hairColor,
      hairStyles: creation.choices ? creation.choices.hairStyles.slice() : [],
      hairColors: creation.choices ? creation.choices.hairColors.map((color) => color.id) : [],
      status: { text: $('creation-status').textContent, error: $('creation-status').classList.contains('error'),
        busy: creation.busy },
      preview: { ready: creation.ready && !!creation.figureBox, checksum: testPreviewChecksum(),
        gender: creation.being ? testGender(creation.being.gender) : null, body: creation.being?.drawn?.body ?? null },
      views: {
        big: big ? { direction: creation.bigDirection, checksum: testCanvasChecksum(big.canvas),
          ...testPreviewFit(big.canvas, $('creation-stage')) } : null,
        directions: directions.map((view) => ({ direction: view.direction, label: view.button.textContent.trim(),
          pressed: view.button.getAttribute('aria-pressed') === 'true', checksum: testCanvasChecksum(view.canvas),
          ...testPreviewFit(view.canvas, view.button) })),
      },
      walking: creation.walking, walkPressed: $('creation-walk').getAttribute('aria-pressed') === 'true',
      samples: creation.samples.map((sample) => ({ hairStyle: sample.hairStyle, name: sample.button.title,
        label: sample.button.getAttribute('aria-label'), role: sample.button.getAttribute('role'),
        checked: sample.button.getAttribute('aria-checked') === 'true', checksum: testCanvasChecksum(sample.canvas) })),
      samplesReady: creation.samplesReady,
      measured: creation.choices ? creation.choices.hairStyles.filter((id) => creation.measured.has(id)) : [],
      boxKnown: !!creation.figureBox,
      batchesStarted: creation.batchesStarted,
      measuredBoxes: Object.fromEntries([...creation.measured].map(([style, box]) => [style, box])),
      sampleBoxes: Object.fromEntries(creation.samples.map((sample) => [sample.hairStyle,
        sample.being.sprite ? sample.being.paintedBox(CREATION_ACTIONS) : null])),
      figureBox: creation.figureBox,
      swatches: listed('creationColor').map((button, index) => ({ hairColor: creation.choices.hairColors[index].id,
        name: button.title, label: button.getAttribute('aria-label'), role: button.getAttribute('role'),
        checked: button.getAttribute('aria-checked') === 'true', tones: button.children.length })),
      styleShown: $('creation-style-count').textContent, colorShown: $('creation-color-name').textContent,
      groups: { styles: label('creation-styles-title'), colors: label('creation-colors-title'),
        directions: $('creation-directions').getAttribute('aria-label') || '' },
      nameHint: { text: $('creation-name-hint').textContent, kind: $('creation-name-hint').dataset.kind || '' },
      nameSaid: $('creation-name-said').textContent,
      canCreate: !$('creation-create').disabled,
      focused,
      layout: { wide: matchMedia('(min-width: 700px)').matches, stage: box($('creation-stage')),
        choices: box($('creation-choices')), actions: box($('creation-actions')) },
    };
  },
  /** Writes the character's name in the character creation screen, as typing it would (the name hint follows). */
  setCreationName: (name) => {
    $('creation-name').value = String(name);
    $('creation-name').dispatchEvent(new Event('input'));
  },
  /** Holds the character creation's hair style samples undressed from now on (true), lets them be dressed (false), or
   *  lets that many more batches of them be dressed and then holds them (a number). */
  holdCreationSamples: (on) => {
    creationLetThrough = on === true ? 0 : on === false || on === null ? Infinity : Math.max(0, Number(on) || 0);
    return creationLetThrough;
  },
  /** Has the character creation's hair style samples count as painting nothing (broken data) from now on, or not. */
  paintNothingInSamples: (on) => { creationPaintsNothing = !!on; return creationPaintsNothing; },
  /** Has every dressing of a being take that many ms longer from now on, the look's pieces coming late (0: as fast as
   *  it can). */
  slowDressing: (ms) => {
    testDressingDelay = Math.max(0, Number(ms) || 0);
    if (data && !data.testPieceSprite) {
      data.testPieceSprite = data.pieceSprite;
      data.pieceSprite = async (...args) => {
        if (testDressingDelay) await new Promise((resolve) => setTimeout(resolve, testDressingDelay));
        return data.testPieceSprite(...args);
      };
    }
    return testDressingDelay;
  },
  /** Scrolls the character creation screen to that many CSS px from its top (as far as it goes); returns where
   *  it is. */
  scrollCreation: (y) => {
    $('creation-screen').scrollTop = Number(y) || 0;
    return $('creation-screen').scrollTop;
  },
  /** The character selection: whether it shows, its characters in the order of characterCard:N (name, level,
   *  character number, whether it is the selected one, and its preview: whether it shows the look and a
   *  checksum of its pixels), the index selected, the name of the character whose deletion is being asked
   *  (or null) and whether the name typed lets it be deleted (canDelete), how many more the account can
   *  hold (free), and its status line. */
  characterSelection: () => ({
    open: !$('selection-screen').hidden,
    characters: choosing.cards.map((card, i) => ({ name: card.character.name, level: card.character.level,
      number: card.character.number, selected: i === choosing.selected, ...testLook(card.being),
      preview: { ready: card.ready && !!card.being.sprite, checksum: testCanvasChecksum(card.canvas),
        ...testPreviewFit(card.canvas, card.button) } })),
    selected: choosing.cards.length ? choosing.selected : null,
    deleting: choosing.deleting ? choosing.deleting.name : null,
    canDelete: !!choosing.deleting && !$('selection-delete-confirm').disabled,
    free: choosing.pending ? MAX_CHARACTERS - choosing.pending.list.length : 0,
    password: { open: !$('selection-password-box').hidden, status: { text: $('selection-password-status').textContent,
      error: $('selection-password-status').classList.contains('error'), busy: choosing.busy } },
    status: { text: $('selection-status').textContent, error: $('selection-status').classList.contains('error'),
      busy: choosing.busy },
  }),
  /** Types the password change's three fields (current, new, new again), as the person would, and clears its
   *  status line. */
  setPasswordFields: (current, replacement, repeated) => {
    [current, replacement, repeated].forEach((value, i) => { $(PASSWORD_FIELDS[i]).value = String(value); });
    setPasswordStatus('');
  },
  /** Feeds the char server connection of the character selection a packet, as if the char server had sent it:
   *  an answer that comes when nobody asked (a late one, or one meant for another connection of the account). */
  receiveCharPacket: (name, values = {}) => choosing.pending.char.receive(build(name, values)),
  /** Packets of those names are lost on the way on the char server connection of the character selection, as
   *  on a bad network: sent ones never reach the server, received ones never reach the client. Until that
   *  connection closes; [] and [] end it. */
  loseCharPackets: (sent = [], received = []) => { choosing.pending.char.lost = { sent, received }; },
  /** The same for the map server's connection of the game played: a test feeds a map change (SMSG_PLAYER_WARP)
   *  without the server hearing the client's CMSG_MAP_LOADED (which it would refuse, closing the connection). */
  loseMapPackets: (sent = [], received = []) => { world.connection.lost = { sent, received }; },
  /** Closes the socket of the character selection's char server connection underneath, as the network would. */
  dropCharConnection: () => choosing.pending.char.dropUnderneath(),
  /** The named control (of controlPoint) that has the focus, or null when none of them has it. */
  focused: () => {
    const named = Object.keys(TEST_CONTROLS).find((name) => $(TEST_CONTROLS[name]) === document.activeElement);
    if (named) return named;
    for (const [name, selector] of Object.entries(TEST_LISTS)) {
      const index = [...document.querySelectorAll(selector)].indexOf(document.activeElement);
      if (index >= 0) return `${name}:${index}`;
    }
    return null;
  },
  /** An attribute of a named control (controlAttribute('actionRing', 'role')), or null. */
  controlAttribute: (name, attribute) => testElement(name)?.getAttribute(attribute) ?? null,
  /** Types in the field that asks for the name of the character to delete. */
  setDeleteName: (text) => {
    $('selection-delete-name').value = String(text);
    $('selection-delete-name').dispatchEvent(new Event('input'));
  },
  /** The player menu: whether it shows and the player it is about. */
  playerMenu: () => ({ open: !$('player-menu').hidden, name: playerMenuFor ? playerMenuFor.name : null,
    facts: $('player-menu-facts').hidden ? '' : $('player-menu-facts').textContent,
    attack: !$('player-menu').hidden && !$('player-menu-attack').hidden,
    ignored: $('player-menu-ignore').getAttribute('aria-pressed') === 'true' }),
  /** The hover card: whether it shows and its lines (the name first; a player's party and level after). */
  hoverCard: () => ({ open: !$('hover-card').hidden,
    lines: $('hover-card').hidden ? [] : [...$('hover-card').children].map((e) => e.textContent) }),
  /** The trade, or null when there is none: state 'requested' (the local player asked and waits), 'asked'
   *  (another player asks: the request shows) or 'open' (the trade window); the partner's name; each offer
   *  (mine: items with their inventory slot; theirs: items with late, true for what came after the local
   *  player confirmed), its coins and whether it is confirmed; whether the local player agreed; whether the
   *  other changed its offer after the local player confirmed; whether the button to agree can be pressed;
   *  what the window's bag offers, in the order of tradeBagItem:N; the slot picked and how many. */
  trade: () => {
    const c = world && world.trade.current;
    if (!c) return null;
    const items = (list) => list.map((i) => ({ slot: i.slot ?? null, item: i.item, name: data.item(i.item).name,
      amount: i.amount, late: !!i.late }));
    return {
      state: c.state, partner: c.partner,
      mine: { items: items(c.mine.items), coins: c.mine.coins, confirmed: c.mine.confirmed },
      theirs: { items: items(c.theirs.items), coins: c.theirs.coins, confirmed: c.theirs.confirmed },
      agreed: c.agreed, changedAfterConfirm: c.changedAfterConfirm, canAgree: world.trade.canAgree(),
      bag: c.state === 'open' ? tradeBag(c).map(([slot, entry]) => ({ slot, item: entry.item, amount: entry.amount })) : [],
      picked: tradePick.slot, amount: tradePick.amount,
    };
  },
  /** The local player's party. name: null in no party. members, in the server's order: id, name, map, whether
   *  each is online, here (online, on the map played), the leader and the local player (self), its hp and maxHp
   *  (null until the server tells them) and its place x, y (null likewise). leader: its name; isLeader: the
   *  local player leads; leaving: it asked to leave and the server has not answered; naming: no name tried for
   *  a party was taken and the party window asks for one. sharing: {experience, items}, each true, false or null (not told yet); null in no
   *  party. invitation: the one that waits, {from: who invites, null when out of sight; party}. starting: a
   *  party being created, {name: the name asked for, attempt, invite: who will be invited}. list: the party
   *  list, whether it is shown, its rows in the order of partyRow:N ({name, hp: percent or null, state: here,
   *  elsewhere or offline, stale: HP of a member out of sight}) and how many more members it does not show.
   *  window: the party window, open or not, its title, its member rows in the order of partyMember:N ({name,
   *  leader, state: online, elsewhere or offline, map, kick: it has a kick button, those in the order of
   *  partyKick:N}), the sharing its switches show, whether they can be changed (canShare), the name of the
   *  member it asks about kicking, and the text it shows in no party. */
  party: () => {
    const party = world.party, c = party.current, self = world.localPlayer.id;
    return {
      name: c ? c.name : null,
      members: c ? c.members.map((m) => ({ id: m.id, name: m.name, map: m.map, online: m.online,
        here: party.place(m) === 'here', leader: m.leader, self: m.id === self, dead: party.isDead(m),
        hp: m.maxHp ? m.hp : null, maxHp: m.maxHp || null, x: m.x, y: m.y })) : [],
      leader: party.leader ? party.leader.name : null, isLeader: party.isLeader, leaving: party.leaving,
      naming: !!party.naming,
      sharing: c ? { experience: c.experience, items: c.items } : null,
      invitation: party.invitation ? { from: party.invitation.from || null, party: party.invitation.party } : null,
      starting: party.starting ? { name: party.starting.name, attempt: party.starting.attempt, invite: party.starting.invite.name } : null,
      list: { shown: testVisible($('party-list')), ...(c ? partyRows() : { rows: [], more: 0 }) },
      window: { open: !$('party').hidden, title: $('party-title').textContent,
        members: partyWindowRows().map(({ name, leader, state, map, kick, dead }) => ({ name, leader, state, map, kick, dead })),
        sharing: c ? { experience: $('party-share-experience-input').checked, items: $('party-share-items-input').checked } : null,
        canShare: party.canShare, kicking: partyKickFor && !$('party-kick').hidden ? partyKickFor.name : null,
        text: $('party-none').hidden ? '' : $('party-none').textContent },
    };
  },
  /** Sends a packet to the map server as is (fields by name): lets a test play a client that does what this
   *  one never does. */
  sendPacket: (name, values = {}, tail = null) => world.connection.send(name, values, tail),
  /** Shortens the client's own waits for a party, in ms by name (invitation, create, leave, name, quiet,
   *  share, pace: js/party.js), until the session ends; with null, its own again. */
  setPartyWaits: (waits) => world.party.setWaits(waits),
  /** Shortens how long a purchase or a sale waits for the server's answer before the shop gives it up
   *  ({answer: ms}, js/world.js), until the session ends; with null, the client's own again. */
  setShopWaits: (waits) => world.setShopWaits(waits),
  /** Shortens the client's wait for the server's answer to a close of the storage ({close: ms}, js/storage.js),
   *  until the session ends; with null, its own again. */
  setStorageWaits: (waits) => { world.storage.setWaits(waits); return { close: world.storage.closeWait }; },
  /** Shortens the client's own wait before the button to agree to a trade can be pressed, in ms ({agree}), until
   *  the session ends; with null, its own again. */
  setTradeWaits: (waits) => world.trade.setWaits(waits),
  /** Shortens the client's own waits, in ms by name, on this page until it is loaded again, so that a test sees them
   *  run out: passwordAnswer (the answer to a password change), loginSpacing (between two logins of the session),
   *  earlierSession (before entering again an account the server still has in the game: the server lets go of it
   *  after 5 s), open and heldOpen (a connection opening: given up, and taken as held), probe (the answer of a
   *  connection asked whether it is there) and combat (how long combat lasts after the last blow, and a monster's
   *  blow makes it an attacker). Those left out keep the client's own; with null, all are the client's own again. */
  setWaits: (waits) => {
    const of = (names) => waits && Object.fromEntries(names.filter((name) => waits[name] !== undefined).map((name) => [name, waits[name]]));
    setSessionWaits(of(Object.keys(sessionWaits())));
    setConnectionWaits(of(Object.keys(connectionWaits())));
    setWorldWaits(of(Object.keys(worldWaits())));
    return true;
  },
  /** Those waits as they are now ({name: ms}). */
  waits: () => ({ ...sessionWaits(), ...connectionWaits(), ...worldWaits() }),
  /** Writes in the party window's name field. */
  setPartyName: (text) => { $('party-name-input').value = String(text); },
  /** The storage window. open; used and max: the slots used and the slots there are, as the server told, and
   *  usedText as the window writes them; search: what its search field holds; stored: what it lists of the
   *  storage, in the order of storageItem:N ({slot, item, name, amount}); bag: what it lists of the inventory,
   *  in the order of storageBagItem:N ({slot, item, name, amount, equipped, refused: the server refused to store
   *  it in this session}); kept: how many slots of the storage hold something, whatever the search; picked:
   *  the item whose amount is being chosen, {from: 'stored' or 'bag', slot, amount, most: how many can be
   *  moved}, or null; emptyTexts: what the lists that show nothing say, the storage's first; dialogBehind: a
   *  dialog waits out of sight behind the window; elements: the kinds of element its two lists hold; scrolled:
   *  how far down the list of the storage is scrolled, in px; draws: how many times the window was drawn
   *  anew since the page loaded (not when nothing it shows changed); made: how many slots were made for it;
   *  drawMs: what its last drawing took. */
  storage: () => {
    const storage = world && world.storage;
    const open = !!storage && storage.open && !$('storage').hidden;
    const lists = open ? storageLists() : { stored: [], bag: [] };
    const picked = open ? storagePicked() : null;
    return {
      open, used: open ? storage.used : 0, max: open ? storage.max : 0, usedText: open ? $('storage-used').textContent : '',
      search: $('storage-search').value, kept: open ? storage.items.size : 0,
      stored: lists.stored.map(([slot, entry]) => ({ slot, item: entry.item, name: data.item(entry.item).name, amount: entry.amount })),
      bag: lists.bag.map(([slot, entry]) => ({ slot, item: entry.item, name: data.item(entry.item).name, amount: entry.amount,
        equipped: !!entry.equipped, refused: storage.refused.has(entry.item) })),
      picked: picked ? { from: storagePick.from, slot: storagePick.slot, amount: storagePick.amount, most: picked.most } : null,
      emptyTexts: ['storage-stored-empty', 'storage-bag-empty'].filter((id) => testVisible($(id))).map((id) => $(id).textContent),
      dialogBehind: open && !$('dialog').hidden, scrolled: $('storage-stored').scrollTop,
      draws: storageCost.draws, made: storageCost.made, drawMs: storageCost.ms,
      elements: [...new Set([...document.querySelectorAll('#storage-stored *, #storage-bag *')].map((e) => e.tagName.toLowerCase()))],
    };
  },
  /** Writes in the field of the storage window's amount, as typing would. */
  setStorageAmount: (text) => {
    $('storage-count').value = String(text);
    $('storage-count').dispatchEvent(new Event('input'));
  },
  /** Scrolls the storage window's list of the storage until storageItem:N is in sight, as a finger would. */
  scrollStorageTo: (index) => {
    const slot = document.querySelectorAll(TEST_LISTS.storageItem)[index];
    if (slot) slot.scrollIntoView({ block: 'center' });
  },
  /** Writes in the storage window's search field, as typing would. */
  setStorageSearch: (text) => {
    $('storage-search').value = String(text);
    $('storage-search').dispatchEvent(new Event('input'));
  },
  /** What the trade keeps between trades: tainted, while the server may still hold an offer of a trade that
   *  ended without its cancel; cleaning, while the client clears that before a request. */
  tradeSafety: () => ({ tainted: !!(world && world.trade.taint), cleaning: !!(world && world.trade.current && world.trade.current.cleaning) }),
  /** How many typed lines the chat field can bring back (they are forgotten with the account). */
  typedLines: () => typedLines.length,
  /** Writes in the trade window's coins field. */
  setTradeCoins: (n) => { $('trade-coins-input').value = String(n); },
  /** The connection to the map server as the player sees it: status 'connected', 'waiting' (for the next
   *  attempt to come back), 'trying', 'given up' or 'kicked' (another session took the account: no attempt
   *  by itself); attempt, of attempts, in the current round; the overlay's text and detail, and whether it
   *  shows them as an error; comebacks, how many reconnections succeeded in this session, and
   *  earlierSessions, how many times one met an earlier session of the account and waited it out. */
  connection: () => ({
    status: !world.offline ? 'connected' : takenOver ? 'kicked' : reconnection.status,
    attempt: reconnection.attempt, attempts: reconnection.attempts,
    text: $('overlay').hidden ? '' : $('overlay-text').textContent,
    detail: $('overlay').hidden ? '' : $('overlay-detail').textContent,
    error: !$('overlay').hidden && $('overlay-detail').classList.contains('error'), comebacks: reconnection.comebacks,
    earlierSessions, roundTrip: world.roundTrip, typicalRoundTrip: world.typicalRoundTrip(), legWaitMs: world.legWaitMs() }),
  /** Sends a ping to the map server now (its answer measures the round trip). */
  ping: () => { world._ping(); return true; },
  /** Forgets the round trips the pings measured, as on a connection just made: a ping out measures nothing, and
   *  the answer to the next one measures the link anew (a round trip only eases down, answer by answer, and the
   *  server drops pings sent in a row). */
  forgetRoundTrip: () => { world.forgetRoundTrip(); return true; },
  /** Holds the map server's packets of those names back for `ms` before the client reads them (a slow link for
   *  them alone); `delayMapPackets([], 0)` ends it. */
  delayMapPackets: (names = [], ms = 0) => { world.connection.delayed = { names, ms }; return true; },
  /** The arrows' last letting go: the tile being entered (`from`), the tile they last asked for (`before`), the
   *  stop's tile asked for then (`stop`, null when nothing was asked: the walk ends on `before`), the server's lead
   *  in tiles it went by (`lead`) and how many tiles ahead the arrows asked (`ahead`); null before any. */
  keysRelease: () => keysReleased && JSON.parse(JSON.stringify(keysReleased)),
  /** Turns reading ahead near portals on or off (off: a map change loads as it would without it); `metered`: the
   *  connection taken as paid by the byte (true) or not (false), or as the browser tells (null, left out). */
  setReadAhead: (on, metered = null) => { readAheadOn = !!on; meteredSet = metered; if (!on) forgetPrefetch(); return readAheadOn; },
  /** The map read ahead near a portal: [{map, status: reading | files (its pictures not yet) | pictures (being read)
   *  | ready | failed, files: how many read, pictures among them}] (none: []). */
  prefetched: () => (prefetch ? [{ map: prefetch.map, status: prefetch.status, files: prefetch.files.length,
    pictures: prefetch.picturesRead }] : []),
  /** The large map kept while a much smaller one is played, or null: {name, mode: whole | layers (its pictures
   *  let go), bytes: what it holds kept whole (layers, collision and the pictures the map played does not use,
   *  decoded), images: those pictures, allImages: all its pictures, held: what it holds now, minimap: whether it
   *  holds its minimap image, budget, dropped: the paths of the pictures let go}. */
  keptMap: () => (keptMap ? { name: keptMap.name, mode: keptMap.parked, ...keptMap.keptBytes(world.map),
    minimap: keptMap.holdsMinimap(), budget: keptMapBudget(),
    dropped: keptMap.tilesets.filter((t) => t.dropped).map((t) => t.imagePath) } : null),
  /** Map changes: how many times a map kept with its layers only could not be made ready again (it was loaded
   *  anew), and how many maps obtained for a map change that no longer applied were let go. */
  mapChanges: () => ({ ...mapTurnStats }),
  /** Holds ('hold') or fails ('fail', the next one) a kept map's pictures coming back; null lifts the hold. */
  unparkGate: (mode) => {
    if (mode === 'hold' && unparkGate.mode !== 'hold') {
      unparkGate.lifted = new Promise((resolve) => { unparkGate.lift = resolve; });
      unparkGate.held = 0;
    }
    if (mode !== 'hold' && unparkGate.lift) { unparkGate.lift(); unparkGate.lift = null; }
    unparkGate.mode = mode || null;
    return unparkGate.mode;
  },
  /** How many kept maps' pictures the gate holds back. */
  unparkHeld: () => (unparkGate.mode === 'hold' ? unparkGate.held : 0),
  /** Sets the kept map's budget in bytes (null: the device's own again). */
  setKeptMapBudget: (bytes) => { keptMapBudgetSet = bytes == null ? null : Math.max(0, Number(bytes) || 0); return keptMapBudget(); },
  /** The map loading notice: whether it shows, its text, and whether its sign moves (not with reduced motion). */
  mapLoading: () => ({ shown: !$('map-loading').hidden, text: $('map-loading').textContent,
    moving: getComputedStyle($('map-loading-sign')).animationName !== 'none' }),
  /** The game's fonts as the game file names them: {family, file, status}: loading, loaded, error (the file did not
   *  load) or refused (an entry the client does not take: no such file is asked for). */
  fonts: () => gameFonts.map((f) => ({ ...f })),
  /** A theme variable's value as the page has it now (the theme's, or style.css's default), or null. */
  themeValue: (name) => getComputedStyle(document.documentElement).getPropertyValue(String(name)).trim() || null,
  /** The text of each font role as drawn: {display, title, section, body, label, help, button}, each {family (the
   *  computed list), size, weight, lineHeight, width (the button's, in CSS pixels)}, read from a text of the
   *  page that has that role (the body: the page's own, which windows and dialogs take). */
  typography: () => {
    const look = (selector) => {
      const all = [...document.querySelectorAll(selector)];
      const e = all.find((x) => x.offsetParent) || all[0];
      if (!e) return null;
      const c = getComputedStyle(e);
      return { family: c.fontFamily, size: c.fontSize, weight: c.fontWeight, lineHeight: c.lineHeight,
        width: e.getBoundingClientRect().width };
    };
    return { display: look('#login-form h1'), title: look('#settings h2'), section: look('#settings h3'),
      body: look('body'), label: look('#setting-sound > span'), help: look('.settings-help'),
      button: look('button:not(.close):not(.link)') };
  },
  /** The last lines of the diagnostics log (at most 100), sent to the file server or not. */
  diagnostics: () => recentLines(),
  /** Walks to a tile as a tap there would, however far (a long walk goes in legs). */
  goTo: (x, y) => !!world.goTo(x, y),
  /** The held connections this page opened again, oldest first (at most 20): which one (login, char or map),
   *  after how many ms of opening it was given up, and when (the page's clock, ms). */
  heldConnections: () => heldConnections.map((entry) => ({ ...entry })),
  /** Loses the connection to the map server as the network would: closes the socket underneath, or with
   *  silently, leaves it open and lets nothing more arrive or leave (a phone that lost the network). */
  dropConnection: (silently = false) => {
    if (silently) world.connection.goSilent(); else world.connection.dropUnderneath();
  },
  /** Feeds the client a packet as if the map server had sent it (fields by name, tail: the text of a
   *  variable-length packet): lets a test show what only the server or an administrator can cause. */
  receivePacket: (name, values = {}, tail = null) => world.connection.receive(build(name, values, tail)),
  /** The announcements on screen right now, oldest first: their text and who announced them (null when
   *  the server does not say), whether it shows (shown: false when there is no room for it; a screen reader still
   *  reads it) and the box each takes on screen (CSS pixels). The newest is the control
   *  announcement; the box of them all is the control announcements. */
  announcements: () => [...document.querySelectorAll('#announcements .announcement')].map((e) => {
    const r = e.getBoundingClientRect();
    return { text: e.querySelector('.announcement-text').textContent, from: e.dataset.from || null,
      shown: !e.classList.contains('out-of-room'), box: { x: r.left, y: r.top, width: r.width, height: r.height } };
  }),
  /** How many times the announcements' place was worked out since the page loaded. */
  announcementPlacements: () => announcementPlacements,
  /** Shortens how long the announcements that come from now on stay on screen, in ms by name (base: one of 40
   *  letters or fewer; perLetter: more for each letter beyond; most: the longest), until the page is loaded again;
   *  with null, the client's own again. */
  setAnnouncementTimes: (times) => { announcementTimes = { ...ANNOUNCEMENT_TIMES, ...(times || {}) }; return { ...announcementTimes }; },
  /** How the map is drawn: the real pixels of the drawing (width, height), the screen density it was made
   *  for, and the zoom. */
  view: () => ({ width: canvas.width, height: canvas.height, density: window.devicePixelRatio || 1, zoom }),
  /**
   * Draws another map of the client data in place of the one played, with the local player put on (x, y),
   * without telling the server: to see and measure what a map shows (animated tiles, its particles) on maps
   * the server does not have. viewMap(null) brings back the map played and the player's place. Resolves to
   * the name of the map drawn. Only a drawing test: meanwhile the client takes no game action, and a real map
   * change or a reconnection forgets the map viewed.
   */
  /** Whether the client data has the file at `path` (as "maps/name.tmx"): a test can skip what this deployment
   *  does not serve. */
  dataHas: async (path) => {
    const response = await fetch(resources.base + path);
    response.body?.cancel();
    return response.ok;
  },
  viewMap: async (name, x = 0, y = 0) => {
    if (name === null) {
      if (viewedMap) {
        world.map.release(viewedMap.map);
        world.view(viewedMap.map, viewedMap.x, viewedMap.y, false);
        jumpCamera();
        viewedMap = null;
      }
      return world.map.name;
    }
    if (viewedMap && name === world.map.name) {       // the same map viewed again: only the place changes
      world.view(world.map, x, y);
      jumpCamera();
      return name;
    }
    const map = await GameMap.load(resources, name);
    if (viewedMap) world.map.release(map);            // the map viewed before goes; the one played stays
    else viewedMap = { map: world.map, x: world.localPlayer.x, y: world.localPlayer.y };
    world.view(map, x, y);
    jumpCamera();
    return map.name;
  },
  /** The files of the client data read and kept for the page (texts, XML and images, dyed ones apart), by path. */
  dataKept: () => [...new Set([...resources.cache.keys()].filter((key) => /^[txi]:/.test(key)).map((key) => key.slice(2)))],
  /** Starts again the measures of mapDrawing() that keep the worst so far, chunksMost and worstFrameMs, and the
   *  places counted in chunksDistinct. */
  resetMapDrawing: () => { worstFrame = 0; world.map.stats.most = world.map.kept; world.map.stats.places.clear(); },
  /** The effects of the map shown (its effect objects, and the portal marker of each portal): the `file`, whether
   *  it is a `portal`, its place and size in pixels (`x`, `y`, `width`, `height`), whether its emitters spawn now
   *  (`running`: not when far off screen) and how many `particles` it spawned are alive. */
  /** The portals of the map shown, all of them: the tiles their objects cover (x0..x1, y0..y1) and where they
   *  lead (dest), null where the object does not say. */
  portals: () => world.map.effects.filter((e) => e.portal).map((e) => ({ x0: Math.floor(e.x / TILE),
    y0: Math.floor(e.y / TILE), x1: Math.floor((e.x + Math.max(1, e.width) - 1) / TILE),
    y1: Math.floor((e.y + Math.max(1, e.height) - 1) / TILE), dest: e.dest })),
  mapEffects: () => mapEffects.list.map(({ effect, file, roots }) => ({ file, portal: effect.portal, x: effect.x,
    y: effect.y, width: effect.width, height: effect.height, running: roots.length > 0 && !roots[0].paused,
    particles: roots.reduce((sum, root) => sum + root.liveCount() - (root.isAlive() ? 1 : 0), 0) })),
  /** How the current map is drawn: its `width` and `height` in tiles, its animated tiles (`animatedTiles`, the
   *  tiles of its tilesets that have an animation; `animationStamp`, how many updates changed a frame), the
   *  `chunks` painted and kept (`chunkPixels`, their pixels; `chunksPainted`, `chunksFreed`, `chunksMost` kept at
   *  once, the `chunkBudget`, `chunksNear` the view, which it never frees), the slowest frame's work
   *  (`worstFrameMs`), the map's
   *  `mask`, its drawn `layers` in order ({name, mask, shown}) and its `ambientLayers` ({kind: 'overlay' or
   *  'background', image, mask, shown, loaded, keepRatio, x, y: how far it slid within its image}). */
  mapDrawing: () => {
    const map = world.map;
    const chunks = [...map.chunks.values()].filter(Boolean);
    return { map: map.name, width: map.width, height: map.height, animatedTiles: map.animations.size,
      animationStamp: map.animationStamp, chunks: chunks.length, animatedInChunks: chunks.reduce((sum, c) => sum + c.animated.length, 0),
      chunkPixels: chunks.reduce((sum, c) => sum + c.canvas.width * c.canvas.height, 0),
      chunksPainted: map.stats.painted, chunksDistinct: map.stats.places.size, chunksFreed: map.stats.freed, chunksMost: map.stats.most,
      chunkBudget: map.chunkBudget ?? null, chunksNear: map.chunksNear ? map.chunksNear() : null, worstFrameMs: worstFrame,
      mask: map.mask, layers: map.layers(), minimap: map.minimapStats(),
      ambientLayers: map.ambientLayers.map((l) => ({ kind: l.kind, image: l.path, mask: l.mask,
        shown: (l.mask & map.mask) !== 0, loaded: !!l.image, keepRatio: l.keepRatio, x: l.x, y: l.y })) };
  },
  /** How many pixels of the area of tiles x0..x1, y0..y1 of the map shown the kept chunks draw differently from its
   *  tiles painted one by one ({lower, upper}: the layers under and over the beings); 0 when the chunks are right. */
  chunkMismatch: (x0, y0, x1, y1) => world.map.chunkMismatch(x0, y0, x1, y1),
  /** How many pixels of the minimap image of the map shown differ from one built at once from every tile and layer
   *  shown; null while its build goes on. */
  minimapMismatch: () => world.map.minimapMismatch(),
  /** The theme as the drawing uses it now (js/theme.js): colors by name ("#rrggbb", "rgb(r g b / a)" or, for a
   *  damage kind, "rainbow") and fontUi. */
  theme: () => ({ ...theme }),
  /** The bars of the player card, `hp`, `mp` and `experience`, as drawn: how much of the bar its fill takes
   *  (percent), the fill's color, any text in sight (text; title: what resting a pointer would show), and what
   *  a screen reader is told: role, label, now (aria-valuenow) and valueText. */
  bars: () => Object.fromEntries(['hp', 'mp', 'experience'].map((name) => {
    const bar = $(`${name}-bar`), fill = $(`${name}-fill`);
    const width = bar.getBoundingClientRect().width;
    return [name, { percent: width ? (100 * fill.getBoundingClientRect().width) / width : 0,
      color: getComputedStyle(fill).backgroundColor, text: bar.innerText.trim(), title: bar.title || fill.title || '',
      role: bar.getAttribute('role'), label: bar.getAttribute('aria-label'),
      now: Number(bar.getAttribute('aria-valuenow')), valueText: bar.getAttribute('aria-valuetext') }];
  })),
  /** The status window: whether it is open and the rows of its first list (HP, MP, experience, weight), each
   *  with its name and its value as written. */
  statusWindow: () => {
    const cells = [...$('status-bars').children];
    return { open: !$('status').hidden,
      rows: cells.filter((cell) => cell.tagName === 'DT').map((dt) => ({ name: dt.textContent, value: dt.nextElementSibling?.textContent ?? '' })) };
  },
  /** The quests window: whether it is open and its quests in order, each with its name, the lines of its text
   *  as drawn (as dialog().lines; the facts under a label are lines of one run) and every element they hold. */
  questsWindow: () => ({
    open: !$('quests').hidden,
    quests: [...document.querySelectorAll('#quests-list .quest')].map((box) => ({
      name: box.querySelector('summary').textContent,
      lines: testPaintedLines([...box.querySelector('div').children]),
      elements: [...box.querySelector('div').querySelectorAll('*')].map((element) => element.tagName.toLowerCase()),
    })),
  }),
  /** Gives the quest log a quest the client data does not have, to test how its text is drawn: the quest
   *  variable `id` shows {name, text: [rows]} while its value is 1; null takes it away. */
  setQuestData: (id, quest) => {
    if (quest === null) data.quests.delete(id);
    else {
      data.quests.set(id, { id, markers: [], states: [{ name: quest.name, group: '', incomplete: new Set([1]),
        complete: null, rows: quest.text.map((text) => ({ type: 'text', text })) }] });
    }
  },
  /** The colors of the text codes ##0 to ##9 as the page resolves their theme variables (--text-code-0 to 9)
   *  now, in the form a computed color has. */
  /** The color a theme variable resolves to now, in the form a computed color has: themeColor('--text-link'). */
  themeColor: (name) => {
    const probe = document.createElement('span');
    probe.hidden = true;
    document.body.append(probe);
    probe.style.color = `var(${name})`;
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  },
  /** The colors of the text codes ##0 to ##9 in chat lines (--chat-text-code-0 to 9), as textCodeColors. */
  chatCodeColors: () => Array.from({ length: 10 }, (_, code) => window.webClient.themeColor(`--chat-text-code-${code}`)),
  textCodeColors: () => {
    const probe = document.createElement('span');
    probe.hidden = true;
    document.body.append(probe);
    const colors = Array.from({ length: 10 }, (_, code) => {
      probe.style.color = `var(--text-code-${code})`;
      return getComputedStyle(probe).color;
    });
    probe.remove();
    return colors;
  },
  /** The pictures of the theme as the page applies them: by variable, the whole address, or null for none. */
  themePictures: () => Object.fromEntries(PICTURES.map((variable) => [variable, pictureAddress(variable)])),
  /** A length theme variable in CSS pixels (themeLength('--panel-border-width')), or null if it is none. */
  themeLength: (name) => {
    const probe = document.createElement('span');
    probe.style.cssText = `position: absolute; visibility: hidden; width: var(${name})`;
    document.body.append(probe);
    const width = parseFloat(getComputedStyle(probe).width);
    probe.remove();
    return Number.isFinite(width) ? width : null;
  },
  /** How a named control is drawn, shown or not: its texture (the whole address, or null), the size it is drawn
   *  at, its image-rendering, its border picture, how wide that is drawn (borderPictureWidth, as CSS writes it)
   *  and the widths of its border (top, right, bottom, left, CSS pixels: the room made for it), its colors, and its outline and whether it has the focus from a keyboard (focusVisible). */
  controlLook: (name) => {
    const element = testElement(name);
    if (!element) return null;
    const style = getComputedStyle(element);
    const address = (value) => { const m = value.match(/url\("?(.*?)"?\)/); return m ? new URL(m[1], document.baseURI).href : null; };
    return {
      texture: address(style.backgroundImage), textureSize: style.backgroundSize, rendering: style.imageRendering,
      borderPicture: address(style.borderImageSource),
      borderWidths: ['Top', 'Right', 'Bottom', 'Left'].map((side) => parseFloat(style[`border${side}Width`]) || 0),
      borderPictureWidth: style.borderImageWidth,
      backgroundColor: style.backgroundColor, backgroundClip: style.backgroundClip, color: style.color,
      outline: { style: style.outlineStyle, width: parseFloat(style.outlineWidth) || 0, color: style.outlineColor },
      focusVisible: element === document.activeElement && element.matches(':focus-visible'),
    };
  },
  /** Gives the page another theme color, as a game file's themeColor would (any text); null: the game file's. */
  useThemeColor: (value) => {
    testThemeColor ??= { color: gameThemeColor };
    gameThemeColor = value === null ? testThemeColor.color : String(value);
    if (value === null) testThemeColor = null;
    placeThemeColor();
  },
  /** Sets a theme variable on the page (setThemeVariable('--name-player', '#ff00ff')), or removes what this set
   *  with null, and has the drawing read the theme again, as when a game's style sheet loads. */
  setThemeVariable: (name, value) => {
    if (value === null) document.documentElement.style.removeProperty(name);
    else document.documentElement.style.setProperty(name, value);
    placeThemeColor();
    return { ...readTheme() };
  },
  /** The sound: whether this browser can play the data's sounds (supported, and the format it gets: "ogg" or the
   *  game's soundFallback extension; playableFallback: that extension when the browser says it can play it), whether
   *  the first touch or key started it (unlocked) and it runs now (running: not while the page is hidden), the
   *  volumes it applies ({on, music, effects}), the music asked for (music: a file of the music folder, or
   *  null), whether it plays and whether its file could not be had (musicError), the sound effects playing,
   *  and the last ones started (played: {file, volume from 0 to 1 before the volumes of the settings, at: the
   *  page's clock in ms}). */
  sound: () => sound.state(),
  /** Plays the music FILE of the data's music folder (null: none), as entering a map that names it would. */
  playMusic: (file) => sound.playMusic(file),
  /** Plays the sound FILE of the data's sfx folder at full volume, as an effect's sound: what it played is in
   *  sound().played. Works on the login screen too, once the page was touched. */
  playSound: (file) => sound.play(file),
  /** The settings of this device: {sound, music, effects, names, bubbles, smoothCamera}. */
  settings: () => settings.all(),
  /** Forgets that a setting which follows the device was chosen (smoothCamera): it is again what the device
   *  asks for, as for a person who never touched its switch. */
  forgetSetting: (name) => { settings.forget(name); closeRing(); updateButtons(); placeKeyBadges(); drawSettings(); },
  /** The action ring or fan: whether it is open, as a ring around its target or a fan beside the thumb button
   *  (mode), its target ({kind, id}), its buttons in the order of ringButton:N ({does, label, icon: the address
   *  of the game's picture, or null for the client's}), whether they open with their animation (animated) and
   *  whether that animation is over (settled: their boxes are then where they stay). */
  ring: () => {
    const buttons = actionRing.open ? actionRing.buttons : [];
    const first = buttons[0];
    return { open: actionRing.open, mode: actionRing.mode,
      target: actionRing.open ? { kind: actionRing.target.kind, id: actionRing.target.id ?? null } : null,
      buttons: buttons.map((b) => ({ does: b.dataset.does, label: b.querySelector('.ring-label').textContent,
        icon: b.querySelector('img')?.src ?? null })),
      animated: !!first && getComputedStyle(first).animationName !== 'none',
      settled: buttons.every((b) => b.getAnimations().every((a) => a.playState !== 'running' && a.playState !== 'pending')),
      centre: actionRing.open ? actionRing.placedAt : null,
      targetPoint: actionRing.open ? actionRing.anchor || ringCentre(actionRing.target) : null,
      readyAtOpen: actionRing.open ? actionRing.readyAtOpen : null, opening: first ? testOpening(first) : null,
      // Whether a button still takes no tap: one under the point that opened the ring, for RING_DEAF_MS.
      deaf: actionRing.open && actionRing.buttons.some(deafRingButton),
      searches: actionRing.open ? actionRing.searches : 0,
      // How it was laid out last: whole around its target, slid inside the screen, on an arc, or pushed over it.
      placement: actionRing.open && actionRing.mode === 'ring' ? actionRing.placement ?? null : null,
      // How near its buttons may come to its target's point (CSS px), and the box its target is drawn in on screen
      // (the farthest any frame reaches up and sideways, down to its feet), or null.
      reach: actionRing.open ? actionRing.least : null,
      targetBox: actionRing.open ? testTargetBox(actionRing.target) : null,
      // Read in one go, as the last frame placed them: the nearest a button is to the point the ring was laid out
      // around (CSS px), and whether any covers the target's box.
      clearance: actionRing.open && actionRing.mode === 'ring' && actionRing.laidAround ? (() => {
        const at = actionRing.laidAround, drawn = testTargetBox(actionRing.target);
        let nearest = Infinity, covers = false, overlap = 0;
        for (const button of actionRing.buttons) {
          if (button.hidden) continue;
          const box = { x: parseFloat(button.style.left), y: parseFloat(button.style.top), width: button.offsetWidth,
            height: button.offsetHeight };
          nearest = Math.min(nearest, boxDistance(box, at.x, at.y));
          if (drawn && box.x < drawn.x + drawn.width && drawn.x < box.x + box.width && box.y < drawn.y + drawn.height
            && drawn.y < box.y + box.height) {
            covers = true;
            overlap = Math.max(overlap, Math.min(box.x + box.width - drawn.x, drawn.x + drawn.width - box.x,
              box.y + box.height - drawn.y, drawn.y + drawn.height - box.y));
          }
        }
        return { nearest, covers, overlap, kept: !!actionRing.placementKept };
      })() : null,
      // Where each button is placed, relative to the point they go around, as one frame placed them.
      shape: actionRing.open && actionRing.placedAt ? buttons.map((b) => [Math.round(parseFloat(b.style.left) - actionRing.placedAt.x),
        Math.round(parseFloat(b.style.top) - actionRing.placedAt.y)]) : null,
      layoutsWorked: tightRingsWorked };
  },
  /** Closes the action ring, as Escape would. */
  closeRing: () => closeRing(),
  /** Opens the action ring of the target at a screen point ({x, y}) instead of around the target, to see it kept
   *  inside the screen there; the me ring when there is no target. Returns ring(). */
  openRingAt: (point, me = false) => { openRing((!me && touchTarget()) || { kind: 'me' }, point, point); return window.webClient.ring(); },
  /** The target as the touch screen sees it: {kind: monster | npc | player | floorItem | me, id}, or null. */
  touchTarget: () => { const target = touchTarget(); return target ? { kind: target.kind, id: target.id ?? null } : null; },
  /** Makes a being (by id) or a floor item (by block id) the target, as a first tap on it would; null: no target. */
  pickTouchTarget: (id) => {
    if (id === null) { world.dropTarget(); touchItem = null; touchMe = false; } else if (world.floorItems.has(id)) pickTouchTarget({ kind: 'floorItem', id });
    else if (world.beings.has(id)) {
      const being = world.beings.get(id);
      pickTouchTarget(being === world.localPlayer ? { kind: 'me' } : { kind: being.type, id, being });
    }
    thumbNextTime = 0;
  },
  /** The thumb button: what it shows it does (does: stand, attack, talk, ring, pickUp or me), what a tap would do at
   *  this moment (now: the button looks again every THUMB_EVERY_MS), its label, the address of the game's picture
   *  it shows (icon: or 'face' for the local player's face, 'client' for the client's own),
   *  its side and how many there are on the page (count). face: of the face drawn, the rows of the local player it
   *  shows (from, to: map pixels from the feet, negative upwards), the highest row it paints standing without
   *  its hat (bare) and with it (top), and the hat it was dressed with (0: none). */
  thumb: () => {
    const picture = $('thumb-icon').firstElementChild;
    return { does: thumbChoiceNow.does, now: world ? thumbChoice(world, touchTarget()).does : null, label: $('thumb-label').textContent, side: settings.get('thumbSide'),
      icon: !picture ? null : picture.tagName === 'IMG' ? picture.src : picture.tagName === 'CANVAS' ? 'face' : 'client',
      faceFacing: picture && picture.tagName === 'CANVAS' && faceBeing ? faceBeing.dir : null,
      face: picture && picture.tagName === 'CANVAS' && faceShown ? { ...faceShown } : null,
      count: document.querySelectorAll('#thumb-button').length };
  },
  /** The key badges of the named controls on the page (of controlPoint: status, minimap, chat, partyList, chatSend,
   *  thumb, ringButton:N), by name: {key: what it says, shown: whether it shows (its control too), box: where (CSS
   *  px), color and background: as the browser computes them}. */
  keyBadges: () => {
    const out = {};
    for (const badge of document.querySelectorAll('.key-badge')) {
      const owner = badge.parentElement.closest('button');
      let name = Object.keys(TEST_CONTROLS).find((n) => $(TEST_CONTROLS[n]) === owner);
      if (!name) {
        const index = [...document.querySelectorAll(TEST_LISTS.ringButton)].indexOf(owner);
        if (index >= 0) name = `ringButton:${index}`;
      }
      if (!name) continue;
      const style = getComputedStyle(badge);
      const box = badge.getBoundingClientRect();
      out[name] = { key: badge.textContent, shown: testVisible(owner) && style.display !== 'none' && box.width > 0,
        box: { x: box.left, y: box.top, width: box.width, height: box.height }, color: style.color,
        background: style.backgroundColor };
    }
    return out;
  },
  /** The HUD tip: whether it shows, its name and key (null without one) and where (CSS px). */
  hudTip: () => {
    const tip = $('hud-tip');
    const box = tip.getBoundingClientRect();
    return { open: !tip.hidden, name: tip.hidden ? null : $('hud-tip-name').textContent,
      key: tip.hidden || $('hud-tip-key').hidden ? null : $('hud-tip-key').textContent,
      box: tip.hidden ? null : { x: box.left, y: box.top, width: box.width, height: box.height } };
  },
  /** Puts an item (its id) on a place of the shortcut bar, as the place choice would; null empties the place. */
  putShortcut: (item, place) => {
    if (item === null) { if (shortcutBar.places[place] !== null) shortcutBar.remove(shortcutBar.places[place]); }
    else shortcutBar.put(item, place);
    drawShortcuts();
    return true;
  },
  /** The combat items: whether the local player is in combat (inCombat) and how long combat lasts after the last
   *  blow (combatMs); whether item healing is under way as the server told it (itemHealing); the button: whether
   *  it shows, whether it is fading away (leaving), its box (CSS px, as laid out: not as drawn while it grows in), its icon ('game' or 'client') and the game's
   *  address for it, its aria-label, aria-expanded and key, the animation it shows with ({name, duration in
   *  ms}, or null) and whether that animation is still running (animating); whether the strip is open, the animation its buttons open with (opening, or null), its items in
   *  order ({item, name, slot, amount, amountShown: the amount as its button writes it, amountInside: whether that
   *  fits its button, marked: dimmed for item healing, out: run out since the strip opened, label: its aria-label,
   *  box}), how many times a strip was built (builds), what a screen reader was told of the button (said), the button that opens the bag when some have no room ({left: how many,
   *  box}, or null), and the items used, the last one first (lastUsed). */
  combatItems: () => {
    const button = $('combat-items-button');
    const style = getComputedStyle(button);
    const shown = testVisible(button) && !button.classList.contains('under-ring');
    const box = (element) => { const b = element.getBoundingClientRect(); return { x: b.left, y: b.top, width: b.width, height: b.height }; };
    const seconds = (value) => parseFloat(value) * (value.endsWith('ms') ? 1 : 1000);
    const first = combatItems.cells[0]?.element;
    const more = $('combat-items-more');
    return {
      inCombat: !!world && world.inCombat(), combatMs: worldWaits().combat, itemHealing: !!world && world.itemHealing,
      button: { shown, leaving: combatItems.leaving, box: shown ? combatItemsButtonBox() : null,
        icon: shown ? (hudIcons.combatItems ? 'game' : 'client') : null, iconAddress: hudIcons.combatItems || null,
        label: button.getAttribute('aria-label'), expanded: button.getAttribute('aria-expanded'),
        key: button.getAttribute('aria-keyshortcuts'),
        animation: shown && style.animationName !== 'none' ? { name: style.animationName, duration: seconds(style.animationDuration) } : null,
        animating: shown && button.getAnimations().some((animation) => animation.playState === 'running') },
      said: $('combat-items-said').textContent,
      open: combatItems.open, builds: combatItems.builds,
      opening: first && getComputedStyle(first).animationName !== 'none'
        ? { name: getComputedStyle(first).animationName, duration: seconds(getComputedStyle(first).animationDuration) } : null,
      items: combatItems.cells.map((cell) => {
        const amount = cell.amountShown.getBoundingClientRect();
        const around = cell.element.getBoundingClientRect();
        return { item: cell.item, name: cell.name, slot: cell.slot, amount: cell.amount, marked: cell.marked, out: cell.out,
          amountShown: cell.amountShown.textContent,
          amountInside: amount.left >= around.left && amount.right <= around.right && amount.top >= around.top
            && amount.bottom <= around.bottom,
          label: cell.element.getAttribute('aria-label'), box: box(cell.element) };
      }),
      more: combatItems.open && more ? { left: combatItems.left, box: box(more) } : null,
      lastUsed: lastUsedItems ? [...lastUsedItems.items] : [],
    };
  },
  /** Closes the combat items, as a tap outside them would. */
  closeCombatItems: () => { closeCombatItems(); },
  /** Forgets the blows given and taken: combat is over at once unless an attack is under way, as when its 5 s pass. */
  endCombat: () => { if (world) world.lastBlowAt = -Infinity; combatItems.nextTime = 0; },
  /** Gives the game's HUD icons other pictures of the game's folder, as its game file's hud.icons would
   *  ({combatItems: 'hud-coin.png'}); null: the game file's own again. */
  useHudIcons: (icons) => {
    testHud ??= { icons: { ...hudIcons }, pictures: { ...hudPictures } };
    hudIcons = { ...testHud.icons };
    hudPictures = { ...testHud.pictures };
    if (icons === null) testHud = null;
    else for (const [name, path] of Object.entries(icons)) hudIcons[name] = new URL(`game/${path}`, document.baseURI).href;
    thumbShown = '';
    thumbNextTime = 0;
    drawCombatItemsButton();
  },
  /** The pointer mode: 'touch' (the touch HUD) or 'mouse' (the mouse HUD). */
  pointerMode: () => pointerMode,
  /** Forgets who last hit the local player, whom the thumb button answers. */
  forgetAttacker: () => { if (world) world.lastAttacker = null; thumbNextTime = 0; },
  /** What the game file said of the HUD's settings, as the client took it: {actionPlacement, thumbSide}, each
   *  only if the game gave it right. */
  hudDefaults: () => ({ ...hudDefaults }),
  /** The game's HUD icons as the client takes them: {name: address}. */
  hudIcons: () => ({ ...hudIcons }),
  /** The camera of the last frame drawn, in map pixels: the map pixel at the top left of the screen (`x`, `y`),
   *  how much of the map the screen shows (`width`, `height`), where the camera is heading (`goal`: where it is
   *  once at rest, the local player in the middle unless the map ends first), whether the camera is `smooth`,
   *  whether it is `shaking`, the map's size (`mapWidth`, `mapHeight`) and the `frame` it was drawn in (as
   *  state().frames counts them). */
  camera: () => (cameraShown ? { ...cameraShown, goal: { ...cameraShown.goal } } : null),
  /** The zoom of the last frame: the one `shown` (between two whole ones during a pinch or a glide), the whole
   *  `goal` it ends on, the `automatic` zoom of the screen, the `least` and `most` it allows, the zoom `step` shown
   *  (goal minus automatic; the setting zoomStep keeps the one chosen, which may be beyond what this screen
   *  allows), whether a pinch is under way (`gesture`) or a glide (`gliding`), the `viewRange` in tiles, the
   *  page's own zoom (`pageScale`, the browser's: 1 unless the page itself was zoomed) and the `frame`. */
  zoom: () => ({ shown: zoom, goal: zoomGoal, automatic: zoomLimits.automatic, least: zoomLimits.least,
    most: zoomLimits.most, step: zoomGoal - zoomLimits.automatic, gesture: !!zoomGesture, gliding: !!zoomGlide,
    viewRange: viewRange(), pageScale: window.visualViewport ? visualViewport.scale : 1, frame: frameCount }),
  /** Simulates a server whose view range is `tiles` (null: the server's viewRange in config.json, the game file's,
   *  or 14, tmwAthena's). */
  setViewRange: (tiles) => { testViewRange = tiles > 0 ? Number(tiles) : null; resizeCanvas(); },
  /** Changes a setting as moving its control would (a volume from 0 to 100, or a switch); the zoom step as its
   *  buttons would (the zoom glides there), but to any step, kept as it is even where the screen allows less. */
  setSetting: (name, value) => {
    if (name === 'zoomStep') {
      chooseZoom(zoomLimits.automatic + Number(value));
      settings.set('zoomStep', value);
      resizeCanvas();
      drawZoomSetting();
      return;
    }
    const choice = SETTING_CHOICES.find(([, setting]) => setting === name);
    if (choice) {
      $(choice[0]).querySelector(`button[data-choice="${value}"]`)?.click();
      return;
    }
    const input = $(SETTING_INPUTS[name]);
    if (!input) return;
    if (input.type === 'checkbox') input.checked = !!value; else input.value = String(value);
    input.dispatchEvent(new Event(input.type === 'checkbox' ? 'change' : 'input'));
  },
  /** Starts effect number N (effects.xml) on the player: lets a test see the particle engine work. */
  playEffect: (number) => onEffect(world.localPlayer, number),
  errors: () => testErrors.slice(),
};
