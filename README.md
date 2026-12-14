# manantial

A web client for tmwAthena servers, designed for phones first: ordinary text fields (the phone's keyboard appears
by itself), an HTML interface and buttons made for fingers, and on a computer the Mana client's keys and clicks
(the HUD follows the pointer used last: a finger's or a mouse's). It speaks
the tmwAthena protocol with the same server and the same client data (`.tmx` maps, XML sprites) as the Mana
client, from a browser, with nothing to install.

**It is an engine, not a game.** The repository carries nothing of any particular game: no name, no icons, no
places, no colors of its own. What belongs to the game that uses it lives in that game's own folder, which the
file server takes with `--game`: a name, texts, icons and a theme (see [the game file](docs/game-file.md) and
[Theme](docs/theme.md)).

## Status

It plays: login and account creation, several characters, walking by touch and by keyboard, zooming the map by a pinch, keys or the wheel, NPC dialogs and
shops, storage, quests, the equipment window and outfits, skills and spells (typed or on the shortcut bar), fighting monsters and other players, dying with the game still in view, trade, parties
(with their members on the minimap), a game's own companion pages opened from an NPC's line, chat with tabs, whispers, item links and emotes, sound, a night by the game's clock with lamps and lanterns, rain and fog, floor items that hop, twinkle and fly to the bag, butterflies over the maps a game names, and coming back by itself after a
lost connection (also opening again by itself a connection whose handshake is held on the way), and it offers
to be installed as an app from the login screen. [docs/features.md](docs/features.md) describes each feature.

It does not do everything the Mana client does: the bag's search and bars, among others. [ROADMAP.md](ROADMAP.md) lists
what is missing by priority, and [docs/mana-comparison.md](docs/mana-comparison.md) compares the two clients
feature by feature.

## What it needs

- A **tmwAthena server** (`tmwa-login`, `tmwa-char`, `tmwa-map`) with a world.
- The **client data** of that world, in The Mana World's format.
- A **WebSocket bridge** between the browser and the server's TCP ports: `ws-tcp-proxy`, of the Mana project.
- **Python 3** for the development file server and the tools (standard library only), and a headless Chromium
  for the automated tests.

There is no build step: the modules are JavaScript that the browser loads as they are.

## Phones first, wide screens too

What cannot be placed well and usably on a narrow phone (one held upright) is left to wide screens, a computer, a
tablet or a phone held sideways, never squeezed in; what is basic, as equipping, stays on the phone, laid out to
fit. [docs/features.md](docs/features.md#narrow-phones-and-wide-screens) lists what a narrow phone does without.

## Quick start with the test world

The repository carries a small world made for its tests, with no art of its own: it is drawn with The Mana
World's client data. [`test-world/README.md`](test-world/README.md) has the whole procedure; in short:

```
test-world/install.sh --serverdata SERVERDATA --target WORLD      # puts the world together
# start tmwa-login, tmwa-char and tmwa-map on WORLD, and the bridge (see test-world/README.md)
python3 tools/serve.py --data test-world/client --data CLIENTDATA --game test-world/game \
  --game-host IP --bridge IP:PORT                                 # the client, at http://IP:8093/
test-world/smoke.sh                                               # plays a session and says what passes
```

## Using it for your game

Serve the client with your game's client data before the base's and your game's folder:

```
python3 tools/serve.py --data YOUR_CLIENT_DATA --data BASE_CLIENT_DATA --game YOUR_GAME_FOLDER \
  --game-host SERVER_IP --bridge SERVER_IP:BRIDGE_PORT
```

- [docs/game-file.md](docs/game-file.md): `game.json`, where the game gives its name, language, texts, icons,
  theme, credits and the address of its source, and the companion prefixes under which pages of its own are
  shown inside the game (a notice board, a form), handed on to its companion service with
  `serve.py --companion /board/=HOST:PORT`.
- [docs/theme.md](docs/theme.md): the theme variables, which are all a theme may change, the pictures among them
  (textures and border pictures over the panels and the HUD pieces).
- [docs/deploying.md](docs/deploying.md): what to put in front of players, what the license asks of you, how
  devices get a new version of the client, and the server risks to know.

## Testing

```
python3 tools/validate.py     # syntax, languages, theme rules, license headers, the file server
test-world/smoke.sh           # a real session in a headless browser, against the test world
```

[docs/testing.md](docs/testing.md) describes the tools, the smoke test's steps and how to look into a failure on
a device; [docs/test-api.md](docs/test-api.md), what a test can ask the running client (`window.webClient`).

## Files

| File | What it contains |
|---|---|
| `js/net.js` | WebSocket connection; builds and reads packets by field name |
| `js/packets.js` | Packet table, generated from tmwAthena's `tools/protocol.py` |
| `js/session.js` | Login: login server, char server, map server; creation of the account; the account's characters (enter, create, delete) and the change of character |
| `js/party.js` | The local player's party: creating it by inviting, the invitation, the members and their HP, the sharing, the party chat, kicking and leaving, and every answer of the server |
| `js/trade.js` | A trade with another player: the request, the two offers, confirming, agreeing, cancelling, and every answer of the server |
| `js/storage.js` | The account's storage while the server holds it open: its lists, storing and retrieving, closing, and what the server refuses |
| `js/reconnection.js` | The attempts to come back after a lost connection and their waits |
| `js/resources.js` | Loading of XML and images; dyes for sprite sheets |
| `js/sprites.js` | Animated sprites in the Mana ecosystem's XML format |
| `js/map.js` | `.tmx` maps, drawing in chunks, animated tiles and path finding |
| `js/minimap-view.js` | The enlarged minimap's view (its zoom, kept inside the map, gliding) and where the landmarks' names go |
| `js/path-search.js` | The server's path search, translated from tmwAthena's `path.cpp`: the path the server walks a being along |
| `js/data.js` | Which sprites and which name each NPC, monster and item has, following the data's `<include>`s (a monster's or an NPC's own file is read when it shows up); items come from `/index/items.json` |
| `js/world.js` | Game state: beings and their clothing, floor items, bag, chat history; incoming packets and the player's actions |
| `js/main.js` | Screens (login, character selection, character creation, game), drawing loop, touches, keys and interface (HUD, bag, shortcut bar, chat and its commands, speech bubbles, dialog, keys window) |
| `js/shortcuts.js` | The places of the shortcut bar, the item each one holds, and how they are kept in the browser's storage |
| `js/equipment.js` | The equipment slots as the equipment window shows them, the slot an item goes in, what fits a slot (from the Mana client's `inventoryhandler.cpp` and `equipmentwindow.cpp`); what equipping an item takes off (as tmwAthena's `pc_equipitem`) and its differences |
| `js/outfits.js` | The outfits, kept in the browser's storage per account and server, and which items one puts on (from the Mana client's `outfitwindow.cpp`) |
| `js/ignored.js` | The players an account ignores, kept in the browser's storage |
| `js/item-links.js` | Item names between square brackets turned into item links in a line sent (from the Mana client's `chattab.cpp`) |
| `js/whispers.js` | The kept whispers: an account's whisper tabs and their lines, kept in the browser's storage |
| `js/audio.js` | Music and sound effects: unlocking, volumes, distance, fades, the page hidden; the client's own tones (a shop answer's) |
| `js/settings.js` | The settings of the device, kept in the browser's storage |
| `js/texts.js`, `languages/` | Texts by language and the ones each game changes |
| `js/particles.js` | Particle engine |
| `js/news.js` | The news: where it is read from, reading it within limits, its rows, which links may be opened, and what the browser remembers of it |
| `js/companion.js` | Companion pages: the companion prefixes a game file declares, and which link of a text leads to a companion page |
| `js/text-codes.js` | The text codes of a script's text or a chat line (colors, bold, links, key names), read into runs |
| `js/hud-actions.js` | What the HUD offers: a target's ring buttons (by finger or a right click) and what the thumb button does now |
| `js/hud-icons.js` | The client's own HUD icons (line drawings: the ring's and the thumb button's, the combat items button's, the coins, the shop's), which a game's pictures replace |
| `js/combat-items.js` | The combat items: the usable items carried in their order (the one used last first, kept in the browser's storage) and where the strip's buttons go |
| `js/theme.js` | The theme variables the drawing on the canvas reads, read again when a game's theme loads |
| `style.css` | The page's look: the theme variables (the neutral look) and every rule, which takes its colors from them |
| `js/version.js` | The client version the page was served with and the version check that finds a new one |
| `js/install.js` | The install card's knowledge of the browser: the installed app, its install prompt, the install steps it has, and "Not now" kept in the browser's storage |
| `js/diagnostics.js` | Sends the development server the errors and key moments, for debugging on devices |
| `index.html`, `manifest.webmanifest` | The page and what lets it be installed as an app |
| `diagnostics.html`, `keys.html`, `particles.html` | Development pages: connection diagnostics, key probe, particle gallery |
| `tools/` | The development file server, the packet table's generator, the validator and the smoke test (see [docs/testing.md](docs/testing.md)) |
| `test-world/` | The world the smoke test plays in |
| `GLOSSARY.md` | The words the code and the documents use, and the ones to avoid |

## Limits and server risks

Known limits of the client, and risks that belong to the server but that whoever runs a game meets (a weak point
in the server's trade, the password length, everyone arriving from the bridge's address), are in
[docs/deploying.md](docs/deploying.md): "[Known limits](docs/deploying.md#known-limits)" and
"[Known server risks](docs/deploying.md#known-server-risks)".

## License and credits

manantial is free software under the **GNU Affero General Public License, version 3 or later**
([LICENSE](LICENSE)). Parts of it derive from tmwAthena and from the Mana client, under the GNU GPL, versions 3
and 2 or later, whose texts are in [LICENSES/](LICENSES); [CREDITS.md](CREDITS.md) says
which, and the client shows it to every player in its license notice. If you serve a modified version, the
license asks you to offer its source to your players: see [docs/deploying.md](docs/deploying.md#license).

Copyright © 2026 Daniel Pérez and contributors.
