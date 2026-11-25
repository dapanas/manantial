// SPDX-License-Identifier: AGPL-3.0-or-later AND GPL-2.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// Translated in part from the Mana client (src/net/tmwa/inventoryhandler.cpp, getSlot and EQUIP_POINTS;
// src/net/tmwa/inventoryhandler.h, the slots' names; src/gui/equipmentwindow.cpp,
// getTwoHandedWeaponBlocking): Copyright (C) 2004-2009 The Mana World Development Team, Copyright (C)
// 2009-2026 The Mana Developers; GPL-2.0-or-later. See CREDITS.md.
// The equipment slots of tmwAthena as the equipment window shows them: one box per slot, by the Mana client's
// names, each the bit of the server's EPOS it stands for (tmwa/src/mmo/enums.hpp). An item belongs in the box
// of the lowest bit of its positions, as the Mana client's getSlot finds it (ammunition, 0x8000, in its own);
// a two-handed weapon (weapon and shield, 0x22) fills the weapon's box and blocks the shield's.

export const AMMO_POSITION = 0x8000;

// In the order of the equipment window's boxes (equipmentBox:N), which is the Mana client's EquipmentSlot order
// read from the top of its window down: head, then necklace and torso, the hands, the rings, legs and feet.
export const EQUIPMENT_BOXES = [
  { slot: 'head', bit: 0x0100 }, { slot: 'necklace', bit: 0x0008 }, { slot: 'torso', bit: 0x0200 },
  { slot: 'gloves', bit: 0x0004 }, { slot: 'weapon', bit: 0x0002 }, { slot: 'shield', bit: 0x0020 },
  { slot: 'ring1', bit: 0x0010 }, { slot: 'ring2', bit: 0x0080 }, { slot: 'legs', bit: 0x0001 },
  { slot: 'feet', bit: 0x0040 }, { slot: 'ammunition', bit: AMMO_POSITION },
];

const WEAPON = 0x0002, SHIELD = 0x0020;

/** The equipment slot an item worn at these positions goes in (the box of its lowest bit), or null. */
export function slotOf(positions) {
  if (!positions) return null;
  if (positions & AMMO_POSITION) return 'ammunition';
  const lowest = positions & -positions;
  return EQUIPMENT_BOXES.find((box) => box.bit === lowest)?.slot ?? null;
}

/** Whether an inventory entry can be worn at all: a piece of equipment, or ammunition. */
export function wearable(entry) { return !!entry && (entry.isEquipment || entry.positions === AMMO_POSITION); }

/**
 * What each box shows for an inventory (slot -> {item, amount, positions, equipped, ...}): per box, in order,
 * {slot, inventorySlot, entry, blocked}. inventorySlot and entry are null for an empty box; blocked is true
 * for the shield's box held by a two-handed weapon, which shows that weapon.
 */
export function equipmentBoxes(inventory) {
  const held = new Map();
  for (const [inventorySlot, entry] of inventory) {
    if (!entry.equipped) continue;
    for (const box of EQUIPMENT_BOXES) {
      if (!(entry.equipped & box.bit) || held.has(box.slot)) continue;
      const blocked = box.bit === SHIELD && !!(entry.equipped & WEAPON);
      held.set(box.slot, { inventorySlot, entry, blocked });
    }
  }
  return EQUIPMENT_BOXES.map(({ slot }) => ({ slot, inventorySlot: null, entry: null, blocked: false, ...held.get(slot) }));
}

/** The inventory slots of what is carried, not worn, and goes in this equipment slot, in the inventory's order. */
export function fitting(inventory, slot) {
  return [...inventory].filter(([, entry]) => wearable(entry) && !entry.equipped && slotOf(entry.positions) === slot)
    .sort(([a], [b]) => a - b).map(([inventorySlot]) => inventorySlot);
}
