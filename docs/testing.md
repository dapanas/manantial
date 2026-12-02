# Testing

Everything here uses only the Python 3 standard library; the automated tests also need a headless Chromium that
speaks the DevTools protocol.

## Tools

All in `tools/`:

| Tool | What it does |
|---|---|
| `serve.py` | Development file server (`--no-trade` turns trading off in the client; `--servers FILE` gives the page a list of servers, see [Deploying](deploying.md#several-servers)): what the page uses at run time (pages, style sheet, manifest, `js/` and `languages/`; not `tools/`, `docs/`, the `.md` files nor anything else of the folder), its `LICENSE` and `CREDITS.md` (the only documents it serves); the game's client data (`--data DIR`, one or more), the game's own files (`--game DIR`), the WebSocket pass-through to the bridge (`--bridge IP:PORT`) and its log (`--verbose`, `--log`), the item index (with each item's facts, its weapon sounds and its replacements) and the diagnostics log. Files are also served in parts (`Range`, one range of bytes: `206`, or `416` past the end; a range it cannot read gets the whole file), which Safari's media elements need to play music; sounds go out as `audio/ogg`, `audio/mp4` (`.m4a`) or `audio/mpeg`. The pages are served with their references to the client's code, style sheet and languages rewritten to versioned addresses (`v/<version>/…`, kept for good) and the client version in them, which `version` answers (never kept); see [Deploying](deploying.md#updates-and-the-browsers-cache). Every rule looks at the request's path once normalised (percent-decoded, `.`, `..` and doubled slashes resolved); a target that is not an absolute path, or holds a NUL, a control character or a backslash, gets `400`. A connection silent, or stalled on one write of 64 KiB, for 60 s is dropped (about 1 KiB/s, below a phone on a poor 2G link). `validate.py` starts it on a free local port and checks these rules, `Range` and `Content-Length` with crafted values, and, the versioned addresses (in a client folder of its own: the page rewritten, `version`, what is kept for good and what is asked again, `304` on the page only while its version holds, a file changed seen without a restart), and, with a server list and two stand-in bridges, that a WebSocket connection reaches only the bridge of the server its path numbers and only for that server's game host; and the pass-through log: a line asked and a line closed for each connection, numbered once, with its request number and its bytes, a bridge that cannot be reached said so, and nothing without `--verbose` or `--log` |
| `packets.py [--check]` | Generates `js/packets.js` from the server's `tools/protocol.py` (variable `TMWA_PROTOCOL_PY`) |
| `validate.py [--forbid WORD] [--forbid-file FILE] [--theme FILE]` | Module syntax, packet table up to date, complete languages, that no file of the repository names a game (each `--forbid` word, ignoring case, in pages, modules, languages, tools, documents, README, glossary and credits: a game that uses the client passes its own names), the theme's rules (see [Theme](theme.md)), the license header of every code file (see [Deploying](deploying.md#license)), and the file server (`serve.py`: started on a free local port, see its row) |
| `smoke_test.py` | Automated test with a verdict: plays a real session in headless Chromium (log in, walk by finger and by keyboard, windows, sit, the smooth camera (it trails a walk and ends on the player, jumps on a map change, stays inside the map, is glued with its switch off, which is kept and follows the device's reduced motion until chosen) and the camera shake on a death fed, the death card (a death fed: the card instead of an overlay, nothing sent that the server refuses the dead, also by a tap on an NPC, the chat, the windows, the bag's items unavailable, the respawn at one tap and asked first in a party, a dead party member marked, and no longer once it moved; a trade between the two players cancelled by the death, with both bags as they began) ; the HUD's bars (HP, MP and experience against the status window's numbers; stat updates fed: MP down, up, past its maximum and with a maximum of 0, experience gained, a level-up, a next level of 0; no number on the two thin bars; the server's own MP at the login and after a reconnection; the card clear of the HUD on a phone, sideways, on a computer and with the party list); every window made as tall as a game's can be, the chat and the enlarged minimap over the cards, on a phone, sideways and on a computer) and what the second player shows of a player held dead (its name, its speech bubble), party members on the minimap (fed: in sight, out of sight, leaving, a map change; and between the two players), particles, chat, chat tabs (a whisper to its partner's tab only, marked unread, over the map too; the open tab deciding the recipient; `/help` answered in a whisper tab, opening none; a line of a whisper tab closed held once, said by the chat note right above the field, still there after a notice would have gone and gone once the player types; a player named General marked as a whisper tab; the setting that keeps whispers, off and on; storage that throws; a line said nearby marking the general tab, and its line tapped opening that player's tab; `[` and `]` going round, typed in the field, with Alt as on a German Mac without an emote, and opening the chat; a tab closed with its lines and opened again by the next whisper; many tabs of long names scrolling sideways with a marked tab out of view marking the strip's edge, and the chat window on a phone, sideways and on a computer; the second player's page loaded again bringing back its whisper tab and lines, and never a tab of the first player's account), item links (`[Name]` typed in another case becoming a link through the server, an unknown name as written; the other player's tap on it opening the item card, read only, with the bag's facts; a whisper with a link; the bag's "Show in chat"; a line too long with its links not sent and kept in the field; map lines and whispers at the byte limits of the chat_maxline the client follows (227 and 253 with 255, 484 with 512: sent; one byte more: not); Escape from the chat field closing the card only; and, fed, a player's chat line painted in the chat's colors with an item's and a monster's link, the monster card drawn, the links of a dialog and of a quest's text; the card with long texts on a phone, sideways and on a computer), recalling typed lines, completing names, ignoring a player, emotes, character creation, the password of a new account, the keys of a computer, dialog, an NPC of several sprites, text codes (`--painter NPC@x,y --painter-item ID`: an NPC's lines drawn run by run in the colors of their theme variables, bold, a separator, an item's and a key's name, a variable changed while the dialog shows, a prompt's answer with a code and a tag said back as text, and no element in the dialog's text but the client's own), text codes elsewhere (fed: an NPC's line, its speech bubble and an announcement without their codes; a player's line, bubble and whisper, which keep "##" on its own; a quest's text painted in the quests window, its link in the link color), prompts, the dialog and the shop by keyboard, shop (a double tap on "Buy 2" and on "Sell 2" asking once, the amount back to 1 and the button on after each; a click on a computer keeping the focus on the button while it waits and after; with the server's answer held back, the button saying "Buying…" or "Selling…", disabled and busy, a tap and Enter sending nothing and the button back after 5 s; the held answer given late not releasing the purchase asked after it, nor changing the amount of the shop opened again; the pending button whole and on top on a phone, sideways and on a computer; the bag as it began), what an item does, shortcut bar, twelve shortcuts (on a computer the twelve places filled in one row with their keys and `=` used, a thirteenth put on the first place chosen and the first put back by the key 1; sideways the twelve; upright the first five, the rest kept, and the place choice offering only those five), the place choice (Enter on the first place of a choice begun by a tap; a filled place heard as to be replaced; the screen turned to a phone meanwhile, offering five places and the key 7 choosing none; the bag's "Add shortcut": the bag aside, the five places of a phone and the line naming the item, a tap on the fourth, the bag back with the item selected; Cancel, a tap on the map that walks nowhere and Escape putting nothing; a spell written put in a filled place, the skills window back; on a computer the twelve places, the focus on the first, the key 7, the focus back on the bag's button), dragging by finger (on a tablet, 1024 x 768 with touch: the bag opened beside the equipment window by the window's "Bag", a finger that moves at once lifting nothing, slow taps (420 ms) selecting an item and opening the shirt's item card, a hold dragging the shirt out of its box and back from the bag, and onto the sixth place of the bar, which shows its twelve places meanwhile; a narrow phone lifting nothing after a hold; with a mouse onto the third place), the equipment window (`--outfitter NPC@x,y --outfitter-items KEY=ID,...`, against the server: the eleven boxes, an empty box's choice listing what fits and equipping it, the two-handed bow faded in the shield's box, the card's Unequip deaf as it opens, two quick taps on Equip asking once, a refusal fed naming the item, the empty boxes' names whole in Spanish and English and the window at 320 px, the bag beside the window on a computer and in its place sideways, gone on turning to a narrow phone, ammunition equipped from its box with its amount and unequipped from its item card, every other slot filled, a shield's choice with nothing that fits; long names and a window as tall as each screen allows on a phone, sideways and on a computer; on a computer `F4`, the bag beside it, a dagger dragged in equipped and dragged out unequipped), outfits (one made of what is worn, one of items added, each outfit key waiting the client's 350 ms after the answers of the one before; Right Ctrl over a dialog and a Right Ctrl let go unseen putting nothing on; a card of the outfit before closed on showing another; an outfit of which nothing is carried said so; put on by its button with Unequip first, by Right Ctrl + `1` and `2`, without Unequip first; an empty one by Right Ctrl + Backspace sending nothing, nothing from the chat field; the numbers going round; an item taken out by its card; the three screens; kept for the account and server only, back after a reload), equipment glows (with the second player: a necklace's glow on the other player and a hat's on the local player, seen by both; the necklace's effect, which never ends by itself, ended by unequipping), the storage (`--storage-chest NPC@x,y`, `--banker NPC@x,y --unstorable-item ID`: opened by a chest and from a banker's dialog, which waits behind and goes on, or closed first; one item, a part and all stored and retrieved, an equipped one too; the search; the item no storage takes, refused in the client's words and not asked again; closed by its button and by Escape, no walk sent meanwhile; the connection lost with it open; and, fed: lists held until the status, hostile lists and amounts, a full storage and a full stack not asked of the server, a retrieve refused, a status on its way when the player closes, answers that take long (no second move of a slot, no tap right after the lists flow anew), a server's line in other words, the amount written, a dialog behind the window that takes no key, what 500 slots cost to draw and to change, a trade request and a party invitation behind the window, 500 slots on a phone, sideways and on a computer, the server's close, a map change, a death that closes the window telling the server and the player, a storage opened for a dead player closed unseen, closes told one after another going out apart, an unanswered close told once more, a dialog that comes unasked or in the place of a storage the server closed taking no tap for a moment, and a dialog covered by a death that a resurrection shows again and a respawn ends; the bag and the storage end as they began, and what a failed run left stored is retrieved by the next), skills and magic (`--teacher NPC@x,y`, for real: the skills window with the teacher's skills in the tabs of the test world's `skills.xml` and of a file it includes, a focus skill raised twice with the points going down by its level (a double tap raising once), the description of the level reached, the raise off for want of points, the focus marked while active, the job level, job experience and skill points in the status window, the job level in the skills window and the raise saying its cost (also while off for want of points), the tabs in one row in Spanish with a game's longer names of the sets, the last scrolled into view, the rows gone with an empty list and with the skills taken away, `F5`, on a phone, sideways and on a computer, made tall and with long texts; a spell typed, refused by the script without magic, then spending MP with its cooldown on and never in the chat; spell shortcuts from `invokeCmd` and from a line written, cast on the NPC picked with `N` and on nobody without a target, two quick taps sending one line, a line with `/` refused; a fake player picked by its player menu, marked as the target, its name of two spaces sent as written and a line too long with it not sent; with the second player, a spell cast on the player whose menu was opened; an attack spell's weapon, icon and reach, a fake monster attacked from 4 tiles without a step and followed only to 4, one tile nearer when the server says it is out of the line of fire, and with the fists from beside it; its missiles hurting a summoned monster, and the weapon back after its charges; without `skills.xml` the fallback skill "basic"; and, fed, skill failures of several kinds and reasons in words and a skill's blow), fight (and the experience of the kill on the HUD's bar), why a pick-up failed, arrows and overweight, the kinds of damage text, missiles (an arrow that flies, turns with its flight and lands, the cost of ten in flight, none started by blows that come while no frame runs, and the cap on what blows start), monster attacks (fed blows of base monsters: the V0id Soldier's `attack_bow` and arrow; Mister Prickel's `attack`, not its sprite's `attack_distance`; the Fire Goblin's fire breath turned to each of the four sides it faces; each back to standing after; a Maggot given an attack action its sprite lacks, drawn as its attack, standing again and turning when told, and an attack effect without a lifetime that still ends; Brainblow's hit and critical hit effects; each part `SKIP` where the client data lacks its monster, attributes or files; with `--screenshots`, pictures of them), animated tiles (water of a base map drawn through `viewMap`, what a frame costs there, and the kept chunks matching its tiles painted one by one after animating), wide tiles (a base map's 64 px tile in a chunk's last column shown whole), map effects (the fires and portal marker of a base map near the player spawning, those far off idle, gone on going back, and what a frame costs), layer masks (a base map's carpet shown and taken away by a fed `SMSG_MAP_MASK`), covered beings (a player only this client sees under a base map's roof: its pixels on screen at 30 % over the roof's, none hidden; a monster of one sprite there; a player behind a wall of the fringe layer; none drawn again under the open sky, nor under a roof a mask hides; what the covered beings cost a frame, with thirteen and with forty-one under the roof, put together in two rows), a map only viewed (a copy of the map played drawn by `viewMap`: a tap and a key send no walk meanwhile, and a lost connection forgets it), the map's memory (the view walked over the whole map played one tile a frame: chunks kept within the budget, how many and their pixels, the worst frame, and the chunks painted again matching the tiles, also a base map's water), ambient layers (a base map's clouds sliding, and the overlays a script shows by mask: one shown, and what a frame costs with none, one and three, and nothing of those maps kept once back; these six steps say `SKIP` where the client data has no base map), fighting between players (fed: a PvP map and channels, the PvP sign and the other's channel in the player menu, an attack on its way stopped when PvP ends; with the second player, against the server, `@pvp`; `@pvp` then a lost connection takes the sign away), a real map change through a portal and back (`--portal X,Y` and `--portal-back X,Y`: no missile of the old map keeps flying, the new map's effects start, the PvP sign of `@pvp` comes back on each map; and, between the two, map changes fed in the same tick as a mask or a death, which land on the new map, one within a map starting at mask 1), status effects (icons, messages, sound, particles, and the overweight notice said once, also not again coming down from nine tenths), logging out while a status effect's particle loads (no error), an administrator's name, names of beings side by side stacked, the hover card on a computer (also put away by a window opened by key over the pointer and by a touch; and the player menu's facts, a second tap right after it opens pressing nothing, and a refused pick-up's item on a phone, named only when the refusal can be tied to it), the neutral look without the game's theme (`?theme=none`: defaults, none of the theme's colors, contrast, also of the ten text code colors) and a theme variable reaching the canvas, replacements between pieces, turning without walking, announcements and the message of the day, a stall, changes of the screen, losing the connection and coming back, sound, the sound fallback (a browser made to answer that it cannot play Ogg Vorbis, one whose Oggs fail to decode (one file asked for in the fallback with the session kept on Ogg, then a second that switches it), and one that plays neither: which file is asked for, how it is served and the settings window's note; skipped if the game names no `soundFallback`; the headless Chromium has no AAC decoder, so for `.m4a` it checks the request and not the decoding), the settings window, the license notice (also opened before the game file arrives, with the credits failing to load once), losing the connection while a login waits to try another password and going to the login screen (nothing more is sent), held connections (the second account's page opened through a stand-in in front of the file server, which holds the first handshake of a login's char connection and of its map connection for 20 s, or until the browser gives it up and then lets it through, as a phone's held handshakes reached the bridge: the login reaches the game within 10 s with each connection opened again by the client and told in `heldConnections()`; then the connection lost and the reconnection's login connection held: back at its first attempt; then every char handshake held: the login fails in words at about 12 s, with one connection opened again and no more), changing the password and back (with a refused change after an answered one: both untested passwords kept), one server (no server choice, no connection opened on the login screen), the server list (`--servers-url`, a second file server that lists a server where nothing listens and the world's own: the server choice above the user, one server check each, online and not answering, none on a timer, the choice by touch and by the arrow keys, remembered after a reload, "Check again", a login that fails in words on the silent one and works on the other, whose data folder and bridge every connection of the session uses, a reconnection's too, and the pass-through refusing what the list does not name), the client version (only with `--client-folder DIR`, the folder the page is served from, which the step changes: it gives `js/main.js` new times of change, as an update does, and puts the first back; without the option it says `SKIP`, so a run against a game in front of players never touches its files by accident; `test-world/smoke.sh` gives the repository's own folder; `tools/smoke_test.py` run by hand does not: a fresh page and every module on versioned addresses kept for good, none by a plain address, the page asked again; a version check answered by the test with a version never served reloading the login screen once, and the same page coming back not reloaded again; a password typed on the login screen, without the focus, keeping the page; the login screen as filled reloading into the new version; with `--creation-user`, the account's characters keeping the page and the login screen after them reloading; in the game, with checks every half second, the new version card deaf to a tap as it shows, clear of the HUD on a phone, sideways and on a computer, gone when the page's own version is served again, "Later" putting it away until another version, no reload by itself; then another version found as the connection is lost with the network down: the card over the overlay and taking a tap on the three screens, with a longer text clear of the overlay's lines and buttons, the overlay's text made taller than the screen reachable by scrolling, "Later" leaving the reconnection to bring the player back; the card coming over an overlay already shown leaving its "Try now" deaf for a moment; over another overlay (a map that fails to load) with a trade request's card shown, the card alone over the overlay on the three screens, and "Reload" tapped there loading the page and its modules in the newest version, and the login again), the game world choice (two game worlds fed in the login answer: names and players, the second entered with the keys, kept through a reconnection and a change of character, the way back, a tap)), reading the game only through `window.webClient` (see [the test API](test-api.md)). `--account-prefix` is required: every account given must start with it, or the test refuses to start (it logs in with them, creates characters and deletes some). With `--second-user` a second account plays in a second tab (created from the login screen the first time): the two players must see each other, see each other sit, hear each other, whisper, ignore each other, see each other's emotes, find the other busy while a script holds its storage open, and trade (a request declined, an item and coins traded with a change after a confirmation, a trade cancelled halfway, and everything given back, so both bags and coins end as they began; then the odd cases: an answer that is not the asked player's, a request that replaces one's own, a trade the server ends half way and the trades after it, two items offered at once and a request too soon, and the offer frozen from the tap on "Confirm") and make a party (inviting from the player menu creates it, with experience shared and items not; the party invitation declined, then `/party` and accepted; members, leader and sharing on both sides; the other's name in the party color and its HP in the party list, clear of a trade request's card; party chat from the party tab and by `/p`, never as map chat and only in the party tab; a lost connection, the party told again and the chat still writing to it; the party window, both sharing switches tapped at once, the leader's only, a kick asked first; a line typed for the party not said to everyone once its player is kicked; two invitations in a row both answered by the server; inviting with an invitation waiting, which declines it first; an ignored player's invitation from out of sight, sent as a client that invites whom it cannot see would; leaving; both end in no party, and the step leaves any party at its start too); without it those steps say `SKIP`. Two more party steps need no second player: they feed the server's packets while the client's own party packets are lost on the way (a creation never answered and one refused for want of a skill; a party name refused five times, at least 2 s apart, and then asked of the player; the sharing asked for and the invitation sent once the party exists, experience sharing refused, each answer to an invitation, a leave never answered, the kick's question gone with the window, another character of a member's account not taken for the member; invitations of an ignored player in sight and by the name the server gives, one declined and ignored from its card, one without a name, none shown right after a decline, one left unanswered, one that cannot be accepted while in a party; and a party of nine: the party list's four rows and "+n more", clear of a two-line trade request, who is offline or on another map, the party window kept through an HP told, `F11`, also cancelled from the chat field, a member's line and an ignored member's, a member leaving, a lost connection that forgets the party). The client's own waits for a party (30 s for an invitation, 5 s for a creation) are shortened for these through `setPartyWaits`. With `--creation-user` an account that is kept without a character goes through the character creation screen in another tab (look, a name that is taken, entering the game); the test deletes its character through the char server before and after, so give it an account of its own. The `several characters` step uses the same account, which must be empty at its start: it creates two characters named for that run, changes character from the settings, loses the connection and comes back with the second, enters with each from the selection, deletes the second after typing its name, and at the end deletes only what it created. The shortcut bar step uses up one usable item of the shopkeeper's and buys it back, so every run costs the main account that item's price. `--list`, `--only STEP`, `--group NAME`, `--skip STEP` and `--log FILE` are described [below](#running-a-part-of-it). With `--announcer NPC@x,y` the announcements of the `server notices` step are sent by the server, through a test NPC whose script calls `announce` (first option signed with its name, second unsigned); while the server has not loaded that NPC the step feeds them as packets and says `SKIP`. Each PASS, FAIL and SKIP line says how many seconds its step took |
| `test-world/ci.sh` | The smoke test from nothing: fetches and builds the server, the bridge and the data at fixed commits, starts the test world and runs the test ([below](#on-a-machine-with-nothing)) |
| `phone_probe.py` | Keeps the page open in headless Chromium, as a touch phone, and takes orders: tap, capture, evaluate JavaScript |
| `capture_page.py` | Captures any page at any requested screen size, in its own container |
| `cdp.py` | Minimal client of Chromium's debugging protocol, used by the two tools above |

## The checks that need no server

```
python3 tools/validate.py
```

It checks the modules' syntax, the languages, the theme rules, the license headers and the file server. With
`TMWA_PROTOCOL_PY` pointing at tmwAthena's `tools/protocol.py` it also checks that `js/packets.js` is up to date;
without it, it says so and goes on.

## The smoke test and the test world

`tools/smoke_test.py` plays a real session and gives a verdict per step. Everything it needs to know about the
world it plays in comes as arguments (which account, where each test NPC stands, where a portal is), so the same
test runs against any game that has NPCs of those kinds.

The repository carries a world made for it, [`test-world/`](../test-world/README.md):
two small maps drawn with the tilesets of The Mana World's client data, test NPCs (one that talks, one drawn
with several sprites, one that asks for a number and a text and opens a shop, a shopkeeper, one that summons a
monster, one that announces, one whose lines carry text codes, one that lends equipment for every slot, and
those of the storage, the gender and the skills), a corner with monsters, a portal between the two maps and a script that gives a
new character the coins and items the steps use. It has no art nor XML of its own.

- `test-world/world.json` is its single source: maps, starting tile, NPCs, portals.
- `test-world/generate.py` writes the maps and the NPC scripts from it (`--check` only compares).
- `test-world/install.sh --serverdata DIR --target DIR` puts the world together for a tmwAthena server from a
  clone of the server data, without touching that clone.
- `test-world/smoke.sh` runs the smoke test with the arguments of `world.json` and the accounts `bot1`, `bot2`
  and `bot3`, which the first run creates.

The `server list` step needs a second file server that lists two servers (`install.sh` writes the list,
`servers.json`; `SMOKE_SERVERS_URL` says where it answers); without it the step says `SKIP`. The `game worlds`
step needs nothing more: the test world has one char server, so the step feeds the login answer
(`feedGameWorlds`) instead of running a second one.

What it supposes, and the commands to start the three servers, the bridge and the file server, are in
[`test-world/README.md`](../test-world/README.md).

The full test takes about 15 minutes on a Raspberry Pi 5 (109 steps against the test world). It waits
for what it can observe; the seconds it still counts are a pace the server enforces without a word (one login
every 5 s per address, a trade request, a party creation or a party invitation every 2 s, a chat line, a click on an NPC, sitting, an emote, `@pvp`), the
proof that something does not happen, a time the client itself takes, or the measure of a frame's cost. The
docstring of `tools/smoke_test.py` has the list.

### Running a part of it

```
test-world/smoke.sh --list                        # the steps, their groups and what each needs; starts nothing
test-world/smoke.sh --group chat                  # the steps of a group
test-world/smoke.sh --group trade --group items   # of several
test-world/smoke.sh --only whisper --only sit     # steps by name
test-world/smoke.sh --skip "password change"      # everything but one step
test-world/smoke.sh --group map --log /tmp/map.log
```

- A run of a part is those steps in their usual order, the group `core` (`page`, `login` and, last, `health`) and
  every step one of them needs: a step the second player takes part in brings the `second player` step with it,
  and a `NOTE` line says so. The second player's tab closes after the last step of the run that it takes part in.
- `--skip` refuses to leave out a step that another step of the run needs, and `page` and `login`.
- A step belongs to one or more groups:

| Group | What it covers | Run it after changing |
|---|---|---|
| `core` | The page, the login and the last look at the session (always run) | |
| `walking` | Walking by touch and by key, sitting, turning, a stall while walking, the smooth camera | The path, the walk, the camera, touches on the map |
| `keys` | Everything played with the keys of a computer | The keyboard: a key's action, the keys window, what is left to the browser |
| `windows` | Bag, status, quests, settings, license notice, hover card, changes of the screen, the death card, the HUD's bars | A window, the HUD's layout, the style sheet, the canvas's size, the cards over the map |
| `notices` | Notices of refusals, announcements, the message of the day | Notices, announcements, a text of a refusal |
| `effects` | Effects, status effects, floating text, missiles | Particles, the effects' data, status icons |
| `map` | Tiles, chunks, masks, covered beings, map effects, ambient layers, a map change, the smooth camera and the camera shake | The map's reading or drawing, chunks, a map change, the camera |
| `beings` | Names, sprites, replacements, covered beings, the hover card, catalog files that include others | How a being is drawn: sprites, dyes, names, equipment shown |
| `attacking` | The fight, PvP, missiles, floating text | Targets, attacking, PvP, what a blow shows |
| `gender` | Players of each gender in view and what each wears; what the server tells the local player about itself; its own gender changed by an NPC, kept through the character selection and a reconnection | Which body, hair or piece a gender gets; the local player's look |
| `players` | The second player: seeing each other, sitting, turning, PvP between the two | What one player sees of another |
| `chat` | Chat, whispers, chat tabs and kept whispers, the online list, commands, typed lines, completion, ignored players, emotes, item links | The chat window, its tabs, its commands, emotes, item links and the item card |
| `trade` | Trades between the two players | The trade window, `trade.js`, trade packets |
| `party` | Parties: between the two players, and fed; party members on the minimap; the respawn's question and the dead member's mark | `party.js`, the party list and window, the party invitation, party chat, party packets, the minimap's dots |
| `characters` | Character creation and several characters on an account | The character selection and creation screens, the char server's part of the session |
| `account` | Logging in and out, a new account's password, the password change | The login screen, `session.js`, passwords |
| `dialog` | Dialogs with NPCs: lines, text codes, prompts, choices, by touch and by key | Dialogs, prompts, choices, `js/text-codes.js` |
| `items` | Shops, item facts, the shortcut bar, refused pick-ups, the storage | The bag, shops, the shortcut bar, the item index |
| `storage` | The storage: against the server, fed, and with the second player's trade request | `storage.js`, the storage window, storage packets, what closes a window without the server's word |
| `sound` | Sound effects, music, the unlock, the sound fallback, the settings' switches | `audio.js`, sounds of effects and fights, the sound settings |
| `connection` | Lost connections and reconnections, held connections | `reconnection.js`, `net.js`, the bridge, the pass-through, coming back to the page |
| `theme` | The neutral look, the theme reaching the canvas, changes of the screen | `style.css`, `theme.js`, a theme variable |
| `news` | The news notice at a login (new, read already, changed), the link question, reading it again from the settings and the character selection, news files that fail (not there, without end, another kind of file, never coming, markup), the update host's `news.txt` from another origin, a reconnection, the three screens | `js/news.js`, the news notice, the login's steps in `js/session.js`, links in `js/text-codes.js`, `serve.py`'s headers |
| `servers` | One server, the server list and its server checks, the pass-through, the game world choice | `/config.json`'s reading, the server choice, `serve.py`'s server list, the login's choice of a game world |

  A change to the file server, to the packet table or to something every screen uses asks for the whole test.

### One run at a time

Two runs against the same browser or the same world would press keys in each other's tabs and share the test
accounts and the login server's pace. A run locks both (two files in the system's temporary folder, named after
the browser's DevTools port and the world's login server): a second one says who holds the lock and ends at once
with status 2. The lock goes with the process, however it ends, so a run that was killed never blocks the next.

### A run kept in a file

`--log FILE` writes the run to a file as well, written anew each time: the address, when it started, its options
(the passwords are never options: they come in environment variables), the steps chosen, every `PASS`, `FAIL`,
`SKIP` and `NOTE` line with its seconds, the result and when it ended.

### On a machine with nothing

`test-world/ci.sh` does all of it from nothing, on any Linux machine with git, Python 3, g++ 13 or later with
CMake, cargo, and docker (or a Chromium): it fetches the tmwAthena server, the bridge, the server data and the
client data at the commits the test world was tested with (they are written at the top of the script), builds
the first two, assembles the world, starts its three servers, the bridge, two file servers and a headless
Chromium, all on 127.0.0.1, and runs the smoke test.

```sh
test-world/ci.sh run                 # everything: build, data, up, the whole smoke test, down
test-world/ci.sh run --group dialog  # the same with what tools/smoke_test.py takes

test-world/ci.sh build && test-world/ci.sh data   # once
test-world/ci.sh up                               # the world; then, as many times as wanted:
test-world/ci.sh smoke --group news
test-world/ci.sh job session                      # one job of the table
test-world/ci.sh down
```

Everything goes under `CI_ROOT` (`~/.cache/manantial-ci` by default): what was built (`tmwa/`, `bridge/`),
the data, the assembled world with its saved accounts, and `log/` with the servers' logs, `smoke.log` and the
screenshots. Nothing built at the fixed commit is built again, so a second run starts in seconds. The built
server carries `CI_ROOT` inside it: it runs only where it was built for. The ports are tmwAthena's defaults and
those of this page; each can be moved (`CI_LOGIN_PORT`, `CI_WEB_PORT`… at the top of the script) when
something else uses them. `CI_BROWSER` chooses the browser: `docker` (the image the script names), the path of
a Chromium or Chrome, or `none` for one that already listens on `CI_CDP_PORT`. The server is The Mana World's
own tmwAthena, not a game's fork.

**The jobs.** The smoke test can run as several jobs side by side, each with a world of its own, on a
machine that can carry them. The jobs are the table `JOBS` of `test-world/ci.sh`: a name and the groups it runs,
a step of several jobs' groups running in the first only; `test-world/ci.sh steps` lists what each runs, and
`tools/validate.py` fails when a step is in no job or a group does not exist. A new group goes into that table,
in the job that takes least. The script fetches from The Mana World's own git server, which not every hosted
runner reaches: `CI_TMWA_REPO`, `CI_SERVERDATA_REPO`, `CI_CLIENTDATA_REPO` and `CI_MANA_REPO` name other places
holding the same commits.

## Testing without a device

`phone_probe.py` needs a headless Chromium listening on port 9333:

```
docker run -d --name web-client-browser -p 127.0.0.1:9333:9222 --shm-size=1g \
  chromedp/headless-shell:158.0.8127.18 --disable-gpu --window-size=390,844
python3 tools/phone_probe.py serve "http://<address>:8093/?user=<account>" &
python3 tools/phone_probe.py js "window.webClientDebug.world.localPlayer.x"
python3 tools/phone_probe.py screenshot /tmp/screen.png
python3 tools/phone_probe.py quit; docker rm -f web-client-browser
```

The engine is Chrome's and there is no on-screen keyboard nor loudspeaker: it does not replace a test on a real
phone. `--disable-gpu` matters on a small machine: the client draws on a 2D canvas only, which Chromium then
paints on the CPU directly; with an emulated GPU (SwiftShader) each open tab's frames go through software OpenGL.
On a Raspberry Pi 5 the browser then took three of the four cores, a screenshot took 7 to 35 s, and the smoke
test took nearly four times as long.

## When it fails on a device

On a phone or a tablet there is no console in sight. The client sends the development file server what happens
to it (browser errors, connection closes, and one heartbeat per second during the first ten seconds of the
game) and it is recorded in the file given with `--log`, one line per event with the time, the address the page
was requested through (`via=`), a session code and the browser. It also records each step of the login. It is
active only when the server is started with `--log`. It does not record passwords.

`diagnostics.html`, served beside the client, tries several ways of opening the game connection on its own
(different paths, the page's port and the bridge's port) and sends the result to the same log. It helps to tell
a browser or device problem from a game problem.

Known case: Safari 26.3 on an iPad dropped almost every WebSocket connection to the server without sending a
single packet (error 1006 in under 200 ms, with any path and on both ports), while ordinary pages loaded fine
and other browsers on the same device worked; Safari 27.2 no longer did it. In a similar failure: run the diagnostics, try
another browser on the same device and update the system.

The page can be opened through any address of the machine that serves it and everything travels through the same
port: the file server passes WebSocket connections on to the bridge (`bridgeHere` in `/config.json`). The
destination requested from the bridge is always the IP that the game server announces (`gameHost`), which is the
only one the bridge lets through. A connection still opening after 3.5 s is a held connection: the client closes
it and opens one fresh connection by itself, once, with the 8.5 s that are left; one that does not open within
12 seconds in all is given up as lost and the error appears on screen (a server check opens one connection only). With `--log` the file server writes, beside the client's lines, when each handshake
reached it and when each connection ended (the pass-through log, see [Deploying](deploying.md)), which tells a
handshake held before the file server from one held beyond it.

### Key probe

`keys.html`, served beside the client, finds out which keys a desktop browser hands to a page: the F keys, Ctrl
and Alt alone and in chords, and the chords a browser keeps for itself (Ctrl + T, N, W). It asks for one key at
a time, cancels the browser's own action, and records in the same log (`keys got`, `keys missed`, `keys
reloaded on`, `keys reaction`) whether each key arrived and whether the browser reacted anyway. Run it once per
browser and system before assigning a key to an action.
