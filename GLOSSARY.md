# Glossary

manantial is a browser client for games that run on a tmwAthena server with client data in The Mana World's format. The words
below are the ones the code, the documents and the test API use; where tmwAthena or the Mana client already
has a word for something, that word wins.

## Language

### Connection

**Bridge**:
The relay that carries the browser's WebSocket connections to the TCP ports of a server's login, char and map
servers. Each server of the server list names its own.
_Avoid_: proxy, gateway, tunnel

**Pass-through**:
The file server passing a page's WebSocket connections on, as they are, to a server's bridge, so that the page
and the game reach the player through one port. Each one gets a number in the file server's log.
_Avoid_: proxy (that is what the bridge is not called either), forwarding, tunnel

**Held connection**:
A connection to the login, char or map server that is still opening a few seconds after the client asked for it:
its handshake held somewhere on the way (the browser, the network, a server in front), not refused. The client
closes it and opens a fresh one by itself, within the time a connection has to open, and says that the server
did not answer only when that time is up. Nothing travels on a held connection, so the fresh one carries the
same login ids.
_Avoid_: stuck, hung, stalled (a stall is the walk's), timeout (that is the client giving up)

**Game host**:
The address of a server's login, char and map servers as its bridge reaches them.
_Avoid_: target, server address

**Deployment**:
One installation of the client in front of players: the page, its `config.json`, its game file and the client
data it serves. Whoever deploys decides which servers the page plays on; the player adds none.
_Avoid_: instance, site, install, hosting

**Client version**:
A short code the file server works out from the client's own files (each one's path, size and time of change),
which changes whenever one of them does. The page carries it, and so do the addresses of the client's code,
style sheet and languages. A page served without it (by another web server) has none, and never asks.
_Avoid_: version alone (that is the version request a login starts with), build, release, revision

**Versioned address**:
The address of one of the client's own files with the client version in it, as `v/<client version>/js/main.js`:
a new client version is a new address, which no browser has kept, so a device that keeps files without asking
again still gets the new ones. What is served under it may be kept for good.
_Avoid_: cache-busting URL, fingerprinted URL, hashed URL

**Version check**:
The page asking the file server which client version it serves now: once at the start, whenever the page shows
again after being hidden, and every few minutes while it shows. When the answer is another client version than
the page's own, the page reloads by itself on the login screen with no session, as the page filled it, and shows
the new version card in the game; elsewhere it waits.
_Avoid_: update check (the update host is another thing), poll, ping, heartbeat

**Server**:
One place where the deployment's game is played: a login server with the char and map servers behind it, as the
deployment lists it, with a name, a short description, its game host and port, its bridge and, if it has them,
a data folder and a trade switch of its own. Every server of a deployment is of the same game.
_Avoid_: realm, shard, game server, world (that is the client's copy of a map, or a game world), host (that is
its address)

**Server list**:
The servers a deployment offers, in the order it gives them. With one server, which is every deployment that
says nothing about it, there is nothing to choose and the login screen shows nothing of it.
_Avoid_: server browser, realm list, public list (the Mana client's downloaded one, which this client does not have)

**Server choice**:
The control of the login screen, above the user and the password, where the person picks the server of the
session when the server list has more than one. The browser remembers the last one picked. Everything after the
login belongs to the server chosen, and it changes only from the login screen.
_Avoid_: server selector, server dialog, dropdown, picker

**Server check**:
The question the client asks a server's login server through its bridge, without logging in (the version
request every login starts with), to learn whether it answers: once per server when the login screen appears
and when the person asks again, never on a timer.
_Avoid_: ping, probe (that is the question asked of a silent map connection), poll, heartbeat, health check

**Server state**:
What the last server check found, shown beside the server's name: `checking` while the question is out, `online`
when the login server answered, `not answering` when it did not within a few seconds. It is no promise: a
server that does not answer can still be chosen, and the login then says what failed.
_Avoid_: status (that is a window, and a reconnection's stage), availability, up, down, offline (that is the
client without its connection)

**Game world**:
One of the char servers a login server lists for an account it accepted, with its name and how many players are
on it: what the Mana client calls a world. A server has one or several.
_Avoid_: world (alone it is the client's copy of the map played), realm, channel, char server (that is the
program; a game world is its entry in the login server's answer)

**Game world choice**:
The screen that lists a server's game worlds when it has more than one, after the login server accepts the
account: the person picks one and the session stays on it, through reconnections and changes of character,
without being asked again. With one game world it is never shown.
_Avoid_: world select, world dialog, channel list

**Login server**, **Char server**, **Map server**:
The three tmwAthena servers a session goes through, in that order: the first checks the account, the second
holds its characters, the third runs the maps.
_Avoid_: auth server, character server, game server, zone server

**Session**:
One signed-in run of the client, from the login until the player goes back to the login screen or the page
closes. A reconnection keeps the session: same account, same character, same chat history.

**Lost connection**:
A connection to the map server that ended, or went silent, without the player leaving: a locked phone, a change
of network, a hiccup of the way in, a server that restarted.
_Avoid_: disconnect, drop, timeout (each is only one of the causes)

**Reconnection**:
What the client does by itself after a lost connection: it logs in again with the account of the session and
enters the game with the same character, a few times with growing waits, until it is back or gives up.
_Avoid_: reload, relogin, resume

**Earlier session**:
The server's hold on an account whose connection was lost but which it still has in the game. While it lasts,
the server refuses to let the account in again (and closes it on that try), so a reconnection waits and tries
again.
_Avoid_: ghost, zombie session, duplicate login

**Refusal**:
The login server's no to an account that is not about the moment: a wrong password, a banned account. It stops
a reconnection and sends the player to the login screen with the reason.
_Avoid_: login error (a busy server or a lost connection is not a refusal), rejection

**Account**:
The identity a person logs in with; it owns characters.
_Avoid_: user (that is the account's name), profile

**New account**:
An account being created from the login screen. Its password must be longer than the one an existing account
logs in with.
_Avoid_: registration, sign-up

**Password change**:
Replacing an account's password with a new one, from the character selection: the current password and the new
one twice. The session goes on with the new one, keeping the previous one as the untested password; when the
server's answer is lost, with whichever of the two a login shows to work.
_Avoid_: reset (that needs no current password), password update

**Untested password**:
The other password a session keeps after a password change whose outcome it cannot be sure of: the previous
one after the server said "done", the new one otherwise. Each such change adds one, newest first, and the
session keeps at most two. A login that finds the session's password refused tries them, keeps the one that
works and tells which ("the new one", "the previous one").
_Avoid_: backup password, fallback, candidate

**Character**:
The persistent figure an account plays with: its name, look, level, stats and inventory. An account holds up to
nine (the server's `char_slots`).
_Avoid_: avatar, char (except in "char server"), hero

**Character number**:
The numbered position, from 0, that each character of an account holds on the char server (its `char num`). A
new character takes the lowest free one.
_Avoid_: slot (that is a place in the inventory), index, place (that is the shortcut bar's)

**Change of character**:
Leaving the game for the character selection without logging in again, from the settings window. The account
stays the session's; the character played is another session's matter.
_Avoid_: relog, switch, logout (that ends the session and goes to the login screen)

**Packet**:
One message of the tmwAthena protocol, called by the name the server's protocol description gives it.
_Avoid_: message, frame, command

### World

**World**:
The client's copy of what the map server reports about the map being played: its beings, its floor items and
the local player's own data. What the Mana client calls a world is here a game world.
_Avoid_: game state, scene, room

**Being**:
Anything that stands on the map and has an id: a player, an NPC or a monster.
_Avoid_: entity, actor, unit, mob

**Player**:
A being controlled by a person.

**Local player**:
The player this client controls.
_Avoid_: me, self, own player, hero

**Party**:
A group of players the server keeps together under a name (tmwAthena's party), who share a chat and, when set
so, the experience of what they kill. A player is in one party at most, and the party lasts while it has a
member, online or not. A player with no party gets one by inviting another player.
_Avoid_: group, team, guild (that is another thing, which this server does not have)

**Party member**:
A player of a party, online or not, as the server tells it: its name, the map it is on, whether it is the
party leader. The server holds one per account and knows it by the account's id, which is also the id of
whichever character of that account is on the map: a being is the party member when it has its name.
_Avoid_: partner (that is the other player of a trade), teammate, ally

**Party leader**:
The party member who created the party: the only one who can kick. A party whose leader left goes on
without one.
_Avoid_: owner, captain, master, admin

**Party invitation**:
The question a party member sends another player to join its party; this client sends it to a player in
sight. The other accepts or declines it; a player holds one unanswered at a time, and one that is not answered
is declined after a while. An invitation from an ignored player is declined without showing it, and so are,
for a while, those of an account whose invitation was just declined. One that arrives while in a party can
only be declined.
_Avoid_: request (that is a trade's), invite (as a noun), offer

**Kick**:
To take another party member out of the party, which only the party leader can do (tmwAthena's and the Mana
client's word).
_Avoid_: expel, remove, ban, dismiss

**Sharing**:
The two things a party can be set to share, each on or off for the whole party: experience (what a monster
killed gives is split evenly among the party members on that map) and items. The server turns experience
sharing off, or refuses to turn it on, when the levels of the members online are too far apart.
_Avoid_: loot rules, distribution, party options

**Administrator**:
A player whose account has a GM level of 60, or of 99 and above, that others may see (the levels the server
itself marks for old clients); its name shows in green. Every other GM level the server lets others see (1, and
the multiples of 10 below 99 but 60) does not make an administrator here.
_Avoid_: GM (except in the server's own names), admin, moderator

**Name**:
A being's name, drawn under its feet over the map. Names that would overlap are stacked: a name goes below the
names in its way. A dead monster has none; a dead player keeps its own. An NPC's name is what the server calls it
up to its first `#`, as the Mana client shows it: the rest only tells the server's NPCs apart (`Guard#2` is
Guard), and an NPC whose name starts with `#` has none, shown nowhere.
_Avoid_: label, tag, nameplate

**NPC**:
A being run by a server script, which a player talks to. An NPC may be invisible.

**Monster**:
A being that players attack.
_Avoid_: mob, enemy, creature

**Target**:
The being or floor item the local player has picked to act on: the monster it attacks, the monster, NPC or player
picked with a key, the monster or player a finger tapped once or a mouse's left click went on, the floor item
whose pick up a tap or a click asked for, or the player whose player menu was opened while not attacking. A hold
and a right click change none: the target changes when a ring button acts on another.
There is one at a time, marked on the map; stopping an attack drops it. A spell shortcut names it (a being). A
player picked by opening its player menu, by a tap or by a click is a target for spells only: the attack keys go
for a player only when it was picked with a key. A floor item is a target for the HUD only (its action ring, the
thumb button): the server knows nothing of it.
_Avoid_: prey, victim, enemy, selection, focus

**Attacking**:
What the local player does to a monster that is its target, or to another player where the server allows it
(PvP): walking up to it and hitting it again and again, until it is dead, the player walks away or is told to
stop.
_Avoid_: fighting, combat mode, auto-attack

**Attacker**:
A monster whose blow, a hit or a miss, reached the local player a moment ago (in the last 5 seconds, more than the
slowest monster of The Mana World waits between two blows): one that is attacking it now. Another player is never
counted.
_Avoid_: aggressor, enemy, mob, hater

**Combat**:
The time in which the local player gives or takes blows, as the client alone works it out from what it already
knows (the server has no word for it): it starts when the local player's attack is asked for or a blow, a hit or
a miss, reaches it, and lasts while an attack of its own is under way and for 5 seconds after the last blow given
or taken, the time that makes a monster an attacker. The local player's death, a map change and the end of the
session end it at once. It only says when the HUD shows the combat items button: nothing is asked of the server
for it.
_Avoid_: fight, battle, combat mode (attacking is what the local player does to one target), aggro, danger

**Keep fighting**:
A setting, on unless the player turns it off: when the monster the local player was attacking dies while
attackers are on it, the local player attacks the nearest of them at once, and so on while there are any: only
one that stands near (within its attack range and two tiles more), never one it walked away from, which a walk
the player asks for leaves behind. Only from an attack: a player that stood idle and is hit starts nothing by
itself, and walking, choosing another target or talking to an NPC ends it as it ends any attack.
_Avoid_: auto-attack, auto-target, auto-fight, retaliate, chain attack

**PvP**:
Players attacking each other, which tmwAthena allows only on a PvP map (a flag of the map, told on entering it)
or between players of the same PvP channel (a number per player; any player joins channel 1 with `@pvp`). Only
there does the player menu offer "Attack".
_Avoid_: duel, PK, player killing, arena

**Floor item**:
An item lying on a tile, which a player can pick up.
_Avoid_: drop, loot, ground item

**Lively floor items**:
What a game may switch on in its game file so that floor items are noticed and a pick-up shows where the item
goes: the drop arc, the item sparkle and the pick-up flight. Drawn by the client alone, never in the way of a
tap. A setting, which follows the device's "reduce motion" until the person chooses.
_Avoid_: loot effects, lively loot, juice, item animations

**Drop arc**:
The small hop a floor item makes to its tile, over its shadow, when the server says it was just dropped (a
monster's, a player's), not that it lay there already as the local player came near.
_Avoid_: bounce, drop animation, toss

**Item sparkle**:
The faint twinkle a floor item shows now and then while it lies, so it is not missed.
_Avoid_: glint, shine, glow (an equipment glow is another thing)

**Pick-up flight**:
What shows a pick-up the server granted. The local player's: the item's icon flies from where it lay to the HUD's
carried count, which shows for the pick-up beside the coins and bumps as the icon lands, with how many came floating
beside it ("+3"); it takes the place of the notice of what came into the bag, which shows as ever where there is
no flight (the game has no lively floor items, their setting is off, a window covers that corner of the HUD).
Another player's, in sight: the icon makes a short flight to that player, and nothing more. A pick-up refused
keeps its notice.
_Avoid_: loot animation, fly-to-bag, collect effect, flight alone (that is the shop's)

**Carried count**:
What the HUD shows beside the coins for a pick-up flight, and only then: the icon of the item picked up, its name
where there is room for it, and how many of that item the local player carries now, in all its slots ("Acorn
×7"). It counts the item, not the slots taken (that is the shop's bag count): an item that stacks takes no new
slot, and its pick-up would leave a count of slots as it was. While the icon flies it says how many were carried
before; as the icon lands it bumps and says how many are carried now. It takes no tap.
_Avoid_: bag count (that is the shop's, of slots), item count, stack count, total, pick-up counter

**Dead**:
The state of a being whose HP reached zero. A dead player lies where it fell, with its name and its speech
bubbles, until it respawns; the server takes from it no walk, attack, sitting, pick-up, talk to an NPC, nor
any use, equipping or dropping of an item, and this client asks for none, nor for a trade, nor keeps a storage
open. It can still chat, show emotes and do everything of a party.
_Avoid_: fainted, knocked out (a game's texts may say it another way)

**Respawn**:
What ends the local player's death: the server puts it, alive, on its save point (tmwAthena's restart). The
player asks for it from the death card.
_Avoid_: revive, resurrect (that is another's doing: a spell, an administrator), restart, return

**Turn**:
To face another way without walking. The server tells the players around.
_Avoid_: rotate, look, spin

**Map change**:
The local player's move to another map, or to another place of the same map, ordered by the server
(`SMSG_PLAYER_WARP`); the client loads the map and starts it afresh either way.
_Avoid_: warp, teleport, travel

### Character data

**HP**:
How much damage a being can still take before it is dead.
_Avoid_: health, life (texts may say "Health")

**MP**:
What a character spends to cast magic (tmwAthena's SP, the Mana client's MP), up to a maximum; it comes back
over time.
_Avoid_: mana (texts may say "Mana"), SP (except in the server's names), magic points, energy

**Experience**:
What a character gains by killing monsters and from scripts. The server counts it within the level: on
reaching what the next level needs, the level goes up and the count starts over.
_Avoid_: XP, exp (except in the server's names), points

**Stat**:
One of the six numbers a player raises: strength, agility, vitality, intelligence, dexterity, luck.
_Avoid_: attribute, ability, skill

**Stat points**:
What a character has left to spend on raising stats.
_Avoid_: attribute points, skill points

**Status effect**:
Something the server says a being is under for a while, by a number of the client data's status effects
(tmwAthena's status change): poisoned, carrying half or nine tenths of its maximum weight, under a potion,
invisible. It may have particles over the being, and for the local player an icon, a start and an end message
and their sounds.
_Avoid_: status (that is the window), buff, debuff, condition, aura

**Status icon**:
The small animated picture of one of the local player's status effects, shown after its name on the player card
while the effect lasts.
_Avoid_: buff icon, badge (that is the stat points sign)

**PvP sign**:
The short label "PvP" after the local player's name on the player card, before the status icons, while the
local player can fight other players: on a PvP map or in a PvP channel of 1 or more, as the server last told.
Its accessible name says which.
_Avoid_: PvP badge, PvP icon, PvP flag (a map's flag is another thing)

**Overweight**:
A character carrying half of its maximum weight or more: the server stops its natural regeneration of HP and
MP until it carries less.
_Avoid_: encumbered, burdened, heavy

**Coins**:
A character's money.
_Avoid_: zeny, gold, GP, money

**Job level**, **Job experience**:
tmwAthena's second level of a character, with its own experience, which grows apart from the level: each job
level up gives a skill point. Shown only in the status window, as in the Mana client.
_Avoid_: class level, profession, trade (a trade is between two players), job (alone)

**Look**:
What a player shows to others: gender, hair style, hair color and the equipment worn.
_Avoid_: appearance, outfit (that is a saved set of equipment), skin

**Gender**:
One of the three values the server keeps for a character and its look shows: female (0), male (1) or neutral
(any other number; every new character is neutral). It decides which body, which drawing of a hair style and
which drawing of a worn piece the client picks from the client data: `female`, `male`, or `other` for neutral,
each falling back to `unisex`. Nothing in the client sets it: only a script of the game does, and the client follows.
_Avoid_: sex (the protocol's name of the field, kept only where a packet is read or written), unspecified,
non-binary, other (that is the client data's name for the neutral drawing, not the value)

**Hair style**, **Hair color**:
The two parts of a look a person picks when creating a character, each known by its number in the client data.
Each also has a name there: a hair style's is the name of its item in `items/hairsprite`, a hair color's the name
of its color in the `hair` list of `itemcolors.xml`; the client shows it in the page's language when the language
files carry it, keyed by that name, and as the data writes it otherwise. A hair color the data names as a
placeholder (a name in parentheses, such as "(free slot)") takes the name of the first color with the same
palettes.
_Avoid_: haircut, hairdo, hair dye

### Skills and magic

**Skill**:
Something a character can do, which the server keeps by number with a level above 0 (tmwAthena's skill): the basic ones
(emote, trade, party), magic and its schools, the focus skills. The server lists the ones the character has
whenever they change; one that is no longer listed is gone. Its name, icon and the description of each level
come from the client data's `skills.xml`.
_Avoid_: ability (the Mana client's word for another server's), talent, perk, stat (that is one of the six)

**Skill set**:
A group of skills that `skills.xml` names (`<set name>`): one tab of the skills window.
_Avoid_: category, tree, school (that is a kind of magic, which is one skill)

**Skill points**:
What a character has left to spend on raising skills. Raising a skill costs as many points as its level, and
only skills the server says can be raised (the focus skills, in The Mana World) take them. The skills window
says the cost of the skill picked on its raise button.
_Avoid_: stat points (those raise stats), job points

**Focus skill**:
A skill that only counts while it is activated (tmwAthena's pool skill); a script of the game activates it and
deactivates it, and the server says which are active. The skills window marks those.
_Avoid_: pool skill (except in the server's names), stance, passive, buff

**Skills window**:
The window of the local player's skills, as the Mana client's: a tab per skill set, in one row that scrolls
sideways when they do not fit, each skill the character has with its icon, name, level and the description of
the level it reached, the job level, the skill points and the button that raises the skill picked, which says
what that costs; and below, the spell shortcuts. `F5` opens it; its button shows only when the client data
describes skills.
_Avoid_: skill dialog, skill tree, abilities window, spell book

**Spell**:
A line of chat whose first word a script of the game registered (`registercmd`): that word, by custom
starting with `#`, then what follows (often the name of who it is cast on). The server swallows it: nobody sees
it, and what it does shows as effects, MP spent, status effects and the script's messages. To send one is to
cast it, from the chat or from a spell shortcut.
_Avoid_: command (a chat command is the client's, with `/`), skill (a spell needs one, it is not one),
incantation, invoke

**Spell shortcut**:
A shortcut that holds a spell's line instead of an item: a line the player writes in the skills window, or the one
a skill of `skills.xml` gives (`invokeCmd`). A tap sends it, with `<TARGET>` in it replaced by the target's name,
or dropped when there is no target; the name goes in as it is written, and a line too long for the chat with it
is not sent. Nothing sends it but the player's tap or key, and never sooner than the server takes a chat line.
A line that starts with `/` is a chat command, never a spell shortcut.
_Avoid_: macro, spell slot, quick cast, hotkey

**Skill failure**:
The server's word that the local player may not do something for want of a skill (`SMSG_SKILL_FAILED`): what it
was (trade, emote, party…) and why (the skill's level, MP, too soon…). The client says it in a notice and in the
chat history, as the Mana client does.
_Avoid_: skill error, cast failure (a spell's refusal is a script's message)

### Items

**Item**:
A kind of thing a character can carry, known by its id in the client data.
_Avoid_: object, thing

**Inventory**:
The items a character carries, each in a numbered slot with an amount.
_Avoid_: bag (that is the window), backpack, storage (that is the account's)

**Slot**:
One place in the inventory.
_Avoid_: cell, index, position

**Undroppable item**:
An item the bag offers no "Drop" nor "Drop all" for, and that the client never asks the server to drop: one
whose client data says so (`drop="false"` on its `<item>`, an attribute of this client's own, which the Mana
client ignores), or one the server refused to drop in this session. tmwAthena never tells ahead which items it
will not let go of: it answers the try with a line of chat, which the client always says as a notice in its own
words instead. The item is remembered, by its id and until the session ends, only when the drops the client
asked for that still wait for an answer are all of that one item; otherwise none is, and the next try tells.
_Avoid_: bound item, soulbound, no-drop item, locked item

**Usable item**:
An item of the inventory that is used from the bag, and as a rule used up: food, a potion, a scroll. The server's type for
it is "use"; the client data's, `usable`. Never a piece of equipment nor ammunition.
_Avoid_: consumable, food (one kind of it), potion, supply

**Item healing**:
The HP a usable item gives little by little after it is used, as tmwAthena heals with food: the server says
while it lasts (a flag of the player's options, which the client data's status effect `item-healing` draws), not
which item gave it nor how much is left. Mana given that way is not told at all.
_Avoid_: regeneration (that is the natural one), heal over time, HoT, buff, eating

**Equipment**:
The inventory items a character is wearing, ammunition included. To equip is to put one on; to unequip, to take
it off.
_Avoid_: gear, outfit (that is a saved set of equipment), wear

**Equipment slot**:
The place on the body where an equipped item goes. tmwAthena has eleven, by the Mana client's names: head,
necklace, torso, gloves, weapon, shield, ring 1, ring 2, legs, feet and ammunition. An item goes in the one the
server's tables give it, two-handed weapons in two. Where the client data draws the necklace and the rings, its
sprites call them `cape`, `misc1` and `misc2`; those names stay the drawing's.
_Avoid_: equip position, body part, layer, slot alone (that is the inventory's)

**Ammunition**:
What the ammunition slot holds (arrows, sling bullets): one kind at a time, with every one the character carries
of it, which a ranged weapon uses up. It is equipped and unequipped as any equipment.
_Avoid_: arrows (one kind of it), projectile, missile (that is the particle that flies), quiver

**Two-handed weapon**:
A weapon that takes the weapon slot and the shield slot at once (a bow). The equipment window shows it in both,
faded in the shield's.
_Avoid_: two-hander, 2H

**Replacement**:
What a worn piece does to another part of the look while it is worn, as its item's `<replace>` says: hides it,
or shows another piece or hair style in its place, maybe only facing one way.
_Avoid_: override, swap, hide rule

**Storage**:
The items an account keeps on the server outside any character's inventory, each in a numbered slot with an
amount, shared by the account's characters. A script opens it (a banker's dialog, a chest) and the server
closes it when the character leaves the map; this client closes it when the local player dies, and keeps it
closed while it is dead. While it is open, to store is to move an item from the inventory into it, and to
retrieve, to move one back. What a browser keeps for the page is always "the browser's storage".
_Avoid_: bank (coins kept by a banker are a script's matter), warehouse, vault, stash, deposit and withdraw
(for store and retrieve)

**Item facts**:
What an item does, as the client data says it: the attack, defence and stats a piece of equipment adds, what it
needs, what a usable item heals, the free text of its effect, and its weight.
_Avoid_: stats (those are the character's), effect (that is a visual), bonuses, attributes

**Difference**:
What equipping an item would change of one of the item facts that are numbers (attack, magic attack, critical
chance, accuracy, evasion, attack speed, attack range, defence, magic defence, critical defence, HP, maximum HP,
mana, maximum mana, the six stats, and weight), against everything equipping it would unequip, as the server
decides it: the item in that equipment slot, a weapon and a shield both for a two-handed weapon, nothing when
nothing is there (an attack range of 1, a bare hand's). Shown as the fact's name and its signed difference after
▲ when it is **better** or ▼ when it is **worse**: more of a fact is better, more weight is worse. A value in
percent ("10%") is compared with the others in percent, apart from the plain ones; a value that is no number
("fast") is shown as it is, neither better nor worse, when it is not the same as what comes off. A fact that would
not change has no difference. The client never says which item is best.
_Avoid_: delta, comparison, upgrade, downgrade, stat change (stats are the character's), best

### Talking, trading and quests

**Dialog**:
The exchange an NPC script runs with the local player, made of texts, choices and prompts until the script
closes it. While the local player is dead it waits out of sight, as the server holds it, and shows again after
a resurrection; a respawn ends it. Buttons of it that come under the finger without the player's doing take
no tap for a moment.
_Avoid_: conversation, talk, chat

**Choice**:
A step of a dialog where the player picks one of the options the script offers.
_Avoid_: menu, select

**Option**:
One of the answers a choice offers. A choice can also be left without picking any.
_Avoid_: item (that is a thing a character carries), entry, answer

**Highlight**:
The mark on the option of a choice that Enter or Space would pick, moved with the arrows.
_Avoid_: selection (that is the item picked in the bag or the shop), focus, cursor

**Prompt**:
A step of a dialog where the script asks the player to type a number or a text.
_Avoid_: input (that is the field the prompt shows), question

**Text code**:
A mark inside a text of a script, of the client data or of a chat line, that changes how what follows it is
shown, as the Mana client reads them: `##0` to `##9` a color, `##B` and `##b` bold and back, `@@link|label@@` a
link, shown by its label, `###key;` the name of a key. The marks themselves are never shown.
_Avoid_: markup, color code (that is one kind of text code), formatting tag, escape

**Item link**:
A link of a text that stands for an item, `@@id|label@@`: shown by its label, or by the item's name when it has
none, in the link's own color; tapped, it opens the item card. A player sends one by writing the item's name
between square brackets, `[Name]`, which becomes a link when the line is sent if an item has that name, or from
the bag's "Show in chat".
_Avoid_: item tag, item reference, hyperlink

**Monster link**:
A link of a text that stands for a monster, `@@m` and the monster's id: shown by its label, or by the monster's
name; tapped, it opens the monster card.
_Avoid_: monster tag, mob link

**Companion link**:
A link of an NPC's text that leads to a companion page, `@@/path|label@@`: a path under a companion prefix, with
its query and its fragment if any (`@@/board/write?topic=3#r=123|the notice board@@`), shown by its label in the
link's own color; tapped, it opens the companion panel. A path under no companion prefix is no link: only its
label shows. Only the lines of an NPC's dialog are read for them: the chat, a quest's text and the news show the
label alone. A script that says a player's text back in a dialog takes `@@` out of it first, or that player
wrote the link.
_Avoid_: web link, URL link, hyperlink, external link (it never leaves the game's address)

**Item card**:
The small window that shows one item: the item's icon, name, description and item facts, the same as the bag
shows for it. Opened by an item link, it is to read only; by an item of the outfits window, it offers "Take out
of the outfit".
_Avoid_: item popup (the Mana client's), tooltip, item window, item details

**Monster card**:
The small window a monster link opens: the monster standing, as the client data draws it, and its name, as the
Mana client's monster popup shows them.
_Avoid_: monster popup (the Mana client's), bestiary, monster info

**Changes**:
What a dialog gave to or took from the character, listed in the dialog as it happens.
_Avoid_: rewards, prizes, loot

**Shop**:
An NPC's offer of items to buy, together with the prices it pays for the player's items. A purchase or a sale
the player asked for is **pending** until the server answers it (or a few seconds pass): meanwhile the shop's
button says so and asks for nothing more. Its window has two tabs (buy, sell), a row per item, and at its top the
shopkeeper's name, the **bag count** (how many slots of the inventory are taken, of the 100 tmwAthena has) and the
coins.
_Avoid_: store, market, trade (a trade is between two players), chip or purse (for the bag count and the coins)

**Shop answer**:
What the shop's button shows once the server answered a purchase or a sale of the open shop: **done**, in the
success color, with what went through ("Bought ×3!"), or **refused**, in the danger color, with why (not enough
coins and how many are missing, too heavy, no room in the bag, a stack already full, while trading, an item the shopkeeper does not
take). It goes back to the plain button by itself; the game goes on meanwhile.
_Avoid_: result, response (that is the packet), feedback, toast, error (a refusal is not the client's fault)

**Amount buttons**:
The buttons of the shop that set how many: `−` and `+` by one, `×5` and `×10` to that amount, and "Max" to the
**most**, as many as the coins pay, the weight left allows, the free slots hold and a stack takes (and, selling, as many as the
slot has). Under them the total and the coins left after it.
_Avoid_: quantity shortcuts (a shortcut is the shortcut bar's), stepper, spinner, quick amounts

**Flight**:
How a shop answer that went through shows where the player looks: the item's icon flies from the button to the
bag count (buying) or a coin to the coins (selling), which bump and count to their new figure, with the
difference floating up beside the coins ("−24", "+15") and a few sparks. Under a second, never in the way of a
tap, and left out where the device asks for reduced motion. A pick-up has a flight of its own, the pick-up
flight.
_Avoid_: animation (any), tween, transfer, juice

**Trade**:
An exchange of items and coins between two players near each other, through the server: each puts in an offer,
both confirm, both agree, and the server swaps the two offers at once. Either can cancel it until then.
_Avoid_: deal, barter, swap, exchange

**Trade request**:
The question one player sends another to start a trade. The other accepts or declines it; one that is not
answered is declined after a while. A request from an ignored player is declined without showing it.
_Avoid_: invitation (that is a party's), invite, offer (that is what goes into the trade)

**Offer**:
What one player puts into a trade: items, each with its amount, and coins. Items go in and cannot be taken out;
the coins can be changed to another amount. The shopkeeper's list of items is not called this.
_Avoid_: proposal, stake, bid

**Confirmed**:
The state of an offer whose player pressed "Confirm": the server lets it change no more. Confirming one's own
offer does not freeze the other's, which can still change until its player confirms it too.
_Avoid_: locked, proposed, ready

**Agree**:
The last step of a trade, once both offers are confirmed: each player says yes to the exchange as it stands.
When both have agreed, the server swaps the offers.
_Avoid_: accept (that is for the trade request), commit, finish, finalize

**Trade window**:
The window of a trade: the other player's offer, the local player's offer, the bag to pick items from, and the
buttons to confirm, agree or cancel.
_Avoid_: trade dialog, trade panel

**Storage window**:
The window of an open storage: what is stored, with how many slots are used of how many there are, over what
the character carries, and a search field that narrows both lists. An item touched goes to the other list;
of an item with an amount above one, how many is chosen first.
_Avoid_: storage dialog, bank window, second bag

**Player menu**:
The small window about another player: its name, its level, party and PvP channel when the server tells them, and
what can be done with it: trade, invite to the party, whisper, ignore, and attack where PvP allows. It opens from
that player's action ring ("Look"), however that ring was opened.
_Avoid_: popup menu, context menu, being menu

**Action ring**:
The round of ring buttons of what can be done with a being or a floor item, each a HUD icon with a short label. By
finger it opens around a being or floor item held under the finger (a hold), or around the target tapped again
(another player tapped a second time, a monster being attacked); with a mouse, a right click on a being or floor
item opens it around the point clicked, kept inside the screen, an NPC's too (its one button, "Talk"): a right
click never acts by itself. On a Mac, Ctrl and a click is a right click. Each
button shows where it stands from the first frame, fading in and growing a little (at once where the device asks
for reduced motion). A monster's: attack and look (its monster card); an NPC's:
talk; another player's: whisper, trade, invite to the party, attack where PvP allows, ignore and look (its player
menu); a floor item's: pick up and look (its item card); the local player's is the me ring. Nothing is under the
finger or the pointer that opened it: the target, or the point clicked, stays clear in its middle. A tap or a click
outside it, or Escape, closes it and does nothing else. By finger, what has a single thing to do (an NPC) opens
none: a hold does it, as a tap does. Its buttons are reached with Tab, as any button.
_Avoid_: radial menu, pie menu, context menu, wheel, popup

**Tap action**:
What a tap on something of the map does at once on a touch screen, as the Mana client's click: a monster is
attacked (and becomes the target), an NPC talked to, a floor item picked up, and the local player opens the me
ring. Another player has none: a first tap makes it the target, a second opens its action ring. Anything else
that can be done with a monster or a floor item (look) is in its action ring, opened by a hold or by a tap on it once
it is the target. While an item or monster card shows, a tap on the map only closes the card. A mouse's left click
does the same to a monster, an NPC and a floor item; another player clicked becomes the target, and opens
nothing; the local player clicked is the ground under it.
_Avoid_: main action (that is the bag's button for an item), primary action, default action, quick action, direct action

**Ring button**:
One button of an action ring or of the action fan: a HUD icon over its label, a finger wide at least.
_Avoid_: action (that is a sprite's), option (that is a dialog's), slice, item (that is the bag's)

**Action fan**:
The same ring buttons laid out in an arc beside the thumb button instead of around the target, for whoever prefers
them under the thumb: a setting (the game file gives its default), for the touch HUD only. It keeps clear of the
combat items button's place, whether that button shows or not.
_Avoid_: radial menu, quick menu, fan menu

**Me ring**:
The local player's own action ring: sit or stand, the emote picker, the bag, the equipment, the skills, the
status, the quests, the party window and the settings (and the keys window where there is a keyboard or a mouse).
By finger it goes around the local player, an ellipse as tight as its buttons allow, and opens on tapping the local
player, or from the thumb button when there is nothing else to do, which then shows "Me" with the local player's
face. With a mouse a right click on the local player opens it around the point clicked.
_Avoid_: self menu, character menu, profile, avatar menu

**Face**:
The picture of the local player the thumb button shows over "Me": its head as it stands facing the camera, drawn
from its sprites, with its hair and what it wears on its head, down to the shoulders. It is framed on the head
as it shows bare-headed, not on the drawing top: under a hat the picture moves up to show it and the shoulders
go; a hat taller than that is cut at its top, and the face always shows.
_Avoid_: avatar, portrait, head shot, me marker

**Thumb button**:
The round button in a bottom corner of the touch HUD (the right one, or the left for the left-handed: a setting
the game file gives a default for) that does the most likely thing now, and shows its HUD icon: stand up while
sitting, else act on the target (attack a monster, talk to an NPC, pick up a floor item, open a player's action
ring), else answer the monster that hit the local player a moment ago, else pick up what lies a few steps away,
else talk to the NPC next to it, else open the me ring.
_Avoid_: action button, main button, smart button, FAB

**Thumb side**:
The bottom corner of the thumb button, right or left: a setting, the game file's default until the player chooses.
_Avoid_: handedness, dominant hand, layout

**Combat items button**:
The small round button of the HUD that shows during combat, whenever the local player carries a usable item:
beside the thumb button in the touch HUD, on its inner side and level with it (at its nine o'clock with the
thumb button on the right), and in that bottom corner itself in the mouse HUD, which has no thumb button. Smaller
than the thumb button, a finger wide. It shows as combat starts and fades away as it ends (it only shows and
goes where the device asks for reduced motion; fading away it takes a press and does nothing with it), and is not
drawn under an action ring that stands over its place, with its own HUD icon (`combatItems`) and, with a keyboard, the
key `C`, which opens the combat items out of combat too. Pressed, it opens the combat items; pressed again, it
closes them.
_Avoid_: quick-use button, potion button, consumables button, food button, belt

**Combat items**:
The strip the combat items button opens over it: the usable items the local player carries and nothing else,
each a button a finger wide with the item's icon and how many are carried, the one whose use was asked for last
nearest the button, then the others used before it, then those never used, in the inventory's order. A press on
one uses it and closes the strip; a tap or a click anywhere else, or Escape, closes it and does nothing else.
Its buttons stay where they are while it shows: one whose item runs out keeps its place, dimmed, and what is
picked up meanwhile shows the next time it opens. It keeps clear
of the rest of the HUD and shows as many as have room, in two columns at most: where some are left out, its last
button opens the bag. While item healing lasts, the usable items the client data says give HP are marked and
still take a press: another one would add to a healing already under way.
_Avoid_: quick bar (the shortcut bar is the player's own choice of items), hotbar, belt, tray, potion wheel, consumables

**HUD icon**:
The picture of a ring button or of the thumb button for one thing it does (attack, talk, pick up…), of the send
button, of the combat items button, and of the coins, the shop's tabs, the weight and a shop answer. The client has plain ones of its own; a
game gives its own pictures in its game file.
_Avoid_: glyph, emoji, symbol, sprite (that is a being's)

**Send button**:
The button beside the chat field that sends the line written: a paper plane, its HUD icon (`send`), with "Send"
for screen readers and as its title, not as a word on it.
_Avoid_: submit, enter button, post

**Hover card**:
The small card that shows, on a computer, what lies under the resting pointer: a being's name, and a player's
party, level and PvP channel when known; a floor item's name and amount. A phone has none: the player menu carries those
facts.
_Avoid_: tooltip, popup, being popup

**Shopkeeper**:
An NPC that has a shop.
_Avoid_: merchant, vendor, seller

**Quest**:
A task a game gives the player, whose progress the server stores in a quest variable.
_Avoid_: mission, task, job

**Quest state**:
The number a quest variable holds, which says how far the quest has gone.
_Avoid_: stage, step, progress

**Quest marker**:
The sign drawn over an NPC that has something to say about a quest in its current state.
_Avoid_: quest icon, exclamation mark, quest effect

**Chat**:
What players say for everyone nearby to read.

**Whisper**:
A chat line sent to one player only.
_Avoid_: private message, PM, DM

**Party chat**:
What a party member says for the whole party to read, wherever each member is. It has no speech bubble.
_Avoid_: party channel, party tab (that is where the chat window shows it), group chat

**Chat tab**:
One of the parts the chat window sorts the chat history into, side by side above it, as the Mana client's tabs:
the general tab, the party tab while the local player is in a party, and a whisper tab for each player whispered
with. The open tab shows its lines and decides the recipient. `[` and `]` go to the tab before and after.
_Avoid_: channel (tmwAthena has none), page, conversation, window (the chat window holds the tabs)

**General tab**:
The chat tab of everything that is neither a whisper nor the party chat: what is said nearby, announcements, the
server's and the scripts' lines, the client's own. Open, the next line goes to everyone nearby. It is always
there and cannot be closed.
_Avoid_: local tab, main tab, all

**Party tab**:
The chat tab of the party chat, there only while the local player is in a party. Open, the next line goes to
the party.
_Avoid_: party channel, group tab

**Whisper tab**:
The chat tab of the whispers with one player, both ways, named after that player. It opens with the first
whisper either way, or when the player asks for it (`/w name`, a line or a name tapped, the player menu); its ✕
closes it, and the next whisper with that player opens it again. Open, the next line is whispered to that
player. It carries a mark of its own, a small drawn speech bubble, so that no player's name passes for the
general or the party tab. The whisper tabs and their lines are kept on the device for one account of one server
(the kept whispers).
_Avoid_: private tab, PM tab, query (the Mana client's command), conversation

**Kept whispers**:
The whisper tabs of an account and their last lines, kept in the browser's storage for that account of that
server only, which bring them back after the page is loaded again. Another account on the same browser never
sees them; without the browser's storage they last for the session. The settings' "Keep whispers on this
device", on unless turned off, allows it; off, the account's kept whispers are deleted.
_Avoid_: chat log (that is the lines over the map), saved chat, history file

**Unread mark**:
The mark on a chat tab that holds a line the player has not seen: one that came while another tab was open,
or while the chat window was closed. Opening the tab takes it away.
_Avoid_: badge, notification, flash (the Mana client's word for it), highlight (that is a dialog's)

**Recipient**:
Who the next chat line goes to: everyone nearby, the party, or the one player it is whispered to. The open chat
tab decides it; `/w` and `/p` send one line elsewhere without changing it.
_Avoid_: target (that is the monster being attacked), channel, tab (the tab decides the recipient, it is not one)

**Speech bubble**:
A chat line drawn over the head of the being that said it, for a few seconds; over a dead player, right
above where it lies. A whisper has none.
_Avoid_: balloon, speech, floating text (that is the text that rises and fades)

**Chat history**:
The chat lines the client keeps for the session, oldest first, of every kind: said nearby, whispered, said in the party chat,
announced by the server; each belongs to one chat tab, which keeps its last 256.
_Avoid_: chat log (that is the few recent lines shown over the map), backlog, scrollback

**Chat log**:
The most recent chat lines shown over the map for a moment while the chat window is closed, of every chat tab.
_Avoid_: chat history, feed

**Chat note**:
The line right above the chat field that says why the line just written was not sent: the tab it was written
in was closed, or the party it was for is gone. It stays until the player types or sends again, or opens
another tab.
_Avoid_: notice (that is the short message that goes by itself), error, warning, toast

**Announcement**:
A message the server sends to every player of the server or of one map: an administrator's broadcast or a
script's `announce`. The chat history keeps it with a look of its own, and it shows over the map for a few
seconds, longer the longer it is, also with the chat open: small, low on the screen, over the chat log (over the
chat window while it is open), the newest lowest, never over the local player nor over the fight around it, nor
over the HUD, a notice or a card: one with no room there goes out of sight, kept in the chat history.
_Avoid_: broadcast, server notice, notice (a notice is the client's own), banner, band

**Message of the day**:
What the server tells each player once on entering the game; in tmwAthena, that the server is free software
and how to see its source. The chat history keeps it once per session; it never shows over the map.
_Avoid_: MOTD, welcome message, licence line

**News**:
The text a game, or a server, has for whoever logs in, written with text codes: what changed, what is coming.
The client reads it at each login and shows it when it is new to the browser, once.
_Avoid_: announcement (a line the server sends everyone in the game), message of the day (lines in the chat on
entering), updates, changelog, bulletin

**News file**:
The file the news is read from: the one the game file names, served with the game's own files, or else
`news.txt` at the server's update host.
_Avoid_: news feed, news page

**Update host**:
The address a login server announces to whoever logs in (`update_host` of its configuration), where the Mana
client downloads its news and its client data. This client reads only the news there, and only when the game
names no news file.
_Avoid_: update server, updater, patch server

**News notice**:
The dialog that shows the news: by itself between the login and the character selection when the news is new
to the browser, with "Continue", and again whenever the person asks, from the character selection and from the
settings. A reconnection never shows it.
_Avoid_: updater window (the Mana client's, which also downloads data), news window, news screen, popup

**Link question**:
What the news notice asks before it opens a link: the whole address the link leads to and its site, with "Open"
and "Cancel". Only `http` and `https` addresses can be opened, in a new tab. Only the news asks: an `http` or
`https` link in an NPC's text is no link, and shows its label alone.
_Avoid_: link dialog, URL prompt, redirect warning

**Typed lines**:
What the player sent from the chat field during the session, lines and commands, which Up and Down bring back
into the field. Kept only in memory.
_Avoid_: input history, chat history (that is what was said, by everyone)

**Completion**:
What Tab does in the chat field: it finishes the word before the caret with a name or a command; a second Tab
gives the next match.
_Avoid_: autocomplete, suggestion

**Ignored player**:
A player whose chat, whispers, speech bubbles and emotes this client drops, by the account's choice. The list
is kept on the device, per account; the server knows nothing of it, so the ignored player is not told.
_Avoid_: blocked, muted (muting is the server's punishment), blacklist

**Emote**:
A small picture a player shows over its head for a moment to say something without words, one of a numbered
list of the client data. Everyone near sees it.
_Avoid_: emoji, emoticon, smiley, reaction, expression

**Emote picker**:
The small window, opened from the chat, where a player picks an emote by touch.
_Avoid_: emote menu, emote palette, emote bar

**Online list**:
The players connected to the server at the moment it is asked, each with its level.
_Avoid_: who list, player list, roster

### Map and drawing

**Client data**:
The files that describe a game to its clients (maps, sprites, items, monsters, NPCs, quests, effects) in
The Mana World's format.
_Avoid_: assets, resources, content

**Tile**:
One square of the map grid, and the unit of every map coordinate.
_Avoid_: cell, square, block

**Fringe layer**:
The map layer where beings are drawn; the layers under it are drawn before the beings and those over it after.
_Avoid_: being layer, object layer, middle layer

**Covered being**:
A being that stands behind something a layer over the fringe layer draws (a roof, a treetop). It is drawn
again on top of those layers, faint, so the player does not lose it; its name and its speech bubble are over
the map anyway.
_Avoid_: hidden being (an NPC may be invisible, which is another thing), occluded, ghost, silhouette, x-ray

**Ambient layer**:
An image a map repeats across the screen over or under itself (clouds, fog, rain, the darkness of a cave), which
slides on its own and with the camera. Of two kinds: an overlay, over the map, and a background, under it.
_Avoid_: weather (that is the client's own rain and fog, by the map's mask), fog layer, parallax layer

**Animated tile**:
A tile whose tileset gives it an animation: it shows other tiles of its tileset in turn, each for its own time
(water, a torch).
_Avoid_: tile animation, animated sprite

**Chunk**:
A square of 16 x 16 tiles of the layers under or over the fringe layer, painted once into a picture the client
keeps and copies every frame; only its animated tiles are painted again. Those far from the view are freed past
a budget and painted again if the view comes back.
_Avoid_: block, tile cache, page

**Mask**:
A number on a map layer and one on the map: the layer shows while the two share a bit. The server changes the
map's, so a script can lay a carpet or open a wall for a player.
_Avoid_: layer flag, visibility, layer filter

**Weather bits**:
Three bits of the map's mask that the game file names for the weather: rain, heavy rain and fog. A server script
sets them with the rest of the mask; the layers' own bits are untouched by them, as long as the two kinds of bit
are kept apart.
_Avoid_: weather flags, weather mask (the mask is the map's, the bits are three of it), weather code

**Weather**:
Rain and fog over an outdoor map, drawn by the client alone while the weather bits of the map's mask say so: rain
falling across the screen with the light a little darker (more of both for heavy rain), and fog in patches that
drift slowly over parts of the map. It eases in and out over a few seconds. Only seen: nothing of it reaches the
server. A setting; under reduced motion the rain does not fall and the fog does not drift: only the darker light
and the still patches show.
_Avoid_: ambient layer (that is the map's own images), climate, precipitation, storm, scenery

**Rain**:
The weather's falling streaks over the screen and the darker light under them; **heavy rain** has more streaks
and darker light.
_Avoid_: drizzle, shower, drops (alone)

**Fog**:
The weather's soft patches of pale haze drifting over parts of the map, clear ground between them.
_Avoid_: mist, haze (alone), fog layer (that is an ambient layer)

**Night**:
The darkening of an outdoor map, in the theme's night color, by the game clock: day, the dusk, the night and the
dawn. It is drawn over the map, its beings, particles, weather and ambient layers, under names, bars, speech
bubbles and the HUD, and over the minimap's map, never its dots. Only a game whose game file says when its night
is has one. A setting.
_Avoid_: darkness, day/night cycle, nightfall, lighting (alone)

**Ambient life**:
Small things a game's game file lets loose over a map for the look only, drawn by the client alone: no one can
target them, they take no tap and the server never knows of them. Today butterflies: a few fluttering near the
view of an outdoor map, by day and out of the rain. A setting, which follows the device's "reduce motion" until
the person chooses.
_Avoid_: critters, mobs, wildlife, decoration, ambient effect, ambient layer (that is a map's own image), scenery

**Game clock**:
The time of day the night follows: the device's clock read in the game's time zone, so every player of a game
has the same night wherever they are. Neither tmwAthena nor the Mana client has one; `?time=HH:MM` in the
address puts it at that time, for testing.
_Avoid_: server time, world time, local time (that is the device's)

**Dusk**:
When the night begins to fall, by the game clock; the twilight after it darkens the map until full night.
_Avoid_: sunset, evening

**Dawn**:
When the night is gone, by the game clock; the twilight before it lightens the map back to day.
_Avoid_: sunrise, morning

**Twilight**:
The minutes after the dusk and before the dawn during which the night eases in or out.
_Avoid_: transition, fade, gloaming

**Indoor map**:
A map whose property `indoor` is true: under a roof or under ground. It never darkens at night and never has
weather.
_Avoid_: interior, inside map, cave (a cave is one kind)

**Light**:
A soft round spot that takes the night away around a place, with a faint warm tint at its middle. Its radius is
in tiles; it shows only at night. Either a map light or a light item's.
_Avoid_: lamp (that is what a map shows), glow (an equipment glow is particles), light source, halo

**Map light**:
A light the map declares: a tile whose tileset gives it the tile properties of a light (a lamp, a lit window, a
torch), or an object of the type `light` in the map's objects.
_Avoid_: static light, light object (that is one of its two ways), point light

**Flicker**:
The slow, gentle waver of a fire's light (a torch, a campfire): a little weaker and smaller now and then, never
off. Only a light that asks for it flickers, and none under reduced motion.
_Avoid_: blink, flash, pulse

**Light item**:
An item the game file says gives light when worn (a lantern held in the hand, an amulet): a light around the player
who wears it, the local player or any other in sight.
_Avoid_: lantern (alone), torch item, glowing item (that is an equipment glow)

**Collision**:
The tiles of a map that cannot be walked on.
_Avoid_: blocked tiles, walls, walkability

**Path**:
The tiles a being walks through, one after another, to reach its destination.
_Avoid_: route, way

**Leg**:
The part of a long walk the client asks the server for at once: at most 40 steps of the path, ending on a tile the
server's own search finds its way to (it refuses, without a word, a walk it finds no path for: one of more than
47 steps, or round more than its search looks at). One the server does not answer in time (a few of the link's
round trips) is asked once more, and then given up quietly; an answer that comes after all brings the walk on.
_Avoid_: stretch, segment, hop

**Walk marker**:
The ring that shows for a moment on the tile the player tapped to walk to. Crossed out, and in a color of its own,
where no path leads there; it shakes a little, unless the device asks
for reduced motion.
_Avoid_: target marker (that is the ring under the target), cursor, destination pin

**Zoom**:
How many real pixels of the screen one pixel of the art takes: the automatic zoom plus the player's zoom step, a
whole number, so the art stays sharp; only during a pinch, and the glide that settles one, is it between two. Only
the map and what is drawn on it in art pixels (tiles, sprites, particles) take it: names, bars, markers, speech
bubbles and the HUD keep their size. It changes when the screen does (a phone turned, a window resized) and when
the player zooms. The browser's own zoom of the page (Ctrl or ⌘ and `+`, `-`, `0`) is not the zoom: it stays the
browser's, also while playing, so that whoever needs it can make the HUD and the windows larger.
_Avoid_: scale, magnification

**Automatic zoom**:
The zoom a screen gets with a zoom step of 0: the whole number that fits about eleven tiles along the short side
of the screen.
_Avoid_: default zoom, base zoom, fit

**Zoom step**:
How many whole steps the player's zoom is above (in) or below (out) the automatic zoom: up to two in, and out
no further than the view range or a zoom of 1, whichever comes first. A setting, kept on the device as a step
and not as a zoom, so a turned phone or another window keeps it as near as its screen allows; a step the screen
does not allow is shown as the nearest one it does. A change glides to the new zoom in a fifth of a second, or
jumps where the device asks for reduced motion.
_Avoid_: zoom level, zoom offset, scale factor

**View range**:
How far from the local player, in tiles each way, the server tells of beings and floor items (tmwAthena's
`area_size`, 14 unless the server changed it). The server never tells the client: a game whose server changed it
says it in its game file (`viewRange`), and a deployment one of its servers whose range is another in that
server's entry of `config.json`. Zooming out stops where half the screen's long side would show
more than that, so nothing on screen is outside it while the player stands in the middle; near a map's edge,
where the camera stops, the far side of the screen may still show some of it.
_Avoid_: sight radius, draw distance, area (alone)

**Pinch**:
Zooming by moving two fingers together or apart on the map, or by a trackpad's pinch (which a browser hands over
as the wheel with Ctrl, or as Safari's gesture events). While it lasts the map follows the fingers, around the
middle of the screen, between whole zooms; when it ends the zoom settles on the nearest zoom step. A second
finger on the map cancels what the first one started (a tap; guiding the character, which stops), a third changes
nothing, and none of the fingers of a pinch taps, walks or opens anything until all are lifted. Over a window it
does nothing, and while playing the page itself never zooms. Of the wheel with Ctrl, a burst of turns: a step every
so many pixels of turns, and a mouse's notch a step whatever its size.
_Avoid_: pinch-zoom, zoom gesture, spread, two-finger zoom

**Camera**:
The part of the map the screen shows, given by the map pixel at its top left corner. It follows the local player
and never leaves the map; a map smaller than the screen is centred.
_Avoid_: viewport, scroll, view (that is the test API's map viewed)

**Smooth camera**:
The camera catching up with the local player with a soft delay, as the Mana client's, instead of being glued to
it, and shaking when the local player dies. A setting: on, unless the device asks for reduced motion and the
person never chose.
_Avoid_: lazy camera, scroll laziness (the Mana client's name for its number), camera lag, easing

**Camera jump**:
The camera put where the local player is at once, without the delay of the smooth camera: on entering a map,
on a map change, after a reconnection, when the screen or the zoom changes, and whenever the local player is
farther from the middle of the screen than half of it.
_Avoid_: snap, cut, recentre

**Camera shake**:
The short swing of the smooth camera around its place when the local player dies, once per death, as the Mana
client's.
_Avoid_: screen shake, quake, rumble, vibration (the device's)

**Screen density**:
How many real pixels the screen has per point (the browser's device pixel ratio). The texts and marks over the
map (names, bars, quest markers, speech bubbles) are sized in points, so they keep their size on any screen.
_Avoid_: DPI, retina, pixel ratio

**Stall**:
A stretch of time in which the client draws nothing (a slow phone, a tab in the background, a locked screen).
Afterwards the beings catch up with where the server has them, at once.
_Avoid_: lag (that is the network's), freeze, hiccup

**Sprite**:
The animated drawing of a being, or of one thing it wears, as a sprite file of the client data defines it.

**Action**:
What a sprite is doing (stand, walk, attack, sit, dead), which picks the animation it plays.
_Avoid_: state, pose

**Drawing top**:
The highest pixel any of a being's sprites paints in any frame of any of their actions but dead, wherever
their frames put it: a frame's empty rows above the drawing do not count, nor does which sprite comes first (a
shadow drawn under a monster may come before it). One height per being, which stays put while it stands, walks,
attacks or turns. What is drawn over a being sits on it: the monster HP bar and the quest marker.
_Avoid_: sprite top (the Mana client's getSpriteTopY, the first sprite's frame), head, frame top

**Monster HP bar**:
The bar drawn just over the drawing top of a monster that is wounded or is the target, as long as it lives,
with the HP its last announcement carried.
_Avoid_: health bar, life bar, HP bar alone (that is the local player's, in the player card)

**Dye**:
The recoloring of a sprite's images with palettes, which lets one drawing serve many colors.
_Avoid_: tint, recolor

**Effect**:
A numbered visual of the client data that the server or the client plays at a being or at a tile.
_Avoid_: animation, visual, FX

**Particle**:
One moving image or point of an effect, with its own position, speed and lifetime.

**Equipment glow**:
The effect a worn item's `<particlefx>` gives it in the client data, as the Mana client's sprite particles: it
travels with the player wearing it, for the local player and for every other player in sight, from the moment
the item shows on the player until it is unequipped or the player leaves the view.
_Avoid_: aura, item effect (an effect is a numbered visual), sparkle, glow alone

**Emitter**:
The part of an effect that keeps creating particles.
_Avoid_: spawner, source, generator

**Map effect**:
An effect file a map places at a spot of itself through an object (a fire, a waterfall, a whirlpool), which
plays while the map is shown.
_Avoid_: ambient effect, map particle, decoration

**Portal**:
A spot of a map that takes the player who steps on it to another map (tmwAthena's warp); the map marks it with
an object of type `WARP` (in any case: The Mana World's maps write `warp`).
_Avoid_: warp, door, teleporter

**Portal marker**:
The effect shown on every portal so players see where it is (stars rising, in the base data).
_Avoid_: warp effect, portal particles

**Missile**:
The particle a ranged attack fires from the attacker to the victim (an arrow, a fireball), which turns to follow
the victim and ends on reaching it. The weapon or the monster's attack names it in the client data.
_Avoid_: projectile, bullet, shot

**Monster attack**:
What one of a monster's `<attack>` elements in the client data says of its blows: the attack action its sprite
plays, the missile it fires, the hit effect on the one struck and its attack effect. tmwAthena never says which
of a monster's attacks a blow was, so a blow is attack 1 (`id="1"`), as in the Mana client, unless the monster
has a distance attack that fits it; an attack of another id with no `min-distance` is never played, and a
monster without attack 1 plays `attack` with the default hit effects. The monster's sounds are its own, not an
attack's.
_Avoid_: attack type, attack id (except for the attribute), skill, move

**Distance attack**:
A monster attack of an id other than 1 and 0 whose `min-distance` says how many tiles from the one struck its
attacker must stand for a blow to be drawn as it (the tile distance: the larger of the two distances, as
tmwAthena measures attack range, between the tiles the client has the two on when the blow is told), instead of
attack 1. Of several that fit, the one with the largest `min-distance`, and of two alike the one written later;
a hit and a miss alike. The Mana client ignores the attribute and never plays it.
_Avoid_: ranged attack (any attack that fires a missile is one, and a distance attack need not fire any),
second attack, special attack, alternate attack

**Attack action**:
The action a being's sprite plays at each of its blows: the worn weapon's (`attack_bow`, `attack_chop`…), the
monster attack's (`action`, `attack` when it names none) or `attack`. A sprite that lacks it plays `attack`.
_Avoid_: attack animation, attack pose, attack move

**Attack effect**:
The effect a monster attack names in `effect-id`, played on the attacker at each of its blows and turned to
where it faces (a fire breath).
_Avoid_: attack particle, breath, cast effect

**Hit effect**:
The effect played on the one struck by a blow that does damage: the attacker's weapon's or monster attack's
`hit-effect-id`, or `critical-hit-effect-id` for a critical; effects 26 and 28 when it names none.
_Avoid_: impact, hit particle, splash

**Floating text**:
A short text that rises from a being and fades, such as the damage of a hit. Its kind gives its color: the
local player's hit on a monster, another player's hit, a hit on a player, a critical, the local player's miss,
another's miss, a dodge.
_Avoid_: damage number, popup

**Critical**:
A blow the server marks as a critical hit; its floating text cycles through the colors.
_Avoid_: crit

**Miss**:
A blow that did no damage.
_Avoid_: whiff, fail

**Dodge**:
A miss the server marks as the struck player's lucky dodge (tmwAthena's `FLEE2`); its floating text has a word
of its own.
_Avoid_: evade, flee (that is a stat), perfect dodge

### Sound

**Music**:
The tune a map names in its `music` property, played in a loop while the local player is on that map. A map
change to other music fades the old one out first.
_Avoid_: soundtrack, background music, BGM

**Sound effect**:
A short sound of the client data's `sfx/` folder played when something happens: a hit, a miss, a monster hurt
or dying, an effect that names an `audio`, a whisper arriving. The farther the being it comes from, the quieter.
_Avoid_: SFX (except in the folder's name), noise, audio (that is the attribute of an effect)

**Sound fallback**:
The other format a game serves its sounds in, beside the client data's Ogg Vorbis files (game file
`soundFallback`: `m4a` or `mp3`; same path, other extension), for browsers that cannot play Ogg Vorbis. The
client asks for it when the browser says it cannot play Ogg Vorbis, or when an Ogg it said it could play fails to
decode; "playable" when the browser says it can play that format.
_Avoid_: alternative format, transcoded sounds, backup sounds

**Tone**:
A short sound the client makes itself, from a few square notes, rather than a file of the client data: a shop
answer's (a purchase, a sale, a refusal). It plays at the volume of the sound effects and not at all with the
sound off.
_Avoid_: blip, beep, chime, sound effect (that is a file's)

**Unlock**:
What the first touch or key press of the page does for sound: browsers keep a page silent until then.
_Avoid_: enable, activate, start

### Interface

**HUD**:
What stays on screen over the map while playing: the local player's name and bars (HP, MP and experience),
the coins under them, the minimap in the top right corner, the party list, the shortcut bar, the chat button,
in the touch HUD the thumb button, and during combat the combat items button. What the me ring offers is not a
button of the HUD. The **carried count** (the
icon of an item just picked up and how many of it are carried now) shows beside the coins only for a pick-up
flight, and takes no tap.
_Avoid_: toolbar, top bar, dashboard

**Pointer mode**:
Whether the HUD is the touch HUD or the mouse HUD, which follows the pointer used last. A finger or a pen gives the
touch HUD: the thumb button, a tap's tap action, a hold's action ring. A mouse gives the mouse HUD: no thumb button,
a left click as the Mana client's, a right click's action ring. It changes at once, either way, with a press of the
other kind of pointer or a mouse that moves; the keyboard never changes it. The page starts with the HUD of the
screen's main pointer (the mouse HUD where the screen is used with a keyboard first), and takes it again whenever
the device's pointers change.
_Avoid_: input mode (the keyboard counts for nothing), desktop mode, device mode, layout

**Key badge**:
The small mark over a button of the HUD, of the me ring or of the chat with the key that does the same thing, as
the keys window lists it: `F2` on the player card, `F6` on the minimap, `Enter` on the chat button and the send
button, `F11` on the party list, `C` on the combat items button, `S`, `F3`, `F4` and the rest on the me ring, and on the thumb button the key of what it
does now (attack, talk, pick up, stand up). Plain text, in its own theme variables. The setting "Keys over the
icons" says when: never; in the mouse HUD, while the keys window is open and on the button under the pointer or
reached with Tab (the default); or always, the touch HUD too. The shortcut bar's places show their own numbers
apart from it.
_Avoid_: hotkey label, keycap (that is the keys window's), shortcut (that is the shortcut bar's), hint

**HUD tip**:
The small card that shows in the mouse HUD beside the button of the HUD under the resting pointer: its name and
its key (a shortcut's: its item or spell, and its place's key). It goes above or below the button, never over it nor
under the pointer, inside the screen.
_Avoid_: tooltip, title (the browser's own), hover card (that is a being's or a floor item's)

**HUD piece**:
Each part of the HUD that stands on a background of its own: the player card, the coins, the minimap, the
chat button, the shortcuts and the party list. A theme may give them a
texture and a border picture. The chat lines and the notices over the map are not HUD pieces, nor are the
action buttons (attack, pick up), which keep their own color.
_Avoid_: chip, widget, HUD frame (a frame is a sprite's)

**Minimap**:
The small map of the HUD: the ground around the local player and a dot per being in sight, each kind in its
own color (the local player, NPCs, monsters, other players, party members), and the portal signs and landmark
signs around. It sits in the top right corner, as far from the screen's edge and from its top as the player card in
the left one. Touched, it opens the enlarged minimap.
_Avoid_: radar, map (that is what is played on), world map, overview

**Enlarged minimap**:
The minimap opened as a window over the map: the whole map played, with the same dots and signs and the
landmarks' names, which opens on the local player at a size that can be read (the whole map, where it fits),
and is moved by dragging and brought nearer or farther by its own zoom, never moving the character nor the
zoom of the map played. "Centre on me" brings it back to the local player. Escape, its ✕ or the minimap's key
close it.
_Avoid_: world map, full map, map window, overview

**Minimap zoom**:
How many pixels of the screen a tile takes on the enlarged minimap: from the whole map fitting it to a close
view of a few tiles, by its + and − buttons, a pinch, the wheel or the + and − keys while it is open; it glides
from one to the next as the zoom does.
_Avoid_: scale, zoom (that is the map played's), magnification

**Portal sign**:
The small mark of a portal on the minimap and the enlarged minimap, at every object of type `WARP` of the map.
_Avoid_: door marker, portal marker (that is the effect on the map), warp icon

**Landmark**:
A named place of a map that the game file lists (`landmarks`): its landmark sign on the minimap and, on the
enlarged minimap, its sign and its name. Touched there, it says its name and how many tiles it is from the
local player.
_Avoid_: point of interest, POI, pin, place (that is the shortcut bar's), location

**Party dot**:
The dot of a party member on the minimap, in a color of its own, for every other party member on the map
played: where the being is while it is in sight, and where the server last told while it is not. It goes
when the member leaves the party, the map or the game.
_Avoid_: party marker (a marker is a quest's or a portal's), party sign (a sign is a portal's or a landmark's), blip, ping, member pin

**Wide screen**, **Narrow phone**:
A screen at least 700 CSS pixels wide (a computer's, a tablet's, a phone held sideways), the width the page's
layout changes at, and one narrower (a phone held upright). What cannot be placed well and usably on a narrow
phone is left to wide screens, never squeezed in.
_Avoid_: desktop (a wide screen need not be a computer), mobile, breakpoint

**Screen**:
One of the stages that fill the whole page, one at a time: login, character selection, character creation, game.
_Avoid_: page, view, scene

**Safe area**:
The part of a phone's screen clear of what the phone puts over it: the notch or the camera's island, the status
bar, the rounded corners and the home indicator, where a swipe belongs to the phone. The map is drawn under all of
them, edge to edge, on a phone's browser and in the installed app alike; the HUD stays inside the safe area, the
chat button, the shortcut bar and the thumb button just above its bottom edge.
_Avoid_: safe zone, notch area, inset (that is how far the browser says each side of it reaches), padding

**Character selection**:
The screen that lists an account's characters, each with its name, level and look, to enter with one, create
another or delete one. An account with exactly one character goes past it into the game; the change of
character brings it back.
_Avoid_: character list, char select, lobby

**Character creation**:
The screen where an account that has no character, or one that asks for another from the character selection,
makes one: its name, hair style and hair color, with a preview of the look.
_Avoid_: character editor, signup, avatar builder

**Preview**:
The drawing of a look outside the map: the one being chosen on the character creation screen, before the
character that will wear it exists, and each character's on the character selection. It is always drawn
enlarged by a whole number of the screen's pixels per pixel of the sprite, and whole.
_Avoid_: portrait, avatar, thumbnail

**Big view**, **Direction views**:
The two parts of the character creation screen's preview: the big view shows the character large, facing one
way; the four direction views under it show it small facing each way a being faces (front, left, back, right).
Tapping a direction view turns the big view that way. On a narrow phone the preview stays pinned at the top of
the screen while the choices scroll under it; on a wide screen it stands on the left and the choices on the right.
_Avoid_: thumbnail, mini view, angle, turntable

**Walk in place**:
The character creation screen's "Walk" switch: the previews play the walk animation without moving, as the
character will walk on the map, and stand again when it is switched off. It starts on, unless the device asks for
reduced motion.
_Avoid_: animate, preview mode, play

**Hair style sample**:
One hair style on the character creation screen, drawn as the head and shoulders of the character with that
hair style in the hair color chosen, with its number; its name and its place among them ("3 of 20") are said for
the one chosen and to a screen reader for each. They scroll sideways in two rows on a narrow phone and wrap into
a grid on a wide screen. The arrows go from one to the next and choose it, as radio buttons do.
_Avoid_: thumbnail, tile (that is the map's), card (that is the character selection's), swatch

**Hair color swatch**:
One hair color on the character creation screen, shown as the tones of its palette, darkest at the bottom; the
one chosen is marked and its name is said beside the title. The arrows go from one to the next and choose it, as
radio buttons do.
_Avoid_: chip, dot, sample (that is a hair style's)

**Surprise me**:
The character creation screen's button that picks another hair style and another hair color at random.
_Avoid_: randomize, dice, shuffle, random look

**Name hint**:
The line under the name field of the character creation screen that tells, while the name is typed, what the
server will make of it: how long a name is, how many letters are missing, a letter it refuses (an accented one
with the plain letter to write instead), or that the name can be used. "Create and enter" stays off until the
name can be used; a name already taken is still told by the server, on the status line, after it. A screen reader
is told it when its kind changes (missing letters, a letter refused, a name that can be used) or after a pause in
the typing, not at every key.
_Avoid_: validation error, warning, tooltip

**Window**:
A panel that opens over the map and closes again: bag, equipment, outfits, status, skills, quests, settings,
party, shop, chat, keys, trade, storage, player menu, item card, monster card.
_Avoid_: panel (a window is one; not every panel is a window), modal, popup

**Title bar**:
The top row of a window: its name and its ✕, and what a window keeps beside them (the shop's bag count and coins,
the storage's search). It stays at the top of the window while what is under it scrolls, so the ✕ is always in
reach.
_Avoid_: header (the element's name, not the player's word), top bar (that is not the HUD's), caption

**Bag**:
The window that shows the inventory.

**Equipment window**:
The window of the local player's equipment, as the Mana client's: the local player drawn in the middle and an
equipment box per equipment slot around it. The local player is drawn as large as whole pixels allow in the room
the boxes leave it, sharp, with the tallest hat and the weapon in its hand whole. `F4` and the HUD's button open it. A box tapped, filled or empty,
opens its equipment choice. On a wide screen with room for both (not a phone held sideways, unless it has a
mouse) the bag can stay open beside it, and an item dragged from the bag onto it is equipped.
_Avoid_: character window, paper doll, gear window, inventory (that is the items carried)

**Equipment box**:
One box of the equipment window: an equipment slot, with the icon of the item in it, the amount for the
ammunition, and when it is empty a short name of its place on the body, which a game's texts may change.
_Avoid_: slot (that is the inventory's), cell, socket

**Equipment choice**:
The list an equipment box opens under the boxes (beside them on a phone held sideways), on every screen: first
the item in that equipment slot, marked equipped, with its description and all its item facts (what it needs
too), as its item card showed them; then every item of the
inventory that goes in that slot, each with its icon, its name and its differences, and what else equipping it
would unequip; or a line that says nothing carried goes there. An item whose client data asks a level above the
local player's is listed dimmed, with that level. A row tapped is selected (the selection, as in the bag), and
under it shows its button: "Put on" and the item's name equips it (unavailable for a dimmed item); for the item
equipped, "Take off" and its name unequips it. The arrow keys go from row to row.
_Avoid_: picker, dropdown, selector, comparison window, best (the client names none)

**Item tip**:
The small card that shows, on a computer, beside an item of the bag under the resting pointer: the item's name
and, for an item that can be equipped and is not, its differences, as the equipment choice shows them; for any
other item, its item facts. A phone has none: the equipment choice shows the differences.
_Avoid_: tooltip, item popup (the Mana client's), hover card (that is a being's or a floor item's)

**Dragging**:
Taking an item with the mouse's button held, or with a finger after a hold, and letting it go elsewhere, as in
the Mana client: from the bag onto the equipment window, to equip it; onto the outfits window, to add it to the
outfit shown; onto a place of the shortcut bar, which shows every place on screen while an item is dragged, to
put it there; and an item of an equipment box let go outside the equipment window, to unequip it. By finger
only on a wide screen with room for the bag beside the equipment window (a tablet), where a finger that moves
at once still scrolls; a phone has none: taps do all of it.
_Avoid_: drag and drop, DnD, moving

**Flick**:
A quick drag whose finger is lifted while still moving. On the map or the enlarged minimap it does what the drag did
and nothing goes on by itself: the browser's own **fling** (the scroll that goes on after a flick) is kept off there.
_Avoid_: swipe, throw, momentum

**Hold**:
A finger kept still for a moment before it moves or lifts. On an item of the bag or an equipment box (a third of a
second), on a screen with room for dragging, it lifts the item to be dragged. On a being or floor item of the map
(half a second) it opens its action ring, and the finger lifted then does nothing more; on the ground the finger
held guides the character. Without the hold, the finger scrolls or taps as always.
_Avoid_: long press (that is the browser's own menu), press and hold, touch and drag

**Outfit**:
A set of equipment the player saved under a number, 1 to 15, as the Mana client's: a list of items. To put it on
is to equip each of its items the character carries and does not wear yet, and first, when its "Unequip first"
is on (it is unless turned off), to unequip whatever is worn that is not in it. The outfits are kept in the
browser's storage for one account of one server, as the kept whispers are.
_Avoid_: set, loadout, wardrobe, preset, look (that is what others see)

**Outfits window**:
The window of the outfits: one at a time, its number with the buttons to the one before and after, its items,
its "Unequip first", and the buttons that put it on, add an item carried to it, and make it what is worn now.
`O` opens it, and its button in the equipment window. Right `Ctrl` with `1` to `0`, `-`, `=`, `Backspace`,
`Insert` or `Home` puts on the outfits 1 to 15 without opening it, as in the Mana client.
_Avoid_: wardrobe, outfit dialog, outfit editor

**Party list**:
The short list of the HUD that shows, while the local player is in a party, the other party members: each
one's name and, when the server tells it, its HP as a bar, or that it is dead. Beyond a few rows it says how
many more there are. Touching it opens the party window.
_Avoid_: party frame, party bar, roster, member list (that is the party window's)

**Party window**:
The window of the local player's party: its name, every party member (who leads, who is offline, who is on
another map, who is dead), the sharing, and what can be done: leave, and for the party leader, kick. Without a party it
says how to start one, and asks for the party's name when the server took none of those the client tried.
_Avoid_: social window (the Mana client's), party panel, group window

**Shortcut bar**:
The part of the HUD that holds shortcuts in twelve numbered places, as the Mana client's, so an item is used or
equipped without opening the bag, or a spell cast without typing it. It shows the places up to the last
shortcut: on a wide screen all twelve, in a row; on a narrow phone only the first five, and the other seven keep
their shortcuts for a wide screen.
_Avoid_: quick bar, hotbar, toolbar, quick slots

**Place choice**:
Where an item or a spell asked onto the shortcut bar goes, chosen by the player: the windows step aside and the
bar shows every place on screen, the empty ones too, under a line that names what is being placed. A tap on a
place, or its number key, puts it there, in place of whatever that place held; Escape, "Cancel" or a tap
anywhere else puts nothing. Either way the windows come back as they were. Dragging an item onto a place is the
same choice made in one gesture.
_Avoid_: pick mode, placement mode, slot selection

**Shortcut**:
An item, or a spell's line (a spell shortcut), set to one place of the shortcut bar. An item's stays set when
the character runs out of that item, and every shortcut keeps its place when another one is removed.
_Avoid_: hotkey, quick slot, favorite

**Place**:
One of the twelve numbered positions of the shortcut bar, which holds a shortcut or is empty. Its key is its
number for the first nine, then `0`, `-` and `=`, as in the Mana client.
_Avoid_: slot (that is a place in the inventory), cell, position

**Key**:
A key of a computer's keyboard and the action it starts while playing. The keys are the Mana client's own,
for the actions this client has.
_Avoid_: hotkey, keybinding, shortcut (that is an item on the shortcut bar)

**Keys window**:
The window that lists the keys that work and what each one does, and the mouse's two clicks. `F1` (the Mana
client's key) and `?` (the character, whatever keys a keyboard types it with) open and close it. In the mouse HUD
the HUD stays beside it, its buttons showing their key badges.
_Avoid_: help window, cheat sheet, controls screen

**Settings**:
The window where the person sets how the client behaves on this device: whether there is sound, the volume of
the music and of the sound effects, whether names and speech bubbles show over the map, whether the camera is
smooth, whether to keep fighting, the zoom step, with a button that puts it back to 0, where the action ring
opens, the thumb button's side and when the key badges show; and, where the game has them, whether the night, the
weather, the ambient life and the lively floor items show.
Kept in the browser,
for whoever uses it, whatever the account.
_Avoid_: options, preferences, setup, config (that is the server's `config.json`)

**Status**:
The window that shows the local player's HP, experience, job level and job experience, stats and skill points,
and where stat points are spent.
_Avoid_: character sheet, profile, stats window

**Overlay**:
A message that covers the whole screen and stops play until its button is pressed or the client clears it, as
during a reconnection.
_Avoid_: veil, curtain, modal

**Death card**:
The small card that shows over the map while the local player is dead: that it died, and the button to
respawn, which asks first when the local player is in a party (a party member may come to help). It leaves
the map, the chat and the windows in view and in use.
_Avoid_: death screen, death overlay, death dialog, respawn window

**New version card**:
The small card that shows over the map, after the others, when a version check finds another client version
while playing: that there is a new version, with "Reload", which loads the page anew (and so leaves the game),
and "Later", which puts it away until yet another one comes. It goes by itself when the page's own version is
served again. Play goes on under it; the client never reloads during a game by itself. It is the one card that
shows over the overlay, as its first part (a lost connection found as the page comes back, say): "Reload"
mends both, and "Later" leaves the reconnection going on behind it.
_Avoid_: update banner, update prompt, toast, notification

**Installed app**:
The client opened from the icon a person put on a device (its home screen, dock or list of apps), in a window
of its own without the browser's bars, as the manifest asks (`display: standalone`). It is the same page, from
the same deployment; the client only tells it apart to offer no install card in it.
_Avoid_: PWA, web app, home screen app, standalone (that is the browser's name for how it shows), install (alone:
a deployment is never called that)

**Install card**:
The small card at the foot of the login form that offers to install the game as an app on this device: only
where the page is not the installed app already and the browser has a way to do it, its install prompt or the
install steps. "Not now" puts it away on that device for some days. It never covers the login's fields.
_Avoid_: install banner, install prompt (that is the browser's), A2HS, popup, toast

**Install prompt**:
The browser's own question to install the page as an app, which a Chromium browser offers the page
(`beforeinstallprompt`) when the deployment can be installed; the install card's button asks it, once per offer.
Where it never comes, the install card does not show, unless the browser has install steps.
_Avoid_: install dialog, install popup, A2HS prompt

**Install steps**:
The dialog the install card's button opens where the browser has no install prompt but a way that the client can
describe for sure (Safari on an iPhone or an iPad, and the other browsers there): the buttons to tap, drawn as the
browser draws them, in order: Share, "Add to Home Screen", Add.
_Avoid_: instructions, tutorial, guide, help

**Notice**:
A short message the client shows for a moment and then removes. It may carry one button, and then stays longer.
_Avoid_: toast, alert, notification

**Map loading notice**:
The line over the map, where the notices go, that says the next map is loading, once a map change has taken more
than a moment (300 ms): the old map stays under it until the new one shows.
_Avoid_: spinner, loading screen (nothing covers the map), progress bar

**Text**:
A piece of wording shown to the person, looked up by its key in the current language.
_Avoid_: string, message, label, translation

### The game that uses the client

**Game**:
The world, story and content somebody runs on a tmwAthena server and plays through this client. The client
carries nothing of any one game.
_Avoid_: project, app, product

**Game file**:
Where a game introduces itself to the client: its name, language, theme color, icons, the texts it wants
changed, its theme, the sound format it also serves, its news file, its credit lines, the address of its
source and its companion prefixes.
_Avoid_: branding, theme (that is only the look), config

**Theme**:
A game's look: the values it gives the theme variables, in a style sheet of its own that the game file names.
A theme only redefines theme variables; it never styles the client's elements.
_Avoid_: skin, style (that is any CSS), branding, palette

**Theme variable**:
One CSS custom property of `style.css`'s variables block that names a role of the look (the page background,
a panel's surface, the text over the map, an administrator's name), never a material or a color: the page and
the drawing on the canvas take every color, font, radius and shadow from these.
_Avoid_: color token, design token, CSS variable (any custom property), palette entry

**Font role**:
What a font is used for, each a theme variable: the body (`--font-body`: what windows, dialogs and the chat say),
titles (`--font-title`: a window's title and a section's), buttons (`--font-button`: buttons and the HUD's
labels) and the first screens' titles (`--font-display`); everything else, the canvas's texts among them, keeps
`--font-ui`. In the neutral look all are the system's font.
_Avoid_: typeface slot, font token, font family (that is what a role is given)

**Game font**:
A font file in the game's folder that the game file names (`fonts`) under a family name, loaded before the first
screen shows so that no text changes its size once shown; a theme gives the family to a font role.
_Avoid_: web font, custom font, embedded font

**Companion page**:
A page of the game's own, outside the client (a notice board, a form, a town's timetable), served under the same
address as the client and shown inside the game, in the companion panel, without leaving it. The client gives it
nothing: it cannot read the client's storage, its credentials or who plays; what it must know comes in its
address.
_Avoid_: web view, embedded page, external page, mini app, plugin

**Companion prefix**:
A path the game file declares (`companionPages`) under which every address is a companion page: it starts and
ends with `/` (`/board/`). A game that declares none has no companion pages.
_Avoid_: allowed path, allow list, route, mount point

**Companion panel**:
The panel that shows a companion page over the game, which goes on under it: nearly the whole screen on a phone,
a window in the middle of a wide one, with the companion link's label as its title and a ✕. While it shows, the
keys are not the game's; closed, the NPC's dialog it was opened from is as it was. The page may ask it to close,
and nothing else.
_Avoid_: browser, web view, popup, modal, dialog (that is an NPC's; the element it is made of is written
`<dialog>`)

**Page frame**:
The part of the companion panel a companion page is shown in, the browser's `<iframe>`: it keeps the page apart
from the client (an origin of its own, scripts and forms and nothing else) and shows only pages of the client's
address.
_Avoid_: frame alone (a frame is a sprite's, or one drawing of the screen), iframe (the element's name, not the
word), embed, web view

**Companion service**:
The HTTP server a game runs beside the file server to answer under a companion prefix. The file server hands the
requests under that prefix on to it (`--companion`), so that its pages reach the player under the client's
address.
_Avoid_: backend, API, proxy (the avoided word for the bridge too), upstream, pass-through (that is a WebSocket
passed on to a bridge)

**Section title**:
The heading of a part of a window (a settings group, the storage's two lists, a trade offer, a quests list), smaller
than the window's title.
_Avoid_: subheading, header (that is the window's top), caption

**Panel**:
A light surface the client lays text and controls on: the forms of the first screens, an NPC's dialog, every
window but the chat (which is dark, over the map), the enlarged minimap, the license notice, the news, the
install steps and the companion panel. What sits on a panel (a secondary button, a card, an item slot)
is raised on it.
_Avoid_: card (a card is the death card, the trade request, an item's or a monster's), box, sheet, dialog (that
is an NPC's)

**Texture**:
A small picture of a theme, repeated edge to edge behind the panels, behind what is raised on them, or behind the
HUD pieces, over the color of that role. It is drawn at a whole multiple of its size with its pixels kept sharp,
so that pixel art stays pixel art.
_Avoid_: background image (any CSS background), pattern, skin, wallpaper

**Border picture**:
A picture of a theme drawn as the edge of every panel, or of every HUD piece: cut in nine (four corners, four
sides and the middle, which is left out), the corners drawn as they are and the sides stretched along the
edges, as wide as the theme says.
_Avoid_: frame (a frame is a sprite's), nine-patch, nine-slice, border (that is the line of the theme variable
`--border`)

**Focus ring**:
The line around the control a keyboard reached (with Tab), in a theme variable of its own, so that it shows on
whatever surface the theme gives. A control the client itself gives the focus to (the ✕ of a panel that opens,
the link a panel goes back to) shows it only when the person's last input was a key; after a tap or a click it
has the focus without the ring, until a key is pressed.
_Avoid_: outline (any CSS outline), focus highlight, selection (that is what was chosen)

**Neutral look**:
The client's own look: the defaults of the theme variables, what a game without a theme gets.
_Avoid_: default theme, base skin, fallback style

**License notice**:
The dialog, opened from the login screen and from the settings, that says under which license the client is,
without warranty, who holds its copyright, what it takes from other projects (the credits) and how to get its
source, with the game's own credit lines.
_Avoid_: about, legal, imprint, terms

**Credits**:
What the client takes from other projects, with their authors and licenses: `CREDITS.md`, the one source the
license notice shows. A game's own credit lines come from its game file.
_Avoid_: attributions page, thanks, acknowledgements

**Test world**:
The small world the repository carries for its own tests: two maps, test NPCs and monsters made only of the base
client data, with nothing of any game.
_Avoid_: demo, sample game, fixture, sandbox

**Test API**:
The stable set of questions and actions the client offers to automated tests, so a test never depends on how
the page or the code is built.
_Avoid_: debug hooks, test hooks
