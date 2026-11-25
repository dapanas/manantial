// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The local player's skills, as the server tells them, and what the player does with them. It follows
// tmwAthena (map/clif.cpp: clif_skillinfoblock, clif_skillup, clif_skill_fail; map/pc.cpp: pc_skillup;
// map/skill-pools.cpp) and the Mana client (net/tmwa/abilityhandler.cpp, gui/skilldialog.cpp). What the server
// does, and what only this client decides:
//
// - The list: every skill with a level above 0, sent at login, after every setskill, poolskill, unpoolskill,
//   raise and reset. A skill no longer listed is gone (the Mana client keeps it until it is restarted).
// - Raising: the server takes a skill already known whose level is below its max raise (only the focus skills
//   of The Mana World have one), from a player with at least as many skill points as the skill's level, which
//   is the cost. The record's "can raise" only says the level is below the max raise: the raise is offered
//   when the points are also there (the Mana client offers it with one point).
// - Focus skills (pool skills): flag 1 of the record, and flag 4 while activated by a script.
// - Spells are chat lines a script registered (npc.cpp, magic_message), not skill packets: a spell shortcut
//   sends its line as a chat line, never sooner than the server takes one (rate 300 ms of CMSG_CHAT_MESSAGE:
//   one sent sooner is dropped without a word, and many of them close the connection).
// - A skill failure (SMSG_SKILL_FAILED) is said with what failed and why, as the Mana client composes it. The
//   server sends it only for an emote, a trade or a party (with basic_skill_check on) and for an attack too soon
//   (type 4 with the trade's number): that one says only why, since nothing about a trade failed.
import { t } from './texts.js';

const POOL_FLAG = 0x01;          // tmwa/src/mmo/skill.t.hpp, SkillFlags: a focus skill
const POOL_ACTIVATED = 0x04;     // and one a script activated
const BASIC_SKILL = 1;           // the Mana client's SKILL_BASIC: the skill of emotes, trades, parties…
const BASIC_KINDS = { 0: 'trade', 1: 'emote', 2: 'sit', 3: 'chat', 4: 'party', 5: 'shout' };   // btype (BSKILL_*)
const REASONS = 10;              // the reasons with words of their own (RFAIL_SKILLDEP 0 to RFAIL_OVERWEIGHT 9)
const DELAY = 4;                 // RFAIL_SKILLDELAY
const PARTY = 4;                 // BSKILL_JOINPARTY
const OWN_FAILURES = [27, 50, 52];   // SKILL_WARP, SKILL_STEAL, SKILL_ENVENOM: skills with words of their own
const SPELL_EVERY_MS = 350;      // the server's 300 ms between two chat lines, and a margin for the way there
const RAISE_WAIT_MS = 1500;      // how long a raise waits for the server's answer before another may be asked
const RAISE_TAP_MS = 500;        // and at least this long: a double tap's second tap may come after a quick answer
export const TARGET_MARK = '<TARGET>';   // in a spell's line: the target's name (ManaPlus's word for it)

export class Skills {
  constructor(world) {
    this.world = world;
    // id -> {id, level, flags, mp, range, canRaise}: what the server last listed (SMSG_PLAYER_SKILLS).
    this.known = new Map();
    this.points = 0;               // skill points (SP_SKILLPOINT)
    // A raise asked and not yet answered ({at, timer}): no other is asked meanwhile, or a double tap would spend
    // twice. The server answers one it takes (SMSG_PLAYER_SKILL_UP) and says nothing of one it refuses; on a near
    // server the answer comes before a double tap's second tap, so the wait is never shorter than a double tap.
    this.raising = null;
  }

  /** A focus skill (pool skill) by the server's flags, and whether a script activated it. */
  isFocus(skill) { return !!(skill && skill.flags & POOL_FLAG); }
  isActive(skill) { return !!(skill && skill.flags & POOL_ACTIVATED); }

  /** Whether the server would raise that skill now, and no raise is waiting for its answer. */
  canRaise(id) {
    const skill = this.known.get(id);
    return !this.raising && !!skill && skill.canRaise && skill.level > 0 && this.points >= skill.level;
  }

  /** Asks the server to raise a skill (CMSG_SKILL_LEVELUP_REQUEST). Returns whether it was asked. */
  raise(id) {
    const world = this.world;
    if (world.offline || world.viewing || !this.canRaise(id)) return false;
    world.connection.send('CMSG_SKILL_LEVELUP_REQUEST', { 'skill id': id });
    this.raising = { at: performance.now(), timer: null };
    this._raiseDone(RAISE_WAIT_MS);
    world.events.change();
    return true;
  }

  /** Lets another raise be asked in that many ms, or as soon as a double tap is over if that is later. */
  _raiseDone(ms) {
    const raising = this.raising;
    clearTimeout(raising.timer);
    const wait = Math.max(ms, RAISE_TAP_MS - (performance.now() - raising.at));
    raising.timer = setTimeout(() => {
      if (this.raising !== raising) return;
      this.raising = null;
      this.world.events.change();
    }, wait);
  }

  /** The server answered the raise waiting, or listed the skills anew: another may be asked. */
  _raiseAnswered() {
    if (this.raising) this._raiseDone(0);
  }

  /** The words of a skill failure, or '' when the Mana client has none for it. */
  failure(skill, btype, type) {
    if (skill === BASIC_SKILL) {
      const why = t(type < REASONS ? `skills.failed.why.${type}` : 'skills.failed.why.other');
      const kind = BASIC_KINDS[btype];
      if (!kind || (btype === 0 && type === DELAY)) return why;
      return `${t(`skills.failed.${kind}`)} ${why}`;
    }
    return OWN_FAILURES.includes(skill) ? t(`skills.failed.${skill}`) : '';
  }

  /** The line a spell shortcut sends: its own, its spaces as the chat field would leave them, with the target's
   *  name in place of <TARGET> as it is written (two spaces in a row are another player's name), or without the
   *  mark when there is no target. */
  lineWithTarget(line, target) {
    const pieces = line.split(TARGET_MARK).map((piece) => piece.replace(/\s+/g, ' '));
    if (!target) return pieces.join('').replace(/\s+/g, ' ').trim();
    pieces[0] = pieces[0].trimStart();
    pieces[pieces.length - 1] = pieces[pieces.length - 1].trimEnd();
    return pieces.join(target);
  }

  /** Whether a chat line may go now: the server drops one that comes within 300 ms of the one before. */
  chatReady() {
    const times = this.world.connection.sentTimes.CMSG_CHAT_MESSAGE;
    return !times || !times.length || performance.now() - times[times.length - 1] >= SPELL_EVERY_MS;
  }

  /** Takes a skill packet; returns whether it was one. */
  handle(p) {
    const world = this.world;
    switch (p.name) {
      case 'SMSG_PLAYER_SKILLS':
        this.known = new Map(p.records().map((r) => {
          const id = r.n('info.skill id');
          return [id, { id, level: r.n('info.level'), flags: r.n('info.flags'), mp: r.n('info.sp'),
            range: r.n('info.range'), canRaise: r.n('info.can raise') !== 0 }];
        }));
        this._raiseAnswered();
        world.events.change();
        return true;
      case 'SMSG_PLAYER_SKILL_UP': {
        const id = p.n('skill id');
        const skill = this.known.get(id) || { id, flags: 0 };
        this.known.set(id, { ...skill, level: p.n('level'), mp: p.n('sp'), range: p.n('range'),
          canRaise: p.n('can raise') !== 0 });
        this._raiseAnswered();
        world.events.change();
        return true;
      }
      case 'SMSG_SKILL_FAILED': {
        const skill = p.n('skill id'), btype = p.n('btype'), type = p.n('type');
        // What the party module was waiting for (a party being started, an invitation accepted) it says itself.
        if (skill === BASIC_SKILL && btype === PARTY && world.party.skillFailed()) return true;
        const text = this.failure(skill, btype, type);
        if (text) {
          world.events.notice(text);
          world.serverLine(text);
        }
        return true;
      }
      default:
        return false;
    }
  }
}
