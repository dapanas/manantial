// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// A trade between two players, through the server: the request, the two offers, the confirmations, agreeing
// and cancelling. It follows tmwAthena (tmwa/src/map/trade.cpp, clif.cpp) and the Mana client
// (net/tmwa/tradehandler.cpp, gui/tradewindow.cpp). What the server enforces and what only this client checks:
//
// - The request: the server takes it only within 4 tiles on the same map (else SMSG_TRADE_RESPONSE 0), refuses a
//   player talking to an NPC (2), and answers nothing at all when the other is already in a trade or asking for
//   one: a request that gets no answer is withdrawn after REQUEST_WAIT_MS. While a request waits, the server
//   holds both players as trading (no shop for either), so one that is not answered is declined after a while.
// - The server never asks a player that it holds as trading: a request that arrives proves that whatever this
//   client thought it was doing (waiting for its own answer, or a window open) is no longer on the server.
// - Answers: the window opens only for the player who asked, or for the one asked after it tapped "Accept",
//   whatever answer the server relays.
// - An answer that does not belong to the open trade: if the server ends the trade on it, the client says the
//   trade ended abnormally and keeps a taint (what it had offered), which it clears before its next trade: a
//   request that arrives is answered with a cancel, and its own request goes out once, is cancelled at once,
//   and goes out again 2 s later. Any other answer (0 to 2) in an open trade is answered with a real cancel.
// - The server drops a packet of a kind that comes within 100 ms of the last one of that kind (2 s for a
//   request), without a word (clif_check_packet_flood). The client sends its trade packets in order, at least
//   SPACING_MS apart for the same kind, refuses a request of the player's within 2 s of the last, and gives an
//   item asked into the offer back to the bag view if no answer comes within ADD_WAIT_MS.
// - An item goes in once (the server cancels the whole trade if the same slot comes twice: the client never
//   sends it), up to TRADE_MAX; the server checks the other's weight and free slots (answers 1 and 2) and takes
//   off a worn item (this client offers only what is not worn). Nothing can be taken out again.
// - Coins: the server takes an amount from 1 to what the player has, before confirming, and answers nothing
//   to the player who offers: the client shows what it sent, and sends only what the server takes. 0 is
//   ignored, so coins once offered can be changed but not taken back to none.
// - Confirming: after it, the server takes no change to that offer. The client freezes its own side from the
//   tap. The server does not undo the other player's confirmation when an offer changes, and neither does the
//   Mana client: an offer can change after the other confirmed, up to its own confirmation. Agreeing is possible
//   only once both are confirmed, and nothing changes after that, so the client shows what each side gives at
//   that step, marks what the other changed from the second before the local player's tap on "Confirm", and
//   keeps the button to agree off for AGREE_DELAY_MS after both confirmations.
// - On agreeing, the server swaps; an item that no longer fits goes back to whoever offered it. It cancels the
//   trade when either player leaves, changes map, loses items (using one), or no longer has the coins offered.
// - The server takes items out of nothing until the swap: the client takes an item out of its own bag when the
//   server accepts it into the offer (as the Mana client does), and the server gives it back on a cancel.

import { t } from './texts.js';

export const TRADE_MAX = 12;           // items per offer (TRADE_MAX in tmwa/src/mmo/consts.hpp)
export const ASK_REACH = 3;            // tiles: the client walks this close before asking (the server takes 4)
export const REQUEST_WAIT_MS = 30000;  // a request without an answer is withdrawn or declined after this
export const AGREE_DELAY_MS = 1500;    // after both confirmations, before the button to agree can be pressed
const LATE_BEFORE_MS = 1000;           // what the other changed this long before the tap on Confirm counts as late
const CANCEL_WAIT_MS = 3000;           // a cancel the server never answered closes anyway after this
const ANSWER_WAIT_MS = 5000;           // after "Accept", how long the server has to open the trade
const ADD_WAIT_MS = 3000;              // an item asked into the offer without an answer goes back to the bag view
const CONFIRM_WAIT_MS = 3000;          // a confirmation without its echo lets the offer change again
const CLEAN_WAIT_MS = 3000;            // how long the clearing of a left offer has to work
const LEFT_CHECK_MS = 600;             // after a cancel, how long to wait to see whether the other player left
// The server's flood limits (clif_parse_func_table rates): 2000 ms for a request, 100 ms for the rest. A margin:
// the server counts from when the packets arrive, and a first one held up on the way arrives closer to the next
// (with 150 ms a second item was dropped now and then on a busy machine).
const REQUEST_EVERY_MS = 2100;
const SPACING_MS = 300;
// What the server writes in the chat when an item cannot be traded (clif_parse_TradeAddItem), in English.
const NOT_TRADABLE = "This item can't be traded.";
// SMSG_TRADE_RESPONSE: 0 too far, 1 no such character, 2 busy (talking to an NPC), 3 accepted, 4 declined.
const ACCEPTED = 3, DECLINED = 4;
const REFUSALS = [0, 1, 2];
// SMSG_TRADE_ITEM_ADD_RESPONSE: 1 the other carries too much, 2 the other has no free slot.
const ADD_FAILURES = [1, 2];

export class Trade {
  /** world: the World; it calls handle() with every trade packet and the methods below on the player's word.
   *  enabled: false where the game turned trading off: requests are declined and nothing can be asked. */
  constructor(world, enabled = true) {
    this.world = world;
    this.enabled = enabled;
    this.current = null;
    this.agreeDelay = AGREE_DELAY_MS;
    this.taint = null;             // {partner, items: [{slot, item, amount}], coins} the server may still hold
    this._cleanIncoming = null;    // {name, timer}: a request answered with a cancel to clear the taint
    this._timer = null;
    this._queue = [];              // packets waiting for their turn: {name, values}
    this._pumping = null;
    this._lastSent = {};           // packet name -> performance.now() it last went out
    this._toldDead = new Set();    // names told "declined: you are dead" during this death
  }

  /** The trade window is open (the game takes no actions meanwhile, as with a shop). */
  get windowOpen() { return !!this.current && this.current.state === 'open'; }

  _changed() { this.world.events.trade(); }

  _end(notice = null) {
    clearTimeout(this._timer);
    this._timer = null;
    if (this.current) for (const a of this.current.adding) clearTimeout(a.timer);
    this.current = null;
    if (notice) this.world.events.notice(notice);
    this._changed();
  }

  _wait(ms, then) {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => { this._timer = null; then(); }, ms);
  }

  // --- sending, at the server's pace -----------------------------------------------------------------------

  _spacing(name) { return name === 'CMSG_TRADE_REQUEST' ? REQUEST_EVERY_MS : SPACING_MS; }

  /** Sends a trade packet in its turn: in order, and never sooner after the last of its kind than the server
   *  takes. */
  _send(name, values = {}) {
    this._queue.push({ name, values });
    this._pump();
  }

  _pump() {
    if (this._pumping) return;
    while (this._queue.length) {
      if (this.world.offline) { this._queue.length = 0; return; }
      const { name, values } = this._queue[0];
      const wait = (this._lastSent[name] ?? -Infinity) + this._spacing(name) - performance.now();
      if (wait > 0) {
        this._pumping = setTimeout(() => { this._pumping = null; this._pump(); }, wait);
        return;
      }
      this._queue.shift();
      this._lastSent[name] = performance.now();
      this.world.connection.send(name, values);
    }
  }

  /** Whether a request of the player's would go out at once (not within 2 s of the last one). */
  _canAskNow() {
    return !this._queue.some((p) => p.name === 'CMSG_TRADE_REQUEST')
      && performance.now() - (this._lastSent.CMSG_TRADE_REQUEST ?? -Infinity) >= REQUEST_EVERY_MS;
  }

  // --- what the player does --------------------------------------------------------------------------------

  /** Asks another player for a trade; walks closer first if it is farther than ASK_REACH. */
  request(being) {
    const world = this.world;
    if (!this.enabled) { world.events.notice(t('trade.off')); return false; }
    if (this.current) { world.events.notice(t('trade.busy')); return false; }
    if (!world.canAct() || !being || being.type !== 'player' || being === world.localPlayer) return false;
    if (!this._canAskNow()) { world.events.notice(t('trade.tooSoon')); return false; }
    const here = world.localPlayer.tile(), there = being.tile();
    if (Math.max(Math.abs(here.x - there.x), Math.abs(here.y - there.y)) <= ASK_REACH) this.send(being);
    else world.walkThenTrade(being, ASK_REACH);
    return true;
  }

  /** Sends the request (the player is near enough). With a taint, the request goes out once to clear it (and is
   *  cancelled at once), then again as the real one. */
  send(being) {
    if (this.current || this.world.offline || !this.enabled) return;
    this.current = this._fresh('requested', being.name);
    this._send('CMSG_TRADE_REQUEST', { 'block id': being.id });
    if (this.taint) {
      const c = this.current;
      c.cleaning = { id: being.id };
      this._send('CMSG_TRADE_CANCEL_REQUEST');
      this._wait(CLEAN_WAIT_MS, () => { if (this.current === c && c.cleaning) this._end(t('trade.cleanFailed', { name: c.partner })); });
    } else this._waitForAnswer();
    this._changed();
  }

  _waitForAnswer() {
    const c = this.current;
    this._wait(REQUEST_WAIT_MS, () => {
      if (this.current !== c || c.state !== 'requested') return;
      this._send('CMSG_TRADE_CANCEL_REQUEST');
      this._end(t('trade.noAnswer', { name: c.partner }));
    });
  }

  _fresh(state, partner) {
    return {
      state, partner, since: performance.now(),
      mine: { items: [], coins: 0, confirmed: false },
      theirs: { items: [], coins: 0, coinsAt: 0, confirmed: false },
      adding: [],                  // items asked into the offer whose answer has not come: {slot, amount, item, timer}
      accepted: false,             // the local player tapped "Accept" (state asked)
      cleaning: null,              // the request goes out first to clear a taint (state requested)
      confirming: false,           // "Confirm" was tapped and its echo has not come
      confirmSentAt: 0,
      agreed: false, changedAfterConfirm: false, bothConfirmedAt: 0, cancelling: false,
      coinsAtStart: this.world.status.coins, received: [], returned: [],
    };
  }

  /** The local player died. The server would go on with a trade (trade.cpp asks nothing of a dead player);
   *  this client trades with nobody while dead: the trade under way is cancelled, a request withdrawn or
   *  declined. */
  died() {
    this._toldDead.clear();        // a new death: each player's first request is said again
    const c = this.current;
    if (!c) return;
    this.world.events.notice(t('trade.cancelledDead', { name: c.partner }));
    c.atDeath = true;              // said already: the server's cancel is no further news
    this.cancel();
  }

  /** Answers a request: accept (true) or decline. */
  respond(accept) {
    const c = this.current;
    if (!c || c.state !== 'asked' || c.accepted) return;
    if (this.world.localPlayer.dead) accept = false;
    this._send('CMSG_TRADE_RESPONSE', { type: accept ? ACCEPTED : DECLINED });
    if (!accept) { this._end(); return; }
    c.accepted = true;             // a second tap must not answer twice
    // The server refuses shops while trading: one that is open closes.
    if (this.world.shop) this.world.shopClose();
    this._wait(ANSWER_WAIT_MS, () => {
      if (this.current !== c || c.state !== 'asked') return;
      this._send('CMSG_TRADE_CANCEL_REQUEST');
      this._end(t('trade.noServerAnswer'));
    });
    this._changed();
  }

  /** A request waiting for this player's answer, or this player's own request, ends (the player turned to an
   *  NPC, a shop, or bought something): its action goes first. Returns whether there was one. */
  withdrawPending() {
    const c = this.current;
    if (!c || c.state === 'open') return false;
    if (c.state === 'asked' && !c.accepted) this.respond(false);
    else { this._send('CMSG_TRADE_CANCEL_REQUEST'); this._end(); }
    return true;
  }

  /** Puts amount of the item in an inventory slot into the offer. Returns a reason it cannot, or null. */
  addItem(slot, amount) {
    const c = this.current;
    const entry = this.world.inventory.get(slot);
    if (!c || c.state !== 'open' || c.mine.confirmed || c.confirming) return 'trade.notNow';
    if (!entry || entry.equipped || amount < 1 || amount > entry.amount) return 'trade.notNow';
    if (c.mine.items.some((i) => i.slot === slot) || c.adding.some((i) => i.slot === slot)) return 'trade.alreadyIn';
    if (c.mine.items.length + c.adding.length >= TRADE_MAX) return 'trade.full';
    const asked = { slot, amount, item: entry.item };
    // No answer (the server dropped it, or never sent one): it goes back to what can be offered.
    asked.timer = setTimeout(() => {
      const index = c.adding.indexOf(asked);
      if (index < 0 || this.current !== c) return;
      c.adding.splice(index, 1);
      this.world.events.notice(t('trade.addLost', { name: this.world.data.item(asked.item).name }));
      this._changed();
    }, ADD_WAIT_MS);
    c.adding.push(asked);
    this._send('CMSG_TRADE_ITEM_ADD_REQUEST', { 'zeny or ioff2': slot, amount });
    this._changed();
    return null;
  }

  /** Offers that many coins (it replaces what was offered). Returns a reason it cannot, or null. */
  setCoins(amount) {
    const c = this.current;
    const n = Math.trunc(Number(amount));
    if (!c || c.state !== 'open' || c.mine.confirmed || c.confirming) return 'trade.notNow';
    if (!Number.isFinite(n) || n < 1) return c.mine.coins ? 'trade.coinsBackToNone' : 'trade.coinsNone';
    if (n > this.world.status.coins) return 'trade.coinsShort';
    this._send('CMSG_TRADE_ITEM_ADD_REQUEST', { 'zeny or ioff2': 0, amount: n });
    c.mine.coins = n;              // the server answers nothing to the one who offers coins
    this._changed();
    return null;
  }

  /** "Confirm": the offer can change no more, from this tap on. */
  confirm() {
    const c = this.current;
    if (!c || c.state !== 'open' || c.mine.confirmed || c.confirming || c.adding.length) return;
    c.confirming = true;
    c.confirmSentAt = performance.now();
    // What the other changed in the second before the tap was not seen for long: it counts as changed.
    const since = c.confirmSentAt - LATE_BEFORE_MS;
    for (const i of c.theirs.items) if (i.at >= since) i.late = true;
    if (c.theirs.coins && c.theirs.coinsAt >= since) c.theirs.coinsLate = true;
    if (c.theirs.items.some((i) => i.late) || c.theirs.coinsLate) c.changedAfterConfirm = true;
    this._send('CMSG_TRADE_ADD_COMPLETE');
    setTimeout(() => {
      if (this.current !== c || c.mine.confirmed || !c.confirming) return;
      c.confirming = false;
      this.world.events.notice(t('trade.confirmLost'));
      this._changed();
    }, CONFIRM_WAIT_MS);
    this._changed();
  }

  /** For tests: another wait before the button to agree than the client's own ({agree: ms}); with nothing, its
   *  own again. */
  setWaits(waits) { this.agreeDelay = (waits || {}).agree ?? AGREE_DELAY_MS; }

  /** Whether the button to agree can be pressed now. */
  canAgree() {
    const c = this.current;
    return !!c && c.state === 'open' && c.mine.confirmed && c.theirs.confirmed && !c.agreed
      && performance.now() - c.bothConfirmedAt >= this.agreeDelay;
  }

  agree() {
    if (!this.canAgree()) return;
    this.current.agreed = true;
    this._send('CMSG_TRADE_OK');
    this._changed();
  }

  /** Cancels the trade (or withdraws or declines a request). */
  cancel() {
    const c = this.current;
    if (!c) return;
    if (c.state !== 'open') { this.withdrawPending(); return; }
    if (c.cancelling) return;
    c.cancelling = true;
    this._send('CMSG_TRADE_CANCEL_REQUEST');
    this._wait(CANCEL_WAIT_MS, () => { if (this.current === c) this._end(); });
    this._changed();
  }

  /** The connection was lost: the server cancels the trade on its side and forgets the player's offers when the
   *  session ends (map_quit), so nothing is left to clear. */
  drop() {
    this._queue.length = 0;
    this.taint = null;
    if (this._cleanIncoming) { clearTimeout(this._cleanIncoming.timer); this._cleanIncoming = null; }
    if (this.current) this._end();
  }

  /**
   * The open trade ended without the server's cancel (a "declined" in the middle of it): the server keeps the
   * offers. What the local player had offered goes back to the bag view (the server never took it out of the
   * inventory), and is kept as a taint, cleared before the next trade.
   */
  _broken(c) {
    const offered = c.mine.items.length || c.mine.coins;
    if (offered) {
      this.taint = { partner: c.partner, items: c.mine.items.map(({ slot, item, amount }) => ({ slot, item, amount })),
        coins: c.mine.coins };
      for (const i of c.mine.items) {
        const entry = this.world.inventory.get(i.slot);
        if (entry) entry.amount += i.amount;
        else this.world.inventory.set(i.slot, { ...i.entry, amount: i.amount, equipped: 0 });
      }
      this.world.inventoryChanged();
    }
    this._end(t(offered ? 'trade.brokenTainted' : 'trade.broken', { name: c.partner }));
  }

  // --- what the server says --------------------------------------------------------------------------------

  /** Takes a trade packet; returns whether it was one. */
  handle(p) {
    const c = this.current;
    switch (p.name) {
      case 'SMSG_TRADE_REQUEST': {
        const name = p.text('char name');
        // The server asks only a player it does not hold as trading: what this client thought was under way is
        // not on the server any more.
        if (c) {
          if (c.state === 'open') this._broken(c);
          else this._end();
        }
        if (this.taint) {
          // The request set a partner on the server: a cancel now clears both players' left offers.
          this._send('CMSG_TRADE_CANCEL_REQUEST');
          clearTimeout(this._cleanIncoming && this._cleanIncoming.timer);
          this._cleanIncoming = { name, timer: setTimeout(() => { this._cleanIncoming = null; }, CLEAN_WAIT_MS) };
          return true;
        }
        // Trading turned off by the game, or the Mana client's rule: a request from an ignored player is declined
        // without showing it (tradehandler.cpp, PlayerPermissions::TRADE); the other player is told "declined".
        if (!this.enabled || this.world.events.ignores(name)) {
          this._send('CMSG_TRADE_RESPONSE', { type: DECLINED });
          return true;
        }
        // No trading while dead (this client's rule, not the server's): declined, and the local player is told.
        if (this.world.localPlayer.dead) {
          this._send('CMSG_TRADE_RESPONSE', { type: DECLINED });
          // Said once per player and death: whoever asks again and again (the server takes a request every
          // 2 s) is declined in silence.
          if (!this._toldDead.has(name)) this.world.events.notice(t('trade.declinedDead', { name }));
          this._toldDead.add(name);
          return true;
        }
        this.current = this._fresh('asked', name);
        const asked = this.current;
        this._wait(REQUEST_WAIT_MS, () => {
          if (this.current === asked && asked.state === 'asked' && !asked.accepted) {
            this.respond(false);
            this.world.events.notice(t('trade.requestExpired', { name }));
          }
        });
        this._changed();
        return true;
      }
      case 'SMSG_TRADE_RESPONSE': {
        const type = p.n('type');
        if (!c) return true;       // the answer to a request this client declined itself
        if (type === ACCEPTED) {
          // Only the answer the local player waits for opens the window: the one asked can be sent "accepted" by
          // the one who asked, before tapping anything.
          const awaited = (c.state === 'requested' && !c.cleaning) || (c.state === 'asked' && c.accepted);
          if (!awaited) return true;
          clearTimeout(this._timer);
          const open = this._fresh('open', c.partner);
          open.theirs = c.theirs;  // what the other put in before the window opened is shown too
          this.current = open;
          if (this.world.shop) this.world.shopClose();
          this._changed();
        } else if (c.state === 'open') {
          if (type === DECLINED) this._broken(c);
          else {
            // The server still trades: a real cancel ends it on both sides and gives the offers back.
            this._send('CMSG_TRADE_CANCEL_REQUEST');
            c.cancelling = true;
            this._wait(CANCEL_WAIT_MS, () => { if (this.current === c) this._end(); });
            this.world.events.notice(t('trade.brokenCancelled', { name: c.partner }));
          }
        } else if (c.cleaning) {
          this._end(t('trade.cleanFailed', { name: c.partner }));
        } else if (type === DECLINED) {
          this._end(c.state === 'requested' ? t('trade.declined', { name: c.partner }) : t('trade.requestWithdrawn', { name: c.partner }));
        } else {
          // A refusal leaves no partner on the server; a cancel costs nothing and covers an answer the other
          // client made up while the server still holds the two.
          this._send('CMSG_TRADE_CANCEL_REQUEST');
          this._end(t(REFUSALS.includes(type) ? `trade.refused.${type}` : 'trade.refused', { name: c.partner }));
        }
        return true;
      }
      case 'SMSG_TRADE_ITEM_ADD': {
        if (!c || (c.state !== 'open' && c.state !== 'asked')) return true;
        const item = p.n('name id'), amount = p.n('amount');
        const at = performance.now();
        const late = c.confirming || c.mine.confirmed;
        if (item === 0) {
          if (amount === c.theirs.coins) return true;
          c.theirs.coins = amount;
          c.theirs.coinsAt = at;
          if (late) c.theirs.coinsLate = true;
        } else c.theirs.items.push({ item, amount, at, late });
        if (late) c.changedAfterConfirm = true;
        this._changed();
        return true;
      }
      case 'SMSG_TRADE_ITEM_ADD_RESPONSE': {
        // On a confirmation the server also sends this, for the first slot, with amount 0 and no failure
        // (trade_tradeok): nothing was added.
        if (!c || (p.n('amount') === 0 && p.n('fail') === 0)) return true;
        const slot = p.n('ioff2');
        const index = c.adding.findIndex((a) => a.slot === slot);
        const asked = index < 0 ? null : c.adding.splice(index, 1)[0];
        if (asked) clearTimeout(asked.timer);
        const fail = p.n('fail');
        if (fail === 0) {
          const amount = p.n('amount');
          const entry = this.world.inventory.get(slot);
          const item = entry ? entry.item : asked && asked.item;
          c.mine.items.push({ slot, item, amount, entry: entry ? { ...entry } : { item, type: 0, positions: 0, isEquipment: false } });
          // Out of the bag while it is in the offer; the server gives it back on a cancel.
          if (entry) {
            entry.amount -= amount;
            if (entry.amount <= 0) this.world.inventory.delete(slot);
            this.world.inventoryChanged();
          }
        } else {
          this.world.events.notice(t(ADD_FAILURES.includes(fail) ? `trade.addFailed.${fail}` : 'trade.addFailed',
            { name: c.partner }));
        }
        this._changed();
        return true;
      }
      case 'SMSG_TRADE_OK': {
        if (!c || c.state !== 'open') return true;
        if (p.n('fail') === 0) { c.mine.confirmed = true; c.confirming = false; } else c.theirs.confirmed = true;
        if (c.mine.confirmed && c.theirs.confirmed) {
          c.bothConfirmedAt = performance.now();
          // The button to agree comes on by itself once the wait is over.
          setTimeout(() => { if (this.current === c) this._changed(); }, this.agreeDelay + 20);
        }
        this._changed();
        return true;
      }
      case 'SMSG_TRADE_CANCEL': {
        // The server cancelled the trade for both players: no offer is left.
        this.taint = null;
        if (this._cleanIncoming && !c) {
          const { name, timer } = this._cleanIncoming;
          clearTimeout(timer);
          this._cleanIncoming = null;
          this.world.events.notice(t('trade.cleanedAskAgain', { name }));
          this._changed();
          return true;
        }
        if (!c) { this._changed(); return true; }
        if (c.cleaning) {
          // Cleared: now the real request, at the pace the server takes.
          c.cleaning = null;
          const being = [...this.world.beings.values()].find((b) => b.type === 'player' && b.name === c.partner);
          if (!being) { this._end(t('trade.notNear', { name: c.partner })); return true; }
          this._send('CMSG_TRADE_REQUEST', { 'block id': being.id });
          this._waitForAnswer();
          this._changed();
          return true;
        }
        const name = c.partner;
        if (c.cancelling) { this._end(c.atDeath ? null : t('trade.cancelled')); return true; }
        if (c.state === 'asked') { this._end(t('trade.requestWithdrawn', { name })); return true; }
        // The other cancelled, or left: the server removes a player that leaves right after cancelling.
        this._end();
        setTimeout(() => {
          this.world.events.notice(t(this._inSight(name) ? 'trade.cancelledBy' : 'trade.partnerLeft', { name }));
        }, LEFT_CHECK_MS);
        return true;
      }
      case 'SMSG_TRADE_COMPLETE': {
        if (!c) return true;
        const coins = this.world.status.coins - c.coinsAtStart;
        const got = this._list(c.received, coins > 0 ? coins : 0);
        this._end(got ? t('trade.doneGot', { name: c.partner, list: got }) : t('trade.done', { name: c.partner }));
        if (c.returned.length) {
          this.world.events.notice(t('trade.notDelivered', { list: this._list(c.returned, 0), name: c.partner }));
        }
        return true;
      }
      default:
        return false;
    }
  }

  /** Whether the player of that name is in sight. */
  _inSight(name) {
    for (const being of this.world.beings.values()) if (being.type === 'player' && being.name === name) return true;
    return false;
  }

  /** "2 Manzana, 1 Sombrero y 10 monedas" from [{item, amount}] and coins. */
  _list(items, coins) {
    const parts = items.map(({ item, amount }) => t('trade.itemAmount', { n: amount, name: this.world.data.item(item).name }));
    if (coins) parts.push(t('coin', { n: coins }));
    if (!parts.length) return '';
    return parts.length === 1 ? parts[0] : t('trade.listAnd', { list: parts.slice(0, -1).join(', '), last: parts[parts.length - 1] });
  }

  /**
   * An item that arrives in the bag. 'ignore': the server gives back an item of a left offer that the bag view
   * already has back (the clearing of a taint); 'quiet': it arrives while the trade window is open, one of the
   * local player's own coming back or one received, told when the trade ends; null: an ordinary arrival.
   */
  arrival(slot, item, amount) {
    const left = this.taint && this.taint.items.find((i) => i.slot === slot && i.item === item && i.amount === amount && !i.back);
    if (left && !this.windowOpen) { left.back = true; return 'ignore'; }
    const c = this.current;
    if (!c || c.state !== 'open') return null;
    const back = c.mine.items.find((i) => i.slot === slot && i.item === item && i.amount === amount && !i.back);
    if (back) {
      back.back = true;
      // On a cancel, everything offered comes back; on a swap, only what did not fit (told at the end).
      if (!c.cancelling) c.returned.push({ item, amount });
    } else c.received.push({ item, amount });
    return 'quiet';
  }

  /** Coins that change while the trade window is open are told at the end of the trade. */
  get quietCoins() { return this.windowOpen; }

  /** A line the server writes to this player alone: the refusal of an item that cannot be traded is taken
   *  here, in the client's words. Returns whether it was taken. */
  takesServerLine(text) {
    const c = this.current;
    if (!c || c.state !== 'open' || text !== NOT_TRADABLE || !c.adding.length) return false;
    clearTimeout(c.adding.shift().timer);
    this.world.events.notice(t('trade.notTradable'));
    this._changed();
    return true;
  }
}
