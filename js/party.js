// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The local player's party: its members, the invitation that waits, the sharing, the party chat, and what the
// player does with them. It follows tmwAthena (tmwa/src/map/party.cpp, clif.cpp; src/char/int_party.cpp) and the
// Mana client (net/tmwa/partyhandler.cpp, gui/socialwindow.cpp). What the server does, and what only this
// client decides:
//
// - Creating: a name of printable ASCII, 23 bytes at most, that no other party has (SMSG_PARTY_CREATE 1), by a
//   player in no party (2). The player does not type one: inviting without a party creates it under the local
//   player's name and invites once it exists. A party lasts while it has a member, so that name may be taken
//   (a party the player started and left to others): the client then tries it with four digits picked at
//   random after it, a few times, and at last asks the player for a name. A new party shares nothing: the
//   client asks for experience sharing right after creating it. Where the server asks for a skill to create or
//   to join (basic_skill_check), it answers SMSG_SKILL_FAILED instead.
// - The server takes one creation and one invitation every 2 s from a player, a party chat line every 300 ms,
//   and drops what comes sooner without a word (clif_check_packet_flood): each kind goes out at its pace.
// - Inviting: by account id, which is a player's being id; this client invites only a player in sight. Any
//   party member may invite (party_invite checks no leader). The server answers the one who invites: 0 the
//   other is in a party or has an invitation waiting, 1 the other declined, is busy, or has another character
//   of its account in the party, 2 joined, 3 the party is full (clif_party_inviteack); and nothing at all when
//   the other is gone.
// - An invitation names the account that invites and the party, and the server checks neither sight nor map:
//   any player online can send one, every 2 s. Who invites is known by name when in sight; otherwise the client
//   asks the server for the name (CMSG_NAME_REQUEST is answered for any player online) before it shows
//   anything, so that an ignored player's invitation is declined unseen from anywhere. After a decline, the
//   same account's invitations are declined without showing for a while that doubles with each one.
// - A player holds one invitation at a time, and the server keeps it until it is answered: one left unanswered
//   would have every later invitation refused, so the client declines it after a while.
// - The server adds whoever accepts to the party without looking at the party it is in, then takes it out of
//   that one and tells the new party so: the two are left apart. This client never has both: inviting without
//   a party declines the invitation that waits, and an invitation cannot be accepted while in a party.
// - What the server tells of the party (SMSG_PARTY_INFO: its name and every member) comes whole on entering
//   the game, after every map change of a member, and when one joins, leaves, logs in or out. The leader and
//   online marks are 0 for yes.
// - Leaving and kicking are told alike, to every member (SMSG_PARTY_LEAVE with the member's id): the member
//   who goes learns it from its own id. Only the leader's kick is taken. When the leader leaves, the party
//   goes on without one; when its last member leaves, it is gone.
// - Sharing (SMSG_PARTY_SETTINGS): 0 off, 1 on, 2 the change was refused. Experience sharing is refused, and
//   turned off when someone joins or changes map, while the levels of the members online are further apart
//   than the server's party_share_level. The server takes a change from any member; this client lets the
//   party leader change it, or anyone in a party left without a leader. One packet sets both, so a change asked
//   for while another waits for its answer carries that one too. The server keeps the item sharing and tells
//   it, and does nothing else with it.
// - HP (SMSG_PARTY_UPDATE_HP) comes for the members in sight, once a second when it changed; the place
//   (SMSG_PARTY_UPDATE_COORDS) for those on the same map. Neither comes for the local player.
// - The place: a timer of the server looks at every member online once a second and tells the place of one
//   that moved since it was last told, to the other members on that map (party_send_xyhp_timer, clif_party_xy
//   to PARTY_SAMEMAP_WOS). A member that stands still is not told again, so a place told is good for as long
//   as nothing says otherwise; and after any member's map change, log-in or log-out the server tells every
//   place again (party_send_xy_clear). Nothing says that a place told no longer holds: the client forgets it
//   by what it learns elsewhere (the member's map or online mark changed, it left the party, the local player
//   changed map, the member was seen leaving the sight by a map change), and takes the being for the place
//   while the member is in sight.
// - Party chat: the server sends a line to every member, the one who said it included, with its account id.
// - A party holds one character per account and knows it by the account's id, which is also the id of
//   whichever character of that account is on the map: a being is a party member when its name is the member's.

import { TILE } from './map.js';
import { t } from './texts.js';

export const PARTY_NAME_BYTES = 23;    // a party name travels in 24 bytes, the last one a null
const CREATE_TRIES = 5;                // names tried before the player is asked for one
const JOIN_TOLD_MS = 5000;             // a member's joining, told by two packets, is said once
const SKILL_ANSWER_MS = 3000;          // how long after accepting an SMSG_SKILL_FAILED is about that
const QUIET_MAX_MS = 600000;           // the longest an account's invitations are declined unseen after a decline
// The client's own waits, in ms. Tests shorten them (setWaits).
const WAITS = {
  invitation: 30000,                   // an invitation without an answer is declined after this
  create: 5000,                        // how long the server has to answer a creation
  leave: 5000,                         // a leave the server never answered can be asked again after this
  name: 2000,                          // how long the server has to name who invites from out of sight
  quiet: 5000,                         // after a decline, that account's invitations are declined unseen: the first while
  share: 3000,                         // a change of the sharing without an answer is forgotten after this
  pace: 2100,                          // between two creations, and between two invitations: the server's flood limit
};
// The server's flood limits (clif_parse_func_table rates), with the margin trade.js explains. The others are
// 100 ms by the server's clock, which is as old as its last event (read before it waits for the network, not when
// a packet comes): two packets 150 ms apart are told as less than 100 now and then, and the second is dropped
// (measured: 5 of 30 at 150 ms, 2 of 30 at 170, none of 30 at 200 and at 250).
const PACE_MS = { CMSG_PARTY_MESSAGE: 350 };
const PACED = ['CMSG_PARTY_CREATE', 'CMSG_PARTY_INVITE'];      // these two keep WAITS.pace
const DEFAULT_PACE_MS = 300;
// SMSG_PARTY_INVITE_RESPONSE.
const JOINED = 2;
const INVITE_ANSWERS = [0, 1, 3, 4];
const REFUSED = 2;                     // SMSG_PARTY_SETTINGS: the change asked for was not made

/** A name as the server takes one for a party: printable ASCII, with single spaces. */
const printable = (text) => text.replace(/[^ -~]/g, '').replace(/\s+/g, ' ').trim();

/** Whether the server would take that text as a party's name (if no other party has it). */
export function isPartyName(text) {
  return text.length > 0 && text.length <= PARTY_NAME_BYTES && text === printable(text);
}

/** The name a party gets from its creator's: printable ASCII only, within 23 bytes; from the second attempt
 *  on, with four digits picked at random after it, which nobody can take beforehand. */
export function partyName(creator, attempt = 1) {
  const base = printable(creator) || 'Party';
  const suffix = attempt > 1 ? ` ${1000 + Math.floor(Math.random() * 9000)}` : '';
  return base.slice(0, PARTY_NAME_BYTES - suffix.length).trim() + suffix;
}

export class Party {
  /** world: the World; it calls handle() with every party packet and the methods below on the player's word. */
  constructor(world) {
    this.world = world;
    this.current = null;       // {name, members: [{id, name, map, leader, online, hp, maxHp, x, y}], experience, items}
    this.invitation = null;    // {id, from: the name of who invites or '', party, timer}
    this.starting = null;      // {name, attempt, invite: {id, name}, typed, timer}: a party being created
    this.naming = null;        // {invite}: no name tried was taken, and the player is asked for one
    this.waits = { ...WAITS };
    this._leaving = false;     // the local player asked to leave
    this._kicking = new Set(); // ids of the members the local player asked to kick
    this._acceptedAt = null;   // when the local player accepted an invitation whose party has not come
    this._started = false;     // the local player created the party and waits for what the server tells of it
    this._joined = new Map();  // name -> when its joining was told
    this._asked = null;        // {experience, items}: the sharing asked for and not answered yet
    this._askedTimer = null;
    this._asking = null;       // {id, party, timer}: an invitation whose player's name the server was asked
    this._quiet = new Map();   // account id -> {until, step}: its invitations are declined unseen until then
    this._lastSend = {};       // packet name -> performance.now() at which the last one went, or is due to go
    this._timers = new Set();  // packets waiting for their turn
  }

  /** For tests: other waits than the client's own ({name: ms}); with nothing, its own again. */
  setWaits(waits) { this.waits = { ...WAITS, ...(waits || {}) }; }

  _changed() { this.world.events.party(); }

  _notice(text, action = null) { this.world.events.notice(text, action); }

  /** What happens to the party: a notice, and a line the chat history keeps. */
  _tell(text) {
    this._notice(text);
    this.world.chatInfo(text);
  }

  /** Sends a party packet in its turn: never sooner after the last of its kind than the server takes. Returns
   *  how long it waits, in ms. */
  _send(name, values = {}, tail = null) {
    const now = performance.now();
    const pace = PACED.includes(name) ? this.waits.pace : PACE_MS[name] ?? DEFAULT_PACE_MS;
    const at = Math.max(now, (this._lastSend[name] ?? -Infinity) + pace);
    this._lastSend[name] = at;
    const go = () => { if (!this.world.offline) this.world.connection.send(name, values, tail); };
    if (at <= now) { go(); return 0; }
    const timer = setTimeout(() => { this._timers.delete(timer); go(); }, at - now);
    this._timers.add(timer);
    return at - now;
  }

  // --- what the client knows -------------------------------------------------------------------------------

  member(id) { return this.current ? this.current.members.find((m) => m.id === id) || null : null; }

  isMember(id) { return !!this.member(id); }

  /** Whether a being on the map is a party member: its account's member, under that member's name (another
   *  character of the same account is not in the party). */
  isMemberBeing(being) {
    const member = being && being.type === 'player' ? this.member(being.id) : null;
    return !!member && member.name === being.name;
  }

  get self() { return this.member(this.world.localPlayer.id); }

  get leader() { return this.current ? this.current.members.find((m) => m.leader) || null : null; }

  get isLeader() { const self = this.self; return !!self && self.leader; }

  /** The local player asked to leave and the server has not said so yet. */
  get leaving() { return this._leaving; }

  /** Whether the local player may change the sharing: the party leader, or anyone once the party has none. */
  get canShare() { return !!this.current && (this.isLeader || !this.leader); }

  /** Whether the invitation that waits can be accepted: not from a party, nor while one is being created. */
  get canAccept() { return !!this.invitation && !this.current && !this.starting; }

  /** Where a member is, as the party list and window say it: 'here' (online, on the map played), 'elsewhere'
   *  (online, on another map) or 'offline'. */
  place(member) {
    if (!member.online) return 'offline';
    return member.map === this.world.map.name ? 'here' : 'elsewhere';
  }

  /** Whether a member is dead, as far as this client can tell: one in sight, by what is seen of it; one out
   *  of sight on this map, when it was dead as it left the sight or by an HP of 0 last told (the server tells
   *  the HP of the members in sight only, a dead one's within a second of its death). Nobody tells that a
   *  member out of sight lives again: the client takes it from what it learns otherwise (_alive). */
  isDead(member) {
    if (this.place(member) !== 'here') return false;
    const world = this.world;
    if (member.id === world.localPlayer.id) return world.localPlayer.dead;
    const being = world.beings.get(member.id);
    if (this.isMemberBeing(being)) return being.dead;
    return member.dead || (member.maxHp > 0 && member.hp === 0);
  }

  /** A member out of sight cannot be dead any more (it moved, which the dead do not; it left by a map change,
   *  as a respawn does): the mark goes, and the HP of 0 last told with it, since nobody will tell another. */
  _alive(member) {
    const was = member.dead || (member.hp === 0 && member.maxHp > 0);
    member.dead = false;
    if (member.hp === 0) member.maxHp = 0;
    if (was) this.world.events.partyHp();
  }

  /** A being is about to leave the sight (SMSG_BEING_REMOVE; why: 0 it is out of reach, else it left the map,
   *  the game or moved by a map change, as a respawn does). A member that went out of reach is, for now, where
   *  it was last seen, which is newer than what the server told, and dead if it was (its HP of 0 may not have
   *  been told yet); one that left otherwise is nowhere known until the server tells, and dead no more. */
  outOfSight(being, why) {
    if (!this.isMemberBeing(being)) return;
    const member = this.member(being.id);
    if (why === 0) {
      const tile = being.tile();
      member.x = tile.x;
      member.y = tile.y;
      member.dead = being.dead;
      return;
    }
    member.x = null;
    member.y = null;
    this._alive(member);
  }

  /** The local player changed map (or was moved within it): every place and HP told was of where it was;
   *  the server tells the places again for the map it is on now, and the HP of whoever comes into sight. */
  mapChanged() {
    if (!this.current) return;
    for (const member of this.current.members) {
      member.x = null;
      member.y = null;
      member.hp = 0;
      member.maxHp = 0;
      member.dead = false;
    }
    this.world.events.partyHp();
  }

  /** Where the other party members on the map played are, for the minimap: {id, name, px, py: map pixels, as
   *  a being's; seen: the being is in sight, and it is its place, as it moves; else the place last known}.
   *  A member whose place nobody told yet is left out. */
  places() {
    const world = this.world;
    const places = [];
    for (const member of this.others()) {
      if (this.place(member) !== 'here') continue;
      const being = world.beings.get(member.id);
      if (this.isMemberBeing(being)) {
        places.push({ id: member.id, name: member.name, px: being.px, py: being.py, seen: true });
      } else if (member.x !== null && member.y !== null) {
        places.push({ id: member.id, name: member.name, px: member.x * TILE + TILE / 2,
          py: (member.y + 1) * TILE, seen: false });
      }
    }
    return places;
  }

  /** A member's HP as a part of 1, or null when the server did not tell it or the member is not on this map. */
  hpOf(member) {
    if (!member.maxHp || this.place(member) !== 'here') return null;
    return Math.max(0, Math.min(1, member.hp / member.maxHp));
  }

  /** The other party members, as the party list orders them: those on this map first, then those on another,
   *  then those offline; within each, in the server's order. */
  others() {
    if (!this.current) return [];
    const rank = { here: 0, elsewhere: 1, offline: 2 };
    const self = this.world.localPlayer.id;
    return this.current.members.filter((m) => m.id !== self)
      .map((m, index) => ({ m, index, rank: rank[this.place(m)] }))
      .sort((a, b) => a.rank - b.rank || a.index - b.index).map((entry) => entry.m);
  }

  // --- what the player does --------------------------------------------------------------------------------

  /** Invites a player in sight to the party; without a party, creates one first (and declines the invitation
   *  that waits: the server would let both stand). */
  invite(being) {
    const world = this.world;
    if (world.offline || !being || being.type !== 'player' || being === world.localPlayer) return false;
    const target = { id: being.id, name: being.name };
    if (this.isMemberBeing(being)) { this._notice(t('party.response.4', { name: target.name })); return false; }
    if (this.starting) {
      if (this.starting.invite.id !== target.id) this._notice(t('party.starting'));
      return false;
    }
    if (this.current) { this._invite(target); return true; }
    if (this.invitation) this.respond(false);
    this.naming = null;
    this._create(target, 1);
    return true;
  }

  _invite(target) {
    this._send('CMSG_PARTY_INVITE', { 'account id': target.id });
    this._notice(t('party.invited', { name: target.name }));
  }

  _create(invite, attempt, typed = null) {
    const name = typed ?? partyName(this.world.status.name, attempt);
    clearTimeout(this.starting && this.starting.timer);
    const starting = { name, attempt, invite, typed: typed !== null };
    this.starting = starting;
    const wait = this._send('CMSG_PARTY_CREATE', { 'party name': name });
    starting.timer = setTimeout(() => {
      if (this.starting !== starting) return;
      this.starting = null;
      this._notice(t('party.createNoAnswer'));
      this._changed();
    }, wait + this.waits.create);
    this._changed();
  }

  /** Creates the party under a name the player typed, once no name the client tried was taken. Returns
   *  whether it was asked of the server. */
  createNamed(text) {
    const name = text.replace(/\s+/g, ' ').trim();
    if (!this.naming || this.current || this.starting || this.world.offline) return false;
    if (!isPartyName(name)) { this._notice(t('party.nameInvalid')); return false; }
    this._create(this.naming.invite, CREATE_TRIES + 1, name);
    return true;
  }

  /** Answers the invitation that waits: accept (true) or decline. */
  respond(accept) {
    const invitation = this.invitation;
    if (!invitation) return;
    if (accept && !this.canAccept) { this._notice(t('party.acceptInParty')); return; }
    clearTimeout(invitation.timer);
    this.invitation = null;
    this._acceptedAt = accept ? performance.now() : null;
    if (accept) this._quiet.delete(invitation.id);
    else this._hush(invitation.id);
    this._send('CMSG_PARTY_INVITED', { 'account id': invitation.id, flag: accept ? 1 : 0 });
    this._changed();
  }

  /** After a decline: that account's invitations are declined unseen for a while, twice as long each time. */
  _hush(id) {
    const before = this._quiet.get(id);
    const step = before ? Math.min(before.step * 2, QUIET_MAX_MS) : this.waits.quiet;
    this._quiet.set(id, { step, until: performance.now() + step });
  }

  leave() {
    if (!this.current || this._leaving) return;
    this._leaving = true;
    this._send('CMSG_PARTY_LEAVE');
    setTimeout(() => {
      if (!this.current || !this._leaving) return;
      this._leaving = false;
      this._changed();
    }, this.waits.leave);
    this._changed();
  }

  /** Kicks a member (the party leader's word only: the server ignores anyone else's). */
  kick(id) {
    const member = this.member(id);
    if (!member || !this.isLeader || id === this.world.localPlayer.id) return false;
    this._kicking.add(id);
    this._send('CMSG_PARTY_KICK', { 'account id': id });
    return true;
  }

  /** Asks for the sharing to be set: {experience, items}, each true, false or left as it is. What was asked
   *  for a moment ago and not answered yet goes along: the packet sets both. */
  share({ experience, items } = {}) {
    const c = this.current;
    if (!c || !this.canShare) return false;
    const asked = this._asked || {};
    if (experience !== undefined) asked.experience = !!experience;
    if (items !== undefined) asked.items = !!items;
    this._asked = asked;
    clearTimeout(this._askedTimer);
    this._askedTimer = setTimeout(() => { this._asked = null; }, this.waits.share);
    this._send('CMSG_PARTY_SETTINGS', { exp: (asked.experience ?? !!c.experience) ? 1 : 0, item: (asked.items ?? !!c.items) ? 1 : 0 });
    return true;
  }

  /** Says a line in the party chat. Returns false, with a notice, when there is no party to hear it. */
  say(text) {
    if (!this.current) { this._notice(t('party.notInParty')); return false; }
    if (text) this._send('CMSG_PARTY_MESSAGE', {}, text);
    return true;
  }

  /** The session with the server ended (a lost connection, a change of character, leaving the game): nothing
   *  of the party is kept; the server tells it again on entering. */
  drop() {
    for (const timer of this._timers) clearTimeout(timer);
    this._timers.clear();
    this._lastSend = {};
    clearTimeout(this.invitation && this.invitation.timer);
    clearTimeout(this.starting && this.starting.timer);
    clearTimeout(this._asking && this._asking.timer);
    clearTimeout(this._askedTimer);
    const had = this.current || this.invitation || this.starting || this.naming;
    this._forget();
    this.invitation = null;
    this.starting = null;
    this.naming = null;
    this._asking = null;
    this._asked = null;
    this._acceptedAt = null;
    this._started = false;
    if (had) this._changed();
  }

  /** The local player is in no party any more. */
  _forget() {
    this.current = null;
    this._leaving = false;
    this._kicking.clear();
    this._joined.clear();
  }

  _toldJoining(name) {
    const now = performance.now();
    if (now - (this._joined.get(name) ?? -Infinity) < JOIN_TOLD_MS) return;
    this._joined.set(name, now);
    this._tell(t('party.memberJoined', { name }));
  }

  // --- what the server says --------------------------------------------------------------------------------

  /** The server named a player (SMSG_BEING_NAME_RESPONSE): the invitation that waited for that name goes on. */
  named(id, name) {
    const asking = this._asking;
    if (!asking || asking.id !== id) return;
    clearTimeout(asking.timer);
    this._asking = null;
    this._invited(id, name, asking.party);
  }

  /** An invitation whose player is known by name, or will not be ('' for the name). */
  _invited(id, from, party) {
    // The Mana client's rule (playerrelations.cpp, PlayerPermissions::INVITE): an ignored player's invitation
    // is declined without showing it; who invited is told "declined".
    if (from && this.world.events.ignores(from)) {
      this._send('CMSG_PARTY_INVITED', { 'account id': id, flag: 0 });
      return;
    }
    clearTimeout(this.invitation && this.invitation.timer);
    const invitation = { id, from, party };
    invitation.timer = setTimeout(() => {
      if (this.invitation !== invitation) return;
      this.respond(false);
      this._notice(from ? t('party.invitationExpired', { name: from }) : t('party.invitationExpiredSomeone'));
    }, this.waits.invitation);
    this.invitation = invitation;
    this._changed();
  }

  /** The server refused something for want of a skill (SMSG_SKILL_FAILED): creating a party, or joining one
   *  (it then declines the invitation itself). Returns whether it was about the party. */
  skillFailed() {
    if (this.starting) {
      clearTimeout(this.starting.timer);
      this.starting = null;
      this._notice(t('party.createNoSkill'));
      this._changed();
      return true;
    }
    if (this._acceptedAt !== null && performance.now() - this._acceptedAt < SKILL_ANSWER_MS) {
      this._acceptedAt = null;
      this._notice(t('party.joinNoSkill'));
      return true;
    }
    return false;
  }

  /** Takes a party packet; returns whether it was one. */
  handle(p) {
    const world = this.world;
    const self = world.localPlayer.id;
    switch (p.name) {
      case 'SMSG_PARTY_CREATE': {
        const starting = this.starting;
        if (!starting) return true;
        const flag = p.n('flag');
        clearTimeout(starting.timer);
        if (flag === 0) {
          // The party exists from this answer on: what the server tells of it comes right after, and replaces this.
          this.starting = null;
          this.naming = null;
          this._started = true;
          if (!this.current) {
            this.current = { name: starting.name, experience: null, items: null, members: [
              { id: self, name: world.status.name, map: world.map.name, leader: true, online: true, hp: 0, maxHp: 0, x: null, y: null, dead: false }] };
          }
          this._send('CMSG_PARTY_SETTINGS', { exp: 1, item: 0 });
          // Who was to be invited may have left while the player typed a name.
          const invited = world.beings.get(starting.invite.id);
          if (!starting.typed || (invited && invited.name === starting.invite.name)) this._invite(starting.invite);
        } else if (flag === 1 && !starting.typed && starting.attempt < CREATE_TRIES) {
          this._create(starting.invite, starting.attempt + 1);
          return true;
        } else if (flag === 1) {
          // No name tried was taken, or the one typed was not: the player picks one, in the party window.
          this.starting = null;
          this.naming = { invite: starting.invite };
          this._notice(t(starting.typed ? 'party.nameRefused' : 'party.nameNeeded'),
            { text: t('party.nameChoose'), run: () => world.events.partyNaming() });
        } else {
          this.starting = null;
          this._notice(t(flag === 2 ? 'party.createRefused.2' : 'party.createRefused'));
        }
        this._changed();
        return true;
      }
      case 'SMSG_PARTY_INFO': {
        const before = this.current;
        const known = new Map(before ? before.members.map((m) => [m.id, m]) : []);
        const members = p.records().map((r) => {
          const id = r.n('account id');
          const was = known.get(id);
          const map = r.text('map name').replace(/\.gat$/, '');
          const online = r.n('online') === 0;
          // A place, an HP and a death told are of the map the member was on, while it was online.
          const placed = was && online && was.online && was.map === map && was.name === r.text('char name').trim();
          return { id, name: r.text('char name').trim(), map,
            leader: r.n('leader') === 0, online,
            hp: placed ? was.hp : 0, maxHp: placed ? was.maxHp : 0, x: placed ? was.x : null, y: placed ? was.y : null,
            dead: placed ? was.dead : false };
        });
        const name = p.text('party name').trim();
        this.current = { name, members, experience: before ? before.experience : null, items: before ? before.items : null };
        this.naming = null;
        if (!before || this._started) {
          // A party the server tells on entering the game is no news; one just created or joined is.
          if (this._started) this._tell(t('party.started', { party: name }));
          else if (this._acceptedAt !== null) this._tell(t('party.joined', { party: name }));
        } else {
          for (const m of members) if (!known.has(m.id) && m.id !== self) this._toldJoining(m.name);
        }
        this._started = false;
        this._acceptedAt = null;
        this._changed();
        return true;
      }
      case 'SMSG_PARTY_INVITED': {
        const id = p.n('account id');
        const party = p.text('party name').trim();
        const quiet = this._quiet.get(id);
        if (quiet && performance.now() < quiet.until) {
          this._hush(id);
          this._send('CMSG_PARTY_INVITED', { 'account id': id, flag: 0 });
          return true;
        }
        const being = world.beings.get(id);
        if (being && being.type === 'player' && being.name) { this._invited(id, being.name, party); return true; }
        // Out of sight (the server asks for none): its name first, from the server, or else the one this
        // account had when it was last seen; an invitation is shown only once it is known whose it is.
        clearTimeout(this._asking && this._asking.timer);
        const asking = { id, party };
        asking.timer = setTimeout(() => {
          if (this._asking !== asking) return;
          this._asking = null;
          this._invited(id, world.playerNames.get(id) || '', party);
        }, this.waits.name);
        this._asking = asking;
        world.connection.send('CMSG_NAME_REQUEST', { 'block id': id });
        return true;
      }
      case 'SMSG_PARTY_INVITE_RESPONSE': {
        const name = p.text('char name').trim();
        const flag = p.n('flag');
        if (flag === JOINED) this._toldJoining(name);
        else this._notice(t(INVITE_ANSWERS.includes(flag) ? `party.response.${flag}` : 'party.response', { name }));
        return true;
      }
      case 'SMSG_PARTY_SETTINGS': {
        const c = this.current;
        if (!c) return true;
        for (const [field, key] of [['exp', 'experience'], ['item', 'items']]) {
          const value = p.n(field);
          const asked = this._asked;
          if (value === REFUSED) {
            // Refused: the server leaves experience sharing off (int_party.cpp, mapif_parse_PartyChangeOption).
            if (key === 'experience') c.experience = false;
            if (asked) delete asked[key];
            this._notice(t(`party.${key}Refused`));
            continue;
          }
          const on = value !== 0;
          if (asked && asked[key] === on) delete asked[key];
          // The sharing a party is told with is no news; a change is.
          if (c[key] !== null && c[key] !== on) this._tell(t(`party.${key}${on ? 'On' : 'Off'}`));
          c[key] = on;
        }
        this._changed();
        return true;
      }
      case 'SMSG_PARTY_LEAVE': {
        const c = this.current;
        if (!c) return true;
        const id = p.n('account id');
        if (id === self) {
          const text = t(this._leaving ? 'party.left' : 'party.removed', { party: c.name });
          // Those still in sight are still in that party, whatever the server said with their names before.
          for (const m of c.members) {
            const being = world.beings.get(m.id);
            if (m.id !== self && this.isMemberBeing(being)) being.party = c.name;
          }
          this._forget();
          this._tell(text);
          world.events.partyEnded();
        } else {
          const index = c.members.findIndex((m) => m.id === id);
          if (index < 0) return true;
          const [gone] = c.members.splice(index, 1);
          const being = world.beings.get(id);
          if (being && being.type === 'player' && being.name === gone.name) being.party = '';
          this._joined.delete(gone.name);
          this._tell(t(this._kicking.delete(id) ? 'party.memberKicked' : 'party.memberLeft', { name: gone.name }));
        }
        this._changed();
        return true;
      }
      case 'SMSG_PARTY_UPDATE_HP': {
        const member = this.member(p.n('account id'));
        if (!member) return true;
        member.hp = p.n('hp');
        member.maxHp = p.n('max hp');
        if (member.hp > 0) member.dead = false;
        world.events.partyHp();
        return true;
      }
      case 'SMSG_PARTY_UPDATE_COORDS': {
        // The party dot of a member out of sight (main.js, drawMinimap).
        const member = this.member(p.n('account id'));
        if (!member) return true;
        const x = p.n('x'), y = p.n('y');
        // The dead do not move: a member told somewhere else than where it was known lives again.
        if (member.x !== null && (member.x !== x || member.y !== y)) this._alive(member);
        member.x = x;
        member.y = y;
        return true;
      }
      case 'SMSG_PARTY_MESSAGE': {
        const member = this.member(p.n('account id'));
        world.partyLine(member ? member.name : '', p.tail());
        return true;
      }
      default:
        return false;
    }
  }
}
