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
//   that is stored.
// - What the server refuses without a word, the client does not ask: a new slot in a full storage, more than
//   STACK_MAX of an item in one slot (stackable items of the same id share a slot; equipment never does), an
//   amount that is not there, and anything while a trade request waits (the server drops both moves while it
//   holds the player as trading).
// - An item that cannot be stored (the server data's mode 8, which no client data tells) is refused with a line
//   of the server in English: it is taken here and said in the client's words, and the item is not asked again
//   in this session. A server that words it otherwise has its line shown in the chat, as any other.
// - A retrieve that the bag or the weight refuses comes as the refusal of a pick-up
//   (SMSG_PLAYER_INVENTORY_ADD with a failure and no item): world.js names the item last asked for.
// - Closing: the client says CMSG_CLOSE_STORAGE and closes at once; the server answers
//   SMSG_PLAYER_STORAGE_CLOSE, and a script that opened the storage goes on from there. The server also closes
//   it itself (on accepting a trade), with that packet, and on a map change, a respawn or the end of the
//   session without any: the client then closes without a word (drop). A death alone closes nothing on the
//   server, and nothing here.

import { t } from './texts.js';

export const STACK_MAX = 30000;        // of one item in one slot (MAX_AMOUNT in tmwa/src/mmo/consts.hpp)
const ANSWER_WAIT_MS = 5000;           // how long a store or a retrieve asked waits for the server's refusal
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
    this._held = { items: null, equipment: null };   // the lists that came before the status
    this._asked = [];              // stores and retrieves whose refusal may still come: {kind, item, at}
  }

  _changed() { this.world.events.storage(); }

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

  /** The store or retrieve asked longest ago whose answer may still come; taken out of the list. */
  _oldest(kind) {
    const now = performance.now();
    this._asked = this._asked.filter((asked) => now - asked.at < ANSWER_WAIT_MS);
    const index = this._asked.findIndex((asked) => asked.kind === kind);
    return index < 0 ? null : this._asked.splice(index, 1)[0];
  }

  _answered(kind, item) {
    const index = this._asked.findIndex((asked) => asked.kind === kind && asked.item === item);
    if (index >= 0) this._asked.splice(index, 1);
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
        this.used = p.n('current slots');
        this.max = p.n('max slots');
        if (!this.open) {
          this.open = true;
          this.items.clear();
          this._asked = [];
        }
        // A slot told twice keeps what was told last; one outside the storage, or with no item or amount, is
        // left out, as is whatever a smaller maximum no longer holds.
        for (const record of [...(this._held.items || []), ...(this._held.equipment || [])]) {
          const { slot, item, amount, isEquipment } = record;
          if (this._valid(slot, item, amount)) this.items.set(slot, { item, amount, isEquipment });
        }
        this._held = { items: null, equipment: null };
        for (const slot of [...this.items.keys()]) if (slot >= this.max) this.items.delete(slot);
        this._changed();
        return true;
      }
      case 'SMSG_PLAYER_STORAGE_ADD': {
        // The amount added, not the total; no item type: whether it is equipment comes from the item data.
        const slot = p.n('soff1') - 1, item = p.n('name id'), amount = p.n('amount');
        if (!this.open || !this._valid(slot, item, amount)) return true;
        const existing = this.items.get(slot);
        if (existing) {
          existing.item = item;
          existing.amount += amount;
        } else {
          const type = this.world.data.item(item).type;
          this.items.set(slot, { item, amount, isEquipment: type.startsWith('equip') && type !== 'equip-ammo' });
        }
        this._answered('store', item);
        this._changed();
        return true;
      }
      case 'SMSG_PLAYER_STORAGE_REMOVE': {
        const slot = p.n('soff1') - 1;
        const existing = this.open ? this.items.get(slot) : null;
        if (!existing) return true;
        existing.amount -= p.n('amount');
        if (existing.amount <= 0) this.items.delete(slot);
        this._answered('retrieve', existing.item);
        this._changed();
        return true;
      }
      case 'SMSG_PLAYER_STORAGE_CLOSE':
        // Also the answer to the client's own close, which closed already.
        if (this.open) this._shut();
        return true;
      default:
        return false;
    }
  }

  /** A line the server writes to this player alone: its refusal to store an item is taken here, in the client's
   *  words, and the item is not asked of it again. Returns whether it was taken. */
  takesServerLine(text) {
    if (!this.open || text !== NOT_STORABLE) return false;
    const asked = this._oldest('store');
    if (!asked) return false;
    this.refused.add(asked.item);
    this.world.events.notice(t('storage.cannotStore', { name: this.world.data.item(asked.item).name }));
    this._changed();
    return true;
  }

  /** The server refused to put something in the bag while the storage is open: the item of the retrieve asked
   *  longest ago, or null when none waits. */
  retrieveRefused() {
    if (!this.open) return null;
    const asked = this._oldest('retrieve');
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
    const name = this.world.data.item(entry.item).name;
    if (this.refused.has(entry.item)) { this.world.events.notice(t('storage.cannotStore', { name })); return false; }
    if (amount > this.storeLimit(slot)) {
      this.world.events.notice(this._stackOf(entry) ? t('storage.stackFull', { name }) : t('storage.full'));
      return false;
    }
    this._asked.push({ kind: 'store', item: entry.item, at: performance.now() });
    this.world.connection.send('CMSG_MOVE_TO_STORAGE', { ioff2: slot, amount });
    return true;
  }

  /** Retrieves amount of what is in a storage slot. Returns whether the server was asked. */
  retrieve(slot, amount) {
    const entry = this.items.get(slot);
    if (!entry || !Number.isInteger(amount) || amount < 1 || amount > entry.amount || !this._canMove()) return false;
    this._asked.push({ kind: 'retrieve', item: entry.item, at: performance.now() });
    this.world.connection.send('CMSG_MOVE_FROM_STORAGE', { soff1: slot + 1, amount });
    return true;
  }

  /** Closes the storage: the server is told, and a script that opened it goes on. */
  close() {
    if (!this.open) return;
    if (!this.world.offline) this.world.connection.send('CMSG_CLOSE_STORAGE');
    this._shut();
  }

  /** The server closed the storage without a word (a map change, a respawn, the end of the session): so does
   *  the client. Lists that waited for a status are forgotten too. */
  drop() {
    this._held = { items: null, equipment: null };
    if (this.open) this._shut();
  }
}
