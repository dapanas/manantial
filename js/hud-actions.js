// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// What the touch screen offers to do: the ring buttons of a target's action ring, and the one thing the thumb
// button does now. Only the choosing lives here; main.js draws the ring and the button and carries out what they
// do. A target, as the touch screen sees it: {kind: 'monster' | 'npc' | 'player' | 'floorItem' | 'me', id,
// being} (being: the being, for the three kinds of beings).

const NPC_REACH = 2;             // tiles within which the thumb button talks to an NPC that is no target
const PICK_UP_REACH = 4;         // tiles within which it picks up a floor item that is no target
const ATTACKER_KEPT_MS = 8000;   // how long a blow taken keeps its attacker as the one the thumb button answers

/**
 * The ring buttons of a target's action ring, in their order: each what it does (the name of its HUD icon and of
 * its label). The Mana client's menu of a being (gui/popupmenu.cpp) offers a player trade, attack where PvP
 * allows, whisper, invite to a party and ignore; an NPC talk; a monster attack; a floor item pick up.
 * options: {skills: whether the client data describes skills, ignored: whether that player is ignored, keys:
 * whether there is a keyboard or a mouse (the me ring then offers the keys window)}.
 */
export function ringButtons(target, world, options = {}) {
  switch (target.kind) {
    case 'monster':
      return ['attack', 'look'];
    case 'npc':
      return ['talk'];
    case 'floorItem':
      return ['pickUp', 'look'];
    case 'player': {
      const being = target.being;
      const buttons = [];
      if (world.canAttackPlayer(being)) buttons.push('attack');
      buttons.push('whisper');
      if (world.trade.enabled) buttons.push('trade');
      if (!world.party.isMemberBeing(being)) buttons.push('partyInvite');
      buttons.push(options.ignored ? 'unignore' : 'ignore', 'look');
      return buttons;
    }
    case 'me':
      return [world.localPlayer.sitting ? 'stand' : 'sit', 'emotes', 'bag', 'equipment',
        ...(options.skills ? ['skills'] : []), 'status', 'quests', 'party', 'settings', ...(options.keys ? ['keys'] : [])];
    default:
      return [];
  }
}

/** The local player's distance to a tile, in tiles, as the server counts reach (the larger of the two axes). */
function reach(world, x, y) {
  return Math.max(Math.abs(x - world.localPlayer.x), Math.abs(y - world.localPlayer.y));
}

/**
 * What the thumb button does now, by priority: stand up while sitting; act on the target (attack a monster, talk
 * to an NPC, open a player's action ring, pick up a floor item); answer the monster (or the player, where PvP
 * allows) whose blow it took in the last few seconds; pick up the floor item nearest, a few steps away at most;
 * talk to an NPC next to the local player; else open the me ring. Returns {does, target}: does is 'stand', 'attack', 'talk', 'ring', 'pickUp' or 'me'.
 */
export function thumbChoice(world, target, now = performance.now()) {
  const me = world.localPlayer;
  if (me.sitting) return { does: 'stand', target: null };
  if (target) {
    if (target.kind === 'monster') return { does: 'attack', target };
    if (target.kind === 'npc') return { does: 'talk', target };
    if (target.kind === 'player') return { does: 'ring', target };
    if (target.kind === 'floorItem') return { does: 'pickUp', target };
  }
  const hit = world.lastAttacker;
  if (hit && now - hit.at < ATTACKER_KEPT_MS) {
    const attacker = world.beings.get(hit.id);
    if (attacker && !attacker.dead && (attacker.type === 'monster' || world.canAttackPlayer(attacker))) {
      return { does: 'attack', target: { kind: attacker.type, id: attacker.id, being: attacker } };
    }
  }
  const item = world.nearestFloorItem();
  const entry = item !== null && world.floorItems.get(item);
  if (entry && reach(world, entry.x, entry.y) <= PICK_UP_REACH) return { does: 'pickUp', target: { kind: 'floorItem', id: item } };
  const npc = world.nearestBeing('npc');
  if (npc && reach(world, npc.x, npc.y) <= NPC_REACH) return { does: 'talk', target: { kind: 'npc', id: npc.id, being: npc } };
  return { does: 'me', target: { kind: 'me' } };
}
