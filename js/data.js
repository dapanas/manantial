// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
import { t } from './texts.js';
// Game catalogs read from the client data XML: which sprite and which name each NPC, monster and item has.
// The includes are followed from settings.xml down, as the Mana client does (resources/settingsmanager.cpp):
// an <include file> is relative to the file that has it, an <include name> is a path of the data, in any file
// and to any depth. Two exceptions, for the sake of a phone. The files a <monsters> or an <npcs> file includes
// (the base data keeps each class in a file of its own, hundreds of them) are read only when a class nobody
// described shows up, and then only the one file whose name carries the class ("monster1002_Maggot.xml",
// "npc100.xml") when it has such a name. Items are spread over more than a thousand files, so they are read
// from an index that the file server builds (tools/serve.py, /index/items.json).

// A player's body: item -100 of the base data (items/racesprite), with the skin, underwear and eye palettes.
const RACES_FILE = 'items/racesprite/item00100_Deprecated.xml';
const BASE_RACE = '-100';
const ITEM_INDEX = 'index/items.json';
// The offset between a monster's id in the data and its class on the server when no <monsters offset> was
// read yet (the Mana client's resources/monsterdb.cpp, OLD_TMWATHENA_OFFSET).
const DEFAULT_MONSTER_OFFSET = 1002;
// Which kind of being the files included by a root describe, and how a file of one class is named.
const DEFERRED_ROOTS = { monsters: 'monster', npcs: 'npc' };
const CLASS_FILE = { monster: /(?:^|\/)monster(\d+)(?:_[^/]*)?\.xml$/, npc: /(?:^|\/)npc(\d+)(?:_[^/]*)?\.xml$/ };

// The server's numbers for a gender (tmwa's SEX): every other one is neutral, which is what a new character is.
export const FEMALE = 0;
export const MALE = 1;
export const NEUTRAL = 3;

/** A name as items are looked up by it: trimmed and in lower case. */
function normalName(name) { return String(name || '').trim().toLowerCase(); }

/**
 * Among the drawings the client data has for something (a body, a hair style, a worn piece), by the gender each
 * <sprite gender> names, the one for a player of that gender (0 female, 1 male, anything else neutral), as the
 * Mana client's ItemDB::loadSpriteRef hands them out: "female" or "male", "other" (or "hidden") for neutral,
 * and "unisex" for whoever has none of its own. undefined when there is none.
 */
function drawingFor(drawings, gender) {
  if (gender === FEMALE) return drawings.female || drawings.unisex;
  if (gender === MALE) return drawings.male || drawings.unisex;
  return drawings.other || drawings.hidden || drawings.unisex;
}

/** The path of the data an <include> of `from` names: "file" beside the file that has it, "name" from the top
 *  of the data. Neither leaves the data folder: a ".." with nothing before it is dropped. */
function includedPath(node, from) {
  const file = node.getAttribute('file');
  const written = file ? [...from.split('/').slice(0, -1), ...file.split('/')] : (node.getAttribute('name') || '').split('/');
  const parts = [];
  for (const part of written) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

/** Whether a file that could not be read may still come: the network failed or the server was in trouble. A file
 *  the server does not have, or one that is not XML, will not. */
function mayStillCome(error) {
  if (error?.invalid) return false;
  const status = error?.status;
  return !status || status >= 500 || status === 408 || status === 429;
}

// After a file set aside did not arrive, how long until the next look for a class asks again: doubling, to a limit.
const RETRY_FIRST_MS = 1000;
const RETRY_MOST_MS = 30000;

const NO_DATA = { description: '', type: '', icon: null, sprites: null, attackAction: null, facts: [], effect: '', weight: 0,
  sounds: {}, replacements: [], missile: null, hitEffect: null, criticalHitEffect: null, particles: [], droppable: true };

/** An effect number of the data, or null when there is none (the Mana client then uses paths.xml's). */
/** What a monster's <attack> says of its blows (none: the plain attack, with the default hit effects). */
function readAttack(node) {
  return {
    action: node?.getAttribute('action') || 'attack',
    missile: node?.getAttribute('missile-particle') || null,
    effect: effectNumber(node?.getAttribute('effect-id')),
    hitEffect: effectNumber(node?.getAttribute('hit-effect-id')),
    criticalHitEffect: effectNumber(node?.getAttribute('critical-hit-effect-id')),
  };
}

/** Whether an <item> may be dropped: not with drop="false", an attribute of this client's own (the Mana client
 *  ignores it) for what the server will not let go of, which tmwAthena never tells ahead (ItemMode::NO_DROP). */
function droppable(node) {
  return (node.getAttribute('drop') || '').trim() !== 'false';
}

/** An attack's min-distance, in tiles: a whole number from 1, or null (none, or not one). */
function minDistance(node) {
  const text = (node.getAttribute('min-distance') || '').trim();
  return /^\d+$/.test(text) && parseInt(text, 10) >= 1 ? parseInt(text, 10) : null;
}

function effectNumber(value) {
  const n = typeof value === 'number' ? value : parseInt(value ?? '', 10);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

// The sprite a <replace> names (the Mana client's resources/itemdb.cpp, spriteFromString) -> the equipment slot
// of the world (world.js, EQUIPMENT_SLOTS); '' is every one. Its "race" (the body), "amulet" and "ring" have no
// layer here and are left out.
const REPLACED_SLOTS = { '': 'all', shoes: 'shoes', boot: 'shoes', boots: 'shoes', bottomclothes: 'legs',
  bottom: 'legs', pants: 'legs', topclothes: 'torso', top: 'torso', torso: 'torso', body: 'torso', misc1: 'misc1',
  misc2: 'misc2', scarf: 'misc2', scarfs: 'misc2', hair: 'head', hat: 'hat', hats: 'hat', wings: 'cape',
  glove: 'gloves', gloves: 'gloves', weapon: 'weapon', weapons: 'weapon', shield: 'shield', shields: 'shield' };
// Its direction (directionFromString): '' is every one, "died" the dead being's.
const REPLACED_DIRECTIONS = { '': 'all', down: 'down', downall: 'down', up: 'up', upall: 'up', left: 'left',
  right: 'right', upleft: 'upleft', upright: 'upright', downleft: 'downleft', downright: 'downright', died: 'dead' };

/** The index's "r" of an item: [{slot, direction, items: [{from, to}]}], what it hides or changes while worn. */
function readReplacements(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((r) => Array.isArray(r) && REPLACED_SLOTS[r[0]] && REPLACED_DIRECTIONS[r[1]] && Array.isArray(r[2]))
    .map(([sprite, direction, items]) => ({ slot: REPLACED_SLOTS[sprite], direction: REPLACED_DIRECTIONS[direction],
      items: items.map(([from, to]) => ({ from: Number(from) || 0, to: Number(to) || 0 })) }));
}

/**
 * The <sound event="…"> of a monster or an item, as {event: [file…]} (files under sfx/; one is picked at random
 * each time, as the Mana client does). rename: events read under another name.
 */
function readSounds(node, rename = {}) {
  const sounds = {};
  for (const child of node.children) {
    if (child.tagName !== 'sound' || !child.textContent.trim()) continue;
    const event = rename[child.getAttribute('event')] || child.getAttribute('event');
    (sounds[event] ||= []).push(child.textContent.trim());
  }
  return sounds;
}

export class GameData {
  /** itemIndex: where the item index of this data is served (the common one when none is given). */
  constructor(resources, itemIndex = ITEM_INDEX) {
    this.resources = resources;
    this.itemIndex = itemIndex;
    this.npcs = new Map();       // class -> {sprites}, each sprite {reference, variant}, in drawing order
    // The files the monster and NPC files include, read only when an unknown class shows up. lists: [{file,
    // offset}] not yet looked at, in the order written; byClass: class -> {file, offset}, for the files named
    // after their class; reading: class -> promise of a search under way or settled; atStart: the classes read
    // before the game started, which nothing read later replaces; failures and retryAt: how many times in a row
    // a file did not arrive, and when the next search may ask again. offset: the monster offset in force where
    // the include was written.
    // missing: the classes looked for that the data does not have.
    const aside = () => ({ lists: [], byClass: new Map(), reading: new Map(), atStart: new Set(), missing: new Set(),
      sorting: null, failures: 0, retryAt: 0 });
    this.deferred = { monster: aside(), npc: aside() };
    this.filesRead = new Set();  // every catalog file read or set aside: none is read twice, whatever includes it
    this.monsterOffset = DEFAULT_MONSTER_OFFSET;   // of the last <monsters offset> read at the start
    // class -> {name, sprites, sounds: {hit, miss, hurt, die: [file…]}, attack: {action, missile, effect,
    // hitEffect, criticalHitEffect} (its <attack id="1">, the one the Mana client plays for tmwAthena's blows),
    // distanceAttacks: [the same, with id and minDistance…] (those of other ids but 0 with min-distance), largest minDistance
    // first, the one written later first of two alike}
    this.monsters = new Map();
    this.quests = new Map();     // variable id -> {id, states, markers} (quest log)
    this.effects = new Map();    // effect number -> particle file (effects.xml)
    this.effectSounds = new Map(); // effect number -> sound file (its "audio", under sfx/)
    this.raceSounds = {};        // a player's blow without a weapon: {hit: [file…], strike: [file…]} (item -100)
    this.questEffects = { new: null, done: null };   // effects played when a quest starts and ends (paths.xml)
    this.portalEffect = null;    // the effect file of the portal marker (paths.xml)
    this.emotes = [];            // [{id, name, effect, image, width, height}] by id (emotes.xml)
    // Status effects (status-effects.xml, the Mana client's resources/statuseffectdb.cpp): id -> {name, icon,
    // start: {message, audio, particle}, end: {message, audio, particle}}. icon: a sprite under
    // graphics/sprites/, maybe with a dye; audio: a file under sfx/; particle: an effect file.
    this.statusEffects = new Map();
    // The flags of the being packets that stand for an effect (tmwAthena's option, opt1, opt2, opt3): flag -> id.
    this.statusOptions = { option: new Map(), opt1: new Map(), opt2: new Map(), opt3: new Map() };
    // id -> {name, description, type, icon, sprites, attackAction, facts: [[attribute, value]…], effect, weight}
    this.items = new Map();
    this.bodies = {};            // 'female' | 'male' | 'other' | 'unisex' -> sprite reference (the <sprite gender>)
    this.hairColors = new Map(); // color -> skin, underwear and hair palettes
    this.hairColorNames = new Map();   // color -> its name in itemcolors.xml ('' without one)
    this.hairStyleFiles = null;  // list of files in items/hairsprite, loaded the first time
    // Skills (skills.xml, the Mana client's gui/skilldialog.cpp, loadSkills): the sets in the order read, each
    // {name (null: none written), skills: [id…] in the order written}, and per id {id, set, levels: Map(level ->
    // {name, icon, description}), spellLine}. A skill written in several sets belongs to the first; each <skill
    // level> is the entry shown from that level on. spellLine: the line a spell shortcut of it sends (ManaPlus's
    // invokeCmd); a skill with one is a spell of the game's data, shown whatever the server says.
    this.skillSets = [];
    this.skills = new Map();
    this.skillsRead = false;     // a file whose root is <skills> was read: without one, the Mana client's fallback
  }

  async load() {
    const settings = await this.resources.xml('settings.xml');
    const files = [...settings.children].filter((n) => n.tagName === 'include')
      .map((n) => includedPath(n, 'settings.xml'))
      .filter((f) => /^(npcs|monsters|items|effects|status-effects|skills)\b|^quests\.d\//.test(f));   // quests.xml is the base's log
    files.unshift('effects.xml');     // the Mana client loads it without settings.xml naming it
    for (const file of files) this.resources.xml(file).catch(() => null);   // asked for together, read in order
    for (const file of files) await this._readFile(file);
    // The Mana client reads skills.xml by its name, whatever settings.xml says; here also whatever it includes.
    await this._readFile('skills.xml');
    this.deferred.monster.atStart = new Set(this.monsters.keys());
    this.deferred.npc.atStart = new Set(this.npcs.keys());
    await this._loadItemIndex();
    await this._loadEmotes();
    const races = await this.resources.xml(RACES_FILE).catch(() => null);
    const base = races && [...races.children].find((n) => n.getAttribute('id') === BASE_RACE);
    if (base) {
      for (const node of base.querySelectorAll('sprite')) {
        this.bodies[node.getAttribute('gender') || 'unisex'] ??= node.textContent.trim();
      }
      this.raceSounds = readSounds(base, { miss: 'strike' });
    }
    // The effects a quest that starts or ends plays on the local player (the Mana client's paths.xml options).
    const paths = await this.resources.xml('paths.xml').catch(() => null);
    const option = (name) => {
      const value = parseInt(paths?.querySelector(`option[name="${name}"]`)?.getAttribute('value') ?? '', 10);
      return Number.isInteger(value) && value >= 0 ? value : null;
    };
    this.questEffects = { new: option('newQuestEffectId'), done: option('completeQuestEffectId') };
    // The effect shown on every portal of a map, with the Mana client's defaults (configuration.h).
    const path = (name, fallback) => paths?.querySelector(`option[name="${name}"]`)?.getAttribute('value') || fallback;
    this.portalEffect = path('particles', 'graphics/particles/') + path('portalEffectFile', 'warparea.particle.xml');
    const colors = await this.resources.xml('itemcolors.xml').catch(() => null);
    for (const node of colors ? colors.querySelectorAll('list[name="hair"] > color') : []) {
      const id = parseInt(node.getAttribute('id'), 10);
      this.hairColors.set(id, node.getAttribute('value'));
      this.hairColorNames.set(id, (node.getAttribute('name') || '').trim());
    }
  }

  /** Reads a catalog file and, one after another, the files it includes that are not set aside. */
  async _readFile(file) {
    if (!file || this.filesRead.has(file)) return;     // also what stops a file that includes itself
    this.filesRead.add(file);
    const root = await this.resources.xml(file).catch(() => null);
    if (!root) return;
    if (root.tagName === 'skills') this.skillsRead = true;
    if (root.tagName === 'monsters' && root.hasAttribute('offset')) {
      this.monsterOffset = parseInt(root.getAttribute('offset'), 10) || 0;
    }
    const kind = DEFERRED_ROOTS[root.tagName];
    for (const included of this._readCatalog(root, this.monsterOffset).map((node) => includedPath(node, file))) {
      // The base data keeps each of its monster and NPC classes in a file of its own: hundreds of files that
      // a game with its own may never need. The items' come through the index.
      if (kind) this.deferred[kind].lists.push({ file: included, offset: this.monsterOffset });
      else if (root.tagName !== 'items') await this._readFile(included);
    }
  }

  /**
   * Reads one catalog file: the NPCs, monsters, effects, quest variables and items written in it. Returns its
   * <include> elements. offset: what a monster's id is added to. kept: the classes of monsters and NPCs this
   * file must not replace (a file read after the start does not replace what was read at the start: in the
   * Mana client the game's own files, read after the base's, win).
   */
  _readCatalog(root, offset, kept = null) {
    const includes = [];
    for (const node of root.children) {
      const id = parseInt(node.getAttribute('id'), 10);
      // A being may be made of several sprites (body, hair, clothes; a monster and its shadow).
      const sprites = [...node.children].filter((n) => n.tagName === 'sprite').map((n) => ({
        reference: n.textContent.trim(), variant: parseInt(n.getAttribute('variant') || '0', 10) || 0,
      }));
      if (node.tagName === 'effect') {
        // Effects started by number (misceffect in the scripts, hits, level up).
        if (node.getAttribute('particle')) this.effects.set(id, node.getAttribute('particle'));
        if (node.getAttribute('audio')) this.effectSounds.set(id, node.getAttribute('audio'));
      } else if (node.tagName === 'status-effect') {
        this._readStatusEffect(id, node);
      } else if (node.tagName === 'var') {
        this._readQuest(id, node);
      } else if (node.tagName === 'npc') {
        if (!kept?.has(id)) this.npcs.set(id, { sprites });
      } else if (node.tagName === 'monster') {
        if (kept?.has(id + offset)) continue;
        // tmwAthena never says which attack a blow is: the Mana client plays attack 1 (being.cpp handleAttack), the
        // last <attack> of that id (monsterdb.cpp keeps them by id; one without an id is attack 0, never played).
        // An attack of another id but 0 with min-distance is a distance attack, drawn instead when the attacker
        // stands that far (World._attackOf); the Mana client ignores the attribute.
        const attacks = [...node.children].filter((n) => n.tagName === 'attack');
        const byId = new Map(attacks.map((n) => [parseInt(n.getAttribute('id') || '0', 10) || 0, n]));
        // Largest min-distance first; of two alike, the one written later.
        const distanceAttacks = [...byId].filter(([attackId]) => attackId !== 1 && attackId !== 0)
          .map(([attackId, n]) => ({ ...readAttack(n), id: attackId, minDistance: minDistance(n), at: attacks.indexOf(n) }))
          .filter((a) => a.minDistance !== null)
          .sort((a, b) => b.minDistance - a.minDistance || b.at - a.at)
          .map(({ at, ...a }) => a);
        this.monsters.set(id + offset, { name: node.getAttribute('name'), sprites, sounds: readSounds(node),
          attack: readAttack(byId.get(1)), distanceAttacks });
      } else if (node.tagName === 'item') {
        // Fallback in case there is no index: the items written in the file itself (the game's own).
        const image = node.getAttribute('image');
        this.setItem(id, {
          ...NO_DATA,
          name: node.getAttribute('name'),
          description: node.getAttribute('description') || '',
          type: node.getAttribute('type') || '',
          icon: image ? 'graphics/items/' + image : null,
          particles: [...node.children].filter((n) => n.tagName === 'particlefx').map((n) => n.textContent.trim()).filter(Boolean),
          droppable: droppable(node),
        });
      } else if ((node.tagName === 'set' || node.tagName === 'skill-set') && root.tagName === 'skills') {
        this._readSkillSet(node);       // a set is the skills' only: elsewhere it is something else, or a mistake
      } else if (node.tagName === 'include') {
        includes.push(node);
      }
    }
    return includes;
  }

  /** One <set> of skills.xml: a tab of the skills window, and the levels of each skill written in it. */
  _readSkillSet(node) {
    const set = { name: node.getAttribute('name') || null, skills: [] };
    this.skillSets.push(set);
    for (const child of node.children) {
      if (child.tagName !== 'skill') continue;
      const id = parseInt(child.getAttribute('id') ?? '-1', 10);
      if (!Number.isInteger(id)) continue;
      let skill = this.skills.get(id);
      if (!skill) {
        skill = { id, set, levels: new Map(), spellLine: null };
        this.skills.set(id, skill);
        set.skills.push(id);
      }
      const level = parseInt(child.getAttribute('level') || '0', 10) || 0;
      skill.levels.set(level, { name: child.getAttribute('name') || null, icon: child.getAttribute('icon') || null,
        description: child.getAttribute('description') || '' });
      // A line that starts with / is a chat command, not a spell's line.
      const line = (child.getAttribute('invokeCmd') || '').trim();
      if (line && !line.startsWith('/')) skill.spellLine = line;
    }
  }

  /** The entry of a skill's levels shown at that level: the one of the highest level reached, or else the first
   *  written (the Mana client's SkillInfo::update). null for a skill the data does not describe. */
  skillLevel(id, level) {
    const skill = this.skills.get(id);
    if (!skill) return null;
    let shown = null;
    for (const [from, entry] of [...skill.levels].sort((a, b) => a[0] - b[0])) {
      if (from <= level || shown === null) shown = entry;
      if (from > level) break;
    }
    return shown;
  }

  /**
   * Looks in the files set aside for a class of monster or NPC nobody described. A file named after a class
   * is read only for that class; any other one (a list of them, a file of several) is read at the first search.
   * One search per class at a time. A class the data does not have is asked for once; one whose file did not
   * arrive (a phone between two networks) is looked for again by the next call, after a wait that grows.
   */
  _findClass(kind, id) {
    const deferred = this.deferred[kind];
    if (!deferred.reading.has(id)) {
      const known = kind === 'monster' ? this.monsters : this.npcs;
      const forget = () => { deferred.reading.delete(id); };
      deferred.reading.set(id, this._searchClass(kind, id).then((settled) => {
        if (!settled) forget();
        else if (!known.has(id)) deferred.missing.add(id);
      }, forget));
    }
    return deferred.reading.get(id);
  }

  /** Whether nothing is known yet of a class of 'monster' or 'npc': not what it is, nor that the data lacks it. */
  classUnsettled(kind, id) {
    return !(kind === 'monster' ? this.monsters : this.npcs).has(id) && !this.deferred[kind].missing.has(id);
  }

  /**
   * The search for a monster class that may still bring its name, for who would rather wait a moment than show
   * a text without it; null when the class is known, the data does not have it, or nothing would be asked now.
   */
  monsterComing(id) {
    const deferred = this.deferred.monster;
    if (this.monsters.has(id) || deferred.missing.has(id)) return null;
    if (!deferred.reading.has(id)) {
      const named = deferred.byClass.get(id);
      if (Date.now() < deferred.retryAt || !(deferred.lists.length || (named && !this.filesRead.has(named.file)))) return null;
    }
    return this._findClass('monster', id);
  }

  /** Resolves to whether the search is settled: the class was found or the data does not have it. false: a
   *  file did not arrive, or it is too soon after one that did not. */
  async _searchClass(kind, id) {
    const deferred = this.deferred[kind];
    const known = kind === 'monster' ? this.monsters : this.npcs;
    const classOf = (number, offset) => Number(number) + (kind === 'monster' ? offset : 0);
    let failed = false, held = false;
    // Reads a file set aside. Returns what it includes in turn, which is of the same kind and set aside too,
    // whatever its root says; null when the file did not arrive and may still come.
    const read = async (file, offset, asked = this.resources.xml(file)) => {
      let root;
      try {
        root = await asked;
      } catch (error) {
        if (!mayStillCome(error)) { this.filesRead.add(file); return []; }
        failed = true;
        return null;
      }
      this.filesRead.add(file);
      deferred.failures = 0;
      const own = kind === 'monster' && root.hasAttribute('offset') ? parseInt(root.getAttribute('offset'), 10) || 0 : offset;
      return this._readCatalog(root, own, deferred.atStart).map((node) => ({ file: includedPath(node, file), offset: own }));
    };
    // Goes through files set aside in the order written, each list's own before the next, as the Mana client
    // reads them, so that of two files with the same class the same one wins: the last read. They are asked
    // for together and read in order. A list that did not arrive goes back to be asked for again.
    const sort = async (entries) => {
      const wanted = entries.filter((entry) => entry.file && !this.filesRead.has(entry.file));
      const asked = new Map();
      for (const entry of wanted) {
        if (CLASS_FILE[kind].test(entry.file) || asked.has(entry.file)) continue;
        asked.set(entry.file, this.resources.xml(entry.file));
        asked.get(entry.file).catch(() => {});       // read below, where its failure is looked at
      }
      for (const entry of wanted) {
        if (this.filesRead.has(entry.file)) continue;
        const named = CLASS_FILE[kind].exec(entry.file);
        if (named) { deferred.byClass.set(classOf(named[1], entry.offset), entry); continue; }
        const included = await read(entry.file, entry.offset, asked.get(entry.file));
        if (included === null) deferred.lists.push(entry);
        else await sort(included);
      }
    };
    if (Date.now() < deferred.retryAt) return false;
    for (let depth = 0; depth < 8 && !known.has(id); depth++) {
      // One search at a time goes through the lists: another one waits for it instead of finding them taken.
      // By its turn a file may just have failed to arrive for the search before: then this one waits as well.
      await (deferred.sorting = (deferred.sorting || Promise.resolve()).then(() => {
        if (Date.now() < deferred.retryAt) { held = true; return null; }
        return sort(deferred.lists.splice(0));
      }).catch(() => { failed = true; }));
      if (held) break;
      const named = deferred.byClass.get(id);
      if (known.has(id) || !named || this.filesRead.has(named.file)) break;
      const included = await read(named.file, named.offset);
      if (!included) break;
      deferred.lists.push(...included);     // it may include others in turn: once more round the lists
    }
    // A list another search left for later because it did not arrive counts for this one too.
    if (!known.has(id) && (failed || held || deferred.lists.length)) {
      if (failed) {
        deferred.failures += 1;
        deferred.retryAt = Date.now() + Math.min(RETRY_MOST_MS, RETRY_FIRST_MS * 2 ** (deferred.failures - 1));
      }
      return false;
    }
    return true;
  }

  /**
   * A status effect, as the Mana client reads it (StatusEffectDB::readStatusEffectNode): a second node with the
   * same id changes only the attributes it has. "particle" is the start particle when there is no
   * "start-particle". A flag of 0 or above 65535 stands for nothing.
   */
  _readStatusEffect(id, node) {
    if (!Number.isInteger(id)) return;
    const effect = this.statusEffects.get(id) || { name: '', icon: null, start: { message: '', audio: '', particle: '' },
      end: { message: '', audio: '', particle: '' } };
    const attribute = (name, set) => { if (node.hasAttribute(name)) set(node.getAttribute(name).trim()); };
    attribute('name', (v) => { effect.name = v; });
    attribute('icon', (v) => { effect.icon = v || null; });
    for (const when of ['start', 'end']) {
      attribute(`${when}-message`, (v) => { effect[when].message = v; });
      attribute(`${when}-audio`, (v) => { effect[when].audio = v; });
      attribute(`${when}-particle`, (v) => { effect[when].particle = v; });
    }
    if (!node.hasAttribute('start-particle')) attribute('particle', (v) => { effect.start.particle = v; });
    for (const option of Object.keys(this.statusOptions)) {
      const flag = parseInt(node.getAttribute(option) || '0', 10);
      if (flag > 0 && flag <= 0xffff) this.statusOptions[option].set(flag, id);
    }
    this.statusEffects.set(id, effect);
  }

  /**
   * A quest variable of the quest log (quests.d/*.xml, the Mana client's format): the states shown to the
   * player and the markers that go over an NPC depending on the variable's value.
   */
  _readQuest(id, node) {
    const values = (text) => (text ? new Set(text.split(',').map((v) => parseInt(v, 10))) : null);
    const quest = { id, states: [], markers: [] };
    for (const child of node.children) {
      if (child.tagName === 'effect') {
        // effect 45 = "has something new for you", 46 = "is waiting for you" (status-effects.xml of the base).
        quest.markers.push({
          map: (child.getAttribute('map') || '').replace(/\.tmx$/, ''),
          npc: parseInt(child.getAttribute('npc'), 10),
          values: values(child.getAttribute('value')) || new Set(),
          kind: child.getAttribute('effect') === '45' ? 'new' : 'ongoing',
        });
      } else if (child.tagName === 'quest') {
        const rows = [...child.children].map((f) => ({ type: f.tagName, text: f.textContent.trim() }));
        quest.states.push({
          name: child.getAttribute('name') || '',
          group: child.getAttribute('group') || '',
          incomplete: values(child.getAttribute('incomplete')),
          complete: values(child.getAttribute('complete')),
          rows,
        });
      }
    }
    this.quests.set(id, quest);
  }

  /** What the quest log shows for a variable with that value: {name, group, complete, rows} or null. */
  questState(id, value) {
    for (const state of this.quests.get(id)?.states || []) {
      if (state.incomplete?.has(value)) return { ...state, complete: false };
      if (state.complete?.has(value)) return { ...state, complete: true };
    }
    return null;
  }

  /** Marker over an NPC of that class on that map: 'new', 'ongoing' or null. variables: Map(id -> value). */
  questMarker(map, npcClass, variables) {
    let marker = null;
    for (const quest of this.quests.values()) {
      for (const m of quest.markers) {
        if (m.npc !== npcClass || m.map !== map || !m.values.has(variables.get(quest.id) || 0)) continue;
        if (m.kind === 'ongoing') return 'ongoing';   // what is already in progress outweighs what is new
        marker = 'new';
      }
    }
    return marker;
  }

  /** The emotes of emotes.xml (the Mana client's resources/emotedb.cpp): each one is an effect number, played
   *  over the being, and an image whose first frame stands for it in the emote picker. */
  async _loadEmotes() {
    const root = await this.resources.xml('emotes.xml').catch(() => null);
    for (const node of root ? root.querySelectorAll('emote') : []) {
      const id = parseInt(node.getAttribute('id'), 10);
      if (!Number.isInteger(id) || id < 0 || id > 254) continue;
      this.emotes.push({ id, name: node.getAttribute('name') || String(id),
        effect: parseInt(node.getAttribute('effectid') ?? '-1', 10), image: node.getAttribute('image') || null,
        width: parseInt(node.getAttribute('width') || '0', 10), height: parseInt(node.getAttribute('height') || '0', 10) });
    }
    this.emotes.sort((a, b) => a.id - b.id);
  }

  emote(id) { return this.emotes.find((e) => e.id === id) || null; }

  async _loadItemIndex() {
    try {
      const r = await fetch(this.itemIndex);
      if (!r.ok) return;
      for (const [id, o] of Object.entries(await r.json())) {
        this.setItem(Number(id), {
          name: o.n || t('item.unnamed', { id }), description: o.d || '', type: o.t || '',
          icon: o.i ? 'graphics/items/' + o.i : null, sprites: o.s || null, attackAction: o.a || null,
          facts: Array.isArray(o.f) ? o.f : [], effect: o.e || '', weight: o.w || 0,
          sounds: o.o && typeof o.o === 'object' ? o.o : {}, replacements: readReplacements(o.r),
          missile: typeof o.m === 'string' && o.m ? o.m : null, hitEffect: effectNumber(o.h),
          criticalHitEffect: effectNumber(o.c),
          particles: Array.isArray(o.p) ? o.p.filter((file) => typeof file === 'string' && file) : [],
          droppable: o.u !== 1,
        });
      }
    } catch { /* no index: the items read from the game's own XML remain */ }
  }

  /** The files of items/hairsprite, one per hair style ("items/hairsprite/item02_….xml" is hair style 2). */
  async _hairStyleFiles() {
    if (!this.hairStyleFiles) {
      const list = await this.resources.xml('items/hairsprite/_include.xml');
      this.hairStyleFiles = [...list.querySelectorAll('include')].map((n) => n.getAttribute('name'));
    }
    return this.hairStyleFiles;
  }

  /**
   * What a person picks from when creating a character: {hairStyles: [number…], hairStyleNames: {number: name},
   * hairColors: [{id, swatch, tones, name}…]}. A hair style's name is its item's in items/hairsprite ('' without
   * one); a hair color's tones are its hair palette's colors ("#rrggbb", darkest first), swatch the middle one, and
   * its name the one itemcolors.xml gives it: a placeholder (a name in parentheses, as "(free slot)") or none
   * takes the name of the first color with the same palettes that has one ('' if none has).
   *
   * The ranges come from charcreation.xml (<hairstyle min max>, <haircolor min max>), as in the Mana client,
   * and only the hair styles and hair colors the data really has are offered. Without that file: every hair
   * style of items/hairsprite, and the hair colors of itemcolors.xml from 1 on that dye the body like the
   * first one (the others belong to other races) and do not repeat an earlier one (free slots copy the first).
   */
  async creationChoices() {
    const limits = await this.resources.xml('charcreation.xml').catch(() => null);
    const range = (tag) => {
      const node = limits && limits.querySelector(tag);
      const min = node ? parseInt(node.getAttribute('min'), 10) : NaN;
      const max = node ? parseInt(node.getAttribute('max'), 10) : NaN;
      return Number.isInteger(min) && Number.isInteger(max) && max >= min ? { min, max } : null;
    };
    const within = (limit) => (id) => !limit || (id >= limit.min && id <= limit.max);
    const files = await this._hairStyleFiles().catch(() => []);
    const hairStyles = files.map((f) => parseInt((/item(\d+)_/.exec(f) || [])[1], 10))
      .filter((id) => id > 0).filter(within(range('hairstyle'))).sort((a, b) => a - b);
    const colorRange = range('haircolor');
    const listed = [...this.hairColors].sort((a, b) => a[0] - b[0]);
    const body = (palettes) => palettes.slice(0, palettes.lastIndexOf(';') + 1);   // all but the hair's palette
    const seen = new Set(listed.length ? [listed[0][1]] : []);
    const hairColors = [];
    for (const [id, palettes] of listed) {
      if (colorRange) {
        if (!within(colorRange)(id)) continue;
      } else if (id < 1 || seen.has(palettes) || body(palettes) !== body(listed[0][1])) {
        continue;
      }
      seen.add(palettes);
      // The hair's palette is the last one; a tone from its middle stands for the whole of it.
      const tones = palettes.split(';').pop().replace(/^#/, '').split(',').map((tone) => '#' + tone.trim().slice(0, 6));
      hairColors.push({ id, swatch: tones[Math.floor(tones.length / 2)], tones, name: this._hairColorName(id) });
    }
    const hairStyleNames = Object.fromEntries(await Promise.all(hairStyles.map(async (id) => [id, await this._hairStyleName(id)])));
    return { hairStyles, hairStyleNames, hairColors };
  }

  /** A hair color's name in itemcolors.xml; for a placeholder or none, the name of the first color with the same
   *  palettes that has one; '' if none has. */
  _hairColorName(id) {
    const placeholder = (name) => !name || /^\(.*\)$/.test(name);
    const own = this.hairColorNames.get(id) || '';
    if (!placeholder(own)) return own;
    const palettes = this.hairColors.get(id);
    for (const [other, value] of [...this.hairColors].sort((a, b) => a[0] - b[0])) {
      const name = this.hairColorNames.get(other) || '';
      if (value === palettes && !placeholder(name)) return name;
    }
    return '';
  }

  /** A hair style's name: its item's in items/hairsprite, or ''. */
  async _hairStyleName(id) {
    try {
      const prefix = `items/hairsprite/item${String(id).padStart(2, '0')}_`;
      const file = (await this._hairStyleFiles()).find((f) => f.startsWith(prefix));
      const root = file ? await this.resources.xml(file) : null;
      return (root?.querySelector('item')?.getAttribute('name') || '').trim();
    } catch {
      return '';
    }
  }

  /**
   * Head sprite with its hair style: in this data the head does not come with the body but with the hair style
   * (item -N of items/hairsprite, with N the hair style number). Returns the reference or null.
   */
  async headSprite(hairStyle, color, gender) {
    if (!hairStyle) return null;
    try {
      await this._hairStyleFiles();
      const prefix = `items/hairsprite/item${String(hairStyle).padStart(2, '0')}_`;
      const file = this.hairStyleFiles.find((f) => f.startsWith(prefix));
      if (!file) return null;
      const root = await this.resources.xml(file);
      // The drawings of the base race (a <sprite> without a race is of every one), by the gender each is for.
      const drawings = {};
      let first = null;
      for (const node of root.querySelectorAll('sprite')) {
        if ((node.getAttribute('race') || '0') !== '0') continue;
        first ??= node.textContent.trim();
        drawings[node.getAttribute('gender') || 'unisex'] ??= node.textContent.trim();
      }
      const reference = drawingFor(drawings, gender) || first;
      if (!reference) return null;
      const palettes = this.hairColors.get(color) || this.hairColors.get(0) || '';
      return reference.split('|')[0] + (palettes ? '|' + palettes : '');
    } catch {
      return null;
    }
  }

  /**
   * The sprites of an NPC class, in drawing order: [{reference, variant}…]; empty if the data has none.
   * A class that the files read at the start do not have is looked for in the files npcs.xml includes.
   */
  async npcSprites(npcClass) {
    if (!this.npcs.has(npcClass)) await this._findClass('npc', npcClass);
    return this.npcs.get(npcClass)?.sprites || [];
  }

  /** What the data says of a monster class, or null: only what was read so far (see monsterInfo). */
  monster(monsterClass) { return this.monsters.get(monsterClass) || null; }

  /** The same, after looking for the class in the files the monster files include. */
  async monsterInfo(monsterClass) {
    if (!this.monsters.has(monsterClass)) await this._findClass('monster', monsterClass);
    return this.monsters.get(monsterClass) || null;
  }

  item(id) { return this.items.get(id) || { ...NO_DATA, name: t('item.unnamed', { id }) }; }

  /** Puts an item into the data (or puts another in its place): the names itemByName finds are read anew. */
  setItem(id, item) {
    this.items.set(id, item);
    this._itemNames = null;
  }

  /** The id of the item of that name, as the Mana client's ItemDB::get(name) finds it for an item link typed
   *  as [Name]: the name trimmed and in lower case (here also its letters beyond ASCII); of several items with
   *  one name, the one read first (the lowest id, when the item index gave them); 0 when no item has it. */
  itemByName(name) {
    if (!this._itemNames) {
      this._itemNames = new Map();
      for (const [id, item] of this.items) {
        const key = normalName(item.name);
        if (key && item.name !== t('item.unnamed', { id }) && !this._itemNames.has(key)) this._itemNames.set(key, id);
      }
    }
    return this._itemNames.get(normalName(name)) || 0;
  }

  /** What a link of a text stands for, as the Mana client's ItemLinkHandler::captionForLink: an item's name by
   *  its id, a monster's by "m" and its id; '' when it is neither or the data does not have it. */
  linkName(target) {
    const monster = /^m(\d+)/.exec(target);
    if (monster) {
      // A class nobody showed yet is looked for, for the next time the text is shown; meanwhile, and for a class
      // the data does not have, the Mana client's word for a monster without a name, never the link as written.
      const known = this.monsters.get(Number(monster[1]));
      if (!known) this._findClass('monster', Number(monster[1]));
      return known?.name || t('monster.unnamed');
    }
    return this.items.get(parseInt(target, 10))?.name || '';
  }

  /** Image of an item's icon, already dyed; null if it has none. Returned as a promise. */
  icon(id) {
    const path = this.item(id).icon;
    return path ? this.resources.dyedImage(path, '').catch(() => null) : Promise.resolve(null);
  }

  /** Sprite of what a player's equipment slot shows (world.js, shownLook): a hair style when the id is
   *  negative (-N: hair style N, as the Mana client numbers hair), an item's sprite when positive; null for 0. */
  async pieceSprite(id, hairColor, gender) {
    if (id < 0) return this.headSprite(-id, hairColor, gender);
    return id > 0 ? this.equipmentSprite(id, gender) : null;
  }

  /** Sprite drawn over the character while it wears the item; null if it does not show. */
  equipmentSprite(id, gender) {
    const s = this.item(id).sprites;
    if (!s) return null;
    return drawingFor(s, gender) || s.male || s.female || s.other || s.hidden || null;   // a worn piece always shows
  }

  /** The body of a player of that gender. Data without a neutral body nor one for all draws the male one, as
   *  the Mana client does for every player in view that is not female. */
  playerSprite(gender) { return drawingFor(this.bodies, gender) || this.bodies.male || this.bodies.female || null; }
}
