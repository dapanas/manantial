// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// Reconnection: after a lost connection, the client logs in again by itself, a few times with growing waits,
// until it is back, gives up, or meets a refusal. This module only keeps the schedule; what an attempt does
// and how the player is told belong to whoever uses it (main.js).

// Wait before each attempt of a round, in ms: the first comes almost at once (a hiccup of the way in), the
// later ones leave room for a network that comes back or a server that restarts. About 45 s in all.
export const RETRY_WAITS = [1000, 3000, 6000, 12000, 24000];
// Each wait varies by up to this share either way, so that after a server restart every client does not
// knock at the same instants.
export const WAIT_SPREAD = 0.3;

/** A wait of about ms, spread at random by WAIT_SPREAD either way. */
export function spread(ms) { return Math.round(ms * (1 - WAIT_SPREAD + 2 * WAIT_SPREAD * Math.random())); }

export class Reconnection {
  /**
   * attempt(onProgress): resolves when the player is back in the game; rejects otherwise.
   * isRefusal(error): true for an error that must stop the attempts (the account was refused).
   * onChange(): the status, the attempt or the detail changed (also once a second while waiting).
   * onRefused(error): the attempts stopped on a refusal.
   */
  constructor({ attempt, isRefusal, onChange, onRefused, waits = RETRY_WAITS }) {
    Object.assign(this, { attemptFn: attempt, isRefusal, onChange, onRefused, waits });
    this.status = 'idle';        // 'waiting' | 'trying' | 'given up' | 'idle' (not reconnecting)
    this.attempt = 0;            // number of the attempt under way or last made, in this round
    this.progress = '';          // what the attempt under way is doing
    this.lastError = null;       // why the last attempt failed
    this.nextAt = 0;             // Date.now() of the next attempt, while waiting
    this.comebacks = 0;          // reconnections that succeeded
    this._timer = null;
    this._ticker = null;
    this._round = 0;             // a round that was stopped must not touch the state when its attempt ends
  }

  get attempts() { return this.waits.length; }

  /** Seconds until the next attempt, while waiting. */
  get secondsLeft() { return Math.max(0, Math.ceil((this.nextAt - Date.now()) / 1000)); }

  /** Starts a new round of attempts. */
  start() {
    this._clearTimers();
    this._round++;
    this.attempt = 0;
    this.lastError = null;
    this._schedule();
  }

  /** "Try now": skips the wait; once given up, starts a new round. Does nothing while an attempt is under way. */
  tryNow() {
    if (this.status === 'given up' || this.status === 'idle') this.start();
    if (this.status !== 'waiting') return;
    this._clearTimers();
    this._try();
  }

  /** Stops everything: back to the login screen, or the page leaves the game. */
  stop() {
    this._clearTimers();
    this._round++;
    this.status = 'idle';
  }

  _schedule() {
    if (this.attempt >= this.waits.length) {
      this.status = 'given up';
      this.onChange();
      return;
    }
    this.status = 'waiting';
    const wait = spread(this.waits[this.attempt]);
    this.nextAt = Date.now() + wait;
    this._timer = setTimeout(() => { this._clearTimers(); this._try(); }, wait);
    this._ticker = setInterval(() => this.onChange(), 1000);
    this.onChange();
  }

  async _try() {
    const round = this._round;
    this.status = 'trying';
    this.attempt++;
    this.progress = '';
    this.onChange();
    try {
      await this.attemptFn((text) => {
        if (round !== this._round) return;
        this.progress = text;
        this.onChange();
      });
      if (round !== this._round) return;
      this.status = 'idle';
      this.comebacks++;
      this.onChange();
    } catch (error) {
      if (round !== this._round) return;
      this.lastError = error;
      if (this.isRefusal(error)) {
        this.status = 'idle';
        this.onRefused(error);
        return;
      }
      this._schedule();
    }
  }

  _clearTimers() {
    clearTimeout(this._timer);
    clearInterval(this._ticker);
    this._timer = this._ticker = null;
  }
}
