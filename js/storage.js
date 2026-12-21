// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The storage: the items an account keeps on the server outside any character's inventory. It follows tmwAthena
// (tmwa/src/map/storage.cpp, clif.cpp, script-fun.cpp) and the Mana client (net/tmwa/inventoryhandler.cpp,
// gui/inventorywindow.cpp). What the server does, and what this client does about it:
//
// - Opening: a script's openstorage (a banker's dialog, a chest) or an administrator's command. The server sends
//   the stackable items (SMSG_PLAYER_STORAGE_ITEMS) and the equipment (SMSG_PLAYER_STORAGE_EQUIP), neither when
//   it would be empty, and then SMSG_PLAYER_STORAGE_STATUS, the only packet that is always sent: as in the Mana
//   client, the lists are held until the status comes, which opens the storage. The status comes again whenever
//   the number of slots used changes.
// - While it is open the server takes no walk, attack, sit or drop from the player (clif_parse_WalkToXY and
//   others), and answers "busy" to whoever asks a player whose storage a script opened for a trade.
// - Storing (CMSG_MOVE_TO_STORAGE) and retrieving (CMSG_MOVE_FROM_STORAGE) are not paced by the server (their
//   flood rate is off), so nothing is queued here. The server answers a store with the amount added to a slot
//   (SMSG_PLAYER_STORAGE_ADD, which carries no item type) and the amount taken from the inventory, and a
//   retrieve with the amount removed and the item arriving in the inventory. It unequips an equipped item
//   that is stored. While a move of a slot waits for its answer, no other move of that slot is asked: the
//   server would drop it without a word (the slot is empty by then) and nothing would ever answer it.
// - Whether an item is equipment (which never shares a slot) is the server's to say, by the item's type in its
//   own table: the lists say it of what is stored (one list each), and the inventory of what is carried; an
//   amount added to a slot never told is what was just stored, and takes it from there, or else from the
//   client data's type.
// - What the server refuses without a word, the client does not ask: a new slot in a full storage, more than
//   STACK_MAX of an item in one slot (stackable items of the same id share a slot; equipment never does), an
//   amount that is not there, and anything while a trade request waits (the server drops both moves while it
//   holds the player as trading).
// - An item that cannot be stored (the server data's mode 8, which no client data tells) is refused with a line
//   of the server in English: it is taken here and said in the client's words, and the item is not asked again
//   in this session. A server that words it otherwise has its line shown as it is, over the window (the chat
//   is under it) and in the chat: any line of the server that comes while a store waits for its answer.
// - A retrieve that the bag or the weight refuses comes as the refusal of a pick-up
//   (SMSG_PLAYER_INVENTORY_ADD with a failure and no item): world.js names the item last asked for.
// - Closing: the client says CMSG_CLOSE_STORAGE and closes at once; the server answers
//   SMSG_PLAYER_STORAGE_CLOSE, and a script that opened the storage goes on from there. Until that answer
//   comes, what the server sent before it heard the close (the status of a move just asked) must not open the
//   window again: lists and a status are held, and forgotten when the answer comes. With no answer within
//   CLOSE_WAIT_MS (the server held no storage open), a status held opens the storage after all: it was a new
//   one. The server takes one close every 100 ms and drops the rest: each close waits its turn after the one
//   before it, sent or still waiting. A close the server never answers, with no status since and no NPC talked
//   to since (which may open a storage anew), is told once more when that wait is over: the server answers
//   every close of a storage it holds open, so the first one was lost or dropped.
// - A death closes nothing on the server, which goes on moving a dead player's items. This client keeps no
//   storage open while the local player is dead, as it trades with nobody then: the open one is closed at the
//   death, telling the server and the player, and one the server opens for a dead player (a script that opens
//   it by itself; a dead player talks to no NPC) is closed at once, unseen.
// - The server also closes the storage itself with that packet (when the player answers a trade request,
//   accepting or declining), and on a map change, a respawn or the end of the session without any: the client
//   then closes without a word (drop).

import { t } from './texts.js';

export const STACK_MAX = 30000;        // of one item in one slot (MAX_AMOUNT in tmwa/src/mmo/consts.hpp)
const ANSWER_WAIT_MS = 5000;           // how long a store or a retrieve asked waits for the server's answer
const CLOSE_WAIT_MS = 3000;            // how long the server has to answer the client's close; tests shorten it (setWaits)
const CLOSE_EVERY_MS = 300;            // the server takes one close every 100 ms, by a clock as old as its last event (party.js)
// What the server writes in the chat when an item cannot be stored (storage_storageadd), in English.
const NOT_STORABLE = "This item can't be stored.";

export class Storage {
  /** world: the World; it calls handle() with every storage packet and the methods below on the player's word. */
  constructor(world) {
    this.world = world;
    this.open = false;
    this.items = new Map();        // storage slot -> {item, amount, isEquipment}
    this.used = 0;                 // slots used and slots there are, as the server last told
    this.max = 0;
    this.refused = new Set();      // the items the server refused to store in this session
    this.version = 0;              // goes up with every change: what draws it knows whether to draw again
    this._held = { items: null, equipment: null };   // the lists that came before the status
    // Stores and retrieves whose answer has not come: {kind, slot (of the inventory or of the storage), item,
    // isEquipment, at}.
    this._asked = [];
    this._closing = null;          // {timer, status, talked}: the client closed and the server has not answered yet
    this.closeWait = CLOSE_WAIT_MS;
    this._lastClose = -Infinity;   // when the last CMSG_CLOSE_STORAGE went out, or is due to go out
  }

  _changed() {
    this.version++;
    this.world.events.storage();
  }

  _valid(slot, item, amount) { return slot >= 0 && slot < this.max && item > 0 && amount > 0; }

  _shut() {
    this.open = false;
    this.items.clear();
    this.used = 0;
    this.max = 0;
    this._held = { items: null, equipment: null };
    this._asked = [];
    this._changed();
  }

  /** The moves of a kind that still wait for their answer, oldest first. */
  _waiting(kind) {
    const now = performance.now();
    this._asked = this._asked.filter((asked) => now - asked.at < ANSWER_WAIT_MS);
    return this._asked.filter((asked) => asked.kind === kind);
  }

  /** The first move of a kind that waits and matches is answered: taken out of the list and returned. */
  _answered(kind, matches = () => true) {
    const asked = this._waiting(kind).find(matches);
    if (asked) this._asked.splice(this._asked.indexOf(asked), 1);
    return asked || null;
  }

  /** Whether a move of that slot waits for its answer. */
  _moving(kind, slot) { return this._waiting(kind).some((asked) => asked.slot === slot); }

  /** The storage is open from now on, with the lists held: each list is all there is of its kind (the server
   *  sends none for a kind it has nothing of when it opens the storage). */
  _status(used, max) {
    // Dead, no storage shows: the server is told to close the one it opened, so its script goes on.
    if (!this.open && this.world.localPlayer.dead) {
      this._held = { items: null, equipment: null };
      this._tellClose();
      return;
    }
    this.used = used;
    this.max = max;
    const fresh = !this.open;
    if (fresh) {
      this.open = true;
      this.items.clear();
      this._asked = [];
    }
    for (const [list, isEquipment] of [[this._held.items, false], [this._held.equipment, true]]) {
      if (!list) continue;
      for (const [slot, entry] of [...this.items]) if (entry.isEquipment === isEquipment) this.items.delete(slot);
      // A slot told twice keeps what was told last; one outside the storage, or with no item or amount, is
      // left out.
      for (const { slot, item, amount } of list) {
        if (this._valid(slot, item, amount)) this.items.set(slot, { item, amount, isEquipment });
      }
    }
    this._held = { items: null, equipment: null };
    // Whatever a smaller maximum no longer holds goes too.
    for (const slot of [...this.items.keys()]) if (slot >= this.max) this.items.delete(slot);
    this._changed();
  }

  _endClosing() {
    if (!this._closing) return null;
    const { timer, status } = this._closing;
    clearTimeout(timer);
    this._closing = null;
    return status;
  }

  // --- what the server says --------------------------------------------------------------------------------

  /** Takes a storage packet; returns whether it was one. */
  handle(p) {
    switch (p.name) {
      case 'SMSG_PLAYER_STORAGE_ITEMS':
        this._held.items = p.records().map((r) => (
          { slot: r.n('soff1') - 1, item: r.n('name id'), amount: r.n('amount'), isEquipment: false }));
        return true;
      case 'SMSG_PLAYER_STORAGE_EQUIP':
        this._held.equipment = p.records().map((r) => (
          { slot: r.n('soff1') - 1, item: r.n('name id'), amount: 1, isEquipment: true }));
        return true;
      case 'SMSG_PLAYER_STORAGE_STATUS': {
        const used = p.n('current slots'), max = p.n('max slots');
        // Sent before the server heard the client's close, most likely: it waits for that close's answer.
        if (this._closing) this._closing.status = { used, max };
        else this._status(used, max);
        return true;
      }
      case 'SMSG_PLAYER_STORAGE_ADD': {
        // The amount added, not the total, and no item type.
        const slot = p.n('soff1') - 1, item = p.n('name id'), amount = p.n('amount');
        if (!this.open || !this._valid(slot, item, amount)) return true;
        const asked = this._answered('store', (a) => a.item === item);
        const existing = this.items.get(slot);
        if (existing && existing.item === item) existing.amount += amount;
        else {
          // A slot never told, or one that held another item: this is all it holds now.
          const type = this.world.data.item(item).type;
          const isEquipment = asked ? asked.isEquipment : type.startsWith('equip') && type !== 'equip-ammo';
          this.items.set(slot, { item, amount, isEquipment });
        }
        this._changed();
        return true;
      }
      case 'SMSG_PLAYER_STORAGE_REMOVE': {
        const slot = p.n('soff1') - 1;
        const existing = this.open ? this.items.get(slot) : null;
        if (!existing) return true;
        existing.amount -= p.n('amount');
        if (existing.amount <= 0) this.items.delete(slot);
        this._answered('retrieve', (a) => a.slot === slot);
        this._changed();
        return true;
      }
      case 'SMSG_PLAYER_STORAGE_CLOSE':
        // The answer to the client's own close, which closed already: what came before it is forgotten.
        if (this._closing) {
          this._endClosing();
          this._held = { items: null, equipment: null };
        }
        if (this.open) this._shut();
        return true;
      default:
        return false;
    }
  }

  /**
   * A line the server writes to this player alone, while a store waits for its answer: the server's refusal.
   * 'taken': the refusal it words as this client knows, said in the client's words, the item not asked of it
   * again. 'said': a line in other words, which the caller shows over the window as it is, besides the chat.
   * null: not the storage's.
   */
  takesServerLine(text) {
    if (!this.open) return null;
    const asked = this._answered('store');
    if (!asked) return null;
    if (text !== NOT_STORABLE) return 'said';
    this.refused.add(asked.item);
    this.world.events.notice(t('storage.cannotStore', { name: this.world.data.item(asked.item).name }));
    this._changed();
    return 'taken';
  }

  /** The server refused to put something in the bag while the storage is open: the item of the retrieve asked
   *  longest ago, or null when none waits. */
  retrieveRefused() {
    if (!this.open) return null;
    const asked = this._answered('retrieve');
    return asked ? asked.item : null;
  }

  // --- what the player does --------------------------------------------------------------------------------

  /** The stored entry that more of this inventory entry would add to: stackable items of the same id share a
   *  slot (storage_additem); equipment never does. */
  _stackOf(entry) {
    if (entry.isEquipment) return null;
    for (const stored of this.items.values()) if (stored.item === entry.item && !stored.isEquipment) return stored;
    return null;
  }

  /** How many of what is in an inventory slot the storage would take now: 0 when none. */
  storeLimit(slot) {
    const entry = this.world.inventory.get(slot);
    if (!this.open || !entry || this.refused.has(entry.item)) return 0;
    const stack = this._stackOf(entry);
    if (stack) return Math.max(0, Math.min(entry.amount, STACK_MAX - stack.amount));
    return Math.max(this.items.size, this.used) < this.max ? Math.min(entry.amount, STACK_MAX) : 0;
  }

  /** Whether the server would take a store or a retrieve now; says why when it would not. */
  _canMove() {
    if (!this.open || this.world.offline) return false;
    // The server drops both while it holds the player as trading, which a request that waits already does.
    if (this.world.trade.current) { this.world.events.notice(t('storage.tradeFirst')); return false; }
    return true;
  }

  /** Stores amount of what is in an inventory slot. Returns whether the server was asked; what it would refuse
   *  without a word is said here instead. */
  store(slot, amount) {
    const entry = this.world.inventory.get(slot);
    if (!entry || !Number.isInteger(amount) || amount < 1 || amount > entry.amount || !this._canMove()) return false;
    if (this._moving('store', slot)) return false;
    const name = this.world.data.item(entry.item).name;
    if (this.refused.has(entry.item)) { this.world.events.notice(t('storage.cannotStore', { name })); return false; }
    if (amount > this.storeLimit(slot)) {
      this.world.events.notice(this._stackOf(entry) ? t('storage.stackFull', { name }) : t('storage.full'));
      return false;
    }
    this._asked.push({ kind: 'store', slot, item: entry.item, isEquipment: entry.isEquipment, at: performance.now() });
    this.world.connection.send('CMSG_MOVE_TO_STORAGE', { ioff2: slot, amount });
    return true;
  }

  /** Retrieves amount of what is in a storage slot. Returns whether the server was asked. */
  retrieve(slot, amount) {
    const entry = this.items.get(slot);
    if (!entry || !Number.isInteger(amount) || amount < 1 || amount > entry.amount || !this._canMove()) return false;
    if (this._moving('retrieve', slot)) return false;
    this._asked.push({ kind: 'retrieve', slot, item: entry.item, at: performance.now() });
    this.world.connection.send('CMSG_MOVE_FROM_STORAGE', { soff1: slot + 1, amount });
    return true;
  }

  /** For tests: another wait for the server's answer to a close than the client's own ({close: ms}); with
   *  nothing, its own again. A close already told keeps the wait it began with. */
  setWaits(waits) { this.closeWait = waits?.close ?? CLOSE_WAIT_MS; }

  /** Sends a close no sooner than CLOSE_EVERY_MS after the one before it, whether that one went out already or
   *  still waits its turn: two that go out together lose the second to the server's flood limit. */
  _sendClose() {
    const connection = this.world.connection;
    const now = performance.now();
    const due = Math.max(now, this._lastClose + CLOSE_EVERY_MS);
    this._lastClose = due;
    const send = () => {
      if (this.world.connection === connection && !this.world.offline) connection.send('CMSG_CLOSE_STORAGE');
    };
    if (due > now) setTimeout(send, due - now); else send();
  }

  /** Tells the server to close the storage. Until it answers, a status is held: one sent before it heard this
   *  close is forgotten with the answer; one that comes with no answer at all was a storage opened anew, and
   *  opens it once CLOSE_WAIT_MS are over. With neither an answer nor a status by then the close is told once
   *  more, unless the player talked to an NPC meanwhile (a storage that opens then is one asked for, which a
   *  second close must not shut); whatever comes after is taken as it comes. */
  _tellClose() {
    if (this.world.offline) return;
    this._sendClose();
    this._endClosing();
    const closing = { status: null, talked: false };
    closing.timer = setTimeout(() => {
      if (this._closing !== closing) return;
      this._closing = null;
      if (closing.status) this._status(closing.status.used, closing.status.max);
      else {
        this._held = { items: null, equipment: null };
        if (!closing.talked && !this.world.offline) this._sendClose();
      }
    }, this.closeWait);
    this._closing = closing;
  }

  /** The player talked to an NPC: a storage the server opens from now on is one the player asked for. */
  talked() { if (this._closing) this._closing.talked = true; }

  /** Closes the storage: the server is told, and a script that opened it goes on. */
  close() {
    if (!this.open) return;
    this._tellClose();
    this._shut();
  }

  /** The local player died. The server would go on storing and retrieving (storage.cpp asks nothing of a dead
   *  player); this client keeps no storage open while dead: the open one is closed as the player would close
   *  it, and said. One the server opens meanwhile is closed in _status. */
  died() {
    if (!this.open) return;
    this.world.events.notice(t('storage.closedDead'));
    this.close();
  }

  /** The server closed the storage without a word (a map change, a respawn, the end of the session): so does
   *  the client. Lists that waited for a status are forgotten too, and so is a close that waited its answer. */
  drop() {
    this._endClosing();
    this._held = { items: null, equipment: null };
    if (this.open) this._shut();
  }
}
