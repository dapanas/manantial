// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
import { t } from './texts.js';
// Game catalogs read from the client data XML: which sprite and which name each NPC, monster and item has.
// The includes of settings.xml are followed, as the Mana client does. Items are the exception: they are
// spread over more than a thousand files, so they are read from an index that the file server builds
// (tools/serve.py, /index/items.json).

// A player's body: item -100 of the base data (items/racesprite), with the skin, underwear and eye palettes.
const RACES_FILE = 'items/racesprite/item00100_Deprecated.xml';
const BASE_RACE = '-100';
const ITEM_INDEX = 'index/items.json';
const NO_DATA = { description: '', type: '', icon: null, sprites: null, attackAction: null, facts: [], effect: '', weight: 0,
  sounds: {}, replacements: [], missile: null, hitEffect: null, criticalHitEffect: null };

/** An effect number of the data, or null when there is none (the Mana client then uses paths.xml's). */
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
    this.npcIncludes = [];       // files that npcs.xml includes, read only when an unknown class shows up
    this.npcIncludesRead = null; // promise of that reading, once it was asked for
    // class -> {name, sprites, sounds: {hit, miss, hurt, die: [file…]}, attack: {missile, hitEffect,
    // criticalHitEffect}} (its <attack id="1">, the one the Mana client plays for tmwAthena's blows)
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
    this.bodies = {};            // 'male' | 'female' -> sprite reference
    this.hairColors = new Map(); // color -> skin, underwear and hair palettes
    this.hairStyleFiles = null;  // list of files in items/hairsprite, loaded the first time
  }

  async load() {
    const settings = await this.resources.xml('settings.xml');
    const files = [...settings.querySelectorAll('include')].map((n) => n.getAttribute('file'))
      .filter((f) => /^(npcs|monsters|items|effects|status-effects)\b|^quests\.d\//.test(f));   // quests.xml is the base's log
    files.unshift('effects.xml');     // the Mana client loads it without settings.xml naming it
    const roots = await Promise.all(files.map((f) => this.resources.xml(f).catch(() => null)));
    for (const root of roots) if (root) this._readCatalog(root);
    await this._loadItemIndex();
    await this._loadEmotes();
    const races = await this.resources.xml(RACES_FILE).catch(() => null);
    const base = races && [...races.children].find((n) => n.getAttribute('id') === BASE_RACE);
    if (base) {
      for (const node of base.querySelectorAll('sprite')) {
        this.bodies[node.getAttribute('gender')] = node.textContent.trim();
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
      this.hairColors.set(parseInt(node.getAttribute('id'), 10), node.getAttribute('value'));
    }
  }

  /**
   * Reads one catalog file: the NPCs, monsters, effects, quest variables and items written in it.
   * included: the file came through an <include> of npcs.xml, so it does not replace a class already read.
   */
  _readCatalog(root, included = false) {
    const offset = parseInt(root.getAttribute('offset') || '0', 10);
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
        if (!included || !this.npcs.has(id)) this.npcs.set(id, { sprites });
      } else if (node.tagName === 'monster') {
        const attack = [...node.children].find((n) => n.tagName === 'attack' && n.getAttribute('id') === '1');
        this.monsters.set(id + offset, { name: node.getAttribute('name'), sprites, sounds: readSounds(node), attack: {
          missile: attack?.getAttribute('missile-particle') || null,
          hitEffect: effectNumber(attack?.getAttribute('hit-effect-id')),
          criticalHitEffect: effectNumber(attack?.getAttribute('critical-hit-effect-id')) } });
      } else if (node.tagName === 'item') {
        // Fallback in case there is no index: the items written in the file itself (the game's own).
        const image = node.getAttribute('image');
        this.items.set(id, {
          ...NO_DATA,
          name: node.getAttribute('name'),
          description: node.getAttribute('description') || '',
          type: node.getAttribute('type') || '',
          icon: image ? 'graphics/items/' + image : null,
        });
      } else if (node.tagName === 'include' && root.tagName === 'npcs' && node.getAttribute('name')) {
        // The base data keeps each of its NPC classes in a file of its own: hundreds of files that a game
        // with its own NPCs may never need.
        this.npcIncludes.push(node.getAttribute('name'));
      }
    }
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
        this.items.set(Number(id), {
          name: o.n || t('item.unnamed', { id }), description: o.d || '', type: o.t || '',
          icon: o.i ? 'graphics/items/' + o.i : null, sprites: o.s || null, attackAction: o.a || null,
          facts: Array.isArray(o.f) ? o.f : [], effect: o.e || '', weight: o.w || 0,
          sounds: o.o && typeof o.o === 'object' ? o.o : {}, replacements: readReplacements(o.r),
          missile: typeof o.m === 'string' && o.m ? o.m : null, hitEffect: effectNumber(o.h),
          criticalHitEffect: effectNumber(o.c),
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
   * What a person picks from when creating a character: {hairStyles: [number…], hairColors: [{id, swatch}…]},
   * swatch being a color of the hair's own palette ("#rrggbb"), to show the hair color without naming it.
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
      const tones = palettes.split(';').pop().replace(/^#/, '').split(',');
      hairColors.push({ id, swatch: '#' + tones[Math.floor(tones.length / 2)].trim().slice(0, 6) });
    }
    return { hairStyles, hairColors };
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
      const genderName = gender === 0 ? 'female' : 'male';
      const node = root.querySelector(`sprite[race="0"][gender="${genderName}"]`)
        || root.querySelector('sprite[race="0"]');
      if (!node) return null;
      const palettes = this.hairColors.get(color) || this.hairColors.get(0) || '';
      return node.textContent.trim().split('|')[0] + (palettes ? '|' + palettes : '');
    } catch {
      return null;
    }
  }

  /**
   * The sprites of an NPC class, in drawing order: [{reference, variant}…]; empty if the data has none.
   * A class that the files read at the start do not have is looked for in the files npcs.xml includes.
   */
  async npcSprites(npcClass) {
    if (!this.npcs.has(npcClass)) await (this.npcIncludesRead ||= this._readNpcIncludes());
    return this.npcs.get(npcClass)?.sprites || [];
  }

  async _readNpcIncludes() {
    // An included file may include others (npcs/_include.xml lists one file per class).
    while (this.npcIncludes.length) {
      await Promise.all(this.npcIncludes.splice(0).map((file) => this.resources.xml(file)
        .then((root) => this._readCatalog(root, true)).catch(() => null)));
    }
  }

  monster(monsterClass) { return this.monsters.get(monsterClass) || null; }

  item(id) { return this.items.get(id) || { ...NO_DATA, name: t('item.unnamed', { id }) }; }

  /** What a link of a text stands for, as the Mana client's ItemLinkHandler::captionForLink: an item's name by
   *  its id, a monster's by "m" and its id; '' when it is neither or the data does not have it. */
  linkName(target) {
    const monster = /^m(\d+)/.exec(target);
    if (monster) return this.monsters.get(Number(monster[1]))?.name || '';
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
    return (gender === 0 ? s.female : s.male) || s.unisex || s.male || s.female || null;
  }

  /** gender as in the protocol: 0 female, 1 male. */
  playerSprite(gender) { return this.bodies[gender === 0 ? 'female' : 'male'] || this.bodies.male || null; }
}
