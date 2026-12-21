// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The client's game state: the map, the beings in view, the floor items, the inventory, and what the player asked
// to do. Turns the map server's packets into changes to that state, and the player's actions into packets.
import { buildPos1 } from './net.js';
import { TILE } from './map.js';
import { loadSprite, Sprite } from './sprites.js';
import { t } from './texts.js';
import { isCharacterName } from './session.js';
import { Trade } from './trade.js';
import { Storage } from './storage.js';
import { Party } from './party.js';
import { Skills } from './skills.js';
import { plainText } from './text-codes.js';
import { log } from './diagnostics.js';

const DEFAULT_WALK_SPEED = 150;  // ms per tile (tmwa/src/mmo/consts.hpp, DEFAULT_WALK_SPEED)
// A walk asked for again a tile ahead (the arrows) is answered as the step ends: one that comes this soon after
// goes on with no stop shown, its time walked too.
const WALK_ON_MS = 120;
const ANIMATION_MAX_MS = 100;    // the most a sprite's animation moves on in one update
const MAX_PATH_LEG = 40;       // the server accepts paths of up to 48 steps (MAX_WALKPATH)
// How long a leg waits for the server's answer before it is asked again, and then given up: at least LEG_ANSWER_MS,
// and three round trips (the pings measure it) and a diagonal step more on a slow connection (the server answers
// a new destination taken while walking when its step ends, pc_walktoxy). tmwAthena never answers a walk it
// refuses; since the client asks only for legs its own search takes, no answer is slowness, said by nothing.
const LEG_ANSWER_MS = 800;
const GIVEN_UP_KEPT_MS = 15000; // an answer this late to a leg given up still brings the walk on
const PING_SAMPLE_MOST = 5000;  // ms: a round trip counted as no more than this (a stall, not the link)
const PING_SPACING_MS = 300;    // the least time between two pings: over the server's 100 ms with a margin (party.js)
const PING_LOST_MS = 15000;     // a ping not answered in this long is taken for lost, and another may go
// After asking the map server to go back to the character selection (CMSG_PLAYER_REBOOT 1), how long to wait for
// its yes (SMSG_CHAR_SWITCH_RESPONSE) or no (SMSG_MAP_QUIT_RESPONSE: the player acted a moment ago).
const SWITCH_WAIT_MS = 5000;
// Why the shopkeeper refused (the fail of SMSG_NPC_BUY_RESPONSE and SMSG_NPC_SELL_RESPONSE: tmwa/src/map/npc.cpp,
// npc_buylist and npc_selllist, sent by clif.cpp's clif_parse_NpcBuyListSend and clif_parse_NpcSellListSend).
// Buying: 1 the coins do not pay it, 2 too heavy (or a stack would pass 30000), 3 no free slot for it, or the
// shopkeeper is out of reach or does not sell that item, 4 while trading. Selling: 1 the slot or the amount is
// wrong, or the shopkeeper is out of reach, 2 while trading, 3 an item no shopkeeper takes. Any other: the text
// of a purchase or a sale refused.
const BUY_REFUSALS = { 1: 'shop.refused.coins', 2: 'shop.refused.weight', 3: 'shop.refused.room', 4: 'shop.refused.trading' };
const SELL_REFUSALS = { 1: 'shop.refused.sell', 2: 'shop.refused.trading', 3: 'shop.refused.unsellable' };
// tmwAthena's inventory: MAX_INVENTORY slots (tmwa/src/mmo/consts.hpp), as the Mana client's InventoryHandler,
// and MAX_AMOUNT, the most one stack holds (a purchase past it is refused with the code 2, pc_checkadditem).
export const INVENTORY_SLOTS = 100;
export const MAX_STACK = 30000;
// Why the server could not put a floor item in the bag (tmwa/src/mmo/clif.t.hpp, PickupFail; the Mana client's
// LocalPlayer::pickedUp): 1 the item is gone, 2 too heavy, 3 too far (this server never sends it), 4 the bag is
// full, 5 the stack would be too big, 6 it is still another player's loot. The code is part of the text key
// ('notice.pickUp.1' to '.6'); any other gets 'notice.cannotPickUp'.
const PICKUP_FAILURES = [1, 2, 3, 4, 5, 6];
const PICKUP_ANSWER_WAIT = 5000;     // ms after which a pick-up asked is taken as one the server will not answer
// The server tells what a pick-up brought (SMSG_PLAYER_INVENTORY_ADD, pc_additem) just before its yes to the
// pick-up (SMSG_BEING_ACTION 1, clif_takeitem; pc.cpp, pc_takeitem): the notice of what came waits this long for
// that yes, which may show the pick-up another way (the pick-up flight) and then no notice.
const PICKUP_YES_WAIT = 400;
// SMSG_PLAYER_ARROW_MESSAGE (tmwa/src/map/clif.cpp, clif_arrow_fail): 0 a bow attacked with no arrows equipped
// (battle.cpp; the blow does nothing, and the server keeps trying at every attack), 3 arrows were equipped
// (pc.cpp, pc_equipitem). The code is part of the text key ('notice.arrows.0', '.3'). The Mana client tells only 0.
const ARROW_NO_ARROWS = 0;
const ARROW_MESSAGES = [0, 3];

/** A record of two 16-bit numbers, like the ones in the buy and sell lists. */
function uint16Pair(a, b) {
  const bytes = new Uint8Array(4);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, a, true);
  view.setUint16(2, b, true);
  return bytes;
}
const CONTINUOUS_ATTACK = 7;   // tmwa/src/mmo/clif.t.hpp, DamageType::CONTINUOUS
const HIT = 0;                 // DamageType::HIT
const CRITICAL = 10;           // DamageType::CRITICAL
const DODGE = 11;              // DamageType::FLEE2: the struck player's lucky dodge (battle.cpp), always 0 damage
// The floating text of a blow tells its kind by its color, as the Mana client does (being.cpp, takeDamage; colors
// from resources/userpalette.cpp): the colors are the theme's (--damage-*, read by js/theme.js), where a
// critical and a dodge are "rainbow", which cycles through the hues while it shows, as Mana's critical does.
// Stat types: the character values the server reports (tmwa/src/mmo/clif.t.hpp, enum SP).
const SP = { SPEED: 0, EXPERIENCE: 1, JOB_EXPERIENCE: 2, HP: 5, MAX_HP: 6, MP: 7, MAX_MP: 8, STAT_POINTS: 9,
  LEVEL: 11, SKILL_POINTS: 12, COINS: 20, NEXT_EXPERIENCE: 22, NEXT_JOB_EXPERIENCE: 23, WEIGHT: 24, MAX_WEIGHT: 25,
  ATTACK: 41, DEFENSE: 45, ACCURACY: 49, EVASION: 50, CRITICAL: 52, JOB_LEVEL: 55 };
// The six stats, in the server's order: their number (13 to 18) and the number of their cost (32 to 37).
export const STATS = ['strength', 'agility', 'vitality', 'intelligence', 'dexterity', 'luck'];
const SP_STAT = 13;
const SP_STAT_COST = 32;
const EFFECT_LEVEL_UP = 0;     // numbers in effects.xml: level up, hit and critical hit (the ones the Mana
const EFFECT_HIT = 26;         // client uses when the weapon does not bring its own)
const EFFECT_CRITICAL = 28;
// The degrees a monster attack's attack effect is turned by, for where its attacker faces (being.cpp setAction).
const ATTACK_EFFECT_ROTATION = { down: 0, left: 90, up: 180, right: 270 };
// The longest an attack action plays, and how long one that never moves on by itself (a single frame, frames of no
// delay) does: the Mana client's attack speed by default (being.h, mAttackSpeed).
const ATTACK_MAX_MS = 3000;
const ATTACK_STILL_MS = 350;
const SIT = 2;                 // actions of CMSG_PLAYER_CHANGE_ACT and types of SMSG_BEING_ACTION
const STAND = 3;
const BUTTON_REACH = 12;       // tiles within which "attack the nearest" and "pick up what is near" look
// How long a monster's blow on the local player makes it an attacker, one attacking it now: more than the slowest
// monster of The Mana World waits between two blows (4 s), so that one between its blows still counts.
const ATTACKER_MS = 5000;
// How far beyond the local player's attack range an attacker may be for keep fighting to go for it: one hitting it
// now stands that near; one farther away is one the player walked away from, and it never runs back to it.
const ATTACKER_REACH = 2;
// How long after the last blow the local player gave or took combat lasts: the time that makes a monster an
// attacker, so that combat does not end between two blows of the slowest monster.
const COMBAT_MS = ATTACKER_MS;
// The flag of a player's opt2 that the server keeps set while a usable item's HP is still being given
// (tmwa/src/mmo/clif.t.hpp, Opt2::_heal; skill.cpp, skill_update_heal_animation).
const OPT2_ITEM_HEALING = 0x0100;
// Speech over a being's head: the Mana client keeps it 5 s (src/being.h, setSpeech) and never more than 10 s
// (SPEECH_MAX_TIME). Here a long text earns extra time up to that maximum, and is cut with an ellipsis.
const SPEECH_TIME = 5000;
const SPEECH_MAX_TIME = 10000;
const SPEECH_TIME_PER_LETTER = 60;   // ms added for each letter beyond SPEECH_QUICK_READ
const SPEECH_QUICK_READ = 30;
const SPEECH_MAX_LENGTH = 120;       // letters
const CHAT_HISTORY = 256;      // chat lines kept (the Mana client's default chatLogLength)
const CHAT_LETTERS = 200;      // the longest line the client sends, in letters (the chat field's own length)
export const CHAT_MAX_LINE = 255;   // tmwAthena's chat_maxline unless the server sets another (game.json chatMaxLine)
const MAX_NAME_BYTES = 23;     // a character name travels in 24 bytes, the last one a null
// The server's answer to a whisper (tmwa/src/map/clif.cpp, clif_wis_end): 0 delivered, 1 the recipient is not
// online (or does not exist), 2 the recipient ignores the sender. A failure's code is part of the text key
// ('chat.whisper.1', '.2'). This server never sends 2: it kept the code but no longer has ignore lists.
const WHISPER_ANSWERS = [1, 2];
const WHISPER_ANSWER_WAIT = 10000;   // ms after which a whisper is taken as one the server dropped unanswered
const SERVER_NAME = 'Server';  // who the server's own whispers come from (tmwa/src/char/globals.cpp)
// First letters of the orders other clients hide in chat (ManaPlus); the Mana client drops those lines too.
const HIDDEN_ORDER = '\u0082';
const FIRST_ACCOUNT_ID = 2000000;  // tmwa/src/login/login.hpp, START_ACCOUNT_NUM
const PLAYER_NAMES_KEPT = 500;
// Keeping an eye on the connection. The server answers every CMSG_MAP_PING at once (clif_parse_TickSend), so a
// connection that brings nothing for a while is asked, and one that does not answer that either is lost. A page
// that comes back from the background asks at once (probe()). The browser alone can take minutes to notice a
// network that is gone.
const PING_EVERY = 10000;      // ms between pings
const SILENCE_MS = 25000;      // ms without a byte after which the connection is asked whether it is there
const PROBE_MS = 5000;         // ms the server has to answer that question
// The world's own waits, in ms: combat (COMBAT_MS, and with it what makes a monster an attacker, ATTACKER_MS) and
// probe (PROBE_MS). Tests shorten them (setWorldWaits).
const WAITS = { combat: COMBAT_MS, probe: PROBE_MS };
let waits = { ...WAITS };

/** For tests: other waits than the world's own ({combat, probe}, ms); with nothing, its own again. */
export function setWorldWaits(other) { waits = { ...WAITS, ...(other || {}) }; }

/** The world's waits as they are now ({combat, probe}, ms). */
export function worldWaits() { return { ...waits }; }
// SMSG_CONNECTION_PROBLEM during play: another session took the account (2: someone entered with it; 8: a
// duplicated login). Coming back by itself would throw that other session out in turn, and so on.
const TAKEN_OVER = [2, 8];
// Emotes: the server takes one a second from each player (its flood rate for CMSG_PLAYER_EMOTE, clif.cpp) and
// drops the rest; the client sends no more than that. The emote travels as its id + 1 (0 is no emote), as the
// Mana client sends it (net/tmwa/playerhandler.cpp, emote). The Mana client shows it for the life of its
// effect's particle (150 steps of 10 ms in the base's graphics/emotes/*.xml).
const EMOTE_EVERY_MS = 1100;
// The status effect the server starts while a player carries half of its maximum weight or more
// (tmwa/src/mmo/skill.t.hpp, SC_WEIGHT50; pc.cpp, pc_checkweighticon).
const SC_WEIGHT50 = 35;
const ATTACKED_TOLD_EVERY_MS = 10000;   // how often another player's blows on the local player are told, per attacker
export const EMOTE_MS = 1500;
const NAME_WAIT_MS = 1000;        // the longest a text waits for the name of a monster it links to
const LAYER_BOX = {};            // where Being.boundsInto reads each sprite's box

/** A script's or the server's text without its text codes, read as the Mana client reads a row
 *  (text-codes.js): no "##" code, a link as its label or, with the client `data`, as the name of the item or
 *  monster it stands for. For where codes are not painted: an NPC's line and its speech bubble, announcements,
 *  the server's lines, the options of a choice. */
export function cleanText(text, data = null) {
  return plainText(text, data ? { link: (target) => data.linkName(target) } : {});
}

/** What a player typed, with only what is surely a code taken out (text-codes.js, `typed`): a color or bold
 *  code ("##" and a digit or a letter) and a link to an item or a monster ("@@", maybe "m", and its number),
 *  shown by its label or the name it stands for. "##" on its own, or before anything else, is what the player
 *  wrote: "what does ## mean?" stays whole. */
export function cleanTyped(text, data = null) {
  return plainText(text, { typed: true, link: (target) => (data ? data.linkName(target) : '') });
}

// The kinds of chat line a player typed: said nearby (by another or by the local player), whispered either
// way, said in the party chat. The others are a script's or the server's.
export const TYPED_KINDS = new Set(['player', 'local', 'whisper', 'whisperSent', 'party']);

/** The chat tab a line goes to (the Mana client's tabs, chatwindow.cpp): 'general', 'party', or the whisper
 *  tab of a player, 'whisper:' and its name in lower case (names are compared without regard to case). */
export function whisperTab(name) { return `whisper:${String(name).toLowerCase()}`; }

/** The tiles between two beings as tmwAthena measures attack range (the larger of the two distances, the steps of
 *  a walk across open ground), on the tiles the client has them on; null when either is unknown. */
function tileDistance(a, b) {
  if (!a || !b) return null;
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

function direction(dx, dy, current) {
  if (dy > 0 && dx === 0) return 'down';
  if (dy < 0 && dx === 0) return 'up';
  if (dx < 0) return 'left';
  if (dx > 0) return 'right';
  return current;
}

/**
 * Whether a player packet (SMSG_PLAYER_UPDATE_1/2, SMSG_PLAYER_MOVE) describes an administrator. tmwAthena fills
 * "gm bits" with the GM level a player may show (GmLevel::get_public_word: 1, 99 or a multiple of 10; 0 for a
 * player) for a client of version 8 or more, as this one, and for an older one with 0x80 when that level is 60
 * or 99 and above, else 0 (tmwa/src/map/clif.cpp, clif_set0078_main_1d8). The Mana client tests only 0x80
 * (net/tmwa/beinghandler.cpp), which no public level has: the server's own rule for old clients counts here, so
 * every other level the server shows (1, and the multiples of 10 below 99 but 60) is not an administrator.
 */
function isAdministrator(p) {
  const level = p.n('gm bits');
  return level === 60 || level >= 99;     // 0x80 from a server that takes this client for an old one, too
}

/** The kind of a blow's floating text (a name of js/theme.js's damage colors), in the Mana client's order of precedence. */
function damageKind(type, damage, byLocalPlayer, onMonster) {
  if (type === DODGE) return 'dodge';
  if (type === CRITICAL) return 'critical';
  if (damage <= 0) return byLocalPlayer ? 'missByLocalPlayer' : 'miss';
  if (onMonster) return byLocalPlayer ? 'hitByLocalPlayer' : 'hitByOther';
  return 'hitOnPlayer';
}

const DIRECTIONS = ['down', 'down', 'left', 'up', 'up', 'up', 'right', 'down'];  // protocol direction (0-7)
// Directions as bits, in CMSG_PLAYER_CHANGE_DIR and SMSG_BEING_CHANGE_DIRECTION ("client dir": 1 down, 2 left,
// 4 up, 8 right; a diagonal sets two, tmwa/src/map/clif.cpp clif_parse_ChangeDir). A diagonal is drawn facing up
// or down, as with DIRECTIONS.
const DIRECTION_BITS = { down: 1, left: 2, up: 4, right: 8 };
function directionOfBits(bits) {
  if (bits & DIRECTION_BITS.down) return 'down';
  if (bits & DIRECTION_BITS.up) return 'up';
  if (bits & DIRECTION_BITS.left) return 'left';
  if (bits & DIRECTION_BITS.right) return 'right';
  return null;
}

// What a player wears, in the order it is drawn over the body (the Mana client's: src/being.h, the SPRITE_*
// enum). 'head' is not an item: it is the hair style, which in this data carries the head.
const EQUIPMENT_SLOTS = ['shoes', 'legs', 'torso', 'misc1', 'misc2', 'head', 'hat', 'cape', 'gloves', 'weapon',
  'shield'];
// Where an item is worn (tmwa/src/mmo/enums.hpp, enum EPOS): bit -> equipment slot.
const EQUIP_POSITIONS = [[0x0001, 'legs'], [0x0002, 'weapon'], [0x0004, 'gloves'], [0x0008, 'cape'],
  [0x0010, 'misc1'], [0x0020, 'shield'], [0x0040, 'shoes'], [0x0080, 'misc2'], [0x0100, 'hat'], [0x0200, 'torso']];
const AMMO_POSITION = 0x8000;
// Look change the server reports (tmwa/src/mmo/clif.t.hpp, enum LOOK): type -> equipment slot.
const LOOK_SLOTS = { 3: 'legs', 4: 'hat', 5: 'torso', 8: 'shield', 9: 'shoes', 10: 'gloves', 11: 'cape',
  12: 'misc1', 13: 'misc2' };
const LOOK_HAIR_STYLE = 1, LOOK_WEAPON = 2, LOOK_HAIR_COLOR = 6;
const ITEM_TYPE_USE = 0;       // tmwa/src/mmo/clif.t.hpp, ItemType::USE
// What the server writes in the chat when it refuses a drop (clif.cpp, clif_parse_DropItem), in English: the item
// is one it does not let go of (ItemMode::NO_DROP, which it never tells ahead), the map takes no drops, or the
// player is busy. The first is always said in the client's words; the others are lines of chat as they come.
// The server answers nothing to a drop while trading or with the storage open, of a slot it holds empty, or that
// comes within 50 ms of the one before (pc_dropitem, clif_check_packet_flood), and an answer may come however
// late: which drop a refusal answers is known only when the drops that wait are all of one item.
const NOT_DROPPABLE = "This item can't be dropped.";
const DROP_REFUSALS = ["Can't drop items here.", "Can't drop items right now."];
const DROPS_WAITING_MOST = 8;  // drops asked for kept as waiting for an answer; with more, no refusal tells its item
// The server drops, without a word, a request for a shop's list (CMSG_NPC_BUY_SELL_REQUEST) that comes within
// 100 ms of the one before, by a clock that may be as old as its last event (clif_check_packet_flood): the shop
// opens asking for what it sells, and a press on its other tab right then would do nothing. With the margin
// trade.js explains.
const SHOP_LIST_EVERY_MS = 300;
const EQUIP_ANSWER_MS = 3000;  // how long an equip or unequip waits for the server's answer before another may go
const EQUIP_SETTLE_MS = 350;   // and after the answer, before another request of the same slot
// A purchase or a sale is pending until the server's answer (it answers every one, in order:
// clif_parse_NpcBuyListSend and clif_parse_NpcSellListSend), and for a moment after it, so that the second tap
// of a double tap asks nothing. One not answered in SHOP_ANSWER_MS is given up; its answer, if it comes later,
// is still its own (World._shopAsked), not the next request's.
const SHOP_ANSWER_MS = 5000;
const SHOP_SETTLE_MS = 350;

export class Being {
  constructor(id, type, species, x, y) {
    this.id = id;
    this.type = type;          // 'player' | 'npc' | 'monster'
    this.species = species;
    this.name = '';
    this.speed = DEFAULT_WALK_SPEED;
    this.dir = 'down';
    this.sprite = null;        // the body: it rules the action, direction and size
    this.extras = [];          // sprites drawn on top with the same action (clothes, head, weapon)
    this.attackAction = null;  // the attack action of its last blow, which plays until it ends
    this.attackMs = 0;         // how long it has played, and how long it may (attackUntil)
    this.attackUntil = 0;
    this.look = {};            // equipment slot -> id of the item worn (players only)
    this.dead = false;
    this.sitting = false;
    this.hp = 0;               // of a monster: the last the server reported, minus the hits seen
    this.maxHp = 0;
    this.level = 0;            // of another player, as its packets say (0 when the server hides it)
    this.party = '';           // of a player in a party, when the server tells it (SMSG_PLAYER_GUILD_PARTY_INFO)
    this.statusEffects = new Set();   // ids of the status effects it has now (status-effects.xml)
    this.removeAt = 0;
    this.speech = null;        // what it is saying: {text, since, duration}
    this.emote = null;         // the emote it shows: {id, since}
    this.path = [];
    this.step = null;
    this.idle = Infinity;      // ms since its last step ended (Infinity: put in place, never walked since)
    this.walksOn = false;      // the local player: a walk that goes on as a step ends shows no stop (follow)
    this.placeAt(x, y);
  }

  /** Puts a text over the being's head for a while (the Mana client's Being::setSpeech). */
  say(text) {
    const letters = Array.from(text);
    const shown = letters.length > SPEECH_MAX_LENGTH
      ? `${letters.slice(0, SPEECH_MAX_LENGTH - 1).join('').trimEnd()}…` : text;
    const extra = Math.max(0, letters.length - SPEECH_QUICK_READ) * SPEECH_TIME_PER_LETTER;
    this.speech = { text: shown, since: performance.now(), duration: Math.min(SPEECH_MAX_TIME, SPEECH_TIME + extra) };
  }

  /** The speech still showing, or null. */
  currentSpeech(now = performance.now()) {
    return this.speech && now - this.speech.since < this.speech.duration ? this.speech : null;
  }

  placeAt(x, y) {
    this.x = x;
    this.y = y;
    this.px = x * TILE + TILE / 2;
    this.py = (y + 1) * TILE;
    this.path = [];
    this.step = null;
    this.idle = Infinity;
  }

  /** Tile where the being will be when it finishes the step it is taking. */
  tile() { return this.step ? this.step.to : { x: this.x, y: this.y }; }

  isMoving() { return this.step !== null; }

  follow(path) {
    this.path = path;
    if (this.step) return;
    this._nextStep(0);
    // The local player's walk that goes on right after the last step ended (the arrows ask for the next tile as
    // a step begins, answered as it ends): the walk shows no stop, and the time it waited is made up over this
    // step, shortened by it (to half at most), not in one jump.
    if (this.walksOn && this.step && this.idle < WALK_ON_MS) {
      this.step.duration = Math.max(this.step.duration / 2, this.step.duration - this.idle);
    }
  }

  _nextStep(leftover) {
    const to = this.path.shift();
    if (!to) { this.step = null; return; }
    const dx = to.x - this.x, dy = to.y - this.y;
    // The server charges diagonals at 14/10 of a straight step (tmwa/src/map/pc.cpp, calc_next_walk_step).
    this.step = { from: { x: this.x, y: this.y }, to, t: leftover, duration: this.speed * (dx && dy ? 1.4 : 1) };
    this.dir = direction(dx, dy, this.dir);
  }

  /** ms: the time since the last update, all of it, also after a stall: the walk catches up with it. */
  update(ms) {
    if (!this.step) this.idle += ms;
    if (this.step) {
      this.step.t += ms;
      while (this.step && this.step.t >= this.step.duration) {
        const leftover = this.step.t - this.step.duration;
        this.x = this.step.to.x;
        this.y = this.step.to.y;
        this._nextStep(leftover);
        if (!this.step) this.idle = leftover;
      }
      if (this.step) {
        const f = this.step.t / this.step.duration;
        this.px = (this.step.from.x + (this.step.to.x - this.step.from.x) * f) * TILE + TILE / 2;
        this.py = (this.step.from.y + (this.step.to.y - this.step.from.y) * f + 1) * TILE;
      } else {
        this.px = this.x * TILE + TILE / 2;
        this.py = (this.y + 1) * TILE;
      }
    }
    if (this.sprite) {
      // An attack plays until its animation ends, one pass of it if it repeats, ATTACK_MAX_MS at most, and
      // ATTACK_STILL_MS when it never moves on by itself; drawn as standing (a sprite with neither the action
      // nor an attack), it is over at once. Then the being stands, facing wherever it was told meanwhile.
      if (this.attackAction !== null) this.attackMs += ms;
      const attacking = this.attackAction !== null && this.sprite.action === this.attackAction && this.sprite.attack
        && !this.sprite.finished && this.attackMs < this.attackUntil
        && this.sprite.shown !== 'stand' && this.sprite.shown !== 'default';
      if (this.attackAction !== null && !attacking) this.attackAction = null;
      if (this.dead) this.sprite.play('dead', this.dir);
      else if (this.step || (this.walksOn && this.idle < WALK_ON_MS)) this.sprite.play('walk', this.dir);
      else if (this.sitting) this.sprite.play('sit', this.dir);
      else if (!attacking) this.sprite.play('stand', this.dir);
      // An animation does not need to catch up with a stall: it goes on from where it was.
      const shown = Math.min(ms, ANIMATION_MAX_MS);
      this.sprite.update(shown);
      for (const layer of this.extras) {
        layer.play(this.sprite.action, this.sprite.dir, this.sprite.attack);
        layer.update(shown);
      }
    }
  }

  /** action: its attack action: the worn weapon's ('attack_bow', 'attack_chop'…), a monster attack's, or 'attack'.
   *  Any name a sprite file gives an action may be one, not only those that start with 'attack'. */
  playAttack(action = 'attack') {
    if (!this.sprite) return;
    this.attackAction = action;
    this.sprite.restart(action, this.dir, true);
    for (const layer of this.extras) layer.restart(action, this.dir, true);
    const pass = this.sprite.passMs();
    this.attackMs = 0;
    this.attackUntil = pass > 0 ? Math.min(pass, ATTACK_MAX_MS) : ATTACK_STILL_MS;
  }

  draw(ctx) {
    this.sprite.draw(ctx, this.px, this.py);
    for (const layer of this.extras) layer.draw(ctx, this.px, this.py);
  }

  /** The box all its sprites take up now, relative to (px, py), written into `out`: {x, y, width, height}.
   *  It makes no object: the covered beings ask it of every being in view, every frame. */
  boundsInto(out) {
    this.sprite.boundsInto(out);
    let left = out.x, top = out.y, right = out.x + out.width, bottom = out.y + out.height;
    for (let i = 0; i < this.extras.length; i++) {
      const b = this.extras[i].boundsInto(LAYER_BOX);
      if (b.x < left) left = b.x;
      if (b.y < top) top = b.y;
      if (b.x + b.width > right) right = b.x + b.width;
      if (b.y + b.height > bottom) bottom = b.y + b.height;
    }
    out.x = left; out.y = top; out.width = right - left; out.height = bottom - top;
    return out;
  }
  /** Its drawing top: how high above (px, py) the highest pixel any of its sprites paints in any frame of their
   *  actions but dead reaches, in map pixels (negative upwards), whichever sprite comes first; a tile's height
   *  when it draws nothing. */
  drawingTop() {
    let top = this.sprite ? this.sprite.drawingTop() : null;
    for (let i = 0; i < this.extras.length; i++) {
      const t = this.extras[i].drawingTop();
      if (t !== null && (top === null || t < top)) top = t;
    }
    return top ?? -TILE;
  }

  /** The box the painted pixels of all its sprites take up in every frame of these actions (['stand', 'walk']),
   *  relative to (px, py) in map pixels: {left, top, right, bottom}; null when it paints nothing in them. */
  paintedBox(actions) {
    let box = null;
    for (const sprite of [this.sprite, ...this.extras]) {
      const b = sprite ? sprite.paintedBox(actions) : null;
      if (!b) continue;
      box = box ? { left: Math.min(box.left, b.left), top: Math.min(box.top, b.top), right: Math.max(box.right, b.right),
        bottom: Math.max(box.bottom, b.bottom) } : { ...b };
    }
    return box;
  }

  /** How far sideways from px any of its sprites reaches in any frame of their actions but dead (map pixels); half
   *  a tile when it draws nothing. */
  drawingHalfWidth() {
    let half = null;
    for (const sprite of [this.sprite, ...this.extras]) {
      const h = sprite ? sprite.drawingHalfWidth() : null;
      if (h !== null && (half === null || h > half)) half = h;
    }
    return half ?? TILE / 2;
  }
}

/**
 * What each equipment slot of a player shows, by slot: an item id, a hair style as its negative (-N, as the Mana
 * client numbers hair), or 0 for nothing. A worn piece can hide or change another (the <replace> of its item,
 * which may hold for one direction only, or for the dead): the Mana client's Being::updatePlayerSprites, in its
 * order. Each worn piece applies its replacements, in the order of the slots, to what the others left; within
 * one, every {from, to} in turn (no from: any piece). The body is not an item here, and replacements that face a
 * diagonal never apply, since beings face four ways.
 *
 * The Mana client also applies the replacements of the hair and of the race (body) as wearers. No hair item of
 * the base data (items/hairsprite) carries a <replace>; the only race one that does is -106, Undead
 * (items/racesprite), and this client draws every player with the body -100 and no race. So neither is a
 * wearer here; a game whose hair items carry replacements, or a client that draws races, needs them added.
 */
export function shownLook(being, data) {
  const shown = {};
  for (const slot of EQUIPMENT_SLOTS) {
    shown[slot] = slot === 'head' ? (being.hairStyle ? -being.hairStyle : 0) : being.look[slot] || 0;
  }
  const facing = being.dead ? 'dead' : being.dir;
  for (const slot of EQUIPMENT_SLOTS) {
    const worn = slot === 'head' ? 0 : being.look[slot];
    if (!worn) continue;
    for (const replacement of data.item(worn).replacements || []) {
      if (replacement.direction !== 'all' && replacement.direction !== facing) continue;
      for (const target of replacement.slot === 'all' ? EQUIPMENT_SLOTS : [replacement.slot]) {
        if (!replacement.items.length) { shown[target] = 0; continue; }
        for (const { from, to } of replacement.items) if (!from || shown[target] === from) shown[target] = to;
      }
    }
  }
  return shown;
}

/**
 * What decides how a being looks; if it changes, the being has to be dressed again. World.update asks it for every
 * player at every frame: shownLook runs again only when what it depends on (direction, dead, gender, hair, what
 * is worn) changed.
 */
function lookSignature(being, data) {
  if (being.type !== 'player') return '';
  const inputs = [being.dir, being.dead, being.gender, being.hairColor, being.hairStyle,
    ...EQUIPMENT_SLOTS.map((slot) => being.look[slot] || 0)].join();
  if (being.signatureInputs !== inputs) {
    const shown = shownLook(being, data);
    being.signatureInputs = inputs;
    being.signature = [being.gender, being.hairColor, ...EQUIPMENT_SLOTS.map((slot) => shown[slot])].join();
  }
  return being.signature;
}

/**
 * Gives a being its sprites. A player: the body, the head with its hair style and what it wears. An NPC or a
 * monster: every sprite its class has in the client data, in that order, each with its own dye and variant;
 * the first one is its body. Used for the beings of the map and for the preview of a look that no character
 * wears yet. Returns whether it gave the being its sprites: false when there was nothing to draw it with, or when
 * another dressing began while this one loaded (the being changed clothes again), which then gives them.
 */
export async function dressBeing(being, data, resources) {
  let listed;      // [{reference, variant}…]: the body first
  if (being.type === 'player') listed = [{ reference: data.playerSprite(being.gender) }];
  else if (being.type === 'npc') listed = await data.npcSprites(being.species);
  else listed = (await data.monsterInfo(being.species))?.sprites || [];
  const reference = listed[0]?.reference;
  if (!reference) return false;
  const signature = lookSignature(being, data);
  being.dressedAs = signature;
  const load = async (ref, variant = 0) => {
    if (!ref) return null;
    try {
      return new Sprite(await loadSprite(resources, ref, variant));
    } catch (e) {
      console.warn(`no sprite ${ref}: ${e.message}`);
      return null;
    }
  };
  // The body is kept while only the clothes change; another gender is another body.
  const body = being.sprite && being.bodyReference === reference
    ? being.sprite : await load(reference, listed[0].variant);
  let extras;
  let pieces = [];
  if (being.type === 'player') {
    const shown = shownLook(being, data);
    pieces = await Promise.all(EQUIPMENT_SLOTS.map((slot) => data.pieceSprite(shown[slot], being.hairColor, being.gender)));
    extras = await Promise.all(pieces.map((piece) => load(piece)));
  } else {
    extras = await Promise.all(listed.slice(1).map((sprite) => load(sprite.reference, sprite.variant)));
  }
  if (being.dressedAs !== signature) return false;   // while it loaded, the being changed clothes again
  being.sprite = body;
  being.bodyReference = reference;
  being.extras = extras.filter(Boolean);
  // The hat's sprite, for whoever frames the head under it (the face).
  being.hatSprite = being.type === 'player' ? extras[EQUIPMENT_SLOTS.indexOf('hat')] || null : null;
  // What is drawn, for whoever asks (the test API): the body's sprite and each slot's, as the data names them.
  if (being.type === 'player') {
    being.drawn = { body: body ? reference : null,
      pieces: Object.fromEntries(EQUIPMENT_SLOTS.map((slot, i) => [slot, extras[i] && pieces[i]]).filter(([, piece]) => piece)) };
  }
  // The new sprites join the body's current animation frame.
  if (body) for (const layer of being.extras) layer.syncWith(body);
  return true;
}

/** An NPC's name as it is shown, as the Mana client shows it (being.cpp, Being::setName): up to its first #, the
 *  rest only telling the server's NPCs apart; none for a name that starts with #. tmwAthena cuts it itself before
 *  sending it (clif.cpp, the name answer; battle_get_name), a server that does not is cut here. */
export function npcName(name) {
  const hash = name.indexOf('#');
  return (hash < 0 ? name : name.slice(0, hash)).trim();
}

export class World {
  /**
   * session: what login() returns. events: functions that tell the interface:
   *   dialog({type: 'text' | 'next' | 'choice' | 'close', speaker, text, options}), change(), notice(text),
   *   chat(line) for a new line of the chat history (null when the history changed in another way),
   *   announcement(line) for an announcement (also given to chat()),
   *   online(players), died(), mapChange(name, x, y), disconnected({takenOver, code}) when the connection is
   *   lost (takenOver: the server said another session took the account; code: the server's, if it gave one),
   *   trade() when the trade or its request changed (world.trade.current),
   *   storage() when the storage opened, closed or changed (world.storage),
   *   party() when the party, its invitation or its creation changed (world.party), partyHp() when only the
   *   HP of a party member did, partyEnded() when the local player left the party or was taken out of it,
   *   partyNaming() when the player asks to type a name for a party
   */
  constructor({ resources, data, map, session, events, trading = true, chatMaxLine = CHAT_MAX_LINE }) {
    this.chatMaxLine = chatMaxLine;    // the server's chat_maxline, as the game says it (chatBytes)
    this.resources = resources;
    this.data = data;
    this.map = map;
    this.connection = session.connection;
    this.events = events;
    this.account = session.account;  // what the login server answered: to go back to the character selection
    this.characterId = session.character.id;
    this.trade = new Trade(this, trading);   // the trade with another player, or its request (trade.js)
    this.party = new Party(this);  // the local player's party, its invitation and its chat (party.js)
    this.storage = new Storage(this);        // the account's storage, while it is open (storage.js)
    this.undroppable = new Set();  // ids of the items the server refused to drop in this session
    this._drops = [];              // drops asked for that no answer of the server closed yet: {slot, item}
    this.skills = new Skills(this);          // the local player's skills, as the server lists them (skills.js)
    // The names of the players the server named in this session, by id (an account's id): who invites to a
    // party from out of sight is known by it when the server does not answer in time.
    this.playerNames = new Map();
    this.beings = new Map();
    this.floorItems = new Map();   // id -> {item, x, y, amount, icon}
    this.inventory = new Map();    // inventory slot -> {item, amount, isEquipment, type, positions, equipped}
    this.quests = new Map();
    this.floatingTexts = [];       // rising texts: {x, y, text, kind, age}
    this.status = {
      name: session.character.name, hp: session.character.hp, maxHp: session.character.maxHp,
      coins: session.character.coins, level: session.character.level, experience: session.character.experience,
      // What the next level needs and the maximum MP are null until the server tells them: a 0 told means
      // something (the last level; no MP at all).
      nextExperience: null, mp: 0, maxMp: null, weight: 0, maxWeight: 0,
      statPoints: 0,                               // stat points not yet spent
      // The job level and its experience, as the character list said them until the server tells them (it
      // does not at login); what the next job level needs is null until told.
      jobLevel: session.character.jobLevel || 0, jobExperience: session.character.jobExperience || 0,
      nextJobExperience: null,
      stats: Object.fromEntries(STATS.map((s) => [s, { base: 0, bonus: 0, cost: 0 }])),
      attack: 0, defense: 0, accuracy: 0, evasion: 0, critical: 0,
    };
    this.overweight = false;       // the weight is half of the maximum or more: no natural regeneration
    this._crossedHalf = false;     // the last weight told crossed that line upwards
    // The server refused the attack for want of arrows (arrow message 0): a held key must not attack again by
    // itself until arrows are equipped (arrow message 3), the equipment changes or the key is pressed anew.
    this.attackRefused = false;
    this.localPlayer = new Being(session.accountId, 'player', 0, session.x, session.y);
    this.localPlayer.walksOn = true;
    this.localPlayer.name = session.character.name;
    this.localPlayer.gender = session.character.gender;   // the character's, which the server tells again when it changes
    this.localPlayer.hairStyle = session.character.hairStyle;
    this.localPlayer.hairColor = session.character.hairColor;
    this.beings.set(this.localPlayer.id, this.localPlayer);
    this._dress(this.localPlayer);
    this.pendingAction = null;     // {type: 'talk' | 'attack' | 'pickUp', id}
    // The pick-ups asked and not yet answered, oldest first: {id (the floor item's), item, at}. The server answers
    // them in order, or not at all (an item gone or too far: clif_parse_TakeItem).
    this.pickUpsAsked = [];
    // The notices of what a pick-up brought, held until the server's yes to it: {id, amount, text, timer}.
    this._heldPickUps = [];
    this.finalDestination = null;  // tile to reach when the path goes in legs
    this._leg = null;              // the leg asked for last: {destination, range, retried, goal}
    this._givenUp = null;          // the last leg given up unanswered: {leg, finalDestination, at}
    this._stop = null;             // the arrows let go asked to stop, until its answer: {target, skip, at} (stopAt)
    this._lastAnswer = null;       // the tile the server's last walk answer led to (for the diagnostics)
    this._unanswered = 0;          // walks asked for and not answered yet (the server answers each once, in order)
    this._askedAt = 0;
    this.roundTrip = 0;            // ms: the round trip of the pings, smoothed (0: none measured yet)
    this._pingsSent = [];          // the pings not answered yet, oldest first: {at, shown}
    this._samples = [];            // the last few round trips measured, for typicalRoundTrip()
    this._shownEpoch = 0;          // counts the page's hiding and showing
    this.target = null;            // id of the target: the monster attacked, or a being picked with a key
    // The target is a player picked by opening its player menu: a target for spells only, which the attack keys
    // leave alone (they go for a player only when it was picked with a key, Q).
    this.targetForSpells = false;
    this.lastAttacker = null;      // {id, at}: who last hit the local player, and when (performance.now())
    this.attacking = false;        // the local player is attacking its target
    // The attackers: monster id -> when its last blow (a hit or a miss) reached the local player (performance.now()).
    this.attackers = new Map();
    // Combat: when the last blow the local player gave or took was told (performance.now()), a hit or a miss.
    this.lastBlowAt = -Infinity;
    // Item healing: the server says a usable item's HP is still being given to the local player.
    this.itemHealing = false;
    // Keep fighting (a setting): when the monster attacked dies, the nearest attacker is attacked at once.
    this.keepFighting = true;
    this.activeNpc = null;         // id of the NPC whose dialog is open
    // Open shop: {npc, mode: 'choose' | 'buy' | 'sell', offer: [{item, price}],
    // prices: Map(inventory slot -> what the shopkeeper pays per unit), pending: 'buy' | 'sell' | null while a
    // purchase or a sale waits (see SHOP_ANSWER_MS), answered: whether the server has answered it}
    this.shop = null;
    // Purchases and sales in flight, oldest first ({shop, mode}): each answer is matched to its own request.
    this.shopAnswerWait = SHOP_ANSWER_MS;   // tests shorten it (setShopWaits)
    this._shopAsked = [];
    this._shopListAt = null;       // when the last request for a shop's list went (performance.now())
    this._shopListTimer = null;    // the one held until the server takes another (shopRequest)
    this.attackRange = 1;          // tiles from which the weapon worn reaches (the server reports it)
    // Fighting between players (tmwa/src/map/battle.cpp, battle_check_target; pc.cpp, pc_iskiller). pvpMap: the
    // server said this map is a PvP map (SMSG_PVP_MAP_MODE, sent only on entering one, so every map change starts
    // without it). pvpChannels: player id -> its PvP channel (SMSG_PVP_SET, of every player in sight and of the
    // local player; a script's setpvpchannel does not send it, so a change by script shows only when the server
    // announces the player again).
    this.pvpMap = false;
    this.pvpChannels = new Map();
    this._attackedBy = new Map();  // another player's id -> when its blow on the local player was last told
    // Chat history, oldest first: {time, kind, speaker, to, text, raw, tab, status}. text: what shows, without
    // text codes; raw: as it came, with them; tab: the chat tab it belongs to (whisperTab). kind: 'local' (the local player),
    // 'player', 'npc' (any other being that talks), 'whisper' (received), 'whisperSent', 'party' (the party chat,
    // the local player's lines too), 'announcement' (to
    // every player; speaker: the administrator, if any), 'messageOfTheDay', 'server' (the server to this player),
    // 'script' (a script's message), 'info' (the client itself).
    // status, of a whisper sent: 'sent', 'delivered' or 'failed'.
    this.chatHistory = [];
    this.infoTab = 'general';      // the tab the client's own lines go to: the general tab, or while a command
                                   // runs, the tab it was typed in (never a whisper tab that is not there)
    this.sentWhispers = [];        // whispers sent whose answer has not come, oldest first: {line, sentAt}
    this.online = null;            // who is online, as last answered: [{name, level, gm}]
    this.clock = 0;
    this.offline = false;          // the connection was lost: nothing is sent and no action is taken
    this.problem = null;           // the code of the SMSG_CONNECTION_PROBLEM that came during play
    this._probe = null;            // timer of the question "are you there?" asked of the connection
    this._serverSpoke = false;     // the server already sent this connection a line of its own
    this._daysMessages = new Set(); // the messages of the day already in the history in this session
    // What the server sent after a map change (SMSG_PLAYER_WARP) while the new map loads: it belongs to that map
    // (its mask, the death of a player moved while dead), so it waits and is handled once the map is in place, as
    // in the Mana client, which changes map within that packet's handler. null when no map change is pending.
    this._held = null;
    this._waiting = null;          // packets behind one whose text waits for a monster's name (see _receive)
    // What the server told of the local player's equipment shown that the inventory does not say (a spell's
    // weapon in place of the one held): slot -> {item, worn: what the inventory had there then}.
    this._toldLook = {};
    this.viewing = false;          // the test API's viewMap draws another map: a drawing test, no game action
  }

  /**
   * A packet from the server: handled now, or kept while a map change is pending, or while a text that links to
   * a monster whose class is still on its way from the data waits for its name (a moment, never long): what
   * comes meanwhile waits behind it, so nothing is handled out of order.
   */
  _receive(p) {
    if (this._waiting) { this._waiting.push(p); return; }
    if (this._held) { this._held.push(p); return; }
    const names = p.namesAwaited ? [] : this._namesComing(p);
    if (!names.length) { this._handle(p); return; }
    p.namesAwaited = true;
    const waiting = this._waiting = [p];
    const connection = this.connection;
    const go = () => {
      if (this._waiting !== waiting) return;          // a reconnection dropped what waited
      this._waiting = null;
      if (this.connection !== connection || this.offline) return;
      while (waiting.length) {
        if (this._waiting) { this._waiting.push(...waiting.splice(0)); break; }
        this._receive(waiting.shift());
      }
    };
    Promise.race([Promise.all(names), new Promise((resolve) => { setTimeout(resolve, NAME_WAIT_MS); })]).then(go, go);
  }

  /** The searches for the monsters a packet's text links to ("@@m1002|…@@") whose class the data may still bring. */
  _namesComing(p) {
    const b = p.bytes;
    const coming = [];
    for (let i = b.indexOf(0x40); i >= 0 && i + 3 < b.length; i = b.indexOf(0x40, i + 1)) {
      if (b[i + 1] !== 0x40 || b[i + 2] !== 0x6d) continue;      // "@@m"
      let id = 0, at = i + 3;
      while (at < b.length && b[at] >= 0x30 && b[at] <= 0x39 && at - i < 12) id = id * 10 + b[at++] - 0x30;
      if (at === i + 3 || b[at] !== 0x7c) continue;                // digits, then "|"
      const search = this.data.monsterComing(id);
      if (search) coming.push(search);
    }
    return coming;
  }

  /** Starts listening to the server. Called once the interface can take the events. */
  start() {
    this.connection.onPacket = (p) => this._receive(p);
    this.connection.onClose = () => this._lost();
    this._serverSpoke = false;
    // What the server sent between the login and this moment was kept in the connection.
    for (const p of this.connection.queue.splice(0)) this._receive(p);
    if (this.offline) return;          // what was queued already ended the session (SMSG_CONNECTION_PROBLEM)
    this.connection.send('CMSG_MAP_LOADED');
    this._pingsSent = [];              // those of a connection lost are never answered on this one
    this._ping();                      // a first round trip, for how long a walk's answer may take
    clearInterval(this._heartbeat);
    this._heartbeat = setInterval(() => {
      this._ping();
      if (performance.now() - this.connection.lastReceived > SILENCE_MS) this.probe();
    }, PING_EVERY);
  }

  /** force: whether to ping even with one out (taken for lost): asking whether the connection is there. */
  _ping(force = false) {
    // One at a time: a ping the server never answers (one within 100 ms of the one before, which its flood rate
    // drops, clif_check_packet_flood; one sent as the map was still being entered) would leave every later answer
    // matched to the ping before its own. One out longer than PING_LOST_MS is taken for lost.
    const now = performance.now();
    this._pingsSent = force ? [] : this._pingsSent.filter((ping) => now - ping.at < PING_LOST_MS);
    if (this._pingsSent.length) return;
    const last = this._lastPingAt || 0;
    if (now - last < PING_SPACING_MS) return;
    this._lastPingAt = now;
    // One sent while the page was shown and answered after it was hidden (a phone that put the page away) measures
    // the suspension, not the link.
    this._pingsSent.push({ at: performance.now(), shown: this._shownEpoch });
    this.connection.send('CMSG_MAP_PING', { 'client tick': Date.now() >>> 0 });
  }

  /** ms: the middle of the last few round trips: what the link takes as a rule, one slow answer apart (how far
   *  ahead the arrows ask). 0 before the first. */
  typicalRoundTrip() {
    if (!this._samples.length) return 0;
    const sorted = [...this._samples].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }

  /** The page was hidden or shown again: a ping out meanwhile measures nothing. */
  visibilityChanged() { this._shownEpoch++; }

  /** For the test API: the round trips measured are forgotten, and a ping out measures nothing. */
  forgetRoundTrip() {
    this.roundTrip = 0;
    this._samples = [];
    this._shownEpoch++;
  }

  /** ms a leg waits for the server's answer (LEG_ANSWER_MS). */
  legWaitMs() {
    return Math.max(LEG_ANSWER_MS, this.roundTrip ? 3 * this.roundTrip + this.localPlayer.speed * 1.4 : 0);
  }

  /** Asks the connection whether it is still there (coming back to the page, a long silence): the server
   *  answers a ping at once; with no answer within PROBE_MS, the connection is lost. */
  probe() {
    if (this.offline || this._probe) return;
    const asked = performance.now();
    // A ping out for less than PROBE_MS will bring bytes all the same: no second one on its heels.
    const last = this._pingsSent[this._pingsSent.length - 1];
    if (!last || asked - last.at > waits.probe) this._ping(true);
    this._probe = setTimeout(() => {
      this._probe = null;
      if (!this.offline && this.connection.lastReceived < asked) this._lost();
    }, waits.probe);
  }

  _stopWatching() {
    clearInterval(this._heartbeat);
    clearTimeout(this._probe);
    this._probe = null;
    this.connection.onClose = null;
    this.connection.onPacket = null;
  }

  /** The connection is lost: nothing more is sent, what depended on the server (dialog, shop, storage, attack,
   *  a walk under way) is dropped, and the interface is told. */
  _lost() {
    if (this.offline) return;
    this.offline = true;
    this._stopWatching();
    this.connection.close();
    this._dropDialog();
    this.pendingAction = null;
    this.finalDestination = null;
    this.awaitingArrival = false;
    this.attacking = false;
    this.target = null;
    this.attackers.clear();
    this.lastBlowAt = -Infinity;
    this.trade.drop();
    this.party.drop();
    this.storage.drop();           // the server closes and saves it with the session (map_quit)
    this._shopAsked = [];          // their answers will not come
    this.events.disconnected({ takenOver: TAKEN_OVER.includes(this.problem), code: this.problem });
  }

  /**
   * After a reconnection: goes on with the new connection, where the server puts the character now. The chat
   * history and what the client keeps for itself stay; what the server knows comes again (inventory, stats,
   * quests) and the beings around are announced again.
   */
  reattach(session, map) {
    this.connection = session.connection;
    this.offline = false;
    this._stop = null;             // what the connection lost asked for is never answered on this one
    this._lastAnswer = null;
    this._unanswered = 0;
    this.problem = null;
    this.account = session.account;
    const c = session.character;
    Object.assign(this.status, { hp: c.hp, maxHp: c.maxHp, coins: c.coins, level: c.level, experience: c.experience });
    // Its look as the char server has it now: a script may have changed it while the connection was lost, and
    // the map server does not describe a player to itself when it enters.
    Object.assign(this.localPlayer, { gender: c.gender, hairStyle: c.hairStyle, hairColor: c.hairColor });
    this._toldLook = {};
    this._waiting = null;
    this.localPlayer.dead = false;
    this.localPlayer.sitting = false;
    this.localPlayer.speech = null;
    // A new connection is a new session on the server: its status effects come again as they start.
    this.localPlayer.statusEffects.clear();
    this.itemHealing = false;
    this.events.statusEffectsCleared(this.localPlayer);
    this.map = map;
    this._held = null;           // a map change the lost connection left pending no longer applies
    this.viewing = false;
    map.setMask(1);              // a new session: the server sends the map's mask again if it has one
    this._clearAround(session.x, session.y);
    // The server sends no inventory or equipment list when it would be empty (clif_itemlist, clif_equiplist):
    // what the bag held before must not stay.
    this.inventory.clear();
    this._equipAsked?.clear();       // answers of the connection before will not come
    this._drops = [];                // nor those of the drops that waited
    this._inventoryChanged();
    this.start();
    this.events.change();
  }

  close() {
    this._stopWatching();
    this.offline = true;
    // The notices held for a pick-up's yes go unsaid: their timers must not outlive the session.
    for (const held of this._heldPickUps) clearTimeout(held.timer);
    this._heldPickUps = [];
    this.party.drop();           // its timers (an invitation that waits) must not outlive the session
    this.connection.close();
  }

  // --- beings --------------------------------------------------------------------------------------------

  _dress(being) { return dressBeing(being, this.data, this.resources); }

  /** Dresses the being again if what it wears is no longer what is being drawn. */
  _redress(being) {
    if (being.dressedAs !== undefined && being.dressedAs !== lookSignature(being, this.data)) this._dress(being);
  }

  /** A monster's name is its class's in the data, which may still be on its way: it stays empty until then. */
  _nameMonster(being) {
    being.name = this.data.monster(being.species)?.name || '';
    if (being.name) return;
    const species = being.species;
    this.data.monsterInfo(species).then((info) => {
      if (!info?.name || this.beings.get(being.id) !== being || being.species !== species) return;
      being.name = info.name;
      this.events.change();
    }).catch(() => {});
  }

  /**
   * The server describes the local player to itself as it does to the others in view (clif_fixpcpos: after a
   * script gave it another gender, after an attack was replaced by a spell's): its look is taken from it,
   * which is how a change of gender is followed. Where it stands, where it walks and how fast are not: the
   * client walks ahead of the server and the packets of the walk itself put that right; nor whether it is
   * dead or sits, which its own packets say.
   */
  _ownUpdate(p) {
    const me = this.localPlayer;
    me.gender = p.n('sex');
    me.hairStyle = p.n('hair style');
    me.hairColor = p.n('hair color');
    me.gm = isAdministrator(p);
    this._lookTold(this._lookOf(p));
  }

  /** What the inventory says the local player wears and shows, by equipment slot. */
  _wornLook() {
    const look = {};
    for (const entry of this.inventory.values()) {
      if (!entry.isEquipment || !entry.equipped) continue;
      // A two-handed weapon also takes the shield's place: it is drawn only once, as the weapon.
      const slots = EQUIP_POSITIONS.filter(([bit]) => entry.equipped & bit).map(([, slot]) => slot);
      look[slots.includes('weapon') ? 'weapon' : slots[0]] = entry.item;
    }
    return look;
  }

  /**
   * The server said what the local player shows in some equipment slots. Where that is what the inventory
   * says, the inventory goes on deciding. Where it is not (a spell's weapon in place of the one held, pc.cpp
   * pc_set_weapon_icon), the server's word is kept, and stays through the inventory's changes until the
   * server says otherwise or the inventory changes what it has in that very slot.
   */
  _lookTold(look) {
    const worn = this._wornLook();
    for (const [slot, item] of Object.entries(look)) {
      // The same weapon told again as the shield is the two-handed one, drawn once.
      const told = slot === 'shield' && item && item === look.weapon ? 0 : item;
      if ((worn[slot] || 0) === told) delete this._toldLook[slot];
      else this._toldLook[slot] = { item: told, worn: worn[slot] || 0 };
    }
    this._inventoryChanged();
  }

  /** From the packet that describes another player, what it wears and shows. */
  _lookOf(p) {
    return { weapon: p.n('weapon'), shield: p.n('shield'), legs: p.n('head bottom'), hat: p.n('head top'),
      torso: p.n('head mid') };
  }

  _being(id, type, species, x, y, extra = {}) {
    let being = this.beings.get(id);
    if (being && being !== this.localPlayer && being.species !== species) {
      // Another being under the same id: nothing aimed at the one before goes on to this one.
      this.beings.delete(id);
      being = null;
      this._forget(id);
    }
    const { look, ...rest } = extra;
    if (!being) {
      being = new Being(id, type, species, x, y);
      Object.assign(being, rest);
      Object.assign(being.look, look);
      this.beings.set(id, being);
      this._dress(being);
      if (type === 'monster') this._nameMonster(being);
      else this.connection.send('CMSG_NAME_REQUEST', { 'block id': id });
    } else {
      Object.assign(being, rest);
      Object.assign(being.look, look);
      this._redress(being);
      // A monster or an NPC whose class did not arrive from the data (the network failed) gets another try when
      // the server tells of it again; the data decides whether anything is asked.
      if (type !== 'player' && !being.sprite && this.data.classUnsettled(type, species)) {
        this._dress(being);
        if (type === 'monster' && !being.name) this._nameMonster(being);
      }
    }
    return being;
  }

  /** A monster's HP, as its announcement carries it (the server does not send it with every hit). */
  _readHp(being, p) {
    const max = p.n('max hp');
    if (max > 0) { being.maxHp = max; being.hp = Math.min(max, p.n('hp')); }
  }

  /**
   * The server says a being goes from (x0, y0) to (x1, y1). It walks the path the server's own search finds
   * between the two (GameMap.serverPath), the one the server walks it along: another path of as many steps is
   * tiles away halfway, and the next word of the server would find it there. A being a few tiles from (x0, y0)
   * (the answer came after the server had moved on) first walks there; one farther off is put there at once.
   */
  _move(being, x0, y0, x1, y1) {
    let here = being.tile();
    const start = { x: x0, y: y0 }, goal = { x: x1, y: y1 };
    if (Math.max(Math.abs(here.x - x0), Math.abs(here.y - y0)) > 3) {
      being.placeAt(x0, y0);          // the client had fallen behind: it is corrected in one jump
      here = start;
    }
    // Where the client's map and the server's differ the server's path may not be found here: then any path.
    const ahead = this.map.serverPath(start, goal) ?? this.map.findPath(start, goal);
    const toStart = here.x === x0 && here.y === y0 ? []
      : this.map.serverPath(here, start) ?? this.map.findPath(here, start);
    if (ahead === null || toStart === null) { being.placeAt(x1, y1); return; }
    const path = [...toStart, ...ahead];
    // A path that comes back through the tile the being is on is walked from there, and one that passes its end on
    // the way out stops there: the server's way out and back (a walk stopped once the server had stepped past
    // where the being is drawn) would show as a step ahead and a step back, and the being ends where the server
    // does all the same.
    for (let i = path.length - 1; i >= 0; i--) {
      if (path[i].x === here.x && path[i].y === here.y) { path.splice(0, i + 1); break; }
    }
    const end = path.findIndex((c) => c.x === x1 && c.y === y1);
    if (end >= 0) path.length = end + 1;
    if (being.step) being.path = path; else being.follow(path);
  }

  /**
   * A being's status effect starts or ends: told to the interface only when that changes (the Mana client's
   * Being::setStatusEffect). An id the data does not know is kept, and the interface draws nothing for it.
   */
  _setStatusEffect(being, id, active) {
    if (being.statusEffects.has(id) === active) return;
    if (active) being.statusEffects.add(id); else being.statusEffects.delete(id);
    this.events.statusEffect(being, id, active);
  }

  /**
   * The option flags of a packet, as the effects they stand for (the Mana client's applyStatusEffects): each flag
   * of option, opt2 and opt3 the data names turns its effect on or off; opt1 holds one value at a time.
   * withOpt3: the packet carries opt3.
   */
  _applyOptions(being, p, withOpt3) {
    // Item healing is the server's own flag, whatever the client data draws for it.
    if (being === this.localPlayer) {
      const healing = (p.n('opt2') & OPT2_ITEM_HEALING) !== 0;
      if (healing !== this.itemHealing) { this.itemHealing = healing; this.events.change(); }
    }
    const maps = this.data.statusOptions;
    if (!maps) return;
    const bits = (map, value) => { for (const [flag, id] of map) this._setStatusEffect(being, id, (value & flag) !== 0); };
    bits(maps.option, p.n('option'));
    for (const [value, id] of maps.opt1) this._setStatusEffect(being, id, p.n('opt1') === value);
    bits(maps.opt2, p.n('opt2'));
    if (withOpt3) bits(maps.opt3, p.n('opt3'));
  }

  /** What a being's blow carries: {missile, hitEffect, criticalHitEffect}; a player's from the weapon it wears,
   *  a monster's from its attack in the data, which also has its action and its attack effect (being.cpp,
   *  handleAttack, setAction and takeDamage). A monster's is attack 1, as in the Mana client, unless it has a
   *  distance attack whose min-distance fits the tiles between it and the one struck: then the one with the
   *  largest. */
  _attackOf(attacker, struck = null) {
    if (attacker && attacker.type === 'player' && attacker.look.weapon) return this.data.item(attacker.look.weapon);
    if (attacker && attacker.type === 'monster') {
      const monster = this.data.monster(attacker.species);
      const distance = tileDistance(attacker, struck);
      return (distance !== null && monster?.distanceAttacks?.find((a) => distance >= a.minDistance))
        || monster?.attack || {};
    }
    return {};
  }

  _typeOfSpecies(species) {
    // Classes 46 to 1000 are NPCs and the higher ones monsters (the same rule as the Mana client).
    if (species === 45 || species === 32767) return null;  // invisible warp; invisible NPC (shop behind a dialog)
    if (species >= 46 && species <= 1000) return 'npc';
    if (species > 1000) return 'monster';
    return 'player';
  }

  // --- what comes from the server ------------------------------------------------------------------------

  _handle(p) {
    if (p.name.startsWith('SMSG_TRADE_') && this.trade.handle(p)) return;
    if (p.name.startsWith('SMSG_PARTY_') && this.party.handle(p)) return;
    if (p.name.startsWith('SMSG_PLAYER_STORAGE_') && this.storage.handle(p)) return;
    switch (p.name) {
      case 'SMSG_BEING_VISIBLE':
      case 'SMSG_BEING_SPAWN': {
        const species = p.n('species');
        const type = this._typeOfSpecies(species);
        if (!type) break;
        const pos = p.pos1('pos');
        const being = this._being(p.n('block id'), type, species, pos.x, pos.y,
          { speed: p.n('speed') || DEFAULT_WALK_SPEED });
        if (type === 'monster' && p.name === 'SMSG_BEING_VISIBLE') this._readHp(being, p);
        this._applyOptions(being, p, p.name === 'SMSG_BEING_VISIBLE');
        if (!being.isMoving()) { being.placeAt(pos.x, pos.y); being.dir = DIRECTIONS[pos.dir & 7]; }
        break;
      }
      case 'SMSG_BEING_MOVE': {
        const species = p.n('mob class');
        const type = this._typeOfSpecies(species);
        if (!type) break;
        const r = p.pos2('pos2');
        const being = this._being(p.n('block id'), type, species, r.x0, r.y0,
          { speed: p.n('speed') || DEFAULT_WALK_SPEED });
        if (type === 'monster') this._readHp(being, p);
        this._applyOptions(being, p, true);
        this._move(being, r.x0, r.y0, r.x1, r.y1);
        break;
      }
      case 'SMSG_PLAYER_UPDATE_1':
      case 'SMSG_PLAYER_UPDATE_2': {
        const id = p.n('block id');
        if (id === this.localPlayer.id) { this._ownUpdate(p); break; }
        const pos = p.pos1('pos');
        const being = this._being(id, 'player', p.n('species'), pos.x, pos.y,
          { gender: p.n('sex'), speed: p.n('speed') || DEFAULT_WALK_SPEED, dead: p.n('dead sit') === 1,
            sitting: p.n('dead sit') === 2, gm: isAdministrator(p), level: p.n('base level'),
            hairStyle: p.n('hair style'), hairColor: p.n('hair color'), look: this._lookOf(p) });
        this._applyOptions(being, p, true);
        if (!being.isMoving()) { being.placeAt(pos.x, pos.y); being.dir = DIRECTIONS[pos.dir & 7]; }
        break;
      }
      case 'SMSG_PLAYER_MOVE': {
        const id = p.n('block id');
        if (id === this.localPlayer.id) { this._ownUpdate(p); break; }
        const r = p.pos2('pos2');
        const being = this._being(id, 'player', p.n('species'), r.x0, r.y0,
          { gender: p.n('sex'), speed: p.n('speed') || DEFAULT_WALK_SPEED, gm: isAdministrator(p),
            level: p.n('base level'), hairStyle: p.n('hair style'), hairColor: p.n('hair color'),
            look: this._lookOf(p) });
        this._applyOptions(being, p, true);
        this._move(being, r.x0, r.y0, r.x1, r.y1);
        break;
      }
      case 'SMSG_WALK_RESPONSE': {
        const r = p.pos2('pos2');
        this._lastAnswer = { x: r.x1, y: r.y1 };
        this._unanswered = Math.max(0, this._unanswered - 1);
        // After the arrows were let go, only answers that lead to the stop's tile are followed (stopAt).
        const stop = this._stop;
        if (stop && (r.x1 !== stop.target.x || r.y1 !== stop.target.y)) {
          log(`stop answer held: ${r.x0},${r.y0} to ${r.x1},${r.y1} (asked ${stop.target.x},${stop.target.y})`);
        } else if (stop) {
          // Straight from where it is drawn to the stop's tile: the server's way from where it was (a tile further
          // the way of before) would draw the player there and back; both end on that tile.
          log(`stop answer accepted: ${r.x0},${r.y0} to ${r.x1},${r.y1}`);
          const here = this.localPlayer.tile();
          if (Math.max(Math.abs(here.x - r.x0), Math.abs(here.y - r.y0)) <= 3) this._move(this.localPlayer, here.x, here.y, r.x1, r.y1);
          else this._move(this.localPlayer, r.x0, r.y0, r.x1, r.y1);
        } else {
          this._move(this.localPlayer, r.x0, r.y0, r.x1, r.y1);
        }
        // An answer to a leg given up as unanswered (a slow connection): the walk goes on, a long one to its end.
        const given = this._givenUp;
        if (!this.awaitingArrival && given && this.clock - given.at < GIVEN_UP_KEPT_MS
          && given.leg.goal.x === r.x1 && given.leg.goal.y === r.y1) {
          this.finalDestination = given.finalDestination;
          this.awaitingArrival = true;
        }
        this._givenUp = null;
        this._walking = true;
        break;
      }
      case 'SMSG_SERVER_PING': {
        const ping = this._pingsSent.shift();
        const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
        if (!ping || ping.shown !== this._shownEpoch || hidden) break;
        const sample = Math.min(PING_SAMPLE_MOST, performance.now() - ping.at);
        this._samples.push(sample);
        if (this._samples.length > 5) this._samples.shift();
        // Up at once (a walk must not be given up on a link that just got slow), down slowly.
        this.roundTrip = sample >= this.roundTrip ? sample : this.roundTrip * 0.7 + sample * 0.3;
        break;
      }
      case 'SMSG_PLAYER_STOP': {
        const being = this.beings.get(p.n('block id'));
        if (!being) break;
        const x = p.n('x'), y = p.n('y');
        const cut = being.path.findIndex((c) => c.x === x && c.y === y);
        if (cut >= 0) being.path.length = cut + 1;
        else if (!(being.step && being.step.to.x === x && being.step.to.y === y)) being.placeAt(x, y);
        else being.path = [];
        break;
      }
      case 'SMSG_BEING_REMOVE': {
        const id = p.n('block id');
        const died = p.n('type') === 1;
        if (id === this.localPlayer.id) {
          if (died) {
            // The server tells a death again whenever a dead player asks for what it refuses (clif.cpp, the
            // pc_isdead checks): what follows must be safe to do twice.
            const me = this.localPlayer;
            const news = !me.dead;
            me.dead = true;
            me.sitting = false;
            me.path = [];              // it falls where its step ends: the server stopped its walk
            this.finalDestination = null;
            this.awaitingArrival = false;
            this.target = null;
            this.attacking = false;
            this.attackers.clear();
            this.lastBlowAt = -Infinity;    // combat ends with the death
            this.pendingAction = null;
            this.storage.died();
            // The dialog stays: the server holds the NPC through the death (pc_damage leaves npc_id alone)
            // and lets go of it only at the respawn's map change. The interface covers it meanwhile.
            if (this.shop) this.shopClose();
            if (news) this.trade.died();
            this.events.died();
          }
          break;
        }
        const being = this.beings.get(id);
        if (!being) break;
        if (died) {
          // A dead monster is removed after a while; a dead player stays there until the server says otherwise.
          const attacked = this.attacking && this.target === id;
          being.dead = true;
          being.removeAt = being.type === 'monster' ? this.clock + 1200 : 0;
          this.attackers.delete(id);
          this.events.beingDied(being);
          being.path = [];
          being.step = null;
          if (attacked && being.type === 'monster') this._keepFighting();
        }
        else {
          this.party.outOfSight(being, p.n('type'));
          this.beings.delete(id);
          // Its PvP channel too: the id may come back as someone else, and the server tells the channel again
          // whenever a player comes into sight (clif_getareachar_pc).
          this.pvpChannels.delete(id);
        }
        this._forget(id);
        break;
      }
      case 'SMSG_BEING_CHANGE_LOOKS2': {
        const being = this.beings.get(p.n('block id'));
        if (!being || being.type !== 'player') break;
        const type = p.n('look type');
        const value = p.n('weapon or name id or value');
        if (type === LOOK_HAIR_STYLE) being.hairStyle = value;
        else if (type === LOOK_HAIR_COLOR) being.hairColor = value;
        else if (being === this.localPlayer) {
          // What the local player shows: the inventory's, unless the server says otherwise (a spell's weapon).
          if (type === LOOK_WEAPON) this._lookTold({ weapon: value, shield: p.n('shield') });
          else if (LOOK_SLOTS[type]) this._lookTold({ [LOOK_SLOTS[type]]: value });
          break;
        } else if (type === LOOK_WEAPON) { being.look.weapon = value; being.look.shield = p.n('shield'); }
        else if (LOOK_SLOTS[type]) being.look[LOOK_SLOTS[type]] = value;
        this._redress(being);
        break;
      }
      case 'SMSG_BEING_CHANGE_DIRECTION': {
        // Another being turned without walking (the server sends it to those around, not to the one who turned).
        const being = this.beings.get(p.n('block id'));
        const facing = directionOfBits(p.n('client dir'));
        if (being && being !== this.localPlayer && facing) being.dir = facing;
        break;
      }
      case 'SMSG_BEING_STATUS_CHANGE': {
        // A status effect of a being starts (flag 1) or ends (0): the server's own (clif_status_change: poison,
        // the overweight states, a potion's sc_start, a GM's invisibility), sent to every player around.
        const being = this.beings.get(p.n('block id'));
        if (being) this._setStatusEffect(being, p.n('sc type'), p.n('flag') !== 0);
        break;
      }
      case 'SMSG_PLAYER_STATUS_CHANGE': {
        // The option flags of a being changed (clif_changeoption; any being, despite the name): poison, a
        // potion's glow, a GM hiding. No opt3 here, as in the Mana client.
        const being = this.beings.get(p.n('block id'));
        if (being) this._applyOptions(being, p, false);
        break;
      }
      case 'SMSG_BEING_RESURRECT': {
        const being = this.beings.get(p.n('block id'));
        if (being) { being.dead = false; being.removeAt = 0; }
        break;
      }
      case 'SMSG_BEING_ACTION': {
        const type = p.n('damage type');
        if (type === SIT || type === STAND) {
          const who = this.beings.get(p.n('src id'));
          if (who) who.sitting = type === SIT;
          if (who === this.localPlayer) this.events.change();
          break;
        }
        if (type === 1) {                                       // pick up: the server's yes to a pick-up
          // Everyone in sight is told, and the item is still on the floor (pc_takeitem tells the pick-up before
          // it clears the item).
          const id = p.n('dst id');
          const taken = this.floorItems.get(id);
          if (p.n('src id') === this.localPlayer.id) {
            this._pickUpAnswered(id);
            this._pickUpGranted(id, taken);
          } else {
            const who = this.beings.get(p.n('src id'));
            if (who && taken && this.events.pickedUpBy) this.events.pickedUpBy(taken, who);
          }
          break;
        }
        this._blowTold(this.beings.get(p.n('src id')), this.beings.get(p.n('dst id')), p.n('damage'), type);
        break;
      }
      case 'SMSG_PLAYER_MOVE_TO_ATTACK': {
        // The target is within reach but out of the line of fire (a wall between it and a bow; pc.cpp,
        // pc_attack_timer): the server attacks no more until the player moves. The Mana client stands there; here
        // the player comes one tile nearer, and attacks again from there.
        const being = this.beings.get(p.n('block id'));
        if (!being || !this.attacking || being.id !== this.target || this.localPlayer.isMoving() || this.awaitingArrival) break;
        const c = being.tile();
        const distance = Math.max(Math.abs(c.x - this.localPlayer.x), Math.abs(c.y - this.localPlayer.y));
        if (distance <= 1) break;
        this.pendingAction = { type: 'attack', id: being.id };
        this._walkTo(c, distance - 1);
        break;
      }
      case 'SMSG_SKILL_DAMAGE':
        // A skill's blow (a monster's poison or self-destruction, skill.cpp): told as a hit, as the Mana client
        // does (beinghandler.cpp).
        this._blowTold(this.beings.get(p.n('src id')), this.beings.get(p.n('dst id')), p.n('damage'), HIT);
        break;
      case 'SMSG_ITEM_VISIBLE':
      case 'SMSG_ITEM_DROPPED': {
        const item = p.n('name id');
        // dropped: the server says it was just dropped (a monster's, a player's), not that it lay there already
        // as the local player came near; appearedAt: when it was told.
        const entry = { item, x: p.n('x'), y: p.n('y'), amount: p.n('amount'), icon: null,
          dropped: p.name === 'SMSG_ITEM_DROPPED', appearedAt: performance.now() };
        this.floorItems.set(p.n('block id'), entry);
        this.data.icon(item).then((img) => { entry.icon = img; });
        break;
      }
      case 'SMSG_ITEM_REMOVE':
        this.floorItems.delete(p.n('block id'));
        // A pick-up of it still unanswered never will be: the server finds no such item any more.
        this.pickUpsAsked = this.pickUpsAsked.filter((asked) => asked.id !== p.n('block id'));
        break;
      case 'SMSG_PLAYER_INVENTORY':
      case 'SMSG_PLAYER_EQUIPMENT': {
        // Two lists arrive: what stacks (amount) and what is worn (one entry per piece).
        const isEquipment = p.name === 'SMSG_PLAYER_EQUIPMENT';
        for (const [slot, entry] of this.inventory) {
          if (entry.isEquipment === isEquipment) this.inventory.delete(slot);
        }
        for (const r of p.records()) {
          this.inventory.set(r.n('ioff2'), {
            item: r.n('name id'), amount: isEquipment ? 1 : r.n('amount'), isEquipment, type: r.n('item type'),
            positions: r.n(isEquipment ? 'epos pc' : 'epos'), equipped: isEquipment ? r.n('epos inv') : 0,
          });
        }
        this._inventoryChanged();
        break;
      }
      case 'SMSG_PLAYER_INVENTORY_ADD': {
        const failure = p.n('pickup fail');
        if (failure !== 0) {
          const reason = t(PICKUP_FAILURES.includes(failure) ? `notice.pickUp.${failure}` : 'notice.cannotPickUp');
          // With the storage open it answers a retrieve (storage_storageget): the bag or the weight refused it.
          const retrieved = this.storage.retrieveRefused();
          const item = retrieved !== null ? retrieved : this._pickUpRefused();
          this.events.notice(item !== null ? t('notice.pickUpWhat', { reason, item: this.data.item(item).name }) : reason);
          break;
        }
        const slot = p.n('ioff2');
        const amount = p.n('amount');
        const item = p.n('name id');
        const positions = p.n('epos');
        // What a trade brings or gives back is told when the trade ends; an item of an offer the server kept after
        // a broken trade comes back to a bag view that already has it (trade.js).
        const arrival = this.trade.arrival(slot, item, amount);
        if (arrival === 'ignore') break;
        const existing = this.inventory.get(slot);
        if (existing) existing.amount += amount;
        else {
          this.inventory.set(slot, { item, amount, type: p.n('item type'), positions, equipped: 0,
            isEquipment: positions !== 0 && positions !== AMMO_POSITION });
        }
        // What is retrieved shows in the storage window's two lists: no notice per move.
        // A purchase of the open shop is said by the shop's answer, not by a notice.
        // What a pick-up asked for brings waits a moment for the server's yes, which may show it another way.
        if (!arrival && !this.storage.open && !this._shopQuietItem(item)) {
          const text = `+${amount} ${this.data.item(item).name}`;
          if (!this._holdPickUpNotice(item, amount, text)) this.events.notice(text);
        }
        this._inventoryChanged();
        break;
      }
      case 'SMSG_PLAYER_EQUIP':
      case 'SMSG_PLAYER_UNEQUIP': {
        const entry = this.inventory.get(p.n('ioff2'));
        this._answered(p.n('ioff2'));
        // Refused: the item's level, the character's gender, a dialog under way. Named when the slot holds one.
        if (p.n('ok') === 0) {
          this.events.notice(entry ? t(p.name === 'SMSG_PLAYER_EQUIP' ? 'notice.cannotEquip' : 'notice.cannotUnequip',
            { item: this.data.item(entry.item).name }) : t('notice.notNow'));
          break;
        }
        // "Equip arrows first" was about the weapon before: with other equipment a held key may attack again.
        this.attackRefused = false;
        if (!entry) break;
        entry.equipped = p.name === 'SMSG_PLAYER_EQUIP' ? p.n('epos') : 0;
        this._inventoryChanged();
        break;
      }
      case 'SMSG_PLAYER_ARROW_EQUIP': {
        const slot = p.n('ioff2');
        this._answered(slot);
        for (const [i, entry] of this.inventory) {
          if (entry.positions === AMMO_POSITION) entry.equipped = i === slot ? AMMO_POSITION : 0;
        }
        this._inventoryChanged();
        break;
      }
      case 'SMSG_PLAYER_ARROW_MESSAGE': {
        const code = p.n('type');
        if (!ARROW_MESSAGES.includes(code)) break;
        this.events.notice(t(`notice.arrows.${code}`));
        // Without arrows the server answers every blow with this again: the attack is dropped instead.
        if (code === ARROW_NO_ARROWS) this.stopAttack();
        this.attackRefused = code === ARROW_NO_ARROWS;
        break;
      }
      case 'SMSG_ITEM_USE_RESPONSE':
      case 'SMSG_PLAYER_INVENTORY_USE': {
        // The server answers with the second one (it also carries who used it); the first is the old form.
        const slot = p.n('ioff2');
        const entry = this.inventory.get(slot);
        if (p.n('ok') === 0) { this.events.notice(t('notice.cannotUse')); break; }
        if (!entry) break;
        entry.amount = p.n('amount');
        if (entry.amount <= 0) this.inventory.delete(slot);
        this._inventoryChanged();
        break;
      }
      case 'SMSG_PLAYER_INVENTORY_REMOVE': {
        const slot = p.n('ioff2');
        const existing = this.inventory.get(slot);
        // The answer to a drop of that slot, when one waits (pc_dropitem, pc_delitem).
        const dropped = this._drops.findIndex((drop) => drop.slot === slot);
        if (dropped >= 0) this._drops.splice(dropped, 1);
        if (existing) {
          const amount = p.n('amount');
          existing.amount -= amount;
          if (existing.amount <= 0) this.inventory.delete(slot);
          if (!this.storage.open) this.events.notice(`−${amount} ${this.data.item(existing.item).name}`);
        }
        this._inventoryChanged();
        break;
      }
      case 'SMSG_PLAYER_STAT_UPDATE_1':
      case 'SMSG_PLAYER_STAT_UPDATE_2': {
        const value = p.n('value');
        switch (p.n('sp type')) {
          case SP.SPEED: this.localPlayer.speed = value || DEFAULT_WALK_SPEED; break;
          case SP.HP: this.status.hp = value; break;
          case SP.MAX_HP: this.status.maxHp = value; break;
          case SP.MP: this.status.mp = value; break;
          case SP.MAX_MP: this.status.maxMp = value; break;
          case SP.STAT_POINTS: this.status.statPoints = value; break;
          case SP.SKILL_POINTS: this.skills.points = value; break;
          case SP.JOB_LEVEL: this.status.jobLevel = value; break;
          case SP.JOB_EXPERIENCE: this.status.jobExperience = value; break;
          case SP.NEXT_JOB_EXPERIENCE: this.status.nextJobExperience = value; break;
          case SP.NEXT_EXPERIENCE: this.status.nextExperience = value; break;
          case SP.WEIGHT: this.status.weight = value; this._checkWeight(); break;
          case SP.MAX_WEIGHT: this.status.maxWeight = value; this._checkWeight(); break;
          case SP.ATTACK: this.status.attack = value; break;
          case SP.DEFENSE: this.status.defense = value; break;
          case SP.ACCURACY: this.status.accuracy = value; break;
          case SP.EVASION: this.status.evasion = value; break;
          case SP.CRITICAL: this.status.critical = value; break;
          case SP.LEVEL:
            if (value > this.status.level) {
              this.events.notice(t('notice.levelUp', { level: value }));
              this.events.effect(this.localPlayer, EFFECT_LEVEL_UP);
              this._leveledUpAt = performance.now();
            }
            this.status.level = value;
            break;
          case SP.EXPERIENCE: {
            // The value is the experience within the level: on a level up it starts over, and the difference no
            // longer says how much was gained. There the level notice is enough.
            const before = this.status.experience;
            this.status.experience = value;
            const justLeveledUp = performance.now() - (this._leveledUpAt || -1e9) < 1000;
            if (value > before && !justLeveledUp) {
              this.events.notice(t('notice.experience', { n: value - before }));
            }
            break;
          }
          case SP.COINS: {
            const before = this.status.coins;
            this.status.coins = value;
            if (value > before && !this.trade.quietCoins && !this._shopQuietCoins) this.events.notice(t('notice.coins', { n: value - before }));
            break;
          }
          default: return;
        }
        this.events.change();
        break;
      }
      case 'SMSG_PLAYER_STAT_UPDATE_3': {
        const stat = this.status.stats[STATS[p.n('sp type') - SP_STAT]];
        if (stat) { stat.base = p.n('value status'); stat.bonus = p.n('value b e'); }
        this.events.change();
        break;
      }
      case 'SMSG_PLAYER_STAT_UPDATE_4':
        if (!p.n('ok')) this.events.notice(t('notice.notEnoughStatPoints'));
        break;
      case 'SMSG_PLAYER_STAT_UPDATE_5': {
        const s = this.status;
        s.statPoints = p.n('status point');
        for (const [name, short] of [['strength', 'str'], ['agility', 'agi'], ['vitality', 'vit'],
          ['intelligence', 'int'], ['dexterity', 'dex'], ['luck', 'luk']]) {
          s.stats[name].base = p.n(`${short} attr`);
          s.stats[name].cost = p.n(`${short} upd`);
        }
        s.attack = p.n('atk sum'); s.defense = p.n('def'); s.accuracy = p.n('hit');
        s.evasion = p.n('flee'); s.critical = p.n('critical');
        this.events.change();
        break;
      }
      case 'SMSG_PLAYER_STAT_UPDATE_6': {
        const stat = this.status.stats[STATS[p.n('sp type') - SP_STAT_COST]];
        if (stat) stat.cost = p.n('value');
        this.events.change();
        break;
      }
      case 'SMSG_QUEST_SET_VAR':
        {
          const before = this.quests.get(p.n('variable')) || 0;
          this.quests.set(p.n('variable'), p.n('value'));
          this.events.quest(p.n('variable'), p.n('value'), before);
        }
        break;
      case 'SMSG_QUEST_PLAYER_VARS':
        for (const r of p.records()) this.quests.set(r.n('variable'), r.n('value'));
        this.events.quest(null, 0, 0);
        break;
      case 'SMSG_BEING_NAME_RESPONSE': {
        const id = p.n('block id');
        const being = this.beings.get(id);
        const name = p.text('char name');
        if (being) {
          being.name = being.type === 'npc' ? npcName(name) : name;
          being.serverName = name;       // as the server gave it: what it signs the being's lines with
          being.named = true;            // the server answered: an empty name is the name (an NPC's "#...")
        }
        // Players have the ids of their accounts, which start where tmwAthena's START_ACCOUNT_NUM puts them.
        if (name && (being ? being.type === 'player' : id >= FIRST_ACCOUNT_ID)) {
          this.playerNames.delete(id);
          this.playerNames.set(id, name);
          if (this.playerNames.size > PLAYER_NAMES_KEPT) this.playerNames.delete(this.playerNames.keys().next().value);
          this.party.named(id, name);
        }
        break;
      }
      case 'SMSG_PLAYER_GUILD_PARTY_INFO': {
        // The party of a player, sent after its name when it is in one (clif_parse_GetCharNameRequest; the
        // guild fields always go empty on this server).
        const being = this.beings.get(p.n('block id'));
        if (being) being.party = cleanTyped(p.text('party name')).trim();
        break;
      }
      case 'SMSG_PLAYER_SKILLS':
      case 'SMSG_PLAYER_SKILL_UP':
      case 'SMSG_SKILL_FAILED':
        this.skills.handle(p);
        break;
      case 'SMSG_NPC_MESSAGE':
        this.activeNpc = p.n('block id');
        this.events.dialog({ type: 'text', text: p.tail() });
        break;
      case 'SMSG_NPC_NEXT':
        this.activeNpc = p.n('block id');
        this.events.dialog({ type: 'next' });
        break;
      case 'SMSG_NPC_CLOSE':
        this.activeNpc = p.n('block id');
        this.events.dialog({ type: 'close' });
        break;
      case 'SMSG_NPC_CHOICE':
        this.activeNpc = p.n('block id');
        this.events.dialog({ type: 'choice', options: p.tail().split(':').filter((o) => o) });
        break;
      case 'SMSG_BEING_SELFEFFECT': {
        // An effect on a being, asked for by a script (misceffect) or by the server itself.
        const id = p.n('block id');
        const being = id === this.localPlayer.id ? this.localPlayer : this.beings.get(id);
        if (being) this.events.effect(being, p.n('type'));
        break;
      }
      case 'SMSG_NPC_INT_INPUT':
        this.activeNpc = p.n('block id');
        this.events.dialog({ type: 'numberPrompt' });
        break;
      case 'SMSG_NPC_STR_INPUT':
        this.activeNpc = p.n('block id');
        this.events.dialog({ type: 'textPrompt' });
        break;
      case 'SMSG_NPC_COMMAND': {
        // Orders from the script to the window (protocol.h of the Mana client): 5 close, 9 clear what was written.
        const command = p.n('command');
        if (command === 5) {
          // With close2 the script waits for the client to confirm the close before going on (for example, to
          // open a shop): the answer is the same as if the player had pressed "Close".
          this.activeNpc = p.n('npc id');
          this.dialogClose();
          this.events.dialog({ type: 'end' });
        } else if (command === 9) this.events.dialog({ type: 'clear' });
        break;
      }
      case 'SMSG_SCRIPT_MESSAGE':
        // A loose message from a script (the smsg command): it goes to the chat, with no name.
        this._chatLine('script', p.tail());
        break;
      case 'SMSG_PVP_MAP_MODE':
      case 'SMSG_PVP_SET': {
        if (p.name === 'SMSG_PVP_MAP_MODE') this.pvpMap = p.n('status') !== 0;
        else this.pvpChannels.set(p.n('block id'), p.n('channel'));
        // A player attacked, or on the way to be, where it is no longer allowed: the server would refuse every
        // blow without a word.
        this._stopForbiddenAttack();
        this.events.pvp();
        break;
      }
      case 'SMSG_PLAYER_ATTACK_RANGE':
        this.attackRange = Math.max(1, p.n('attack range'));
        break;
      case 'SMSG_NPC_BUY_SELL_CHOICE':
        // A script can open the shop (the "shop" command): the server closes the dialog and sends the shop.
        if (this.activeNpc !== null) {
          this.dialogClose();
          this.events.dialog({ type: 'end' });
        }
        clearTimeout(this._shopTimer);   // a new shop: nothing of the one before waits
        this.shop = { npc: p.n('block id'), mode: 'choose', offer: [], prices: new Map(), pending: null, answered: false };
        this.events.shop();
        break;
      case 'SMSG_NPC_BUY':
        if (!this.shop) break;
        this.shop.mode = 'buy';
        this.shop.offer = p.records().map((r) => ({ item: r.n('name id'), price: r.n('actual price') }));
        this.events.shop();
        break;
      case 'SMSG_NPC_SELL':
        if (!this.shop) break;
        this.shop.mode = 'sell';
        this.shop.prices = new Map(p.records().map((r) => [r.n('ioff2'), r.n('actual price')]));
        this.events.shop();
        break;
      case 'SMSG_NPC_BUY_RESPONSE':
      case 'SMSG_NPC_SELL_RESPONSE': {
        // The server sends the coins and the inventory changed before its answer: they are already counted.
        const mode = p.name === 'SMSG_NPC_SELL_RESPONSE' ? 'sell' : 'buy';
        const fail = p.n('fail');
        const asked = this._shopAnswered(mode);
        const answer = { mode, done: fail === 0, refusal: fail === 0 ? null : this._shopRefusal(mode, fail, asked),
          item: asked?.item ?? null, amount: asked?.amount ?? 0, total: asked?.total ?? 0 };
        // A refusal is said by the open shop's button; one of a shop closed meanwhile, by a notice.
        if (!answer.done && !asked?.mine) this.events.notice(answer.refusal.text);
        // The inventory changed: the shopkeeper is asked for the list again, with what is left to sell.
        // Not over a list the player asked for meanwhile, which still waits its turn (shopRequest).
        if (answer.done && mode === 'sell' && this.shop && this.shop.mode === 'sell' && !this._shopListTimer) this.shopRequest('sell');
        this.events.shop({ answer: asked?.mine ? answer : null });
        break;
      }
      case 'SMSG_PLAYER_WARP':
        // From here on what comes waits for relocate() (which may run within this call, for the same map).
        this._held = [];
        // The server closed the storage on its side without a word (pc_setpos): the window goes now, not when
        // the new map is loaded, or what it moved meanwhile would be dropped.
        this.storage.drop();
        this.events.mapChange(p.text('map name').replace(/\.gat$/, ''), p.n('x'), p.n('y'));
        break;
      case 'SMSG_MAP_MASK':
        // A script's mapmask: which layers of the map show (the server sends the map's own after a map change,
        // when the map keeps one; it waited for the new map in _held).
        this.map.setMask(p.n('mask'));
        break;
      case 'SMSG_BEING_CHAT': {
        // What a being says for those nearby, the local player included (clif_parse_GlobalMessage sends it to
        // the whole area; npctalk goes through clif_message). The server writes "name : " in front when the
        // name has 4 letters or more (clif_message_sub).
        const text = p.tail();
        if (text.startsWith(HIDDEN_ORDER)) break;
        const being = this.beings.get(p.n('block id'));
        const known = being && being.type !== 'monster' ? being.name : '';
        const kind = being === this.localPlayer ? 'local' : !being || being.type === 'player' ? 'player' : 'npc';
        const npc = !!being && being.type === 'npc';
        let cut = known && known.length < 4 && !npc ? -1 : text.indexOf(' : ');
        // An NPC's signature is the name the server gave it, which may be longer than the one shown (cut at its #)
        // or empty (then it signs nothing), and only one of 4 letters or more (clif_message_sub). Before its name
        // arrives any "x : " of 4 letters or more is taken for one, which tmwAthena's NPCs always are.
        if (npc) {
          const signed = being.named ? being.serverName.length >= 4 && text.startsWith(`${being.serverName} : `) : cut >= 4;
          cut = signed ? (being.named ? being.serverName.length : cut) : -1;
        }
        const speaker = npc ? npcName(known || (cut > 0 ? text.slice(0, cut) : ''))
          : known || (cut > 0 ? text.slice(0, cut) : (being && being.name) || '');
        if (kind === 'player' && this.events.ignores(speaker)) break;    // an ignored player: neither line nor bubble
        const line = this._chatLine(kind, cut > 0 ? text.slice(cut + 3) : text, { speaker });
        if (line && being) being.say(line.text);
        break;
      }
      case 'SMSG_PLAYER_CHAT': {
        // The server speaking to this player alone (clif_displaymessage): what a command answers, a warning.
        // The first of a connection, signed by the server, is its message of the day (pc_show_motd, sent once
        // on entering): kept once per session, since a reconnection brings it again.
        const text = p.tail();
        if (this.trade.takesServerLine(text)) break;
        if (this._takesDropAnswer(text)) break;
        // The server's answer to a store: its known refusal is said by storage.js; a line in other words shows
        // over the storage window too, which covers the chat.
        const stored = this.storage.takesServerLine(text);
        if (stored === 'taken') break;
        if (stored === 'said') this.events.notice(cleanText(text, this.data).trim());
        const first = !this._serverSpoke;
        this._serverSpoke = true;
        const signed = `${SERVER_NAME} : `;
        if (first && text.startsWith(signed)) {
          const said = cleanText(text.slice(signed.length), this.data).trim();
          if (this._daysMessages.has(said)) break;
          this._daysMessages.add(said);
          this._chatLine('messageOfTheDay', said, { speaker: SERVER_NAME });
        } else this._chatLine('server', text);
        break;
      }
      case 'SMSG_GM_CHAT': {
        // An announcement to every player (an administrator's @broadcast or @localbroadcast, a script's
        // announce). An administrator's comes as "name : text" (atcommand_broadcast); a script's, bare. The
        // packet does not tell them apart: what comes before " : " is taken as who announced only when it
        // can be a character's name (4 to 23 of the letters the server allows), so "Gran feria del día : …"
        // stays the script's text. A script text whose start looks like a name ("Feria : …") still reads as
        // announced by "Feria".
        const text = p.tail();
        const cut = text.indexOf(' : ');
        const from = cut > 0 && isCharacterName(text.slice(0, cut)) ? text.slice(0, cut) : '';
        const line = this._chatLine('announcement', from ? text.slice(cut + 3) : text, { speaker: from });
        if (line) this.events.announcement(line);
        break;
      }
      case 'SMSG_BEING_EMOTION': {
        // An emote, of any being in sight, the local player's included: the server sends it back to the whole
        // area. The Mana client drops those of a player it ignores (beinghandler.cpp, PlayerPermissions::EMOTE).
        const being = this.beings.get(p.n('block id'));
        if (!being || p.n('type') < 1) break;
        if (being.type === 'player' && being !== this.localPlayer && this.events.ignores(being.name)) break;
        being.emote = { id: p.n('type') - 1, since: performance.now() };
        this.events.emote(being, being.emote.id);
        break;
      }
      case 'SMSG_WHISPER': {
        const name = p.text('char name');
        const text = p.tail();
        if (text.startsWith(HIDDEN_ORDER)) break;
        if (name === SERVER_NAME) this._chatLine('server', text);
        else if (!this.events.ignores(name)) this._chatLine('whisper', text, { speaker: name });
        break;
      }
      case 'SMSG_WHISPER_RESPONSE': {
        // Answers come in the order the whispers went out. A whisper the server refuses (too long, muted,
        // spam) gets no answer at all, so one that waited too long is no longer expected.
        const flag = p.n('flag');
        const now = performance.now();
        while (this.sentWhispers.length && now - this.sentWhispers[0].sentAt > WHISPER_ANSWER_WAIT) {
          this.sentWhispers.shift();
        }
        const sent = this.sentWhispers.shift();
        if (!sent) {
          if (flag !== 0) this.events.notice(t('chat.whisper.failed'));
          break;
        }
        sent.line.status = flag === 0 ? 'delivered' : 'failed';
        // Only a failure is told, as in the Mana client: a whisper that arrived needs no notice.
        if (flag !== 0) {
          this.events.notice(t(WHISPER_ANSWERS.includes(flag) ? `chat.whisper.${flag}` : 'chat.whisper.failed',
            { name: sent.line.to }));
        }
        this.events.chat(null);
        break;
      }
      case 'SMSG_CONNECTION_PROBLEM':
        // The server ends the session and says why (tmwa/src/map/clif.cpp, clif_authfail_fd); it closes the
        // connection right after.
        this.problem = p.n('error code');
        this._lost();
        break;
      case 'SMSG_ONLINE_LIST':
        // Everyone on the server, hidden GMs left out (clif_send_online_list).
        this.online = p.records().map((r) => (
          { name: r.text('char name'), level: r.n('level'), gm: r.n('gm level') > 0 }));
        this.events.online(this.online);
        break;
      default:
        break;
    }
  }

  // --- what the player asks for --------------------------------------------------------------------------

  /** The dialog and the shop are over without an answer: the server lets go of the NPC without saying so when
   *  the map changes, which a respawn does too (clif_parse_LoadEndAck), and the connection is lost with it. Not
   *  at a death: the server holds the NPC then, and a script goes on if the player is resurrected in place. */
  _dropDialog() {
    if (this.shop) this.shopClose();
    if (this.activeNpc === null) return;
    this.activeNpc = null;
    this.events.dialog({ type: 'end' });
  }

  /**
   * For the test API: draws `map` with the local player on (x, y) without telling the server, or, with viewing
   * false, the map played again. While another map is viewed the client takes no game action (canAct), and what
   * it was doing (a walk, an attack, an action on its way) is dropped, since its coordinates were of the map
   * played.
   */
  view(map, x, y, viewing = true) {
    this.viewing = viewing;
    this.map = map;
    this.pendingAction = null;
    this.finalDestination = null;
    this.awaitingArrival = false;
    if (viewing) this.attacking = false;
    this.localPlayer.placeAt(x, y);
  }

  relocate(map, x, y) {
    this.map = map;
    this.viewing = false;
    // Every map change, also within the same map, starts at mask 1, as the Mana client, which reads the map again on
    // each one; the server sends the mask straight after it when the map keeps one, and it comes below with what
    // waited.
    map.setMask(1);
    this._clearAround(x, y);
    this.party.mapChanged();
    this.localPlayer.dead = false;
    this.connection.send('CMSG_MAP_LOADED');
    // What came after the map change, in order; another map change among it waits again for its own map, with what
    // follows.
    const held = this._held || [];
    this._held = null;
    while (held.length && !this._held) this._handle(held.shift());
    if (this._held) this._held.unshift(...held);
  }

  /** Forgets what was around the character and what it was doing, and puts it on (x, y). */
  _clearAround(x, y) {
    this._dropDialog();
    this.storage.drop();           // a new session, or a map change: the server holds no storage open
    for (const id of [...this.beings.keys()]) if (id !== this.localPlayer.id) this.beings.delete(id);
    this.floorItems.clear();
    this.localPlayer.placeAt(x, y);
    this.pendingAction = null;
    this.finalDestination = null;
    this.awaitingArrival = false;
    this._stop = null;             // the answers of the map left say nothing of this one
    this._lastAnswer = null;
    this._unanswered = 0;          // the server forgets the walk on a map change
    this._leg = null;
    this._givenUp = null;
    this.target = null;
    this.attacking = false;
    this.attackers.clear();
    this.lastBlowAt = -Infinity;    // combat ends with the map change
    this.pvpMap = false;
    this.pvpChannels.clear();     // the server tells the local player's channel again on entering (clif_spawnpc)
    this.pickUpsAsked = [];
    this._releasePickUpNotices();
    this.events.pvp();
  }

  /** Walks towards destination (within range tiles of it), a leg at a time. retried: this leg is asked for the
   *  second time. Returns false when no path leads there, or none the server would take. */
  _walkTo(destination, range = 0, retried = false) {
    if (this.localPlayer.sitting) {  // walking stands you up: the server does it on its own, without saying so
      this.localPlayer.sitting = false;
      this.events.change();
    }
    const from = this.localPlayer.tile();
    const path = this.map.findPath(from, destination, range);
    if (path === null) return false;
    if (path.length === 0) { this._onArrival(); return true; }
    // The leg ends where the server's own search finds its way (it refuses a walk it does not, without a word).
    const steps = this.map.legOf(from, path, MAX_PATH_LEG);
    if (!steps) return false;
    this.finalDestination = path.length > steps ? { destination, range } : null;
    const goal = path[steps - 1];
    this._askDestination(goal);
    this.awaitingArrival = true;
    this._walking = false;       // becomes true when the server accepts the leg
    this._waited = 0;
    this._leg = { destination, range, retried, goal };
    this._givenUp = null;
    this._stop = null;
    return true;
  }

  _onArrival() {
    this.awaitingArrival = false;
    if (this.finalDestination) {
      const { destination, range } = this.finalDestination;
      this.finalDestination = null;
      this._walkTo(destination, range);
      return;
    }
    const a = this.pendingAction;
    if (!a) return;
    this.pendingAction = null;
    if (a.type === 'talk') {
      this.trade.withdrawPending();      // talking to an NPC goes first: the server refuses requests meanwhile
      this.storage.talked();       // what follows may be a storage opened anew
      this.connection.send('CMSG_NPC_TALK', { 'block id': a.id, unused: 0 });
    } else if (a.type === 'attack') {
      const being = this.beings.get(a.id);
      if (being && !this._attackForbidden(being)) {
        this.target = a.id;
        this.targetForSpells = false;
        this.attacking = true;
        this.connection.send('CMSG_PLAYER_CHANGE_ACT', { 'target id': a.id, action: CONTINUOUS_ATTACK });
      }
    } else if (a.type === 'pickUp') {
      const entry = this.floorItems.get(a.id);
      if (entry) {
        this.pickUpsAsked.push({ id: a.id, item: entry.item, at: performance.now() });
        this.connection.send('CMSG_ITEM_PICKUP', { 'object id': a.id });
      }
    } else if (a.type === 'trade') {
      const being = this.beings.get(a.id);
      if (being && !being.dead) this.trade.send(being);
    }
  }

  /** The server granted the pick-up of that floor item (the local player's pick-up action on it). */
  _pickUpAnswered(id) {
    const i = this.pickUpsAsked.findIndex((asked) => asked.id === id);
    if (i >= 0) this.pickUpsAsked.splice(i, 1);
  }

  /** What came into the bag is what a pick-up asked for and not answered yet would bring (the item and amount of
   *  its floor item, still lying): its notice is held until the server's yes to that pick-up, or PICKUP_YES_WAIT.
   *  Returns whether it was held. */
  _holdPickUpNotice(item, amount, text) {
    const now = performance.now();
    const asked = this.pickUpsAsked.find((one) => {
      const lying = this.floorItems.get(one.id);
      // One asked longer ago than the server takes to answer will get no answer (as _pickUpRefused has it).
      return now - one.at < PICKUP_ANSWER_WAIT && lying && lying.item === item && lying.amount === amount && !this._heldPickUps.some((held) => held.id === one.id);
    });
    if (!asked) return false;
    const held = { id: asked.id, amount, text, timer: 0 };
    held.timer = setTimeout(() => {
      this._heldPickUps = this._heldPickUps.filter((one) => one !== held);
      this.events.notice(text);
    }, PICKUP_YES_WAIT);
    this._heldPickUps.push(held);
    return true;
  }

  /** The server's yes to the local player's pick-up of a floor item (taken: the item, still lying, if known): what
   *  it brought is shown by whoever listens (events.pickedUp answers whether it did), else by the notice held. */
  _pickUpGranted(id, taken) {
    const held = this._heldPickUps.find((one) => one.id === id);
    if (!held) return;
    clearTimeout(held.timer);
    this._heldPickUps = this._heldPickUps.filter((one) => one !== held);
    const shown = !!taken && !!this.events.pickedUp && this.events.pickedUp(taken, held.amount, held.text);
    if (!shown) this.events.notice(held.text);
  }

  /** The notices held for pick-ups whose yes has not come show now (the map changes, the session ends). */
  _releasePickUpNotices() {
    for (const held of this._heldPickUps) { clearTimeout(held.timer); this.events.notice(held.text); }
    this._heldPickUps = [];
  }

  /**
   * A refusal to put something in the bag came. The server sends the same one for what is no pick-up (a script's
   * getitem, a monster's drop given straight to the player, storage) and never says which item (clif_additem):
   * it answers the oldest pick-up asked, if any is waiting. Returns the item to name, or null when the refusal
   * cannot be tied to one with confidence: no pick-up waiting, or several waiting for different floor items (one
   * of them may get no answer at all).
   */
  _pickUpRefused() {
    const now = performance.now();
    this.pickUpsAsked = this.pickUpsAsked.filter((asked) => now - asked.at < PICKUP_ANSWER_WAIT);
    const oldest = this.pickUpsAsked.shift();
    if (!oldest) return null;
    return this.pickUpsAsked.every((asked) => asked.id === oldest.id) ? oldest.item : null;
  }

  /** Walks within reach tiles of a player, then asks it for a trade. */
  walkThenTrade(being, reach) {
    this._stopAttack();
    this.pendingAction = { type: 'trade', id: being.id };
    this._walkTo(being.tile(), reach);
  }

  /** Ends an attack and drops its target. A target picked with a key and not attacked stays. */
  _stopAttack() {
    if (this.attacking) {
      this.attacking = false;
      this.target = null;
      this.connection.send('CMSG_PLAYER_STOP_ATTACK');
    }
  }

  /** Left Shift, as in the Mana client (localplayer.cpp, stopAttack): stops attacking, also on the way to a
   *  monster, and drops the target. */
  stopAttack() {
    this._stopAttack();
    this.target = null;
    if (this.pendingAction && this.pendingAction.type === 'attack') this.pendingAction = null;
  }

  /** Combat: the local player's attack is under way, or it gave or took a blow in the last COMBAT_MS. Never while
   *  dead, nor without a connection. */
  inCombat(now = performance.now()) {
    if (this.offline || this.viewing || this.localPlayer.dead) return false;
    return this.attackUnderWay() || now - this.lastBlowAt < waits.combat;
  }

  /** Whether the local player is attacking or on its way to attack. */
  attackUnderWay() { return this.attacking || (this.pendingAction !== null && this.pendingAction.type === 'attack'); }

  canAct() {
    return !this.offline && !this.viewing && !this.localPlayer.dead && this.activeNpc === null && this.shop === null
      && !this.trade.windowOpen && !this.storage.open;
  }

  /** Walks to a tile (the nearest walkable one, up to 3 away). Where no path leads, the interface is told
   *  (events.noWay, at the tile asked for) and it returns false. */
  goTo(x, y) {
    if (!this.canAct()) return false;
    const destination = this.map.nearestWalkable({ x, y });
    if (!destination) { this.events.noWay(x, y); return false; }
    this._stopAttack();
    this.attackers.clear();          // walking away on purpose: who hit before is left behind, not fought again
    this.pendingAction = null;
    if (this._walkTo(destination)) return destination;
    this.events.noWay(x, y);
    return false;
  }

  /** Stops the character on the tile where its current step ends (when the movement keys are released), also
   *  a walk asked for that the server has not answered yet (a slow connection): it walks back to where it is. */
  stop() {
    // Not while dead or without a connection: the server stopped the walk itself, or hears nothing.
    if (this.viewing || this.offline || this.localPlayer.dead) return;
    if (!this.localPlayer.isMoving() && !this.awaitingArrival) return;
    const c = this.localPlayer.tile();
    this.finalDestination = null;
    this.pendingAction = null;
    this._leg = null;            // a stop is not asked for again
    this._givenUp = null;
    this._askDestination(c);
  }

  /** Asks the server to walk the local player to a tile. tmwAthena answers in order, but not every walk: one
   *  that comes while walking waits for the step under way to end (pc_walktoxy sets change_walk_target), and
   *  another before that end is answered at once in its place (pc_walktoxy_sub clears the flag), so the first
   *  never is; nor one its search finds no path for. _unanswered is what was asked and not answered, for the
   *  diagnostics. */
  _askDestination(tile) {
    this.connection.send('CMSG_PLAYER_CHANGE_DEST', { pos: new Uint8Array(buildPos1(tile.x, tile.y)) });
    this._unanswered++;
    this._askedAt = this.clock;
  }

  /** The arrows let go: the walk ends on `target` (the tile being entered and the server's lead), which the server
   *  is asked for unless it is already where the walk goes. Nothing pending stays. Which answer is the stop's
   *  cannot be told (it may name a tile asked for before, and some answers never come: _askDestination), so for a
   *  leg's wait only answers that lead to its tile are followed: the server answers the stop after all those
   *  before it and walks there, and the answers before it that lead elsewhere (ahead, or the old way before a turn)
   *  would draw the player there and back. before: the tile the arrows last asked for (for the diagnostics). */
  stopAt(target, before) {
    if (this.viewing || this.offline || this.localPlayer.dead) return;
    this.finalDestination = null;
    this.pendingAction = null;
    this._leg = null;
    this._givenUp = null;
    const inFlight = this._unanswered;
    this._askDestination(target);
    this._stop = { target: { x: target.x, y: target.y }, at: this.clock };
    const from = this.localPlayer.tile();
    log(`stopAt from ${from.x},${from.y} stop ${target.x},${target.y} before ${before.x},${before.y} `
      + `last answer ${this._lastAnswer ? `${this._lastAnswer.x},${this._lastAnswer.y}` : 'none'} in flight ${inFlight}`);
    this._cutAtStop();
  }

  /** The local player's path ends on the tile it was asked to stop on, where that is on it. */
  _cutAtStop() {
    const me = this.localPlayer, t = this._stop && this._stop.target;
    if (!t) return;
    if (me.step && me.step.to.x === t.x && me.step.to.y === t.y) { me.path = []; return; }
    const i = me.path.findIndex((c) => c.x === t.x && c.y === t.y);
    // Off the way it is drawn going (the arrows turned just before they were let go): the step under way ends
    // the walk, and the stop's answer brings it to the stop's tile, not the way of before and back.
    me.path.length = i >= 0 ? i + 1 : 0;
  }

  tapBeing(being) {
    if (!this.canAct() || being === this.localPlayer || being.dead) return false;
    if (being.type === 'npc') {
      this._stopAttack();
      this.pendingAction = { type: 'talk', id: being.id };
      return this._walkTo(being.tile(), 2);
    }
    if (being.type === 'monster') {
      this.pendingAction = { type: 'attack', id: being.id };
      return this._walkTo(being.tile(), this.attackRange);  // with a bow there is no need to get next to the monster
    }
    return false;
  }

  tapFloorItem(id) {
    const entry = this.floorItems.get(id);
    if (!this.canAct() || !entry) return;
    this._stopAttack();
    this.pendingAction = { type: 'pickUp', id };
    this._walkTo({ x: entry.x, y: entry.y }, 1);
  }

  /** The being of that type (or the floor item) nearest to the character, up to BUTTON_REACH tiles. */
  _nearest(candidates, position) {
    let best = null;
    let distance = BUTTON_REACH + 1;
    for (const candidate of candidates) {
      const { x, y } = position(candidate);
      const d = Math.max(Math.abs(x - this.localPlayer.x), Math.abs(y - this.localPlayer.y));
      if (d < distance) { best = candidate; distance = d; }
    }
    return best;
  }

  /** The living being of a type ('monster', 'npc', 'player') nearest to the character, up to BUTTON_REACH tiles. */
  nearestBeing(type) {
    return this._nearest([...this.beings.values()].filter((b) => b.type === type && !b.dead && b !== this.localPlayer),
      (b) => b.tile());
  }

  nearestMonster() { return this.nearestBeing('monster'); }

  /** The keys A, N and Q: the nearest being of a type becomes the target, without attacking it. */
  targetNearest(type) {
    if (!this.canAct()) return null;
    const being = this.nearestBeing(type);
    if (being && (being.id !== this.target || this.targetForSpells)) {
      this._stopAttack();
      this.target = being.id;
      this.targetForSpells = false;
    }
    return being;
  }

  /** Attacks a monster as the Mana client's click does (LocalPlayer::attack): it becomes the target at once, and an
   *  attack under way on another is not stopped first; the new one's request replaces it (on arrival, at once when
   *  in reach). One that no path reaches gets nothing asked for: the attack under way stops, and it stays the
   *  target only. */
  attackBeing(being) {
    if (!this.canAct() || !being || being === this.localPlayer || being.dead || being.type !== 'monster') return;
    if (this.pendingAction && this.pendingAction.id !== being.id) this.pendingAction = null;
    this.target = being.id;
    this.targetForSpells = false;
    if (this.tapBeing(being)) return;
    this.pendingAction = null;
    this._stopAttack();
    this.target = being.id;
  }

  /** A being tapped once on a touch screen becomes the target, without acting on it: an attack under way on
   *  another stops. A player is a target for spells only, as one picked by its player menu. */
  selectTarget(being) {
    if (!being || being === this.localPlayer || being.dead) return;
    if (being.id !== this.target) this._stopAttack();
    if (this.pendingAction && this.pendingAction.id !== being.id) this.pendingAction = null;
    this.target = being.id;
    this.targetForSpells = being.type === 'player';
  }

  /** A being gone from sight, or replaced under its id: it is no longer the target, nor the attacker the thumb
   *  button answers. */
  _forget(id) {
    if (this.target === id) { this.target = null; this.attacking = false; }
    if (this.lastAttacker && this.lastAttacker.id === id) this.lastAttacker = null;
    this.attackers.delete(id);
  }

  /** Keep fighting: the monster the local player attacked died; the nearest attacker, a monster whose blow reached
   *  it in the last ATTACKER_MS and that stands within its attack range and ATTACKER_REACH tiles more, is attacked at
   *  once, as a tap on it would, where the setting is on and the player can act (no dialog, shop, trade or storage
   *  open). Never another player. */
  _keepFighting() {
    if (!this.keepFighting || !this.canAct()) return;
    const now = performance.now();
    let nearest = null;
    let distance = Infinity;
    for (const [id, at] of this.attackers) {
      const being = this.beings.get(id);
      if (!being || being.dead || now - at > waits.combat) { this.attackers.delete(id); continue; }
      const c = being.tile();
      const d = Math.max(Math.abs(c.x - this.localPlayer.x), Math.abs(c.y - this.localPlayer.y));
      if (d <= this.attackRange + ATTACKER_REACH && d < distance) { nearest = being; distance = d; }
    }
    if (nearest) this.attackBeing(nearest);
  }

  /** A target dropped without stopping anything else: a floor item became the target instead. */
  dropTarget() {
    this._stopAttack();
    this.target = null;
  }

  /** A player picked by opening its player menu becomes the target, unless an attack is under way: a target for
   *  spells only (a spell shortcut names it), marked as any other, which the attack keys leave alone. */
  pickTarget(being) {
    if (this.attacking || !being || being === this.localPlayer || being.dead || being.type !== 'player') return;
    this.target = being.id;
    this.targetForSpells = true;
  }

  /** The key T: talks to the NPC that is the target or, if the target is no NPC, to the nearest one. */
  talkToTarget() {
    const current = this.beings.get(this.target);
    const npc = current && current.type === 'npc' ? current : this.nearestBeing('npc');
    if (npc) this.tapBeing(npc);
    return !!npc;
  }

  nearestFloorItem() {
    const near = this._nearest([...this.floorItems.entries()], ([, entry]) => entry);
    return near ? near[0] : null;
  }

  /**
   * Whether the server lets the local player attack another player (battle_check_target, pc_iskiller): on a PvP
   * map, or when both are in the same PvP channel. Channel 1 also needs a map without the "nopvp" flag, which the
   * server does not tell: there it refuses the attack without a word, and the client cannot know.
   */
  canAttackPlayer(being) {
    if (!being || being.type !== 'player' || being === this.localPlayer || being.dead) return false;
    if (this.pvpMap) return true;
    const mine = this.pvpChannels.get(this.localPlayer.id) || 0;
    return mine >= 1 && mine === (this.pvpChannels.get(being.id) || 0);
  }

  /** Whether the server would refuse an attack on that being, a player where PvP does not allow it: then it says
   *  why (unless the player is dead) and returns true. */
  _attackForbidden(being) {
    if (being.type !== 'player' || this.canAttackPlayer(being)) return false;
    if (!being.dead) {
      const name = being.name || t('combat.someone');
      const mine = this.pvpChannels.get(this.localPlayer.id) || 0;
      this.events.notice(t(mine >= 1 ? 'combat.pvpOtherChannel' : 'combat.pvpOff', { name }));
    }
    return true;
  }

  /** Stops an attack on a player, under way or on its way, that PvP no longer allows, saying why. */
  _stopForbiddenAttack() {
    const id = this.attacking ? this.target : this.pendingAction?.type === 'attack' ? this.pendingAction.id : null;
    const being = this.beings.get(id);
    if (being && this._attackForbidden(being)) this.stopAttack();
  }

  /** Goes for another player and attacks it, where the server allows it (the player menu's "Attack", or a key
   *  with that player as the target: never a plain tap). Returns whether it did. */
  attackPlayer(being) {
    if (!this.canAct() || !this.canAttackPlayer(being)) return false;
    this.pendingAction = { type: 'attack', id: being.id };
    this._walkTo(being.tile(), this.attackRange);
    return true;
  }

  /** A blow told (an attack's, or a skill's): the attacker's attack and missile, the hit effect, the damage over
   *  the one struck. type: the server's DamageType. */
  _blowTold(attacker, struck, damage, type) {
    // The weapon's, or the monster attack this blow is drawn as (attack 1, or a distance attack that fits it).
    const attack = this._attackOf(attacker, struck);
    if (attacker && struck && attacker.sprite) {
      attacker.dir = direction(struck.x - attacker.x, struck.y - attacker.y, attacker.dir);
      // Its attack action (being.cpp, setAction): the weapon's, a monster attack's, or the plain attack.
      const action = attacker.type === 'monster' ? attack.action
        : this.data.item(attacker.look.weapon).attackAction;
      attacker.playAttack(action || 'attack');
    }
    // A monster attack's attack effect, on the attacker at each blow and turned to where it faces (setAction:
    // down 0 degrees, left 90, up 180, right 270). The Mana client turns it first and faces the victim after
    // (handleAttack); here it faces the victim first, so a monster that turns to strike breathes towards it.
    if (attacker && attacker.type === 'monster') {
      const effect = attack.effect;
      if (effect !== null && effect !== undefined) {
        this.events.effect(attacker, effect, true, ATTACK_EFFECT_ROTATION[attacker.dir] ?? 0);
      }
    }
    // A ranged attack's missile, on a hit or a miss alike (being.cpp, handleAttack): a player's from its weapon,
    // a monster's from its attack in the data.
    if (attacker && struck) {
      const missile = attack.missile;
      if (missile) this.events.missile(attacker, struck, missile);
    }
    if (struck) {
      const toMe = struck === this.localPlayer;
      // Combat: a blow the local player gave or took, a hit or a miss (never one it deals itself, as a script may).
      if (toMe !== (attacker === this.localPlayer) && !this.localPlayer.dead) this.lastBlowAt = performance.now();
      if (toMe && attacker && attacker.type === 'player' && attacker !== this.localPlayer) this._toldAttack(attacker);
      // Who hit the local player last: the thumb button answers it for a while.
      if (toMe && attacker && attacker !== this.localPlayer) this.lastAttacker = { id: attacker.id, at: performance.now() };
      if (toMe && attacker && attacker.type === 'monster') this.attackers.set(attacker.id, performance.now());
      if (struck.sitting) {                                 // a hit gets whoever was sitting back up
        struck.sitting = false;
        if (toMe) this.events.change();
      }
      if (damage > 0 && struck.maxHp) struck.hp = Math.max(0, struck.hp - damage);
      // The hit effect plays as the blow lands, as the Mana client times it (takeDamage, at the blow), also
      // when a missile is still on its way: the attacker's weapon's or attack's, or else 26 and 28.
      if (damage > 0) {
        this.events.effect(struck, type === CRITICAL ? attack.criticalHitEffect ?? EFFECT_CRITICAL
          : attack.hitEffect ?? EFFECT_HIT, true);
      }
      this.events.blow(attacker || null, struck, damage, attacker && attacker.type === 'monster'
        ? { attack: attack.id ?? 1, distance: tileDistance(attacker, struck) } : null);
      const kind = damageKind(type, damage, attacker === this.localPlayer, struck.type === 'monster');
      this.floatingTexts.push({
        x: struck.px, y: struck.py - 40, age: 0, kind,
        text: damage > 0 ? String(damage) : t(type === DODGE ? 'combat.dodge' : 'combat.miss'),
      });
    }
  }

  /** Another player hit or missed the local player: said by name, once in a while per attacker. */
  _toldAttack(attacker) {
    const now = performance.now();
    if (now - (this._attackedBy.get(attacker.id) ?? -Infinity) < ATTACKED_TOLD_EVERY_MS) return;
    this._attackedBy.set(attacker.id, now);
    this.events.notice(t('combat.attackedBy', { name: attacker.name || t('combat.someone') }));
  }

  /**
   * "Attack" button and Ctrl key: goes for the monster that is the target, if it is still alive, or else for the
   * nearest monster. playerTarget (the keys): a player that is the target is attacked too, where the server
   * allows it, unless it was picked by its player menu (a target for spells only); the button never attacks a
   * player.
   */
  attackNearest(playerTarget = false) {
    const current = this.beings.get(this.target);
    if (playerTarget && current && current.type === 'player' && !this.targetForSpells && this.canAttackPlayer(current)) {
      return this.attackPlayer(current);
    }
    const being = current && current.type === 'monster' && !current.dead ? current : this.nearestMonster();
    if (being) this.tapBeing(being);
    return !!being;
  }

  /** "Pick up" button: goes for the nearest thing on the floor. */
  pickUpNearest() {
    const id = this.nearestFloorItem();
    if (id !== null) this.tapFloorItem(id);
    return id !== null;
  }

  /**
   * Faces the local player another way without walking ('down', 'left', 'up', 'right'), as the Mana client's
   * Alt + an arrow: CMSG_PLAYER_CHANGE_DIR, and the server tells the players around. Not while walking (the walk
   * decides where it faces). Returns whether it turned.
   */
  turn(facing) {
    const me = this.localPlayer;
    if (!this.canAct() || me.isMoving() || me.dir === facing || !DIRECTION_BITS[facing]) return false;
    me.dir = facing;
    this.connection.send('CMSG_PLAYER_CHANGE_DIR', { unused: 0, 'client dir': DIRECTION_BITS[facing] });
    return true;
  }

  /** Sit down or stand up. Sitting recovers HP at twice the speed; it can only be done standing still. */
  toggleSit() {
    if (!this.canAct() || this.localPlayer.isMoving()) return;
    this._stopAttack();
    const action = this.localPlayer.sitting ? STAND : SIT;
    this.connection.send('CMSG_PLAYER_CHANGE_ACT', { 'target id': 0, action });
  }

  /** Spends points on a stat ('strength', 'agility'…); the server answers with the new value and cost. */
  raiseStat(name) {
    const index = STATS.indexOf(name);
    if (index < 0) return;
    this.connection.send('CMSG_STAT_UPDATE_REQUEST', { asp: SP_STAT + index, unused: 1 });
  }

  inventoryChanged() { this._inventoryChanged(); }

  /**
   * Carrying half of the maximum weight or more stops the natural regeneration of HP and MP: the server heals
   * only while weight * 100 / max weight < natural_heal_weight_rate, 50 (tmwa/src/map/pc.cpp, pc_natural_heal).
   * Told once when the weight crosses that line, as the Mana client does (net/tmwa/playerhandler.cpp; its test,
   * weight >= max / 2, rounds an odd maximum the other way from the server's).
   */
  _checkWeight() {
    const { weight, maxWeight } = this.status;
    const overweight = maxWeight > 0 && weight * 2 >= maxWeight;
    // The server also starts its status effect SC_WEIGHT50 then (right after the weight, pc_checkweighticon),
    // whose start message, when the data gives it one, says this already: then only that one is said.
    const saidByEffect = !!this.data.statusEffects?.get(SC_WEIGHT50)?.start.message;
    this._crossedHalf = overweight && !this.overweight;
    if (this._crossedHalf && !saidByEffect) this.events.notice(t('notice.overweight'));
    this.overweight = overweight;
  }

  /**
   * Whether a status effect's start or end message is to be said. The server starts SC_WEIGHT50 again on coming
   * down from nine tenths of the maximum weight (pc_checkweighticon), with the player overweight all along: its
   * start message is said only when the weight just crossed half of the maximum (once: not again when the server
   * puts the effect back after a death, pc_setpos).
   */
  statusMessageWanted(id, active) {
    if (!active || id !== SC_WEIGHT50) return true;
    const crossed = this._crossedHalf;
    this._crossedHalf = false;
    return crossed;
  }

  /** The inventory changed: my visible clothes are what the inventory says I am wearing, but for what the
   *  server told otherwise (see _lookTold). */
  _inventoryChanged() {
    const look = this._wornLook();
    for (const [slot, told] of Object.entries(this._toldLook)) {
      if ((look[slot] || 0) !== told.worn) delete this._toldLook[slot];
      else if (told.item) look[slot] = told.item;
      else delete look[slot];
    }
    this.localPlayer.look = look;
    this._redress(this.localPlayer);
    this.events.change();
  }

  /** What can be done with what is in an inventory slot: {use, equip, unequip}. */
  itemOptions(slot) {
    const entry = this.inventory.get(slot);
    if (!entry) return {};
    const ammo = entry.positions === AMMO_POSITION;
    return {
      use: !entry.isEquipment && !ammo
        && (entry.type === ITEM_TYPE_USE || this.data.item(entry.item).type === 'usable'),
      equip: (entry.isEquipment || ammo) && !entry.equipped,
      // Ammunition comes off as any equipment does (the server answers SMSG_PLAYER_UNEQUIP, pc_unequipitem).
      unequip: (entry.isEquipment || ammo) && !!entry.equipped,
    };
  }

  // The server refuses a dead player every use, equipping, unequipping and dropping of an item (clif.cpp,
  // clif_parse_UseItem, EquipItem, UnequipItem, DropItem): none is asked for.
  useItem(slot) {
    if (this.localPlayer.dead) return;
    // Told as it is asked: the server answers nothing for an item it keeps after its use (pc.cpp, pc_useitem,
    // ItemMode::KEEP_AFTER_USE).
    const entry = this.inventory.get(slot);
    if (entry) this.events.itemUsed?.(entry.item);
    this.connection.send('CMSG_PLAYER_INVENTORY_USE', { ioff2: slot, 'unused id': this.localPlayer.id });
  }

  // An equip or unequip asked of a slot waits for the server's answer (SMSG_PLAYER_EQUIP, _UNEQUIP or
  // _ARROW_EQUIP) before another is asked of it: a second tap before the answer would be refused, and said so.
  // And a moment after it: the answer turns the bag's "Equip" into "Unequip" under the finger, and the second
  // tap of a double tap would take off what the first put on. The server says nothing to one it drops (during
  // a dialog), so the wait ends by itself after a while.
  equipItem(slot) {
    if (this.localPlayer.dead || this._pending(slot)) return false;
    this.connection.send('CMSG_PLAYER_EQUIP', { ioff2: slot });
    return true;
  }

  unequipItem(slot) {
    if (this.localPlayer.dead || this._pending(slot)) return false;
    this.connection.send('CMSG_PLAYER_UNEQUIP', { ioff2: slot });
    return true;
  }

  /** Whether a request for this slot waits for its answer; if not, marks one as waiting from now. */
  _pending(slot) {
    this._equipAsked ||= new Map();
    const now = performance.now();
    if (now < (this._equipAsked.get(slot) ?? -Infinity)) return true;
    this._equipAsked.set(slot, now + EQUIP_ANSWER_MS);
    return false;
  }

  _answered(slot) {
    if (this._equipAsked?.has(slot)) this._equipAsked.set(slot, performance.now() + EQUIP_SETTLE_MS);
  }

  /**
   * Puts on a list of items, as the Mana client's OutfitWindow::wearOutfit: with unequipFirst, everything worn
   * that is not in the list comes off first; then each item of the list the character carries and does not
   * wear is equipped (the first slot that holds it). The server takes these requests in a burst (clif.cpp: no
   * pace for CMSG_PLAYER_EQUIP and CMSG_PLAYER_UNEQUIP). Returns how many requests went.
   */
  putOn(items, unequipFirst) {
    if (this.localPlayer.dead) return 0;
    let sent = 0;
    if (unequipFirst) {
      for (const [slot, entry] of this.inventory) {
        if (!entry.equipped || items.includes(entry.item)) continue;
        if (this.unequipItem(slot)) sent++;
      }
    }
    for (const item of items) {
      const found = [...this.inventory].find(([, entry]) => entry.item === item);
      if (!found || found[1].equipped || !(found[1].isEquipment || found[1].positions === AMMO_POSITION)) continue;
      if (this.equipItem(found[0])) sent++;
    }
    return sent;
  }

  /** Whether an item may be dropped: not an undroppable item, by the client data's word (drop="false") or by
   *  the server's refusal in this session. */
  canDrop(item) { return this.data.item(item).droppable !== false && !this.undroppable.has(item); }

  /** Asks the server to drop some of what is in a slot; never of an undroppable item. Returns whether it asked. */
  dropItem(slot, amount = 1) {
    const entry = this.inventory.get(slot);
    if (this.localPlayer.dead || !entry || !this.canDrop(entry.item)) return false;
    this.connection.send('CMSG_PLAYER_INVENTORY_DROP', { ioff2: slot, amount });
    // One more than the list keeps is not listed, and stands for an item of its own (null) until an answer or a
    // reconnection empties the list.
    if (this._drops.length < DROPS_WAITING_MOST) this._drops.push({ slot, item: entry.item });
    else this._drops[DROPS_WAITING_MOST - 1] = { slot: null, item: null };
    return true;
  }

  /**
   * A line the server writes to this player alone: its refusal of an item it does not let go of is taken here,
   * always, and said in the client's words. Returns whether it was taken. The item is remembered as undroppable
   * only when the drops that wait for an answer are all of that one item: no time makes a drop asked for stop
   * waiting (its answer may be the one that comes late), only an answer does (the item's removal from its slot,
   * a refusal) or a reconnection. With none waiting, or of several items, the refusal answers whatever waited
   * and no item is remembered: the next try tells which.
   */
  _takesDropAnswer(text) {
    if (DROP_REFUSALS.includes(text)) { this._drops.shift(); return false; }
    if (text !== NOT_DROPPABLE) return false;
    const items = new Set(this._drops.map((drop) => drop.item));
    if (items.size === 1) this.undroppable.add([...items][0]);
    this._drops = [];
    this.events.notice(t('bag.cannotDrop'));
    this.events.change();
    return true;
  }

  dialogNext() { this.connection.send('CMSG_NPC_NEXT_REQUEST', { 'npc id': this.activeNpc }); }

  dialogChoose(index) {
    this.connection.send('CMSG_NPC_LIST_CHOICE', { 'npc id': this.activeNpc, 'menu entry': index + 1 });
  }

  /** Leave a choice without choosing: the server ends the script (option 255) and answers nothing more. */
  dialogCancel() {
    if (this.activeNpc === null) return;
    this.connection.send('CMSG_NPC_LIST_CHOICE', { 'npc id': this.activeNpc, 'menu entry': 255 });
    this._dropDialog();
  }

  dialogNumber(number) {
    const value = Math.max(-2147483648, Math.min(2147483647, Math.trunc(Number(number)) || 0));
    this.connection.send('CMSG_NPC_INT_RESPONSE', { 'block id': this.activeNpc, 'input int value': value });
  }

  dialogText(text) {
    let clean = String(text).trim().slice(0, 100);
    while (new TextEncoder().encode(clean).length > 200) clean = clean.slice(0, -1);
    this.connection.send('CMSG_NPC_STR_RESPONSE', { 'block id': this.activeNpc }, `${clean}\0`);
  }

  dialogClose() {
    if (this.activeNpc !== null) this.connection.send('CMSG_NPC_CLOSE', { 'block id': this.activeNpc });
    this.activeNpc = null;
  }

  // --- shop ------------------------------------------------------------------------------------------
  // The server keeps no shop "session" that has to be closed: it is enough to stop asking it for things.

  /** Asks for the list of what the shopkeeper sells ('buy') or of what it buys from my inventory ('sell'). One
   *  asked for sooner than SHOP_LIST_EVERY_MS after the one before is held until then, and only the last one asked
   *  for goes; none once the shop is closed. */
  shopRequest(mode) {
    if (!this.shop) return;
    const shop = this.shop;
    const type = mode === 'sell' ? 1 : 0;
    const send = () => {
      this._shopListTimer = null;
      if (this.shop !== shop || this.offline) return;
      this._shopListAt = performance.now();
      this.connection.send('CMSG_NPC_BUY_SELL_REQUEST', { 'block id': shop.npc, type });
    };
    clearTimeout(this._shopListTimer);
    const wait = (this._shopListAt ?? -Infinity) + SHOP_LIST_EVERY_MS - performance.now();
    if (wait > 0) this._shopListTimer = setTimeout(send, wait); else send();
  }

  /** Buys; nothing while a purchase or a sale is pending. total: what it costs, as the shop said. Returns whether
   *  the request went. */
  shopBuy(item, amount, total = 0) {
    if (!this.shop || amount < 1 || this.shop.pending) return false;
    this.trade.withdrawPending();        // the server refuses to sell to a player with a trade request pending
    this.connection.send('CMSG_NPC_BUY_REQUEST', {}, uint16Pair(amount, item));
    this._shopAsk({ mode: 'buy', item, amount, total });
    return true;
  }

  /** Sells; nothing while a purchase or a sale is pending. total: what the shopkeeper pays for it. Returns
   *  whether the request went. */
  shopSell(slot, amount, total = 0) {
    if (!this.shop || amount < 1 || this.shop.pending) return false;
    this.trade.withdrawPending();
    const item = this.inventory.get(slot)?.item ?? null;
    this.connection.send('CMSG_NPC_SELL_REQUEST', {}, uint16Pair(slot, amount));
    this._shopAsk({ mode: 'sell', item, slot, amount, total });
    return true;
  }

  /** Free slots of the inventory, as the server counts them (pc_inventoryblank): equipped items take theirs. */
  get freeSlots() { return Math.max(0, INVENTORY_SLOTS - this.inventory.size); }

  /** How many of an item the inventory holds, in every slot. */
  carriedOf(item) {
    let n = 0;
    for (const entry of this.inventory.values()) if (entry.item === item) n += entry.amount;
    return n;
  }

  /** How many slots buying `amount` of an item takes, as the server counts them (npc_buylist, pc_checkadditem):
   *  one per unit of equipment (which never stacks; ammunition does), none for an item already carried, else
   *  one. The kind comes from the client data, the server's own is not told: equipment is an item whose type
   *  begins with 'equip-' and is not 'equip-ammo' (the server's itemdb_isequip leaves arrows out), which holds
   *  while the client data types items as the server's item table does. */
  slotsFor(item, amount) {
    const type = this.data.item(item).type || '';
    if (type.startsWith('equip-') && type !== 'equip-ammo') return amount;
    return [...this.inventory.values()].some((entry) => entry.item === item) ? 0 : 1;
  }

  /** The text of a refusal: {key, text}. A purchase the coins do not pay says how many are missing, when it can;
   *  the code 2 is the stack's when it would pass MAX_STACK, else the weight's; the code 3 of a purchase is the
   *  bag's only when the bag has no room for it. */
  _shopRefusal(mode, fail, asked) {
    let key = (mode === 'buy' ? BUY_REFUSALS : SELL_REFUSALS)[fail] || (mode === 'buy' ? 'shop.refused.buy' : 'shop.refused.sell');
    let values = {};
    if (mode === 'buy' && fail === 1 && asked && asked.total > this.status.coins) {
      key = 'shop.short';
      values = { total: t('coin', { n: asked.total - this.status.coins }) };
    }
    if (mode === 'buy' && fail === 2 && asked && asked.item !== null && this.carriedOf(asked.item) + asked.amount > MAX_STACK) {
      key = 'shop.refused.stack';
    }
    if (mode === 'buy' && fail === 3 && asked && asked.item !== null && this.freeSlots >= this.slotsFor(asked.item, asked.amount)) {
      key = 'shop.refused.unavailable';
    }
    return { key, text: t(key, values) };
  }

  /** Marks a purchase or a sale as pending for `ms`, and the interface is told when it ends. */
  _shopWait(mode, answered, ms) {
    const shop = this.shop;
    clearTimeout(this._shopTimer);
    shop.pending = mode;
    shop.answered = answered;
    this._shopTimer = setTimeout(() => {
      if (this.shop !== shop) return;
      shop.pending = null;
      shop.answered = false;
      this.events.shop();
    }, ms);
  }

  /** For tests: another wait for the server's answer to a purchase or a sale than the client's own ({answer:
   *  ms}); with nothing, its own again. */
  setShopWaits(waits) { this.shopAnswerWait = waits?.answer ?? SHOP_ANSWER_MS; }

  /** A purchase or a sale went ({mode, item, slot, amount, total}): it is in flight until its answer, and pending
   *  until then or SHOP_ANSWER_MS (shopAnswerWait). */
  _shopAsk(request) {
    this._shopAsked.push({ ...request, shop: this.shop });
    this._shopWait(request.mode, false, this.shopAnswerWait);
  }

  /** The server answered the oldest purchase (or sale) in flight. If that was the last one the open shop asked
   *  for and it still waits, it stays pending a moment more (SHOP_SETTLE_MS); one asked after a request given up
   *  goes on waiting for its own answer. Returns the request answered, with mine: whether it belongs to the open
   *  shop; or null when none was in flight. */
  _shopAnswered(mode) {
    const index = this._shopAsked.findIndex((asked) => asked.mode === mode);
    if (index < 0) return null;
    const [asked] = this._shopAsked.splice(index, 1);
    const shop = this.shop;
    asked.mine = !!shop && asked.shop === shop;
    if (!asked.mine) return asked;
    const more = this._shopAsked.some((other) => other.shop === shop);
    if (!more && shop.pending === mode && !shop.answered) this._shopWait(mode, true, SHOP_SETTLE_MS);
    return asked;
  }

  /** A purchase of this item in the open shop waits for its answer: what it brings is said by the shop, not by a
   *  notice. Another item that comes meanwhile keeps its notice. */
  _shopQuietItem(item) {
    return !!this.shop && this._shopAsked.some((asked) => asked.shop === this.shop && asked.mode === 'buy' && asked.item === item);
  }

  /** A sale of the open shop waits for its answer: the coins it brings are said by the shop, not by a notice. */
  get _shopQuietCoins() {
    return !!this.shop && this._shopAsked.some((asked) => asked.shop === this.shop && asked.mode === 'sell');
  }

  shopClose() {
    clearTimeout(this._shopTimer);
    this.shop = null;
    this.events.shop();
  }

  // --- chat ------------------------------------------------------------------------------------------

  /** A line of the chat history, made but not added (see _chatLine); null if it has no text. */
  makeChatLine(kind, text, { speaker = '', to = '', status = '', time = Date.now() } = {}) {
    const raw = String(text).trim();
    const line = { time, kind, speaker: cleanText(speaker).replace(/#.*$/, '').trim(), to,
      text: (TYPED_KINDS.has(kind) ? cleanTyped(raw, this.data) : cleanText(raw, this.data)).trim(), raw, status };
    if (!line.text) return null;
    line.tab = kind === 'whisper' ? whisperTab(line.speaker) : kind === 'whisperSent' ? whisperTab(to)
      : kind === 'party' ? 'party'
        : kind === 'info' && !(this.infoTab === 'party' && !this.party.current) && this.infoTab ? this.infoTab : 'general';
    return line;
  }

  /** Adds a line to the chat history and tells the interface. Each chat tab keeps its last CHAT_HISTORY lines.
   *  Returns the line, or null if it had no text. */
  _chatLine(kind, text, options = {}) {
    const line = this.makeChatLine(kind, text, options);
    if (!line) return null;
    this.chatHistory.push(line);
    let count = 0;
    for (const l of this.chatHistory) if (l.tab === line.tab) count++;
    if (count > CHAT_HISTORY) this.chatHistory.splice(this.chatHistory.findIndex((l) => l.tab === line.tab), 1);
    this.events.chat(line);
    return line;
  }

  /** Puts lines kept from an earlier visit (the kept whispers) at the start of the history, as they were. */
  restoreChatLines(lines) {
    const made = lines.map((l) => this.makeChatLine(l.kind, l.raw, l)).filter(Boolean);
    this.chatHistory.unshift(...made);
    this.events.chat(null);
  }

  /** Takes the lines of a chat tab out of the history (a whisper tab closed, the party left). With keepInfo the
   *  client's own lines of it go to the general tab instead (what it said of the party that ended). */
  forgetChatTab(tab, keepInfo = false) {
    // The whispers of it still waiting for their answer stay in sentWhispers: answers come in order.
    for (const line of this.chatHistory) if (keepInfo && line.tab === tab && line.kind === 'info') line.tab = 'general';
    this.chatHistory = this.chatHistory.filter((line) => line.tab !== tab);
    this.events.chat(null);
  }

  /** Takes the speech bubble off the players of that name (one just ignored). */
  forgetSpeechOf(name) {
    for (const being of this.beings.values()) {
      if (being.type === 'player' && being.name.toLowerCase() === name.toLowerCase()) being.speech = null;
    }
  }

  /** A line of the party chat, as the server relays it to every party member (the one who said it included):
   *  no speech bubble; an ignored player's is dropped. speaker: the member's name, '' when the party lists none. */
  partyLine(speaker, text) {
    if (text.startsWith(HIDDEN_ORDER)) return;
    if (speaker && speaker !== this.status.name && this.events.ignores(speaker)) return;
    // A server that writes "name : " in front, as in map chat, says it once.
    const said = speaker && text.startsWith(`${speaker} : `) ? text.slice(speaker.length + 3) : text;
    this._chatLine('party', said, { speaker });
  }

  /** A line the client itself writes in the chat history (help, what a command answers). */
  chatInfo(text) { return this._chatLine('info', text); }

  /** A line of the server's to this player that the client puts into words (a skill failure). */
  serverLine(text) { return this._chatLine('server', text); }

  /** Empties a chat tab, as the Mana client's /clear empties the one open. */
  clearChat(tab = 'general') {
    this.chatHistory = this.chatHistory.filter((line) => line.tab !== tab);
    this.events.chat(null);
  }

  /** Whether a line goes whole, as typed: the chat would cut a longer one (_chatText). kind: 'map' (said
   *  nearby, a spell, a server command), 'whisper' or 'party'. */
  fitsChat(text, kind = 'map') { return this._chatText(text, kind) === text.trim(); }

  /**
   * The most bytes of UTF-8 a line of that kind may have. tmwAthena drops a line of chat_maxline bytes or more
   * (its battle_athena.conf; 255 unless the server sets it, up to 512), a map line of chat_maxline - 26 or more,
   * and anything of 486 or more, and tells the administrators that the player tried a too long line
   * (clif_validate_chat). The bytes it counts may hold the line's ending zero: one byte more is left for it.
   * The Mana client sends a line whatever its length (the server drops it); this client keeps under the limit.
   */
  chatBytes(kind = 'map') {
    // On the map the server tells those near "NAME : line" in a packet of at most 512 bytes; a longer one it cannot put
    // together, and then it closes the connection of everyone in view (clif_message_sub, clif.cpp).
    const said = kind === 'map' ? 494 - new TextEncoder().encode(this.localPlayer?.name || '').length : 486;
    const most = Math.min(this.chatMaxLine - (kind === 'map' ? 26 : 0), 486, said) - 2;
    return Math.max(0, most);
  }

  /** A line cut to what the server takes: CHAT_LETTERS letters, and the bytes chatBytes says. Cut by bytes, not by
   *  letters, never through a letter. */
  _chatText(text, kind = 'map') {
    let clean = Array.from(text.trim()).slice(0, CHAT_LETTERS).join('');
    const most = this.chatBytes(kind);
    while (new TextEncoder().encode(clean).length > most) clean = Array.from(clean).slice(0, -1).join('');
    return clean;
  }

  say(text) {
    const clean = this._chatText(text);
    // Only the text: with this protocol version the server puts the character's name in front.
    if (clean) this.connection.send('CMSG_CHAT_MESSAGE', {}, `${clean}\0`);
  }

  /**
   * Casts a spell from a spell shortcut: sends its line as a chat line, with the target's name in place of
   * <TARGET> (dropped when there is no target), as typing it would. Not sooner than the server takes a chat
   * line, nor without a connection; a line that the chat would cut with the name in it is not sent at all, and
   * the player is told (cut, it would name someone else). Returns whether it was sent.
   */
  castSpell(line) {
    if (this.offline || this.viewing || !this.skills.chatReady()) return false;
    const target = this.target !== null ? this.beings.get(this.target) : null;
    const text = this.skills.lineWithTarget(line, target && target.name);
    if (!text) return false;
    if (this._chatText(text) !== text) {
      this.events.notice(t('spells.tooLong'));
      return false;
    }
    this.say(text);
    return true;
  }

  /** Says a line in the party chat (only the text, as the Mana client sends it). The line reaches the history
   *  when the server sends it back. Returns false when there is no party to hear it. */
  partySay(text) { return this.party.say(this._chatText(text, 'party')); }

  /** Sends a whisper. The line goes into the history at once; the server's answer says whether it arrived. */
  whisper(name, text) {
    const to = name.trim();
    const clean = this._chatText(text, 'whisper');
    if (!to || !clean) return false;
    if (new TextEncoder().encode(to).length > MAX_NAME_BYTES) {
      this.events.notice(t('chat.whisper.1', { name: to }));
      return false;
    }
    // The server answers a whisper to oneself in English, or as "not online": it is said here instead.
    if (to.toLowerCase() === this.status.name.toLowerCase()) {
      this.events.notice(t('chat.whisperSelf'));
      return false;
    }
    this.connection.send('CMSG_CHAT_WHISPER', { 'target name': to }, clean);
    const line = this._chatLine('whisperSent', clean, { speaker: this.status.name, to, status: 'sent' });
    if (line) this.sentWhispers.push({ line, sentAt: performance.now() });
    return true;
  }

  /** Shows an emote (its id in emotes.xml) over the local player, through the server, which sends it to everyone
   *  near, a dead player's too (clif_parse_Emotion asks nothing of who sends it). One a second at most: a
   *  press that comes sooner is dropped. Returns whether it was sent. */
  sendEmote(id) {
    const now = performance.now();
    if (this.offline || this.viewing || now < (this._nextEmote || 0)) return false;
    this._nextEmote = now + EMOTE_EVERY_MS;
    this.connection.send('CMSG_PLAYER_EMOTE', { emote: id + 1 });
    return true;
  }

  /** Asks who is online; the answer arrives through events.online(). */
  requestOnlineList() { this.connection.send('CMSG_ONLINE_LIST'); }

  respawn() { this.connection.send('CMSG_PLAYER_REBOOT', { flag: 0 }); }

  /**
   * The change of character, as the Mana client does it: the map server is asked to let the character go back
   * to the character selection (it tells the char server to take this session's login again) and the
   * connection closes. Throws, with notNow, when the server says no: with prevent_logout on (battle_athena.conf;
   * off on some servers), tmwAthena lets nobody leave within 10 s of entering the map or of taking a hit
   * (canlog_tick; clif_parse_Restart). Returns whether the server said yes; without an answer the connection
   * closes all the same, and the caller logs in again.
   */
  async leaveForCharacterSelection() {
    if (this.offline) throw Object.assign(new Error(t('characters.notNow')), { notNow: true });
    this.connection.send('CMSG_PLAYER_REBOOT', { flag: 1 });
    let answer = null;
    try {
      answer = await this.connection.waitFor(['SMSG_CHAR_SWITCH_RESPONSE', 'SMSG_MAP_QUIT_RESPONSE'], SWITCH_WAIT_MS);
    } catch { /* no answer, or the connection closed: closing it is enough */ }
    if (answer && answer.name === 'SMSG_MAP_QUIT_RESPONSE' && answer.n('okay') !== 0) {
      throw Object.assign(new Error(t('characters.notNow')), { notNow: true });
    }
    this.trade.drop();
    this.party.drop();
    this.storage.drop();
    this.close();
    return !!answer && answer.name === 'SMSG_CHAR_SWITCH_RESPONSE';
  }

  // --- every frame ---------------------------------------------------------------------------------------

  update(ms) {
    this.clock += ms;
    for (const being of this.beings.values()) {
      being.update(ms);
      if (being.removeAt && this.clock >= being.removeAt) this.beings.delete(being.id);
      // A piece that hides or changes another only facing one way (or dead) changes the drawing as it turns.
      else if (being.type === 'player') this._redress(being);
    }
    if (this.awaitingArrival) {
      if (this._walking) {
        if (!this.localPlayer.isMoving()) this._onArrival();
      } else {
        // No answer to the leg (slowness, or something in the way the client did not know): asked once more, then
        // given up quietly; what is pending goes on from where it is.
        this._waited += Math.min(ms, ANIMATION_MAX_MS);   // a stall is no answer from the server
        if (this._waited > this.legWaitMs()) {
          const leg = this._leg;
          if (!(leg && !leg.retried && this._walkTo(leg.destination, leg.range, true))) {
            // Given up, quietly: its answer, if it comes after all, brings the walk on (SMSG_WALK_RESPONSE), and
            // what is pending (a talk, a pick-up, an attack) waits for it; with no answer in GIVEN_UP_KEPT_MS it
            // goes on from where the player is.
            this._givenUp = leg ? { leg, finalDestination: this.finalDestination, at: this.clock } : null;
            this._leg = null;
            this.finalDestination = null;
            this.awaitingArrival = false;
            if (!this._givenUp) this._onArrival();
          }
        }
      }
    }

    // A leg's wait after the arrows were let go, every answer is followed again.
    if (this._stop && this.clock - this._stop.at > this.legWaitMs()) {
      log(`stop answers over: asked ${this._stop.target.x},${this._stop.target.y}, the player on `
        + `${this.localPlayer.tile().x},${this.localPlayer.tile().y}`);
      this._stop = null;
    }
    // Long still, nothing is on its way: an answer that never came (a refused walk) is not counted for ever.
    if (this._unanswered && !this.awaitingArrival && !this.localPlayer.isMoving()
      && this.clock - this._askedAt > 2 * this.legWaitMs()) this._unanswered = 0;

    // A leg given up for good: what was pending goes on from where the player is.
    if (this._givenUp && !this.awaitingArrival && this.clock - this._givenUp.at > GIVEN_UP_KEPT_MS) {
      this._givenUp = null;
      this._onArrival();
    }

    // A target that died or left is dropped; the monster being attacked moved: follow it.
    if (this.target !== null) {
      const targetBeing = this.beings.get(this.target);
      if (!targetBeing || targetBeing.dead) { this.target = null; this.attacking = false; }
    }
    if (this.attacking && !this.localPlayer.isMoving() && !this.awaitingArrival) {
      // A player followed where PvP no longer allows it: the attack stops instead (the server would refuse it).
      const targetBeing = this.beings.get(this.target);
      const c = targetBeing.tile();
      if (this._attackForbidden(targetBeing)) this.stopAttack();
      else if (Math.max(Math.abs(c.x - this.localPlayer.x), Math.abs(c.y - this.localPlayer.y)) > this.attackRange) {
        // As far as the weapon reaches (a bow, an attack spell): no nearer than the first walk went.
        this.pendingAction = { type: 'attack', id: this.target };
        this._walkTo(c, this.attackRange);
      }
    }
    const shown = Math.min(ms, ANIMATION_MAX_MS);     // a rising text rises as it is seen
    for (const f of this.floatingTexts) { f.age += shown; f.y -= shown * 0.03; }
    this.floatingTexts = this.floatingTexts.filter((f) => f.age < 1100);
  }
}
