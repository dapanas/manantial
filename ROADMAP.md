# Roadmap

What manantial still lacks to do everything the Mana client does against a tmwAthena server, by priority, and
the limits known today. The row-by-row comparison, with the Mana client's code and the packets of each feature,
is in [docs/mana-comparison.md](docs/mana-comparison.md); what the client already does, in
[docs/features.md](docs/features.md).

Each point says what it is and, where known, which packets it needs and where the Mana client does it (paths
under its `src/`). Nothing here has a date.

## 1. What games of The Mana World's kind use

Without these a game built on the base data cannot be played whole.

- **Skills and magic.** The skills window (`F5`): the list with level and progress, raising one with skill
  points, and the server's refusals. A spell typed in the chat reaches the server as any line does, and the
  effects it answers with already show; everything the skill packets carry is missing.
  `SMSG_PLAYER_SKILLS`, `SMSG_PLAYER_SKILL_UP`, `SMSG_SKILL_FAILED`, `CMSG_SKILL_LEVELUP_REQUEST`;
  `gui/skilldialog.cpp`, `net/tmwa/abilityhandler.cpp`; `skills.xml` of the client data.
- **Storage.** A second window beside the bag, with store and take and a choice of amount, opened by an NPC
  (`openstorage`). `SMSG_PLAYER_STORAGE_*`, `CMSG_MOVE_TO_STORAGE`, `CMSG_MOVE_FROM_STORAGE`,
  `CMSG_CLOSE_STORAGE`; `gui/inventorywindow.cpp`, `net/tmwa/inventoryhandler.cpp`.
- **Servers beyond the deployment's own.** A deployment lists the servers of its game and the player chooses
  among them, and among a server's game worlds. Still missing, of what the Mana client has
  (`gui/serverdialog.cpp`): a downloaded public list and a server the player adds. Both meet the browser's
  condition, that every server needs a WebSocket bridge the page is allowed to reach, and a server of another
  game would also need its own game file, theme and client data, which a page loads once. Also missing: client
  data on another origin than the page's, and a real second char server in the test world (the smoke test
  feeds the login answer).
- **Equipment window and ammunition.** One slot per equipment slot and an unequip button (`F4`,
  `gui/equipmentwindow.cpp`). Equipped ammunition cannot be unequipped today (`SMSG_PLAYER_ARROW_EQUIP`).
- **The bag's missing parts.** Bars of weight and of free slots, a search box, and dropping an amount in
  between one and all (`gui/itemamountwindow.cpp`).
- **Stats at character creation.** The Mana client lets the player distribute 30 points among the six stats;
  here every character starts with the game file's `startingStats` (`gui/charcreatedialog.cpp`,
  `CMSG_CHAR_CREATE`).
- **Item prompt in a dialog.** A script that asks for items (`requestitem`; two uses in the base data) gets no
  answer. `SMSG_NPC_COMMAND`, `CMSG_NPC_STR_RESPONSE`; `gui/npcdialog.cpp` `itemRequest`.

## 2. What makes playing more comfortable

- **Following another player.** Neither client has it; on a phone, where walking is tapping, a "follow" in the
  player menu would save many taps. It needs no packet beyond the walk.
- **Parties, the rest.** Passing the leadership on (tmwAthena has it only as an administrator's command); a
  sound or a mark for a party line that arrives with the chat closed; a party member on another map said on
  the enlarged minimap, or a map of the maps.
- **Death, the rest.** A dead player cannot be tapped (no player menu on it: whispering to it goes through the
  chat); the Mana client's 27 phrases are one here; nothing counts down or respawns by itself.
- **Chat.** Tabs (general, one per whisper, party; `[` and `]`), item links to send and to tap
  (`gui/widgets/itemlinkhandler.cpp`; a dialog shows a link's label as plain text), text codes painted in chat
  lines as they are in a dialog (`gui/widgets/browserbox.cpp`), degrees of
  ignoring and friends (`playerrelations.cpp`), Page Up and Page Down to scroll, and the commands not there yet:
  `/where`, `/query`, `/away`, `/present`, `/toggle`, `/record`.
- **Emote shortcuts that can be changed** (the Mana client's `F12` window, `emoteshortcut.cpp`), and keys that
  can be changed at all (`gui/setup_keyboard.cpp`).
- **Twelve item shortcuts** instead of five, and the keys beyond `5` (`itemshortcut.cpp`).
- **Outfits.** Sets of equipment put on with a key (`gui/outfitwindow.cpp`).
- **A key to refuse every trade request** (`R` in the Mana client).
- **More settings.** A volume for notifications, how many ambient layers to draw, turning map effects and
  portal markers off (the Mana client has all of them).
- **Covered beings.** A being behind a high layer drawn again on top at 30 % opacity (`map.cpp` `Map::draw`).
- **The target's animated cursor** in three sizes and two colors (`actorsprite.cpp` `loadTargetCursor`), and an
  NPC's name cut at its `#`.
- **Bouncing damage text**, and the damage a monster took added up beside its name.
- **Mana in view**, beside HP and experience.
- **Equipment glows.** Particles attached to a worn item (`being.cpp` `addSpriteParticles`).
- **Gender.** The protocol gives the client no way to set it at character creation (`CMSG_CHAR_CREATE` has no
  field for it; only a script changes it), so every player is drawn with one body until the server says another.
- **Game controller** (`joystick.cpp`).
- **News at login** (`SMSG_UPDATE_HOST`, `news.txt`).
- **Deleting the account**, which the Mana client offers beside the password change.

## 3. What a browser client needs and the Mana client never had

- **Packed client data.** It asks for each file separately; it does not read the Mana client's `.zip` update
  files, and it has no service worker to keep the data for a later visit or for a poor network.
- **Notifications.** They need `https://`, a service worker and a separate service that sends them, because
  tmwAthena generates none.
- **Translated base data.** The names and descriptions of the base's items, monsters and NPCs appear as they
  come, in English, whatever the language of the game file.
- **Chat history kept between visits.** It is lost with the page.
- **Ambient sound per map**, if a game wants it: neither client has it.

## 4. The repository itself

- **A quest in the test world.** The smoke test only opens the quests window; a quest needs client data of the
  test world's own (a quests file), which it avoids today.
- **Starting the test world with one command.** Today the three servers, the bridge and the file server are
  started by hand, as `test-world/README.md` describes; a script, or containers, would do it.
- **A sound converter.** `soundFallback` lets a game serve its sounds in a second format for browsers without
  Ogg Vorbis, but the conversion is left to the game.
- **A shorter smoke test.** It takes about 12 minutes on a small machine, and a group of steps
  (`--group`) one or two. What is left: the password change and the lost connections wait out times of the
  client's own (some 100 s), and with a tab in the game every question to the browser waits for a frame of it
  (15 to 50 ms each: some 6000 of them, 140 s in all), so asking once for what a step now asks in several questions
  would shorten it further.
- **Measures on real phones.** The memory the map chunks take, the sound fallback's decoding and the keys a
  browser keeps for itself were measured only in a headless Chromium.

## Known limits

They are described in [docs/deploying.md](docs/deploying.md): "[Known limits](docs/deploying.md#known-limits)"
(two tabs of one account changing the password at once, among others) and
"[Known server risks](docs/deploying.md#known-server-risks)", which whoever runs a game should know.

Not checked: the attack animations specific to each weapon (bow, spear) and the pieces of the `misc1` and
`misc2` equipment positions.
