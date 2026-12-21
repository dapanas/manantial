// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// Getting into the game: login-server -> char-server -> map-server. Returns the open connection to the map.
import { Connection, Packet } from './net.js';
import { t } from './texts.js';
import { spread } from './reconnection.js';

const CLIENT_VERSION = 8;   // the one the Mana client sends (mana/src/net/tmwa/loginhandler.cpp)
const LOGIN_FLAGS = 0x03;   // accepts the update-host notice and the server order

// Codes the login server rejects an account with: the text of each one is 'error.login.<code>'.
const LOGIN_ERRORS = [0, 1, 2, 3, 4, 5, 6, 7, 9];

/** A login given up because the player left (went back to the login screen): nothing more is sent. */
class Cancelled extends Error {}

/** Whether an error of login() and the rest means the player left (see Cancelled), not a failure to tell. */
export function isCancelled(error) { return error instanceof Cancelled; }

/** Throws Cancelled once the signal (an AbortSignal, or none) says the player left. */
function checkpoint(signal) {
  if (signal && signal.aborted) throw new Cancelled('the player left');
}

/** Waits ms; with a signal, ends at once with Cancelled when the player leaves meanwhile. */
function sleep(ms, signal = null) {
  return new Promise((resolve, reject) => {
    checkpoint(signal);
    const leave = () => { clearTimeout(timer); reject(new Cancelled('the player left')); };
    const timer = setTimeout(() => { if (signal) signal.removeEventListener('abort', leave); resolve(); }, ms);
    if (signal) signal.addEventListener('abort', leave, { once: true });
  });
}

/** Runs body(connection) and closes the connection at once if the player leaves meanwhile (its waits end). */
async function untilLeft(connection, signal, body) {
  const leave = () => connection.close();
  if (signal) signal.addEventListener('abort', leave, { once: true });
  try {
    const result = await body(connection);
    checkpoint(signal);
    return result;
  } catch (error) {
    checkpoint(signal);
    throw error;
  } finally {
    if (signal) signal.removeEventListener('abort', leave);
  }
}

// How many characters an account holds: the server's char_slots (9 by default); its list of an account's characters never carries more than 9 (mmo_char_send006b).
export const MAX_CHARACTERS = 9;

// 106-byte character record ("CharSelect" in tmwa/tools/protocol.py): offsets inside it.
function readCharacter(packet, base) {
  const v = packet.view;
  const u16 = (offset) => v.getUint16(base + offset, true);
  return {
    id: v.getUint32(base, true),
    experience: v.getUint32(base + 4, true),
    coins: v.getUint32(base + 8, true),
    jobExperience: v.getUint32(base + 12, true),
    jobLevel: v.getUint32(base + 16, true),
    hp: u16(42),
    maxHp: u16(44),
    species: u16(52),
    hairStyle: u16(54),
    level: u16(58),
    hairColor: u16(70),
    name: packet._text(base + 74, 24),
    number: packet.bytes[base + 104],      // its character number on the char server ("char num")
    gender: packet.bytes[base + 105],
    // What it wears, by equipment slot, as the world names them (the server sends no weapon here).
    look: { shoes: u16(20), gloves: u16(22), cape: u16(24), misc1: u16(26), legs: u16(62), shield: u16(64),
      hat: u16(66), torso: u16(68), misc2: u16(72) },
  };
}

// A new password (of a new account, or of a change) is held to 8 characters or more, so that accounts are harder
// to guess. A server may enforce a minimum of its own, shorter or not: this is the client's check, made before
// anything is sent. Existing accounts keep logging in with the passwords they have.
export const NEW_PASSWORD_MIN = 8;

// The longest password the servers take: 23 bytes. It travels in a 24-byte field, and the server keeps 23 of a
// field filled to 24 (AccountPass is a VString<23>; tmwa/src/proto-base/net-string.hpp, network_to_native).
const PASSWORD_BYTES = 23;
const encoder = new TextEncoder();

/** Whether a password can be sent at all: 23 bytes or fewer (a letter with an accent takes two). */
export function fitsPassword(password) { return encoder.encode(password).length <= PASSWORD_BYTES; }

/** Whether a password may be a new one: of a new account, or the new password of a change (NEW_PASSWORD_MIN to
 *  23 characters, printable ASCII: the server stores 23 in a 24-byte field). */
export function isNewPassword(password) {
  return password.length >= NEW_PASSWORD_MIN && /^[\x20-\x7e]{1,23}$/.test(password);
}

// The char server's answer to a password change (SMSG_CHAR_PASSWORD_RESPONSE, from the login server's
// parse_fromchar, 0x2740): 1 done, 0 the account was not found, 2 the current password is wrong, 3 the new one is
// too short for the server (which holds its own minimum). A refusal's code is part of the text key ('password.refused.0', '.2', '.3').
const PASSWORD_CHANGED = 1;
const PASSWORD_REFUSALS = [0, 2, 3];
const PASSWORD_WAIT = 10000;   // ms for the answer to a password change

// The login server's code for a wrong password (SMSG_LOGIN_ERROR), and how long to wait between two logins: it
// takes one login every 5 s from an address and answers "busy" to the others (tmwa/src/login/login.cpp).
const WRONG_PASSWORD = 1;
const LOGIN_SPACING = 6000;   // ms

// How many other passwords a session keeps as untested (form.untested). Each answer to a password change may be
// another tab's (see Characters.changePassword), so each adds one: the documented case of an answered
// change and then a refused one needs two. Each one costs a login that finds the session's password refused 6 s
// more (LOGIN_SPACING); a third would take two more doubtful answers in a row, from changes made at the same
// moment in several tabs. They are never shown nor logged.
const MAX_UNTESTED = 2;

/** Adds a password to form.untested, newest first: not the session's own, not twice, at most MAX_UNTESTED. */
function keepUntested(form, entry) {
  const all = [entry, ...(form.untested || [])];
  const kept = all.filter((c, i) => c.password !== form.password && all.findIndex((o) => o.password === c.password) === i);
  form.untested = kept.length ? kept.slice(0, MAX_UNTESTED) : null;
}

// Letters the server accepts in a character name (char_name_letters in char_athena.conf): no accents and no ñ;
// and how long a name may be: tmwAthena's min_name_length, and the 24 bytes of its name field less the last one.
const NAME_LETTERS = "A-Za-z0-9 $&'()*+,\\-.;<=>?\\\\^_`|~";     // as a class of a regular expression
export const NAME_MIN = 4;
export const NAME_MAX = 23;
const NAME_LETTER = new RegExp(`^[${NAME_LETTERS}]$`);
const VALID_NAME = new RegExp(`^[${NAME_LETTERS}]{${NAME_MIN},${NAME_MAX}}$`);

// Why the char server refuses to create a character (tmwa/src/char/char.cpp, make_new_char): the text of each
// one is 'error.createCharacter.<code>'.
const CREATE_ERRORS = [1, 2, 3, 4, 5];

// The stats a new character starts with: six values from 1 to 9 that add up to 30, in the server's order
// (min_stat_value, max_stat_value and total_stat_sum in char_athena.conf).
export const DEFAULT_STARTING_STATS = [9, 5, 5, 1, 9, 1];

/** The starting stats a game asks for, if they are six whole numbers from 1 to 9 that add up to 30; else the default. */
export function startingStats(asked) {
  const valid = Array.isArray(asked) && asked.length === 6
    && asked.every((n) => Number.isInteger(n) && n >= 1 && n <= 9) && asked.reduce((a, b) => a + b, 0) === 30;
  return valid ? asked.slice() : DEFAULT_STARTING_STATS.slice();
}

/** An error the person can do something about; code is the server's own, when it gave one. */
class Refusal extends Error {
  constructor(text, code = null) {
    super(text);
    this.code = code;
  }
}

// Login server codes that are about the moment, not the account: the server is full (7). Any other code of
// SMSG_LOGIN_ERROR (wrong password, banned, expired…) is a refusal that stops a reconnection.
const PASSING_LOGIN_ERRORS = [7];

/** Whether an error of login() is a refusal of the account (a reconnection stops) rather than a problem of the moment. */
export function isRefusal(error) {
  return error instanceof Refusal && !PASSING_LOGIN_ERRORS.includes(error.code);
}

// The map server refuses an account that it still has in the game, with SMSG_CONNECTION_PROBLEM code 2, and
// closes that earlier session (tmwa/src/map/clif.cpp, clif_parse_WantToConnection). A login that meets it waits
// and goes through the three servers again. The server lets go of the earlier session 5 s after that refusal
// (clif_authfail_fd, clif_setwaitclose), and every try that comes before starts those 5 s over: the wait must
// be longer.
const EARLIER_SESSION = 2;
const EARLIER_SESSION_TRIES = 3;
const EARLIER_SESSION_WAIT = 7000;   // ms

// The session's own waits, in ms. Tests shorten them (setSessionWaits).
const WAITS = { passwordAnswer: PASSWORD_WAIT, loginSpacing: LOGIN_SPACING, earlierSession: EARLIER_SESSION_WAIT };
let waits = { ...WAITS };

/** For tests: other waits than the session's own ({name: ms}); with nothing, its own again. */
export function setSessionWaits(other) { waits = { ...WAITS, ...(other || {}) }; }

/** The session's waits as they are now ({passwordAnswer, loginSpacing, earlierSession}, ms). */
export function sessionWaits() { return { ...waits }; }

class EarlierSession extends Error {}

// tmwAthena creates an account when its name arrives with the suffix _M or _F. That gender of the account is a
// leftover: the server stores it and uses it only for characters saved long ago with none of their own (the
// login answer's own field always carries 2, the server's SEX::UNSPECIFIED, and a new character is created
// neutral whatever the account's), so every account is created with the same one.
const NEW_ACCOUNT_SUFFIX = '_M';

// A server check waits this long, in all, for the login server's answer (see checkServer).
const SERVER_CHECK_WAIT = 5000;   // ms

/**
 * A server check: asks a server's login server, through its bridge, for its version (the request every login
 * starts with, which tmwAthena answers to anyone: tmwa/src/login/login.cpp, 0x7530) and closes the connection
 * at once. Nothing of an account travels, and it does not count as a login for the server's pace. Resolves to
 * whether the answer came within `ms`.
 */
export async function checkServer(server, ms = SERVER_CHECK_WAIT) {
  const connection = new Connection(server.bridge, server.gameHost, server.gamePort, 'login');
  let timer;
  const late = new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error('late')), ms); });
  const asked = (async () => {
    await connection.open({ heldAfter: null });     // one connection, as the check's time is its own
    // Given up on while it opened (the time ran out): closed already, nothing is asked and nothing waited for.
    if (connection.closed) throw new Error('late');
    connection.send('CMSG_SERVER_VERSION_REQUEST');
    await connection.waitFor(['SMSG_SERVER_VERSION_RESPONSE'], ms + 1000);
  })();
  try {
    await Promise.race([asked, late]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    connection.close();
    asked.catch(() => {});       // closed while it waited: nobody is left to tell
  }
}

// For tests (the test API's feedGameWorlds): while set, every answer of the login server is read again with
// these game worlds in place of its own, through the same reading as a real one. [{name, players, ip, port}];
// an entry without ip or port gets those of the first game world the server did list.
let fedGameWorlds = null;
export function feedGameWorlds(worlds) { fedGameWorlds = Array.isArray(worlds) && worlds.length ? worlds : null; }

/** For the test API: the update host of every login server from now on, whatever it announces (null: none);
 *  undefined gives the servers their word back. */
let fedUpdateHost;
export function feedUpdateHost(host) { fedUpdateHost = host === undefined || host === null ? host : String(host); }

/** The login server's answer (SMSG_LOGIN_DATA) with the fed game worlds as its list. */
function withFedGameWorlds(reply) {
  const { headLength, repeatLength, repeatFields: fields } = reply.def;
  const real = reply.records()[0];
  const bytes = new Uint8Array(headLength + fedGameWorlds.length * repeatLength);
  bytes.set(reply.bytes.subarray(0, headLength));
  const view = new DataView(bytes.buffer);
  view.setUint16(2, bytes.length, true);
  fedGameWorlds.forEach((world, i) => {
    const base = headLength + i * repeatLength;
    const ip = world.ip || (real ? real.ip('ip') : '0.0.0.0');
    bytes.set(ip.split('.').map(Number), base + fields.ip[0]);
    view.setUint16(base + fields.port[0], world.port ?? (real ? real.n('port') : 0), true);
    bytes.set(encoder.encode(String(world.name)).subarray(0, fields['server name'][1] - 1), base + fields['server name'][0]);
    view.setUint16(base + fields.users[0], world.players || 0, true);
  });
  return new Packet(reply.def, bytes);
}

/** What the person is asked while a login waits (a promise): its answer, or Cancelled once the signal aborts
 *  (the player left). */
function untilAnswered(asked, signal) {
  return new Promise((resolve, reject) => {
    const leave = () => reject(new Cancelled('the player left'));
    if (signal) signal.addEventListener('abort', leave, { once: true });
    Promise.resolve(asked).then(resolve, reject)
      .finally(() => { if (signal) signal.removeEventListener('abort', leave); });
  }).then((answer) => { checkpoint(signal); return answer; });
}

/**
 * The game world of a session, out of those the login server listed for its account (account.worlds). One
 * listed: that one, with no question, whatever it is called. Several: the one the session is on already
 * (form.world, by its name), so that a reconnection, a login of the character selection or a change of
 * character stays where the person chose; the first time, the one `choose(worlds)` resolves to (the game world
 * choice), or the first one when nobody can be asked. A session whose game world is no longer listed gets an
 * error of the moment, not a refusal: a char server that restarts is back on the list shortly.
 * Sets account.world and form.world ({name, ip, port, listed: how many there were}); returns the account.
 */
async function settleGameWorld(account, form, choose = null, signal = null) {
  const { worlds } = account;
  let world;
  if (worlds.length === 1) [world] = worlds;
  else if (form.world) {
    const same = worlds.filter((w) => w.name === form.world.name);
    world = same.find((w) => w.ip === form.world.ip && w.port === form.world.port) || same[0];
    if (!world) throw new Error(t('error.gameWorldGone', { name: form.world.name }));
  } else if (choose) {
    world = await untilAnswered(choose(worlds), signal);
  } else [world] = worlds;
  form.world = { name: world.name, ip: world.ip, port: world.port, listed: worlds.length };
  account.world = world;
  return account;
}

/**
 * The login server: checks the account, or creates it when `register` is true. Returns
 * {accountId, id1, id2, gender, worlds, updateHost}, worlds being the game worlds it lists ({name, players, ip,
 * port}) and updateHost the address of its update host, or null when it announced none;
 * settleGameWorld() then gives it its `world`. A refusal carries the server's code.
 */
async function authenticate(config, user, password, register, onProgress, signal = null) {
  checkpoint(signal);
  onProgress(t('session.connecting'));
  let reply;
  let updateHost = null;
  for (let attempt = 0; ; attempt++) {
    const login = await new Connection(config.bridge, config.gameHost, config.gamePort, 'login').open();
    try {
      reply = await untilLeft(login, signal, async () => {
        login.send('CMSG_SERVER_VERSION_REQUEST');
        await login.waitFor(['SMSG_SERVER_VERSION_RESPONSE']);
        checkpoint(signal);
        login.send('CMSG_LOGIN_REGISTER', {
          'client protocol version': CLIENT_VERSION,
          'account name': user + (register ? NEW_ACCOUNT_SUFFIX : ''),
          'account pass': password,
          flags: LOGIN_FLAGS,
        });
        // Before its answer the login server may say where its update host is (login.cpp, when its
        // configuration has one): the Mana client downloads its news and data there; this one reads the news.
        const finals = ['SMSG_LOGIN_DATA', 'SMSG_LOGIN_ERROR', 'SMSG_CONNECTION_PROBLEM'];
        const first = await login.waitFor([...finals, 'SMSG_UPDATE_HOST']);
        if (first.name !== 'SMSG_UPDATE_HOST') return first;
        updateHost = first.tail().replace(/\0[^]*$/, '').trim() || null;
        return login.waitFor(finals);
      });
    } finally {
      login.close();
    }
    if (reply.name === 'SMSG_LOGIN_DATA') break;
    if (reply.name === 'SMSG_CONNECTION_PROBLEM' && reply.n('error code') === 2 && attempt < 4) {
      // The server accepts one login every 5 s per address; wait and try again.
      onProgress(t('session.busy'));
      await sleep(spread(6000), signal);
      continue;
    }
    if (reply.name === 'SMSG_LOGIN_ERROR') {
      const code = reply.n('error code');
      throw new Refusal(LOGIN_ERRORS.includes(code) ? t(`error.login.${code}`) : t('error.login.other', { code }), code);
    }
    throw new Error(t('error.rejected'));
  }
  if (fedGameWorlds) reply = withFedGameWorlds(reply);
  const worlds = reply.records().map((world) => ({
    name: world.text('server name'), players: world.n('users'), ip: world.ip('ip'), port: world.n('port') }));
  if (!worlds.length) throw new Error(t('error.noWorld'));
  return {
    accountId: reply.n('account id'), id1: reply.n('login id1'), id2: reply.n('login id2'), gender: reply.n('sex'),
    worlds, updateHost: fedUpdateHost === undefined ? updateHost : fedUpdateHost, toldUpdateHost: updateHost,
  };
}

/**
 * The login server, for an account that exists: with form.password or, when that is refused while
 * form.untested holds other passwords, with those, newest first; the one that works stays as form.password.
 *
 * form.untested is a list of {password, which, tell}: the other passwords a session keeps after password changes
 * whose outcome it cannot be sure of (see Characters.changePassword and MAX_UNTESTED), `which` saying what each
 * is to the person ('new' or 'previous'). Once a login shows which one works, form.found says it ('new' or
 * 'previous', never the password), for the client to tell: always when an untested one is the one that works,
 * and with `tell` also when it is form.password (the person was told that it could not be checked).
 * signal: an AbortSignal; once it aborts (the player left) nothing more is sent and Cancelled is thrown.
 */
async function authenticateForm(config, form, onProgress, signal = null) {
  const untested = form.untested || [];
  try {
    const account = await authenticate(config, form.user, form.password, false, onProgress, signal);
    if (untested.length) {
      const told = untested.find((other) => other.tell);
      if (told) form.found = told.which === 'new' ? 'previous' : 'new';
      form.untested = null;
    }
    return account;
  } catch (error) {
    if (!untested.length || !(error instanceof Refusal) || error.code !== WRONG_PASSWORD) throw error;
    let refusal = error;
    for (const other of untested) {
      await sleep(waits.loginSpacing, signal);
      try {
        const account = await authenticate(config, form.user, other.password, false, onProgress, signal);
        form.password = other.password;
        form.untested = null;
        form.found = other.which;
        return account;
      } catch (next) {
        if (!(next instanceof Refusal) || next.code !== WRONG_PASSWORD) throw next;
        refusal = next;
      }
    }
    throw refusal;          // none works: they all stay, for a later login
  }
}

/** The char server: returns its open connection and the account's characters. */
async function openCharServer(config, account, onProgress, signal = null) {
  checkpoint(signal);
  onProgress(t('session.findingCharacter'));
  const char = await new Connection(config.bridge, account.world.ip, account.world.port, 'char').open();
  try {
    checkpoint(signal);
    const list = await untilLeft(char, signal, () => {
      char.send('CMSG_CHAR_SERVER_CONNECT', {
        'account id': account.accountId, 'login id1': account.id1, 'login id2': account.id2,
        'unused client protocol version': 1, sex: account.gender,
      });
      return char.waitFor(['SMSG_CHAR_LOGIN', 'SMSG_CHAR_LOGIN_ERROR']);
    });
    if (list.name !== 'SMSG_CHAR_LOGIN') throw new Error(t('error.noCharacters'));
    return { char, characters: list.records().map((r) => readCharacter(list, r.base)) };
  } catch (error) {
    char.close();
    throw error;
  }
}

/** Picks the character on the char server and goes into its map. Closes the char connection. */
async function enter(config, account, char, chosen, onProgress, signal = null) {
  let destination;
  try {
    checkpoint(signal);
    destination = await untilLeft(char, signal, () => {
      char.send('CMSG_CHAR_SELECT', { code: chosen.number });
      return char.waitFor(['SMSG_CHAR_MAP_INFO', 'SMSG_CHAR_LOGIN_ERROR', 'SMSG_CONNECTION_PROBLEM']);
    });
    if (destination.name !== 'SMSG_CHAR_MAP_INFO') throw new Error(t('error.enterCharacter'));
  } finally {
    char.close();
  }
  onProgress(t('session.entering'));
  const connection = await new Connection(config.bridge, destination.ip('ip'), destination.n('port'), 'map').open();
  if (signal && signal.aborted) {
    connection.close();
    checkpoint(signal);
  }
  connection.send('CMSG_MAP_SERVER_CONNECT', {
    'account id': account.accountId, 'char id': destination.n('char id'), 'login id1': account.id1,
    'client tick': Date.now() >>> 0, sex: account.gender,
  });
  const inside = await connection.waitFor(['SMSG_MAP_LOGIN_SUCCESS', 'SMSG_CONNECTION_PROBLEM']);
  if (inside.name !== 'SMSG_MAP_LOGIN_SUCCESS') {
    connection.close();
    if (inside.n('error code') === EARLIER_SESSION) throw new EarlierSession(t('session.earlierSession'));
    throw new Error(t('error.mapRejected'));
  }
  const pos = inside.pos1('pos');
  return {
    connection, accountId: account.accountId, character: chosen, account,
    mapName: destination.text('map name'), x: pos.x, y: pos.y,
  };
}

/**
 * An account's characters on the char server, while the person chooses (the character selection) or creates
 * one (the character creation): enter with one, create one, delete one. It keeps what it takes to log in again
 * when the char server closed the connection meanwhile (it does after five minutes of silence) or after a
 * refusal, without the person typing the password again.
 */
export class Characters {
  /** signal: an AbortSignal that aborts when the player leaves (see authenticateForm); none for no such end. */
  constructor(config, form, account, char, list, signal = null) {
    this.config = config;
    this.signal = signal;
    // {user, password, untested, found, world}: what it takes to log in again (see authenticateForm) and the
    // game world of the session (see settleGameWorld). The client keeps this same object as the session's
    // account once it enters the game, so a reconnection logs in with it and goes to the same game world.
    this.form = form;
    this.account = account;      // what the login server answered
    this.char = char;            // open connection to the char server, while it lasts
    this.list = list;            // the characters, as the char server lists them
  }

  /** The lowest character number no character holds, or -1 when the account is full. */
  freeNumber() {
    for (let n = 0; n < MAX_CHARACTERS; n++) if (!this.list.some((c) => c.number === n)) return n;
    return -1;
  }

  /** Logs in again if the char server closed the connection; the list is read again. */
  async _open(onProgress) {
    if (!this.char.closed) return;
    this.account = await this._authenticate(onProgress);
    const { char, characters } = await openCharServer(this.config, this.account, onProgress, this.signal);
    this.char = char;
    this.list = characters;
  }

  /** Logs in with the session's password or, if it is refused while others are untested, with those; the game
   *  world is the session's, with no question. */
  async _authenticate(onProgress) {
    const account = await authenticateForm(this.config, this.form, onProgress, this.signal);
    return settleGameWorld(account, this.form, null, this.signal);
  }

  /** Which password a login of this session found to work after a doubtful change ('new' or 'previous'), once;
   *  null when there is nothing to tell. */
  takeFound() {
    const found = this.form.found || null;
    this.form.found = null;
    return found;
  }

  /** Enters the game with a character of the list; returns what login() returns for it. */
  async enter(character, onProgress = () => {}) {
    for (let tries = 1; ; tries++) {
      await this._open(onProgress);
      const chosen = this.list.find((c) => c.id === character.id);
      if (!chosen) throw new Refusal(t('characters.gone', { name: character.name }));
      try {
        return await enter(this.config, this.account, this.char, chosen, onProgress, this.signal);
      } catch (error) {
        if (!(error instanceof EarlierSession) || tries >= EARLIER_SESSION_TRIES) throw error;
        onProgress(t('session.earlierSession'));
        await sleep(waits.earlierSession + Math.random() * 2000, this.signal);
      }
    }
  }

  /**
   * look: {name, hairStyle, hairColor, stats}. Creates a character in the lowest free character number and
   * enters the game with it; returns what login() returns. A refusal leaves everything ready for another try.
   *
   * No gender travels: tmwAthena's CMSG_CHAR_CREATE has no field for it (the Mana client asks for one and
   * drops it) and the server creates every character neutral, until a script of the game gives it another.
   */
  async create(look, onProgress = () => {}) {
    requireName(look.name);
    await this._open(onProgress);
    const number = this.freeNumber();
    if (number < 0) throw new Refusal(t('characters.full', { n: MAX_CHARACTERS }));
    onProgress(t('session.creatingCharacter'));
    this.char.send('CMSG_CHAR_CREATE', {
      'char name': look.name, stats: new Uint8Array(startingStats(look.stats)),
      slot: number, 'hair color': look.hairColor, 'hair style': look.hairStyle,
    });
    const created = await this.char.waitFor(['SMSG_CHAR_CREATE_SUCCEEDED', 'SMSG_CHAR_CREATE_FAILED']);
    if (created.name !== 'SMSG_CHAR_CREATE_SUCCEEDED') {
      const code = created.n('code');
      throw new Refusal(t(CREATE_ERRORS.includes(code) ? `error.createCharacter.${code}` : 'error.createCharacter'), code);
    }
    const chosen = readCharacter(created, created.def.fields['char select'][0]);
    this.list.push(chosen);
    return this.enter(chosen, onProgress);
  }

  /**
   * Deletes a character of the list. tmwAthena's CMSG_CHAR_DELETE carries an e-mail that the server no
   * longer reads (tmwa/src/char/char.cpp, case 0x68): it deletes any character of the account logged in, with
   * nothing else to check. The client sends none, and asks the person to type the name before calling this.
   */
  async delete(character, onProgress = () => {}) {
    await this._open(onProgress);
    if (!this.list.some((c) => c.id === character.id)) return;
    onProgress(t('characters.deleting', { name: character.name }));
    this.char.send('CMSG_CHAR_DELETE', { 'char id': character.id });
    const answer = await this.char.waitFor(['SMSG_CHAR_DELETE_SUCCEEDED', 'SMSG_CHAR_DELETE_FAILED']);
    if (answer.name !== 'SMSG_CHAR_DELETE_SUCCEEDED') throw new Refusal(t('characters.notDeleted', { name: character.name }));
    this.list = this.list.filter((c) => c.id !== character.id);
  }

  /**
   * Changes the account's password, as the Mana client does from its character selection: the char server
   * takes CMSG_CHAR_PASSWORD_CHANGE only from a connection it let in (tmwa/src/char/char.cpp, 0x61) and asks
   * the login server, which checks the current password. Once it is done, the session's password is the new
   * one: a later login of this session (the char server closed the connection, a reconnection) uses it.
   * Returns the words that tell it was changed; a refusal says why not. _open() may have read the list again.
   *
   * Without an answer to this request (none in time, or the connection closed) the server may have changed it
   * or not. The connection is closed, so that a late answer never reaches a later request, and a login finds
   * out: with the new password and, if it is refused, with the session's one (and with the current one typed,
   * when it differs). The one that works is kept and told; if none can be checked, the words say so, and the
   * next login tries both and tells which one works.
   *
   * An answer can also be another request's: the char server sends it to the first connection of the account
   * it finds, and the packet carries nothing that ties it to a request, so a change made at the same moment
   * from another connection of the same account (another tab) may answer this one. That is a known limit
   * (docs/deploying.md, "Known limits"); after any answer the session keeps the other password as untested, besides the
   * ones earlier answers left (up to MAX_UNTESTED), so a later login that finds its password refused tries them,
   * newest first, and says which one worked.
   */
  async changePassword(current, replacement, onProgress = () => {}) {
    if (!fitsPassword(current)) throw new Refusal(t('error.passwordLength'));
    if (!isNewPassword(replacement)) throw new Refusal(t('password.rules', { min: NEW_PASSWORD_MIN }));
    await this._open(onProgress);
    // An answer that waits on the connection is not this request's: a late one, or one that the char server
    // sent this connection for another of the account (it answers the first one of the account it finds).
    this.char.discard(['SMSG_CHAR_PASSWORD_RESPONSE']);
    onProgress(t('password.changing'));
    let answer;
    try {
      this.char.send('CMSG_CHAR_PASSWORD_CHANGE', { 'old pass': current, 'new pass': replacement });
      answer = await this.char.waitFor(['SMSG_CHAR_PASSWORD_RESPONSE'], waits.passwordAnswer);
    } catch {
      this.char.close();
      return this._findOutPassword(current, replacement, onProgress);
    }
    const status = answer.n('status');
    if (status !== PASSWORD_CHANGED) {
      // The refusal may be another tab's answer: this change may have been made. Its new password is one more
      // untested password; the earlier ones stay (MAX_UNTESTED).
      keepUntested(this.form, { password: replacement, which: 'new', tell: false });
      throw new Refusal(t(PASSWORD_REFUSALS.includes(status) ? `password.refused.${status}` : 'password.refused',
        { code: status, min: NEW_PASSWORD_MIN }), status);
    }
    const previous = this.form.password;
    this.form.password = replacement;
    keepUntested(this.form, { password: previous, which: 'previous', tell: false });
    return t('password.changed');
  }

  /** After a password change without an answer: which password logs in now (see changePassword). */
  async _findOutPassword(current, replacement, onProgress) {
    onProgress(t('password.checking'));
    const { user } = this.form;
    // The new one first; then the session's, which logged in last; then the one typed as current, if it differs
    // (a mistyped current password makes the server refuse the change, but it may not be the account's).
    const candidates = [...new Set([replacement, this.form.password, current])];
    let account = null;
    let works = null;
    for (const [index, candidate] of candidates.entries()) {
      if (index) await sleep(waits.loginSpacing, this.signal);
      try {
        account = await authenticate(this.config, user, candidate, false, () => {}, this.signal);
        works = candidate;
        break;
      } catch (error) {
        if (isCancelled(error)) throw error;
        if (!(error instanceof Refusal) || error.code !== WRONG_PASSWORD) break;    // it could not be checked
      }
    }
    if (!works) {
      keepUntested(this.form, { password: replacement, which: 'new', tell: true });
      throw new Refusal(t('password.unknown'));
    }
    this.form.password = works;
    // If the current one still works, the request may yet arrive late: the new one stays untested, so the next
    // login that finds the current one refused tries it. A login just showed which one the server has: the
    // earlier untested passwords are no longer needed.
    this.form.untested = works === replacement ? null : [{ password: replacement, which: 'new', tell: false }];
    try {
      this.account = await settleGameWorld(account, this.form, null, this.signal);
      const { char, characters } = await openCharServer(this.config, account, () => {}, this.signal);
      this.char = char;
      this.list = characters;
    } catch { /* the next action logs in again (_open) */ }
    if (works === replacement) return t('password.checkedChanged');
    throw new Refusal(t('password.checkedUnchanged'));
  }

  /** Leaves without entering. */
  cancel() { this.char.close(); }
}

/** Whether a text can be a character's name on this server (what it lets a character be called). */
export function isCharacterName(text) { return VALID_NAME.test(text); }

/** Whether the server takes a letter in a character's name. */
export function isNameLetter(letter) { return NAME_LETTER.test(letter); }

function requireName(name) {
  if (!VALID_NAME.test(name)) {
    throw new Refusal(t('error.characterName'));
  }
}

/**
 * config: {bridge, gameHost, gamePort}. form: {user, password, isNew}; with isNew the account is created.
 * options: {characterId}: enter with that character (a reconnection), or a refusal if the account no longer
 * has it; {choose: true}: never enter by itself; {signal}: an AbortSignal that aborts when the player leaves (goes
 * back to the login screen): then nothing more is sent, every wait ends at once, and Cancelled is thrown;
 * {beforeCharacters(account)}: called once the login server accepted the account and its game world is settled,
 * before the char server is asked for the characters; the login goes on when what it returns resolves (the
 * news notice). Only a login from the login screen gives one: a reconnection and a change of character never do.
 * {chooseGameWorld(worlds)}: asked, the first time a session meets a login server that lists several game worlds,
 * which one to enter (it resolves to one of `worlds`); the choice stays in form.world (see settleGameWorld).
 *
 * Returns {connection: Connection, accountId, character, account, mapName, x, y} when it enters the game:
 * with the character asked for, or with the only one of an account that has exactly one. Otherwise (no
 * character, several, or choose) returns {characters: Characters}, for the character selection or creation.
 */
export async function login(config, form, onProgress = () => {},
  { characterId = null, choose = false, signal = null, chooseGameWorld = null, beforeCharacters = null } = {}) {
  if (form.isNew) {
    // The user travels with the suffix _M or _F in a 24-byte field.
    if (!/^[\x21-\x7e]{4,21}$/.test(form.user)) {
      throw new Refusal(t('error.user'));
    }
    if (!isNewPassword(form.password)) {
      throw new Refusal(t('error.newPassword', { min: NEW_PASSWORD_MIN }));
    }
  } else if (!fitsPassword(form.password)) {
    // No account has a longer one: a password manager may hold one saved for another place.
    throw new Refusal(t('error.passwordLength'));
  }
  for (let tries = 1; ; tries++) {
    const account = await settleGameWorld(
      form.isNew && tries === 1 ? await authenticate(config, form.user, form.password, true, onProgress, signal)
        : await authenticateForm(config, form, onProgress, signal),
      form, chooseGameWorld, signal);
    // Between the login server and the char server, where the Mana client shows its updater window: only the
    // first time round, not when the login is made again for an earlier session.
    if (beforeCharacters && tries === 1) await untilAnswered(beforeCharacters(account), signal);
    const { char, characters } = await openCharServer(config, account, onProgress, signal);
    let chosen = null;
    if (characterId !== null) {
      chosen = characters.find((c) => c.id === characterId);
      if (!chosen) {
        char.close();
        throw new Refusal(t('reconnect.noCharacter'));
      }
    } else if (!choose && characters.length === 1) chosen = characters[0];
    if (!chosen) {
      const kept = { user: form.user, password: form.password, untested: form.untested || null, found: form.found || null,
        world: form.world };
      return { characters: new Characters(config, kept, account, char, characters, signal) };
    }
    try {
      return await enter(config, account, char, chosen, onProgress, signal);
    } catch (error) {
      if (!(error instanceof EarlierSession) || tries >= EARLIER_SESSION_TRIES) throw error;
      // The server still had this account in the game (a connection lost on the way); it has just let go of it.
      onProgress(t('session.earlierSession'));
      await sleep(waits.earlierSession + Math.random() * 2000, signal);   // never under the server's 5 s
    }
  }
}

/**
 * After the map server let the character go back (World.leaveForCharacterSelection), the char server takes the
 * session's login again, as the Mana client's change of character: returns {characters}. If it does not (the
 * map server did not answer, or the char server refused it), the account logs in again with form.
 * signal: as login()'s.
 */
export async function backToCharacters(config, form, account, onProgress = () => {}, signal = null) {
  if (account) {
    try {
      const { char, characters } = await openCharServer(config, account, onProgress, signal);
      return { characters: new Characters(config, form, account, char, characters, signal) };
    } catch (error) {
      if (isCancelled(error)) throw error;
      /* the char server did not take it: a login of its own */
    }
  }
  return login(config, form, onProgress, { choose: true, signal });
}
