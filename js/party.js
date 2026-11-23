// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The local player's party: its members, the invitation that waits, the sharing, the party chat, and what the
// player does with them. It follows tmwAthena (tmwa/src/map/party.cpp, clif.cpp; src/char/int_party.cpp) and the
// Mana client (net/tmwa/partyhandler.cpp, gui/socialwindow.cpp). What the server does, and what only this
// client decides:
//
// - Creating: a name of printable ASCII, 23 bytes at most, that no other party has (SMSG_PARTY_CREATE 1), by a
//   player in no party (2). The player never types one: inviting without a party creates it under the local
//   player's name, tries other names a few times if the server does not take it, and invites once it exists.
//   A new party shares nothing: the client asks for experience sharing right after creating it.
// - The server takes one creation and one invitation every 2 s from a player, a party chat line every 300 ms,
//   and drops what comes sooner without a word (clif_check_packet_flood): each kind goes out at its pace.
// - Inviting: by account id, which is a player's being id, so only a player in sight can be invited. Any party
//   member may invite (party_invite checks no leader). The server answers the one who invites: 0 the other is
//   in a party or has an invitation waiting, 1 declined, 2 joined, 3 the party is full (clif_party_inviteack);
//   and nothing at all when the other is gone.
// - An invitation names the account that invites and the party: who invites has a name only while in sight.
//   A player holds one invitation at a time, and the server keeps it until it is answered: one left unanswered
//   would have every later invitation refused, so the client declines it after INVITATION_WAIT_MS.
// - The party's list (SMSG_PARTY_INFO) comes whole on entering the game, after every map change of a member,
//   and when one joins, leaves, logs in or out. The leader and online marks are 0 for yes.
// - Leaving and kicking are told alike, to every member (SMSG_PARTY_LEAVE with the member's id): the member
//   who goes learns it from its own id. Only the leader's kick is taken. When the leader leaves, the party
//   goes on without one; when its last member leaves, it is gone.
// - Sharing (SMSG_PARTY_SETTINGS): 0 off, 1 on, 2 the change was refused. Experience sharing is refused, and
//   turned off when someone joins or changes map, while the levels of the members online are further apart
//   than the server's party_share_level. The server takes a change from any member; this client lets the
//   party leader change it, or anyone in a party left without a leader. The server keeps the item sharing and
//   tells it, and does nothing else with it.
// - HP (SMSG_PARTY_UPDATE_HP) comes for the members in sight, once a second when it changed; the place
//   (SMSG_PARTY_UPDATE_COORDS) for those on the same map. Neither comes for the local player.
// - Party chat: the server sends a line to every member, the one who said it included, with its account id.

import { t } from './texts.js';

export const PARTY_NAME_BYTES = 23;    // a party name travels in 24 bytes, the last one a null
export const INVITATION_WAIT_MS = 30000;   // an invitation without an answer is declined after this
const CREATE_TRIES = 3;                // names tried before giving up
const CREATE_WAIT_MS = 5000;           // how long the server has to answer a creation
const LEAVE_WAIT_MS = 5000;            // a leave the server never answered can be asked again after this
const JOIN_TOLD_MS = 5000;             // a member's joining, told by two packets, is said once
// The server's flood limits (clif_parse_func_table rates), with the margin trade.js explains.
const PACE_MS = { CMSG_PARTY_CREATE: 2100, CMSG_PARTY_INVITE: 2100, CMSG_PARTY_MESSAGE: 350 };
const DEFAULT_PACE_MS = 150;
// SMSG_PARTY_CREATE: 0 created, 1 the name is not taken (in use, or not one), 2 already in a party.
const CREATE_REFUSALS = [1, 2];
// SMSG_PARTY_INVITE_RESPONSE.
const JOINED = 2;
const INVITE_ANSWERS = [0, 1, 3, 4];
const REFUSED = 2;                     // SMSG_PARTY_SETTINGS: the change asked for was not made

const encoder = new TextEncoder();
const bytes = (text) => encoder.encode(text).length;

/** The name a party gets from its creator's: printable ASCII only, as the server takes it, within 23 bytes;
 *  from the second attempt on, with the attempt's number after it. */
export function partyName(creator, attempt = 1) {
  const base = creator.replace(/[^ -~]/g, '').replace(/\s+/g, ' ').trim() || 'Party';
  const suffix = attempt > 1 ? ` ${attempt}` : '';
  return base.slice(0, PARTY_NAME_BYTES - suffix.length).trim() + suffix;
}

export class Party {
  /** world: the World; it calls handle() with every party packet and the methods below on the player's word. */
  constructor(world) {
    this.world = world;
    this.current = null;       // {name, members: [{id, name, map, leader, online, hp, maxHp, x, y}], experience, items}
    this.invitation = null;    // {id, from: the name of who invites or '', party, timer}
    this.starting = null;      // {name, attempt, invite: {id, name}, timer}: a party being created
    this._leaving = false;     // the local player asked to leave
    this._kicking = new Set(); // ids of the members the local player asked to kick
    this._accepted = false;    // the local player accepted an invitation and waits for the party
    this._started = false;     // the local player created the party and waits for its list
    this._joined = new Map();  // name -> when its joining was told
    this._nextSend = {};       // packet name -> performance.now() before which none goes out
    this._timers = new Set();  // packets waiting for their turn
  }

  _changed() { this.world.events.party(); }

  _notice(text) { this.world.events.notice(text); }

  /** What happens to the party: a notice, and a line the chat history keeps. */
  _tell(text) {
    this._notice(text);
    this.world.chatInfo(text);
  }

  /** Sends a party packet in its turn: never sooner after the last of its kind than the server takes. */
  _send(name, values = {}, tail = null) {
    const now = performance.now();
    const at = Math.max(now, this._nextSend[name] ?? 0);
    this._nextSend[name] = at + (PACE_MS[name] ?? DEFAULT_PACE_MS);
    const go = () => { if (!this.world.offline) this.world.connection.send(name, values, tail); };
    if (at <= now) { go(); return 0; }
    const timer = setTimeout(() => { this._timers.delete(timer); go(); }, at - now);
    this._timers.add(timer);
    return at - now;
  }

  // --- what the client knows -------------------------------------------------------------------------------

  member(id) { return this.current ? this.current.members.find((m) => m.id === id) || null : null; }

  isMember(id) { return !!this.member(id); }

  get self() { return this.member(this.world.localPlayer.id); }

  get leader() { return this.current ? this.current.members.find((m) => m.leader) || null : null; }

  get isLeader() { const self = this.self; return !!self && self.leader; }

  /** The local player asked to leave and the server has not said so yet. */
  get leaving() { return this._leaving; }

  /** Whether the local player may change the sharing: the party leader, or anyone once the party has none. */
  get canShare() { return !!this.current && (this.isLeader || !this.leader); }

  /** Where a member is, as the party list and window say it: 'here' (online, on the map played), 'elsewhere'
   *  (online, on another map) or 'offline'. */
  place(member) {
    if (!member.online) return 'offline';
    return member.map === this.world.map.name ? 'here' : 'elsewhere';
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

  /** Invites a player in sight to the party; without a party, creates one first. */
  invite(being) {
    const world = this.world;
    if (world.offline || !being || being.type !== 'player' || being === world.localPlayer) return false;
    const target = { id: being.id, name: being.name };
    if (this.isMember(target.id)) { this._notice(t('party.response.4', { name: target.name })); return false; }
    if (this.starting) {
      if (this.starting.invite.id !== target.id) this._notice(t('party.starting'));
      return false;
    }
    if (this.current) this._invite(target);
    else this._create(target, 1);
    return true;
  }

  _invite(target) {
    this._send('CMSG_PARTY_INVITE', { 'account id': target.id });
    this._notice(t('party.invited', { name: target.name }));
  }

  _create(invite, attempt) {
    const name = partyName(this.world.status.name, attempt);
    clearTimeout(this.starting && this.starting.timer);
    const starting = { name, attempt, invite };
    this.starting = starting;
    const wait = this._send('CMSG_PARTY_CREATE', { 'party name': name });
    starting.timer = setTimeout(() => {
      if (this.starting !== starting) return;
      this.starting = null;
      this._notice(t('party.createNoAnswer'));
      this._changed();
    }, wait + CREATE_WAIT_MS);
    this._changed();
  }

  /** Answers the invitation that waits: accept (true) or decline. */
  respond(accept) {
    const invitation = this.invitation;
    if (!invitation) return;
    clearTimeout(invitation.timer);
    this.invitation = null;
    this._accepted = accept;
    this._send('CMSG_PARTY_INVITED', { 'account id': invitation.id, flag: accept ? 1 : 0 });
    this._changed();
  }

  leave() {
    if (!this.current || this._leaving) return;
    this._leaving = true;
    this._send('CMSG_PARTY_LEAVE');
    setTimeout(() => {
      if (!this.current || !this._leaving) return;
      this._leaving = false;
      this._changed();
    }, LEAVE_WAIT_MS);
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

  /** Asks for the sharing to be set: {experience, items}, each true, false or left as it is. */
  share({ experience, items } = {}) {
    const c = this.current;
    if (!c || !this.canShare) return false;
    this._send('CMSG_PARTY_SETTINGS', { exp: (experience ?? !!c.experience) ? 1 : 0, item: (items ?? !!c.items) ? 1 : 0 });
    return true;
  }

  /** Says a line in the party chat. Returns false, with a notice, when there is no party to hear it. */
  say(text) {
    if (!this.current) { this._notice(t('party.notInParty')); return false; }
    if (text) this._send('CMSG_PARTY_MESSAGE', {}, text);
    return true;
  }

  /** The session with the server ended (a lost connection, a change of character, leaving the game): nothing
   *  of the party is kept; the server lists it again on entering. */
  drop() {
    for (const timer of this._timers) clearTimeout(timer);
    this._timers.clear();
    this._nextSend = {};
    clearTimeout(this.invitation && this.invitation.timer);
    clearTimeout(this.starting && this.starting.timer);
    const had = this.current || this.invitation || this.starting;
    this._forget();
    this.invitation = null;
    this.starting = null;
    this._accepted = false;
    this._started = false;
    if (had) this._changed();
  }

  /** The local player is in no party any more. */
  _forget() {
    if (this.current) {
      for (const m of this.current.members) {
        const being = this.world.beings.get(m.id);
        if (being && being.type === 'player') being.party = '';
      }
    }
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
          // The party exists from this answer on: its list comes right after, and replaces this one.
          this.starting = null;
          this._started = true;
          if (!this.current) {
            this.current = { name: starting.name, experience: null, items: null, members: [
              { id: self, name: world.status.name, map: world.map.name, leader: true, online: true, hp: 0, maxHp: 0, x: null, y: null }] };
          }
          this._send('CMSG_PARTY_SETTINGS', { exp: 1, item: 0 });
          this._invite(starting.invite);
        } else if (flag === 1 && starting.attempt < CREATE_TRIES) {
          this._create(starting.invite, starting.attempt + 1);
          return true;
        } else {
          this.starting = null;
          this._notice(t(CREATE_REFUSALS.includes(flag) ? `party.createRefused.${flag}` : 'party.createRefused'));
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
          return { id, name: r.text('char name').trim(), map: r.text('map name').replace(/\.gat$/, ''),
            leader: r.n('leader') === 0, online: r.n('online') === 0,
            hp: was ? was.hp : 0, maxHp: was ? was.maxHp : 0, x: was ? was.x : null, y: was ? was.y : null };
        });
        const name = p.text('party name').trim();
        this.current = { name, members, experience: before ? before.experience : null, items: before ? before.items : null };
        if (!before || this._started) {
          // A party the server lists on entering the game is no news; one just created or joined is.
          if (this._started) this._tell(t('party.started', { party: name }));
          else if (this._accepted) this._tell(t('party.joined', { party: name }));
        } else {
          for (const m of members) if (!known.has(m.id) && m.id !== self) this._toldJoining(m.name);
        }
        this._started = false;
        this._accepted = false;
        this._changed();
        return true;
      }
      case 'SMSG_PARTY_INVITED': {
        const id = p.n('account id');
        const being = world.beings.get(id);
        const from = being && being.type === 'player' ? being.name : '';
        // The Mana client's rule (playerrelations.cpp, PlayerPermissions::INVITE): an ignored player's invitation
        // is declined without showing it; who invited is told "declined".
        if (from && world.events.ignores(from)) {
          this._send('CMSG_PARTY_INVITED', { 'account id': id, flag: 0 });
          return true;
        }
        clearTimeout(this.invitation && this.invitation.timer);
        const invitation = { id, from, party: p.text('party name').trim() };
        invitation.timer = setTimeout(() => {
          if (this.invitation !== invitation) return;
          this.respond(false);
          this._notice(from ? t('party.invitationExpired', { name: from }) : t('party.invitationExpiredSomeone'));
        }, INVITATION_WAIT_MS);
        this.invitation = invitation;
        this._changed();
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
          if (value === REFUSED) {
            // Refused: the server leaves experience sharing off (int_party.cpp, mapif_parse_PartyChangeOption).
            if (key === 'experience') c.experience = false;
            this._notice(t(`party.${key}Refused`));
            continue;
          }
          const on = value !== 0;
          // The sharing a party is listed with is no news; a change is.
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
          this._forget();
          this._tell(text);
        } else {
          const index = c.members.findIndex((m) => m.id === id);
          if (index < 0) return true;
          const [gone] = c.members.splice(index, 1);
          const being = world.beings.get(id);
          if (being && being.type === 'player') being.party = '';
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
        this._changed();
        return true;
      }
      case 'SMSG_PARTY_UPDATE_COORDS': {
        // Kept for a map that would show where the party is; nothing draws it yet.
        const member = this.member(p.n('account id'));
        if (member) { member.x = p.n('x'); member.y = p.n('y'); }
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
