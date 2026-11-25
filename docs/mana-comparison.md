# The Mana client and manantial, feature by feature

What the Mana client (the C++ client of The Mana World) does when playing against tmwAthena, and how much of it
manantial has. It was made by reading the code of both clients, and it is the source of the
[roadmap](../ROADMAP.md): what says **Missing** or **Partial** here is listed there by priority.

How to read it:

- **Its code.** Paths relative to `src/` of the Mana client (commit `780b5225`, 2026-07-27).
- **Status.** *Done*: manantial does what the Mana client does, sometimes in another way that suits a phone.
  *Partial*: the "Here" column says what is there and what is not. *Missing*: nothing of it. "—": it does not
  apply. What each *Done* amounts to is described at length in [features.md](features.md).
- **Packets.** With the names of `js/packets.js`.
- Keys: the Mana client's defaults (`keyboardconfig.cpp`, `keyData` table).

## Movement and paths

| Feature | What the Mana client does | Its code | Status | Here | Packets |
|---|---|---|---|---|---|
| Walking by click | Left click on the ground: finds a path (A*, 8 directions, up to 48 tiles of cost, prefers going around other beings) and sends a single destination. If the clicked tile is not walkable it does nothing. While sitting, it ignores the click. | `gui/viewport.cpp` `Viewport::mousePressed`; `being.cpp` `Being::setDestination`; `map.cpp` `Map::findPath` | Done | And more: a tap on a blocked tile goes to the nearest free one (up to 3 away), and a long path is split into stretches of 40 steps. It does not go around other beings. | `CMSG_PLAYER_CHANGE_DEST`, `SMSG_WALK_RESPONSE` (Mana ignores it) |
| Held button | With the button down, it sends the destination toward the mouse again every 500 ms (`walkingMouseDelay`). Shift pauses it. | `gui/viewport.cpp` `_followMouse`, `mouseDragged` | Done | After 250 ms of holding it checks every 150 ms and asks for a path only if the tile changed. | `CMSG_PLAYER_CHANGE_DEST` |
| Walking by keyboard | Arrow keys. Advances one tile at a time while the key stays down; two arrows give a diagonal; if the diagonal is blocked it slides along the free side; if it cannot advance it only turns. | `game.cpp` `Game::handleInput`; `localplayer.cpp` `setWalkingDir`, `nextTile`, `getNextWalkPosition` | Done | The arrows, with the diagonal and the slide along a blocked side. | `CMSG_PLAYER_CHANGE_DEST`, `CMSG_PLAYER_CHANGE_DIR` |
| Turning without walking | Alt + arrow changes where the character faces. Others see it. | `Game::handleInput`; `net/tmwa/playerhandler.cpp` `setDirection`; `beinghandler.cpp` (`SMSG_BEING_CHANGE_DIRECTION`) | Done | Alt + arrow (the browser's history chord cancelled), four directions; no control for it on a phone. | `CMSG_PLAYER_CHANGE_DIR`, `SMSG_BEING_CHANGE_DIRECTION` |
| Following someone | It does not exist: the only thing that "follows" is the mouse. There is no command, key or menu option to follow another player. | Search for "follow" in all of `src/` | — | Not in the Mana client either. | — |
| Movement of others | Receives origin and destination, computes the path on its own and animates it; if the being is more than 48 px from the announced origin, it puts it there in one jump. | `net/tmwa/beinghandler.cpp` `handleMoveMessage`; `being.cpp` `updateMovement` | Done | It jumps if the difference exceeds 3 tiles, charges the diagonal at 1.4 like the server, and catches up at once after the browser stalled. | `SMSG_BEING_MOVE`, `SMSG_PLAYER_MOVE`, `SMSG_BEING_VISIBLE`, `SMSG_PLAYER_UPDATE_1/2` |
| Forced stop | Others are stopped where the server says; the local player only if `enableSync` is on (off by default). | `beinghandler.cpp` (`SMSG_PLAYER_STOP`) | Done | For everyone, the local player included. | `SMSG_PLAYER_STOP` |
| Camera | Follows the character with a soft delay (`scrollLaziness` 16) and shakes on death. | `gui/viewport.cpp` `Viewport::draw`, `shakeScreen` | Done | The smooth camera: the same delay (a sixteenth of what is left every 10 ms, no dead zone), the same jump when the player is farther than half the screen, and on death the same swing and decay with a tile and a half in place of 100 px, cut at the map's edges. A switch of the settings turns both off (the Mana client has `scrollLaziness` and `scrollRadius` in its configuration file only); off by default where the device asks for reduced motion. | — |
| Game controller | Moves and has 4 buttons: attack, pick up, sit, choose target. | `joystick.cpp`; `Game::handleInput` | Missing |  | — |

## Choosing a target and attacking

| Feature | What the Mana client does | Its code | Status | Here | Packets |
|---|---|---|---|---|---|
| Attacking by click | Click on a monster: if it is within range (or with Ctrl) it attacks at once; if not, it walks toward it and attacks on entering range. The attack continues by itself; with Shift it gives a single blow. Once attacking, it does not chase one that moves away (it ignores `SMSG_PLAYER_MOVE_TO_ATTACK`). | `Viewport::mousePressed`; `localplayer.cpp` `setGotoTarget`, `attack`, `LocalPlayer::logic` | Done | It walks into the weapon's range, sends a continuous attack and chases a monster that moves away, as far as the weapon reaches; told the target is out of the line of fire (`SMSG_PLAYER_MOVE_TO_ATTACK`), it comes one tile nearer. | `CMSG_PLAYER_CHANGE_ACT` (7 continuous, 0 single blow), `CMSG_PLAYER_STOP_ATTACK`, `SMSG_BEING_ACTION` |
| Weapon range | Uses the range the server reports (in tiles) or the weapon's `attack-range`; with a bow it attacks from afar. It measures in a square: dx and dy within the range. | `net/tmwa/inventoryhandler.cpp` (`SMSG_PLAYER_ATTACK_RANGE`); `localplayer.cpp` `setAttackRange`, `withinRange` | Done | The range the server reports (`attackRange` in `js/world.js`): with a bow it stops at a distance. | `SMSG_PLAYER_ATTACK_RANGE` |
| Nearest target | `A` picks the nearest living monster, `Q` the player, `N` the NPC, up to 20 tiles (sum of the distances in x and y). No more than 4 changes per second. It only marks; it does not attack. | `Game::handleInput`; `actorspritemanager.cpp` `findNearestLivingBeing`; `localplayer.cpp` `setTarget` | Done | `A`, `Q` and `N`, and the attack button on a phone. Opening a player's player menu also makes it the target, for spells only: the attack keys go for a player only when `Q` picked it. | — |
| Aim and attack | `X`: attacks the current target or, if there is none, the nearest monster (20 tiles). `Left Ctrl` attacks the target already marked. | `Game::handleInput` | Done | `X` and `Left Ctrl`, and the "Attack" button. | `CMSG_PLAYER_CHANGE_ACT` |
| Changing target | There is no cycling between targets: `A` always picks the nearest again. Middle click marks the monster nearest to the tapped point. Clicking another being changes it. | `Game::handleInput`; `Viewport::mousePressed` | Partial | Tapping another being changes the target; no middle click. | — |
| Stopping the attack | `Left Shift`; also when walking by click, when the target dies or disappears, on a map change. | `localplayer.cpp` `stopAttack` | Done | `Left Shift`, walking or tapping something else. | `CMSG_PLAYER_STOP_ATTACK` |
| Target marker | Draws an animated cursor on the floor under the marked being, one color if it is in range and another if not, in three sizes depending on the being. The monster's name appears only when it is the target; the name of a marked player or NPC is in bold. | `actorsprite.cpp` `setTargetType`, `loadTargetCursor`; `being.cpp` `updateName` | Partial | A ring under the target, of another color while attacking it; not the animated cursors in three sizes. | — |
| Attack rhythm | It does not ask for more attacks than the attack speed (350 ms by default; the server reports the real one) nor attack while walking; 182 ms minimum between actions. | `localplayer.cpp` `attack`, `ACTION_TIMEOUT` | — | Not applicable: it sends a single continuous attack order. | `SMSG_PLAYER_STAT_UPDATE_1` (type 0x35) |
| Menu on a being | Right click: trade, attack, whisper, invite to the party, friend or ignore, talk (NPC), put the name in the chat. | `gui/popupmenu.cpp` `PopupMenu::showPopup` | Partial | For players: trade, invite to the party, whisper, ignore, and attack where PvP allows it. No friends. | Depends on the option |
| Hover card | Bubble with the player's name, party and level; name of the floor item. | `gui/beingpopup.cpp`; `Viewport::mouseMoved` | Done | On a computer. On a phone the player menu carries the level and party, and a refused pick-up names the item. | `SMSG_PLAYER_GUILD_PARTY_INFO` |
| Fighting between players | "Attack" in the menu on a player. It does not handle the fight-zone packets (`SMSG_PVP_*`). | `gui/popupmenu.cpp` | Done | And it handles the PvP packets the Mana client ignores: "Attack" only on a PvP map (`SMSG_PVP_MAP_MODE`) or on the same PvP channel (`SMSG_PVP_SET`). | `CMSG_PLAYER_CHANGE_ACT` |

## Picking things up

| Feature | What the Mana client does | Its code | Status | Here | Packets |
|---|---|---|---|---|---|
| Picking up by click | If the item is 1 tile away it asks for it at once; if not, it walks to the first tile of the path from which it can reach it (it does not stand on top) and asks for it. | `localplayer.cpp` `pickUp`, `getPickUpDestination` | Done |  | `CMSG_ITEM_PICKUP`, `SMSG_PLAYER_INVENTORY_ADD` |
| Picking up what is near | `Z`: takes the nearest item within `pickupRange` (1 tile by default, adjustable) around the character. One request every 100 ms at most. | `game.cpp` `handleItemPickUp`; `actorspritemanager.cpp` `findItem(x, y, maxDist)`; `playerhandler.cpp` `pickUp` | Done | `Z` and the "Pick up" button. | `CMSG_ITEM_PICKUP` |
| Notices on pickup | Green text that rises over the character (one every 400 ms) and a line in the chat. Seven different failure reasons: it does not exist, it weighs too much, too far, bag full, stack full, it belongs to someone else. | `localplayer.cpp` `pickedUp`, `addMessageToQueue` | Partial | "+N name" and a notice of its own for each failure code; no rising text and no chat line. | `SMSG_PLAYER_INVENTORY_ADD` (field `pickup fail`) |
| Floor items | Icon of the item; the cursor changes and a bubble gives the name. | `flooritem.cpp`; `Viewport::updateCursorType` | Done | The icon; the hover card names it on a computer (the cursor does not change). | `SMSG_ITEM_VISIBLE`, `SMSG_ITEM_DROPPED`, `SMSG_ITEM_REMOVE` |

## Sitting and other actions

| Feature | What the Mana client does | Its code | Status | Here | Packets |
|---|---|---|---|---|---|
| Sitting | `S` toggles sitting and standing (only when still). Receiving a blow gets the character up. It shows others sitting. | `localplayer.cpp` `toggleSit`; `playerhandler.cpp` `changeAction`; `being.cpp` `takeDamage` | Done | `S` and a button; the others are shown sitting. | `CMSG_PLAYER_CHANGE_ACT` (sit, stand), `SMSG_BEING_ACTION`, `SMSG_PLAYER_UPDATE_1` |
| Emotes | `Alt` + `1`…`=` (12 shortcuts) or a window with all of them. An effect appears over the head of whoever does it. | `emoteshortcut.cpp`; `gui/emotepopup.cpp`; `beinghandler.cpp` (`SMSG_BEING_EMOTION`); `resources/emotedb.cpp` | Partial | Alt + `1`…`=` and an emote picker in the chat; one a second (the server's flood rate). The shortcuts cannot be changed. | `CMSG_PLAYER_EMOTE`, `SMSG_BEING_EMOTION` |
| Talking to the marked NPC | `T` talks to the NPC that is the target. | `Game::keyDownEvent` | Done | `T`; on a phone the NPC is tapped. | `CMSG_NPC_TALK` |
| Away mode | `/away`: answers whispers with a notice, once a minute. | `localplayer.cpp` `setAwayMode`, `afkRespond` | Missing |  | `CMSG_CHAT_WHISPER` |
| Screenshot and hiding windows | `P` saves an image; `H` hides the windows; `R` stops accepting trades. | `game.cpp` `saveScreenshot`, `Game::keyDownEvent` | Partial | `H` hides the windows. No screenshot key (the browser and the phone have their own) and no key to refuse trades. | — |

## What is seen of combat

| Feature | What the Mana client does | Its code | Status | Here | Packets |
|---|---|---|---|---|---|
| Damage floating text | The number jumps and falls with a bounce, for about 2 s. Colors: my hit on a monster green, another player's blue, a monster's on a player red, critical in rainbow, "miss" yellow (mine, aqua), "dodge" for a dodge. | `being.cpp` `takeDamage`; `particleengine.cpp` `addTextSplashEffect`; `resources/userpalette.cpp` | Partial | The Mana client's seven kinds and colors (rainbow as a hue cycle); it rises straight for 1.1 s instead of bouncing. | `SMSG_BEING_ACTION` |
| Experience and coins | "N xp" and what was picked up rise as text over the character, queued. | `localplayer.cpp` `LocalPlayer::logic`, `event` | Done | As notices at the top and inside the open dialog. | `SMSG_PLAYER_STAT_UPDATE_2` |
| Monster HP bar | Bar under the name of every wounded or marked monster. It uses the HP that comes in the being's packet: it refreshes when the server announces the being again (when it moves or stops), not with every hit. | `being.cpp` `Being::drawSpeech`; `beinghandler.cpp` (`mHp`, `mMaxHp`) | Done |  | `SMSG_BEING_VISIBLE`, `SMSG_BEING_MOVE` (`hp`, `max hp`) |
| Accumulated damage in the name | "Show damage" option: adds up what was received next to the monster's name. | `being.cpp` `updateName` | Missing |  | — |
| Attack animation | The weapon's (`attackAction`) or the monster's; it turns toward the victim. | `being.cpp` `setAction`, `handleAttack` | Done | Those of bow and spear were not checked. | `SMSG_BEING_ACTION` |
| Projectiles and hit effects | A particle that travels to the victim; effect and sound on hitting, different per weapon and for the critical (effects 26 and 28 if the weapon names no other). | `being.cpp` `fireMissile`, `takeDamage`; `effectmanager.cpp` | Done | The weapon's or the monster attack's missile chasing the victim, and the hit and critical effects each names. | — |
| Effects on a being | The server asks for an effect by number (leveling up is one of them) and the client plays it: particle and sound. | `beinghandler.cpp` (`SMSG_BEING_SELFEFFECT`); `effectmanager.cpp` `trigger` | Done | Particle and sound of the effect asked for. | `SMSG_BEING_SELFEFFECT` |
| Combat sounds | Weapon hit or miss, groan of the wounded, death of the monster. Quieter the farther away (inaudible around 15 tiles). | `sound.cpp` `playSfx`; `being.cpp` `handleAttack`, `setAction` | Done | The same events and the same fall with distance; also the `audio` of effects and a sound for a whisper. | — |
| Monster death | `dead` animation; it is removed after 1.5 s or when the animation ends. | `being.cpp` `Being::logic` | Done | Removed after 1.2 s. | `SMSG_BEING_REMOVE` |
| Status effects | Icons next to the local player's own bars and particles over any being (poison, overweight…), with a message and sound at the start and the end. | `beinghandler.cpp` `applyStatusEffects`; `resources/statuseffectdb.cpp`; `gui/ministatuswindow.cpp` | Done | Icons on the player card, start and end messages as notices, their sounds, particles on any being. | `SMSG_PLAYER_STATUS_CHANGE`, `SMSG_BEING_STATUS_CHANGE`, `opt` fields of the being packets |

## How beings are shown

| Feature | What the Mana client does | Its code | Status | Here | Packets |
|---|---|---|---|---|---|
| Names and colors | Players: below, white. The local player: hidden by default (orange if turned on). NPC: always, light blue, cut at the `#`. Monster: above, red, only if it is the target. All can be hidden. | `being.cpp` `updateName`, `updateColors`, `setName`; `resources/userpalette.cpp` | Partial | The same colors (theme variables); it does not cut an NPC's name at the `#`. | `CMSG_NAME_REQUEST`, `SMSG_BEING_NAME_RESPONSE` |
| Administrators | Green name for GMs. | `beinghandler.cpp` (flag 0x80); `being.cpp` `setGM` | Done | Green name for a `gm bits` of 60, or of 99 and above (to a client of version 8 tmwAthena sends the public GM level, which the Mana client's test of 0x80 misses). | `SMSG_PLAYER_UPDATE_1/2`, `SMSG_PLAYER_MOVE` |
| Party members | Name in magenta. | `being.cpp` `setParty`, `updateColors` | Done | The same color, a theme variable; an administrator's green wins, as there. | `SMSG_PARTY_INFO` |
| Speech bubbles | What someone says appears for 5 s over their head (NPCs too). Four modes: nothing, loose text, bubble, bubble with name. | `being.cpp` `setSpeech`, `drawSpeech`; `gui/speechbubble.cpp` | Done | One mode, which the settings turn off. | `SMSG_BEING_CHAT`, `SMSG_PLAYER_CHAT` |
| Hair style and color | Hair style and hair color as a dyed layer; they change live. | `beinghandler.cpp`; `resources/hairdb.cpp` | Done |  | `SMSG_BEING_CHANGE_LOOKS2` |
| Gender | Three values in the data's drawings (`female`, `male`, and `other` or `hidden` for neutral; `unisex` is for all three: `resources/itemdb.cpp` `loadSpriteRef`). Read two ways: the character list takes 0 as female, 1 as male and anything else as neutral, and that is the local player until its first update; every player update in the game takes 0 as female and anything else as male. So a neutral character sees itself neutral for a while and then male, and the others always see it male. A gender radio at registration (`_M`, `_F`) and at character creation, where tmwAthena drops it. "Show gender" adds ♀ or ♂ to names. | `net/tmwa/charserverhandler.cpp`, `net/tmwa/beinghandler.cpp` (`SMSG_PLAYER_UPDATE_1`, `_2`, `SMSG_PLAYER_MOVE`); `being.cpp` `setGender`; `resources/iteminfo.cpp` `getSprite` | Done, differently | Three values everywhere, for the local player and the others alike: 0 female, 1 male, anything else neutral, drawn with the data's neutral body, hair and pieces (`other`, else `unisex`). The local player's is its character's (the list, or the creation's answer) and follows the updates the server sends it about itself, from which its hair and the equipment shown are taken too (a spell's weapon in place of the one held stays through the inventory's changes until the server says otherwise), never where it stands or walks; at a reconnection it is taken again from the character list. The item index hands out a piece's drawings as the Mana client does (only the base race's, the last written for a gender). A piece with no drawing for a gender still shows (another gender's) where the Mana client draws none; data with no neutral body nor one for all gets the male one. Nothing is asked at registration nor at creation: the server makes every character neutral, and the previews draw that. No mark by the name. The online list's gender is read by neither client. | `SMSG_PLAYER_UPDATE_1`, `SMSG_PLAYER_UPDATE_2`, `SMSG_PLAYER_MOVE`, `SMSG_CHAR_LOGIN`, `SMSG_CHAR_CREATE_SUCCEEDED` |
| Equipment shown | Ten layers per player in a fixed order. | `being.cpp` `setSprite`, `updatePlayerSprites` | Done |  | `SMSG_BEING_CHANGE_LOOKS2`, player packets |
| NPCs and monsters of several sprites | A class may list several `<sprite>` (body, hair and clothes of an NPC; a monster and its shadow): all are drawn, in the order written, each with its own dye and its `variant` (which of the drawings of a file that holds several). | `resources/npcdb.cpp`, `resources/monsterdb.cpp`; `being.cpp` `setSubtype`; `resources/spritedef.cpp` `SpriteDef::load` | Done | See "Catalog files that include others" for when each class is read. | — |
| Catalog files that include others | `settings.xml` and every file it brings in may `<include>` others, to any depth: `file` is beside the file that has it, `name` a path of the data; a file being read is not entered again. All of it is read before the game starts, in the order written, so of two files with the same class the last read wins. The monsters' ids are added the last `<monsters offset>` read, whichever file had it; 1002 before any. | `resources/settingsmanager.cpp` `loadFile`; `resources/monsterdb.cpp` | Done, differently | Followed the same way for effects, status effects, quest variables, NPCs and monsters; a path never leaves the data folder (a leading `..` is dropped). Not read at the start: what a `<monsters>` or `<npcs>` file includes (the base keeps a file per class, 233 and 258). Those are looked at when a class nobody described shows up: a file named after a class (`monster1002_Maggot.xml`, `npc100.xml`) is read only for that class, on the word of its name; any other one, at the first such search, in the order written, each list's own files before the next list. Where this departs from the Mana client: (1) a class read at the start (the game's own) is never replaced by one read later, whatever the order of `settings.xml`; among those read later the last read wins, and of two files named after the same class the last written; but a class a file of several already gave is not looked for again in a file named after it. (2) The offset: the files read at the start share one, as there; a file read later uses its own `offset`, or the one in force where it was included, and changes nobody else's. A file named after a class is filed under its number plus the offset of the file that includes it: if its own `offset` differs, its class is not found by that name. (3) A monster or NPC may be drawn and named a moment after it comes into view. A file that did not arrive (the network failed, the server was in trouble) is asked for again when a class is next looked for, after 1 s, then 2, 4… up to 30 s; one the server does not have, or that is not XML, is not. (4) A text that links to a monster (`@@m1002\|@@`) whose class is on its way waits for it up to 1 s, with every packet after it, and then shows the name; a monster the data does not have reads "unnamed", the Mana client's word. Elsewhere (the news) the word shows the first time and the name from then on. No file is asked for twice. Items come from the file server's index. `quests.xml` and its includes are not read (only `quests.d/`). | — |
| Replacements between pieces | One piece can hide or change another (a helmet that covers the hair). | `being.cpp` `updatePlayerSprites` | Partial | In the Mana client's order and by direction, for every player and the previews; not the body, amulets, rings nor diagonals. | — |
| Equipment glows | Particles attached to a worn item. | `being.cpp` `addSpriteParticles` | Missing |  | — |
| Covered beings | After its last layer it draws again, at 30 % opacity, every being made of a single sprite (most monsters and NPCs; never a player, whose sprites would show through one another), covered or not, under the foreground ambient layers. Names and speech are texts over the map and stay whole. No setting; skipped only where SDL has transparency off. | `map.cpp` `Map::draw` (lines 353 to 368); `being.cpp` `drawnWhenBehind`; `actor.h` | Done | Every being with a sprite, players and the local player too (one of several sprites is put together first and drawn faint as one picture), and only where a tile drawn after it covers it: one of a layer over the fringe layer, or a tall fringe tile of a row below. Not behind another being or a floor item in front, which the Mana client's whole second drawing also shows through. | — |
| Quest markers on NPCs | According to the quest variables, the map and the level, it turns on a visible state on an NPC (the sign over whoever has something for the player). | `net/tmwa/playerhandler.cpp` `updateQuestStatusEffects`; `resources/questdb.cpp` | Done | A marker of its own drawing ("!" and "?") from the quest data's effects. | `SMSG_QUEST_SET_VAR`, `SMSG_QUEST_PLAYER_VARS` |

## Chat

| Feature | What the Mana client does | Its code | Status | Here | Packets |
|---|---|---|---|---|---|
| Map chat | `Enter` opens the field. Each line carries the time and a color depending on who speaks (the local player, others, server, GM, whisper, action). It keeps 256 lines with scrolling. | `gui/chatwindow.cpp`; `gui/widgets/chattab.cpp` `chatLog` | Done | A history to open, with the last lines over the map. | `CMSG_CHAT_MESSAGE`, `SMSG_BEING_CHAT`, `SMSG_PLAYER_CHAT` |
| Tabs | General, one per whisper, Party. `[` and `]` switch; the tab flashes and sounds when something arrives. | `gui/chatwindow.cpp` `addWhisperTab`; `gui/widgets/whispertab.cpp`; `net/tmwa/gui/partytab.cpp` | Missing | One history for everything; a button beside the field sends the next lines to the party. | — |
| Whispers | `/w name text` or `/q name` (opens a tab). It warns if the other is not there or ignores the sender. | `commandhandler.cpp` `handleMsg`, `handleQuery`; `net/tmwa/chathandler.cpp` | Done | `/w`, tapping a line, the player menu; it says when the other is not there. | `CMSG_CHAT_WHISPER`, `SMSG_WHISPER`, `SMSG_WHISPER_RESPONSE` |
| Slash commands | `/help /where /who /msg /w /query /q /ignore /unignore /clear /me /record /toggle /present /away /createparty /party /showip`. Any other `/` command answers "Unknown command"; what does not start with `/` goes to the server as text. | `commandhandler.cpp` `handleCommand` | Partial | `/help`, `/who`, `/w` (`/msg`, `/whisper`), `/ignore`, `/unignore`, `/clear`, `/me`, `/party` (which also creates the party), and its own `/trade` and `/p` (a line to the party). Not `/where`, `/query`, `/record`, `/toggle`, `/present`, `/away`, `/createparty` nor `/showip`. | Depends on the command |
| Script messages and announcements | The notices a script sends (`smsg`) and GM announcements appear in the chat with their color. | `net/tmwa/chathandler.cpp` (`SMSG_SCRIPT_MESSAGE`, `SMSG_GM_CHAT`) | Done | An announcement shows apart from the chat (a band on screen and a line of its own in the history); the message of the day stays in the history. | `SMSG_SCRIPT_MESSAGE`, `SMSG_GM_CHAT` |
| Online list | `/who` asks for the list; it appears in the Social window. | `chathandler.cpp` `who`; `gui/socialwindow.cpp` | Done | `/who` and a button, shown in the chat. | `CMSG_ONLINE_LIST`, `SMSG_ONLINE_LIST` |
| History and autocomplete | Up arrow repeats what was typed; `Tab` completes names (of beings in sight, to the prefix the matches share; quoted after `/` or `@`). | `gui/widgets/textfield.cpp`; `gui/widgets/chattab.cpp` `getAutoCompleteList` | Done | Up and Down recall the typed lines of the session; Tab completes names in sight and heard in the chat, and commands. | — |
| Ignoring | Each player is marked friend, neutral, disregarded or ignored; it is decided what they are allowed (speaking, whispering, trading, emotes). All in the client, saved in its configuration. | `playerrelations.cpp`; `gui/setup_players.cpp`; `commandhandler.cpp` `handleIgnore` | Partial | One degree: speech, bubbles, whispers, emotes and trade requests dropped; kept in the browser per account. | — |
| Item links | An item dragged into the chat stays as a link; tapping it shows its card. | `gui/widgets/itemlinkhandler.cpp` | Missing | A link received is reduced to the item's name. | — |
| Saving the chat | `/record` and logging to a file. | `gui/recorder.cpp`; `chatlogger.cpp` | Missing |  | — |

## Windows

| Feature | What the Mana client does | Its code | Status | Here | Packets |
|---|---|---|---|---|---|
| Bars in view | HP, MP and experience, each with its number written on it, and the status icons beside them; on hover, each bar's numbers and how much is left to the next level. The MP bar always shows against tmwAthena (gray while the magic attack is 0, which its formula never gives); a maximum of 0 fills a bar, and for the experience says "Max". The job bar is only in the status window. | `gui/ministatuswindow.cpp`; `gui/statuswindow.cpp` `updateHPBar`, `updateMPBar`, `updateProgressBar`; `net/tmwa/playerhandler.cpp` `canUseMagic` | Done | HP with its number, and under it MP and experience as two thin bars without numbers, on any screen and under the pointer too: the numbers are the status window's. No gray MP bar and no job bar. | `SMSG_PLAYER_STAT_UPDATE_1/2` |
| Status and stat points (`F2`) | Level, coins, bars, the six stats with their `+`, free stat points, cost of the next point and the derived values (attack, defense, accuracy, dodge, critical). | `gui/statuswindow.cpp`; `net/tmwa/playerhandler.cpp`; `generalhandler.cpp` | Done |  | `CMSG_STAT_UPDATE_REQUEST`, `SMSG_PLAYER_STAT_UPDATE_3/4/5/6` |
| Skills (`F5`) | List with level, progress and a button to raise one when there are points. | `gui/skilldialog.cpp`; `net/tmwa/abilityhandler.cpp` | Done | Also marks an active focus skill, drops a skill the server stops listing, offers the raise only when the points reach the cost, and holds the spell shortcuts (ManaPlus's `invokeCmd`, or a line written). Skill failures in a notice as well as the chat, in words of its own; a skill's blow (`SMSG_SKILL_DAMAGE`) told as a hit, as there. | `SMSG_PLAYER_SKILLS`, `SMSG_PLAYER_SKILL_UP`, `SMSG_SKILL_FAILED`, `SMSG_SKILL_DAMAGE`, `CMSG_SKILL_LEVELUP_REQUEST` |
| Equipment (`F4`) | One slot per equipment slot, ammunition with its amount, an unequip button, dragging from the bag. | `gui/equipmentwindow.cpp` | Partial | What is worn comes first and marked in the bag; no window of slots, and ammunition cannot be unequipped. | `CMSG_PLAYER_EQUIP`, `CMSG_PLAYER_UNEQUIP`, `SMSG_PLAYER_EQUIPMENT`, `SMSG_PLAYER_ARROW_EQUIP` |
| Bag (`F3`) | Grid with a search box, weight and slot bars, double click to use or equip, dropping with an amount window (slider, `+`, `−`, "All"), a card with description, effect and weight. There is no "split": neither this client nor the protocol has it. | `gui/inventorywindow.cpp`; `gui/itemamountwindow.cpp`; `gui/itempopup.cpp` | Partial | See, use, equip, unequip, drop one or all, and what each item does. No search, no bars of weight and slots, no dropping an amount in between. | `CMSG_PLAYER_INVENTORY_USE`, `CMSG_PLAYER_INVENTORY_DROP`, `SMSG_PLAYER_INVENTORY*` |
| Storage | A second window next to the bag, with a search box, Store and Retrieve and a choice of amount; a click with the emote key held moves all of an item. An NPC opens it. No key of its own. | `gui/inventorywindow.cpp`; `net/tmwa/inventoryhandler.cpp` | Done | One window with both lists and one search field for the two; a tap moves one item, and of several the amount is chosen, with `−`, `+`, "All" or written. It closes its window on a map change and a lost connection, which the server does not announce (the Mana client keeps it open), asks the server for nothing it would refuse in silence, and says its refusal to store an item in its own words (see features.md, "Storage"). | `SMSG_PLAYER_STORAGE_*`, `CMSG_MOVE_TO_STORAGE`, `CMSG_MOVE_FROM_STORAGE`, `CMSG_CLOSE_STORAGE` |
| Trade between players | Request with confirmation; a window with two sides; items with an amount and coins are added; "Propose" and then "Accept" from both. Up to 12 items. | `gui/tradewindow.cpp`; `net/tmwa/tradehandler.cpp` | Done | The same flow, and defences the Mana client lacks against the server's weak points (see features.md, "Trade between players"). | `CMSG_TRADE_*`, `SMSG_TRADE_*` |
| Party and Social (`F11`) | Create, invite, accept, leave, kick; sharing of experience and items (`/exp`, `/item`); chat tab; list of members and of online players. | `gui/socialwindow.cpp`; `net/tmwa/partyhandler.cpp`; `net/tmwa/gui/partytab.cpp` | Done | Another shape: inviting creates the party (no name to type, no `/createparty`), a party list on the HUD with the members' HP, a party window (`F11`) with the sharing as switches and a kick that asks first, the party chat from a button beside the chat field or `/p`. It paces creations and invitations to what the server takes, declines an invitation left unanswered, asks the server who invites from out of sight (so an ignored player's invitation never shows), refuses to accept an invitation while in a party, and says each refusal in words. No `/invite`, `/leave`, `/kick`, `/exp`, `/item` commands; the list of online players stays in the chat (`/who`). | `CMSG_PARTY_*`, `SMSG_PARTY_*` |
| Quest log | List by groups, active and finished (they can be hidden), with text, reward, who gives it and coordinates; effect on starting and on finishing. | `gui/questswindow.cpp`; `resources/questdb.cpp` | Done |  | `SMSG_QUEST_SET_VAR`, `SMSG_QUEST_PLAYER_VARS` |
| Minimap (`F6`) | A ready-made image per map; without an image, the window hides. One dot per being, a party member's in the party color. | `gui/minimap.cpp` | Done | And more: it draws the terrain from the map itself, without an image per map, and a party dot also for the party members out of sight, where the server last told. | `SMSG_PARTY_UPDATE_COORDS` |
| Item shortcuts (`F8`) | 12 slots (`1`…`=`): uses the item, or equips and unequips it if it is equipment. | `itemshortcut.cpp` `useItem`; `gui/shortcutwindow.cpp` | Partial | The shortcut bar: 5 shortcuts (`1`…`5`) instead of 12, filled from the bag. | Those of using and equipping |
| Outfits (`O`) | 15 sets of equipment that are put on with a key. | `gui/outfitwindow.cpp` | Missing |  | `CMSG_PLAYER_EQUIP` |
| Settings (`F9`) | Video, audio, interface, game controller, keys, colors, players. | `gui/setup*.cpp` | Partial | Sound on or off, music and effects volume, names and speech bubbles over the map, the smooth camera. No video, keys, colors nor players tabs. | — |
| Window handling | They are dragged, resized and remember their place; button bar at the top right. | `gui/widgets/window.cpp`; `gui/windowmenu.cpp` | — | Another model: fixed panels, one at a time. | — |
| Quitting | `Esc`: quit, change character or server. | `gui/quitdialog.cpp`; `net/tmwa/gamehandler.cpp` | Partial | "Change character" and "Log out" in the settings window. No change of server. | `CMSG_CLIENT_QUIT`, `SMSG_CHAR_SWITCH_RESPONSE` |

## NPC dialogs

| Feature | What the Mana client does | Its code | Status | Here | Packets |
|---|---|---|---|---|---|
| Talking | Click on the NPC sends the request without getting closer; the server decides whether it is near. | `being.cpp` `talkTo`; `net/tmwa/npchandler.cpp` `talk` | Done | It walks first, up to 2 tiles from the NPC. | `CMSG_NPC_TALK` |
| Text, Next, Close | One window per NPC that keeps what was said; the button says "waiting for the server" meanwhile; the space bar accepts. | `gui/npcdialog.cpp` | Done |  | `SMSG_NPC_MESSAGE`, `SMSG_NPC_NEXT`, `SMSG_NPC_CLOSE`, `CMSG_NPC_NEXT_REQUEST`, `CMSG_NPC_CLOSE` |
| Choices | List; arrows and accept. | `gui/npcdialog.cpp` `choiceRequest` | Done | Buttons; by keyboard, arrows, Enter or Space, and the number keys. | `SMSG_NPC_CHOICE`, `CMSG_NPC_LIST_CHOICE` |
| Cancelling a choice | Closing the window on a choice sends option 255 and the script ends. | `gui/npcdialog.cpp` `close`, `canCancel`; `npchandler.cpp` `cancelDialog` | Done |  | `CMSG_NPC_LIST_CHOICE` (255) |
| Number prompt | Numeric field with `+`, `−` and "Reset". | `gui/npcdialog.cpp` `integerRequest` | Done |  | `SMSG_NPC_INT_INPUT`, `CMSG_NPC_INT_RESPONSE` |
| Text prompt | Text field. | `gui/npcdialog.cpp` `textRequest` | Done |  | `SMSG_NPC_STR_INPUT`, `CMSG_NPC_STR_RESPONSE` |
| Item prompt | The player drags up to 16 items onto the window. | `gui/npcdialog.cpp` `itemRequest` | Missing |  | `SMSG_NPC_COMMAND`, `CMSG_NPC_STR_RESPONSE` |
| Script commands to the window | Closing the dialog or clearing the text on the server's order. | `net/tmwa/npchandler.cpp` (`SMSG_NPC_COMMAND`) | Done | Close and clear. | `SMSG_NPC_COMMAND` |
| Shops | First it asks buy or sell; then a list with a slider and "Max" according to the coins; selling asks for confirmation. | `gui/buyselldialog.cpp`, `buydialog.cpp`, `selldialog.cpp`; `net/tmwa/buysellhandler.cpp` | Done | One window with tabs and the total on the button. | `SMSG_NPC_BUY_SELL_CHOICE`, `SMSG_NPC_BUY`, `SMSG_NPC_SELL`, `CMSG_NPC_BUY_REQUEST`, `CMSG_NPC_SELL_REQUEST` |
| Colors and links in the text | It paints the `##0` to `##9` colors and `##B` bold of a line, draws a line of `---` as a separator, writes the key of `###keyName;`, and shows a link `@@id\|label@@` by its label or by the item's name, which can be clicked. The same in the quest details and the chat; not in speech bubbles (codes removed) nor in the list of a choice (shown as written). | `gui/widgets/browserbox.cpp` `addRow`, `layoutTextRow`, `replaceKeys`; `resources/theme.cpp` `getColorIdForChar`; `gui/npcdialog.cpp`; `being.cpp` `setSpeech` | Partial | Painted in a dialog's lines and a quest's text, each color a theme variable; a link is its label or name as text, not something to tap; taken out of a script's chat lines and bubbles, announcements and options as the Mana client reads them, and of what a player typed only color codes and item links. Not the chat colors by letter (`##H`, `##C`…). | — |

## Map

| Feature | What the Mana client does | Its code | Status | Here | Packets |
|---|---|---|---|---|---|
| Layers | Layers under the beings, the `Fringe` layer mixed with them by rows, and layers on top; collision apart. | `resources/mapreader.cpp`; `map.cpp` `Map::draw` | Done |  | — |
| Animated tiles | The tiles with `<animation>` in their tileset change frame. | `mapreader.cpp`; `map.cpp` `Map::update` | Done |  | — |
| Ambient layers | Images that slide over or under the map (fog, clouds) with parallax. | `resources/ambientlayer.cpp`; `map.cpp` `initializeAmbientLayers` | Partial | The same, by mask too; no setting of how many to draw. | — |
| Map particles | `PARTICLE_EFFECT` objects of the map (smoke, fireflies) and a marker on each `WARP` portal. | `mapreader.cpp`; `particleengine.cpp`; `particle.cpp` | Done | Effect objects and a marker on each portal; no setting to turn them off. | — |
| Music | Each map names its music; on a map change it does a 1 s fade. | `game.cpp` `changeMap`; `sound.cpp` `fadeOutAndPlayMusic` | Done | Paused while the page is hidden. | — |
| Ambient sound | None found apart from the music (unconfirmed). | `sound.cpp` | — | None found in the Mana client apart from the music (unconfirmed). | — |
| Layers by mask | The server turns on or off layers marked with `Mask`. | `playerhandler.cpp` (`SMSG_MAP_MASK`); `map.cpp` `setMask` | Done |  | `SMSG_MAP_MASK` |
| Map change | Clears beings and particles, loads the new map, changes the music and notifies the server. | `playerhandler.cpp` (`SMSG_PLAYER_WARP`); `game.cpp` `changeMap` | Done |  | `SMSG_PLAYER_WARP`, `CMSG_MAP_LOADED` |

## Login

| Feature | What the Mana client does | Its code | Status | Here | Packets |
|---|---|---|---|---|---|
| Server list | Downloads a public list, shows the state of each one and lets you add your own. | `gui/serverdialog.cpp` | Partial | The deployment lists the servers of its game (`servers` in `/config.json`); the login screen offers them when there are several, remembers the last one chosen and shows whether each one answers. No public list and no server added by the player: a browser reaches a server only through a bridge the deployment set up. | `CMSG_SERVER_VERSION_REQUEST`, `SMSG_SERVER_VERSION_RESPONSE` |
| World choice | Lists the char servers the login server answers with and enters the one chosen. | `gui/worldselectdialog.cpp`; `net/tmwa/loginhandler.cpp` | Done | The game world choice, only when there are several: name and players of each; the session stays on the one chosen. | `SMSG_LOGIN_DATA` |
| Logging in and registering | Username and password, "remember username"; registration is another window (password twice, sex). Changing the password and deleting the account. | `gui/logindialog.cpp`, `register.cpp`, `changepassworddialog.cpp`; `net/tmwa/loginhandler.cpp` | Partial | One form for both, which remembers the username, and the password change in the character selection. No deleting the account. | `CMSG_LOGIN_REGISTER`, `SMSG_LOGIN_DATA`, `SMSG_LOGIN_ERROR`, `CMSG_CHAR_PASSWORD_CHANGE` |
| Several characters | 9 slots: choose, create, delete (with confirmation). | `gui/charselectdialog.cpp`; `net/tmwa/charserverhandler.cpp` | Done |  | `SMSG_CHAR_LOGIN`, `CMSG_CHAR_SELECT`, `CMSG_CHAR_DELETE` |
| Creating a character | Name, hair style, hair color and distribution of 30 points among six stats (1 to 9), with a preview. | `gui/charcreatedialog.cpp`; `charserverhandler.cpp` `setCharCreateDialog` | Partial | Name, hair style and hair color with a preview. The stats are the game file's `startingStats`, not distributed by the player. | `CMSG_CHAR_CREATE` |
| Updates and news | The server says where to download from; it shows `news.txt`, downloads the `.zip` files with verification and enables "Play". | `gui/updaterwindow.cpp`; `net/download.cpp` | Partial | Nothing to download first: it asks for each file when it needs it. The news is shown in the news notice, before the characters, only when it changed since the browser last showed it, and again from a "News" link; it is read from the game's news file or else from `news.txt` at the update host, when that site lets a page read it. Links ask before opening, `http` and `https` only | `SMSG_UPDATE_HOST` |

## Death and return

| Feature | What the Mana client does | Its code | Status | Here | Packets |
|---|---|---|---|---|---|
| Dying and coming back | At 0 HP: it shakes the screen and shows one of 27 phrases; on accepting it asks to respawn and closes the menus and the NPC dialogs. While dead it does not move. | `net/tmwa/playerhandler.cpp` (`deathListener`, `randomDeathMessage`, `respawn`) | Done | The camera shake and the death card: one phrase and "Respawn" on a small card that leaves the map in view; in a party it asks first. Dead, the player chats, shows emotes and opens its windows; what the server refuses the dead is not sent, and no trade is made. | `CMSG_PLAYER_REBOOT`, `SMSG_PLAYER_WARP` |
| Other fallen beings | `dead` animation until they revive. A dead player keeps its name; its speech is still drawn over where its head was. | `beinghandler.cpp` (`SMSG_BEING_REMOVE`, `SMSG_BEING_RESURRECT`); `being.cpp` `drawSpeech` | Done | And more: a dead player's name stays and its speech bubbles go right above the lying body; the party list and window say which member is dead. | The same |

## Error messages and reconnection

| Feature | What the Mana client does | Its code | Status | Here | Packets |
|---|---|---|---|---|---|
| Errors on login | One text per code: username, password, banned, old client, server full, name taken. | `net/tmwa/loginhandler.cpp`; `charserverhandler.cpp` | Done | It retries by itself when the server says "busy". | `SMSG_LOGIN_ERROR`, `SMSG_CHAR_LOGIN_ERROR`, `SMSG_CONNECTION_PROBLEM` |
| Kick during play | It says why: another session with the same account, duplicate login, speed cheat. | `net/tmwa/generalhandler.cpp` | Done | Another session taking the account is said and not retried; other codes start a reconnection. | `SMSG_CONNECTION_PROBLEM` |
| Lost connection | Error dialog and return to the server screen. It does not reconnect by itself. | `game.cpp` `Game::logic`; `generalhandler.cpp` | Done | And more: it notices a silent connection and reconnects by itself (features.md, "Losing the connection"). | `CMSG_MAP_PING`, `SMSG_SERVER_PING` |
| Rejected actions | A text of its own for each rejection: use, equip, unequip, buy, sell, trade, skill, "put on arrows first", overweight when passing half. | `inventoryhandler.cpp`; `buysellhandler.cpp`; `abilityhandler.cpp`; `playerhandler.cpp` | Partial | Use, equip, shop, trade, arrows and overweight. No skills. | `SMSG_PLAYER_ARROW_MESSAGE`, `SMSG_PLAYER_STAT_UPDATE_1` (weight), `SMSG_SKILL_FAILED` |
| Map that does not load | Dialog with the file name. | `game.cpp` `changeMap` | Done |  | — |

## What manantial does and the Mana client does not

- **Designed for the finger.** Touch areas of at least 44 points even if the sprite is small; system text fields
  (the phone keyboard comes up by itself); large panels at the bottom. The Mana client has no touch mode.
- **It walks before acting.** It goes to the NPC before talking to it and chases the monster that moves away; the
  Mana client sends the request from wherever it is and stops attacking if the monster leaves the range.
- **Tap on a blocked tile.** If the tapped tile cannot be stepped on, it goes to the nearest free one.
- **Long paths.** It splits the route into stretches of 40 steps and chains them.
- **Login in one step.** Creating an account, creating a character and logging in with a single form, with an
  automatic retry.
- **Shop in one window** with tabs, the total on the button and a notice of how much is missing; in the Mana
  client it is three dialogs.
- **What an NPC gives, inside the dialog.** What an NPC hands over is listed in the same window where it speaks.
- **Minimap without prepared art.** It draws it from the map itself; the Mana client needs an image per map.
- **The whole party on the minimap.** Also the members out of sight, from the places the server sends and the
  Mana client reads and draws nowhere.
- **A death that leaves the game in view.** A small card instead of a dialog over the game: the map, the chat
  and the windows go on, and in a party the respawn asks first.
- **Nothing to install or update.** It runs in the browser, it can be installed as an app and it asks for each
  file when it needs it.
- **Coming back by itself.** It notices a lost or silent connection and reconnects, waiting out the earlier
  session.
- **PvP told to the player.** It handles the server's PvP map and PvP channel packets and offers "Attack" only
  where the server would allow the blow.
- **A defended trade.** It guards its player in the odd cases of the server's trade.
- **Remote diagnosis.** It sends errors and login steps to the development server.

## Not in either

- **Following another player.** The Mana client has no command, key or menu option for it.
- **Splitting a stack in the bag.** It does not exist in the Mana client nor in the protocol.
- **Guilds.** They are not in the server.
- **Server-side ignoring.** tmwAthena has none (`clif_parse_Wis` delivers every whisper; code 2 of
  `SMSG_WHISPER_RESPONSE` is never sent): ignoring is the client's.

## Unconfirmed

- How often the monster HP bar refreshes in the Mana client in practice: it comes from reading both sides (the
  server sends the HP only in the being packets), not from watching it run.
- Whether the Mana client's Social window shows the HP and position of party members (it stores the HP on
  receiving `SMSG_PARTY_UPDATE_HP`; where it draws it was not read).
- That the Mana client has no per-map ambient sound besides the music: it was not found in `sound.cpp`, but a
  particle file could carry sound.
- How many lines the history of the Mana client's chat field keeps.
- The detail of the Mana client's skills, item card and outfits windows: they are described by their texts and
  by the packet flow, without reading each function.
- The attack animations of bow and spear in manantial.
- The times in seconds of the Mana client's floating texts: they were computed from the particle's life (200
  steps of 10 ms) without measuring them.
