# Test world

A small world for a tmwAthena server that exists only to test the client. It is not a game and carries no art
or data of its own: its two maps name tilesets of The Mana World's client data, its NPCs use classes of that
data, and its monsters and items are rows of The Mana World's server data.

| File | What it is |
|---|---|
| `world.json` | The only place where the world is described: maps, starting tile, NPCs, monsters, portals, what every character is given, the test accounts |
| `generate.py` | Writes `client/` and `server/` from `world.json`; `--check` fails if they are stale |
| `client/maps/` | The two maps as the client draws them (`.tmx`; the test room has the property `indoor`), `test-lights.tmx`, the lamp field, only drawn (lamp posts of a tileset the map embeds whose lamps carry a light's tile properties, and objects of the type `light`), and `test-large.tmx`, as large as a whole town (880 x 810 tiles, six layers in base64 and zlib, one tile with an absurd gid), which the server does not have: the smoke test only draws it; `generate.py --check` compares its layers by the tiles they hold |
| `client/catalogs/`, `client/catalogs-plain/` | Two tiny sets of client data (monsters, NPCs, an effect and a few items, no art) whose files include one another every way the client must follow, with the item index `tools/serve.py` builds of the first; the second has none, so its items, one of them with `drop="false"`, are read from `items.xml` itself; only the steps `catalog includes`, `genders in view` and `undroppable items` read them |
| `server/world/map/` | The same maps as the server reads them (`.wlk`), the list of scripts and the NPC scripts |
| `game/` | An example of a game folder for `serve.py --game`: `game.json` and a theme sheet in light wood with its pictures (`wood*.png`, textures and border pictures, which `generate.py` draws), and three HUD icons of its own (`hud-attack.png`, `hud-talk.png`, `hud-coin.png`, also drawn there) for the client's to give way to |
| `install.sh` | Assembles a server folder: The Mana World's configuration and tables, this world's maps and scripts; and `servers.json`, a list of two servers for a second file server |
| `ci.sh` | Everything below in one script, from nothing: fetches and builds what the world needs at fixed commits, starts it and runs the smoke test ([testing](../docs/testing.md#on-a-machine-with-nothing)) |
| `smoke.sh` | Runs `tools/smoke_test.py` with the accounts, NPCs and portals of `world.json`, and `--client-folder` naming this repository, the folder the test world's page is served from (the new version step changes its files' times of change) |

## What is in it

`test-1`, the test field (64 x 64 tiles of grass inside a wall), where every character starts, and `test-2`,
the test room (24 x 24), joined by a portal each way. Two tiles of the field's collision layer, (6, 44) and
(7, 44), hold the first gid of another tileset: free to the server, as tmwAthena's `tmx_converter.py` makes its
`.wlk` (`generate.py` makes them the same way), and so to the client (`collisionFirstGids` in `world.json`). The
game file (`game/game.json`) gives a night (`dayNight`, in Asia/Tokyo time, with two of the outfitter's weapons as light items) and weather by the default bits, lists `test-large` among its indoor maps (`indoorMaps`), switches on the lively floor items (`livelyItems`) and lets butterflies loose (`ambientLife`: three on every outdoor map, and forty asked for on `test-large`, of which the client shows its twelve at most), and names landmarks on the field and on the large field, three close together there, one
with an icon (`game/landmark.png`, made for this world) and some bad entries the client leaves out. It also names two fonts of `game/fonts/` (Pixelify Sans and Nunito, SIL Open Font License 1.1, their texts beside them) as Test Title and Test Body, which the theme gives to the font roles, and two bad ones (a file that is not there, a path out of the folder). On
the field (and a tile walled in on its eight sides, `pocket` in `world.json`, which no path reaches):

| NPC | Smoke test option | What it does |
|---|---|---|
| Greeter | `--npc` | A dialog of two messages |
| Layers | `--layered-npc` | A figure made of five sprites (class 106 of the client data) |
| Asker | `--prompt-npc` | Asks for a number and a text, then offers a menu whose first option opens a shop |
| Shopkeeper | `--shopkeeper` | A plain shop: something usable and cheap, something plain, a piece of equipment |
| Summoner | `--summoner` | Puts a Maggot on the tile of whoever talks to it |
| Crier | `--announcer` | Makes the server send an announcement, signed or unsigned, to whoever asks |
| Painter | `--painter`, `--painter-item` | Lines with text codes (colors, bold, links to an item the character carries, a key's name, a separator), codes that are none and text that would be markup in a page; then a prompt whose answer it says back, and a choice whose options carry codes |
| Clerk | `--companion-npc` | A line with a companion link to the world's companion page (`/companion/page.html`, with a query and a fragment), a line with one to a page that is missing, and a line of links that are none: a path under no companion prefix, another site's, one that climbs out of the prefix and an `http` address |
| Banker | `--banker`, `--unstorable-item`, `--undroppable-item` | Opens the storage from its dialog: with the dialog waiting behind, which goes on when the storage closes, or after closing it; lends the one item of the base that no storage takes (nor does the server let it be dropped), and takes it back, with whatever the character carries of its supplies beyond what the world gives (a test that failed with a supply stored makes the next login hand out another) |
| Chest | `--storage-chest` | Opens the storage with no dialog |
| Changer | `--gender-npc`, `--gendered-item` | Gives whoever asks the gender chosen: female, male or neutral (`set Sex`); the item is the supplies' shirt, which the base draws differently on a female character |
| Outfitter | `--outfitter`, `--outfitter-items` | Lends equipment for every equipment slot but the torso's and the shield's: a bow (two-handed) and a dagger, arrows, a necklace and a hat whose data gives them an equipment glow, two rings, gloves, boots and trousers; and takes all of it back. The bow's and the arrows' scripts call functions of the base's scripts, which the world leaves out: empty ones stand in |
| Teacher | `--teacher` | Gives magic, a school of magic and two focus skills with skill points, a job level and full MP; activates and deactivates a focus skill; takes it all away. Beside it live two spells of the world's own, `#glow` (cast on oneself or on whoever is named) and `#dart` (an attack spell), registered by scripts that need none of the base |

Five Maggots live in a corner of the field. A hidden NPC gives every character that logs in what the test
needs to carry: coins, a shirt and five of an item that is neither used nor worn (`supplies` in `world.json`).

The world's `skills.xml` stands in front of the base's: sets of basic skills, magic and focus skills, and in a
file it includes, the two spells, each with the line its spell shortcut sends.

There is no quest: the quest log window is only opened by the test.

## What you need

- A built **tmwAthena** (`tmwa-login`, `tmwa-char`, `tmwa-map`): https://git.themanaworld.org/tmw/tmwa
- Clones of The Mana World's **server data** and **client data**:
  https://git.themanaworld.org/tmw/serverdata and https://git.themanaworld.org/tmw/clientdata.
  The world was tested with server data `44de26ab` and client data `fe76a0ca` (the monsters in a file each),
  and with the ones before, `4ef04c2f` and `fcab1dac` (every monster in `monsters.xml`).
- The **WebSocket bridge** `ws-tcp-proxy` (Rust), from the branch `ws-tcp-proxy` of the Mana client's
  repository, https://git.themanaworld.org/mana/mana (tested at `ac69c1fb`): a browser can only open
  WebSockets, and the game servers speak plain TCP.
- **bash 4 or later and the GNU tools** (`cp -t`, `realpath -m`) for `install.sh` and `smoke.sh`: any current
  Linux; on macOS, a newer bash and coreutils than the system's.
- **Python 3** for the file server and the tools, and for the smoke test a **headless Chromium** that listens
  for the DevTools protocol.

## Running it

Everything on one machine, with tmwAthena's default ports. `SERVERDATA`, `CLIENTDATA` and `WORLD` are folders
of yours; `WORLD` is created. `install.sh` refuses a target that is not a folder of its own: it must be new,
empty, or one it assembled before (it leaves a `.test-world` file there), and outside the server data and
this repository, because it rebuilds the folder's configuration, tables, maps and scripts.

```sh
test-world/install.sh --serverdata SERVERDATA --target WORLD

# The three servers, each from its folder of the world (in three terminals, or in the background):
(cd WORLD/login && tmwa-login)
(cd WORLD/world && tmwa-char)
(cd WORLD/world/map && tmwa-map conf/test-map.conf)

# The bridge: only the three game ports may be reached through it.
ws-tcp-proxy --listen 127.0.0.1:8092 --allow 127.0.0.1:6901 --allow 127.0.0.1:6122 --allow 127.0.0.1:5122

# The client: this world's maps before the client data, and this world's game folder.
tools/serve.py --data test-world/client --data CLIENTDATA --game test-world/game \
  --game-host 127.0.0.1 --bridge 127.0.0.1:8092
```

Open http://127.0.0.1:8093/ and make an account from the login screen.

### The companion page

The game file declares the companion prefix `/companion/`, and the Clerk's companion link leads to a page under
it. `test-world/companion.py` is the world's companion service: one page, which tells what it can reach from
inside the companion panel. Start it, and give the file server its address:

```sh
test-world/companion.py --port 8096
tools/serve.py --data test-world/client --data CLIENTDATA --game test-world/game \
  --game-host 127.0.0.1 --bridge 127.0.0.1:8092 --companion /companion/=127.0.0.1:8096
```

Without them the Clerk's link opens a companion panel that says the page did not load, and the smoke test's
`companion pages` step says SKIP.

### A page with two servers

`install.sh` also writes `WORLD/servers.json`: a server list ([Deploying](../docs/deploying.md#several-servers))
with a server where nothing listens, "Nowhere", first, and this world's (`servers` in `world.json`). A second
file server started with it shows the server choice on its login screen, and the smoke test's `server list`
step plays against it:

```sh
test-world/install.sh --serverdata SERVERDATA --target WORLD \
  --servers-data "$PWD/test-world/client" --servers-data CLIENTDATA \
  --update-host http://127.0.0.1:8094/game/updates
tools/serve.py --port 8094 --data test-world/client --data CLIENTDATA --game test-world/game \
  --servers WORLD/servers.json
```

With `--update-host http://127.0.0.1:8094/game/updates` the login server announces that second file server as
its update host: `test-world/game/updates/news.txt` is then what a page reads as the server's news when its game
names no news file (`serve.py` lets pages of other origins read a `news.txt` of the game's folder). The smoke
test's `news` step reads it from there, and `smoke.sh` tells the step to expect that announcement whenever
`SMOKE_SERVERS_URL` is set (`SMOKE_UPDATE_HOST` names another, or none when empty): the step fails if the
client did not read it from the login server. With no update host expected, the step feeds the client the
address instead and says so. The game's own news file is `test-world/game/news.txt`.

`--bridge IP:PORT` (default `127.0.0.1:8092`) is the bridge both servers are reached through and
`--silent-port` (default 6909) the port nothing listens on; allow it on the bridge too
(`--allow 127.0.0.1:6909`), so that the bridge tries it and finds nobody, as with a server that is down.
`--servers-data` gives this world's server data folders of its own, written as the file server will find them
(the smoke test then checks that the maps are asked for there); without it both servers use the common ones.

The file server listens on the machine itself. To play from another device, start it with `--host 0.0.0.0`
(anyone on the network then reaches the page and the login), give `install.sh` the machine's address on that
network with `--ip ADDRESS`, and use that address in the three `--allow` and in `--game-host`: the servers tell the client where to connect
next, and it is the only address the bridge will then be asked for.

## Testing the client against it

```sh
docker run -d -p 127.0.0.1:9333:9222 --shm-size=1g chromedp/headless-shell:158.0.8127.18 \
  --disable-gpu --window-size=390,844

test-world/smoke.sh                    # every step: about 39 minutes on a Raspberry Pi 5
test-world/smoke.sh --quick            # all but the group slow: about 30 minutes
SMOKE_SERVERS_URL=http://127.0.0.1:8094/ test-world/smoke.sh   # with the page that lists two servers too
test-world/smoke.sh --list             # the steps, their groups and what each needs; starts nothing
test-world/smoke.sh --group chat       # the steps of a group, and those they need
test-world/smoke.sh --only whisper     # one step, and those it needs
test-world/smoke.sh --log FILE         # also written to a file
```

The first run creates the accounts `bot1`, `bot2` and `bot3` (their password is made up and kept outside the
repository, in `~/.local/state/manantial/smoke-password` or under `XDG_STATE_HOME`, or taken from
`SMOKE_PASSWORD`) and their characters. `bot3` is kept without a
character: the test creates and deletes its characters on every run. A browser in a container must reach the
file server by an address of the machine, not `127.0.0.1`: start the file server with `--host` set to that
address and give the address in `SMOKE_URL`.

A step that needs something this world does not have says SKIP and why. Only one run at a time plays against
a browser or a world: a second one is refused at once ([Testing](../docs/testing.md#one-run-at-a-time)).

## Changing it

Edit `world.json`, run `test-world/generate.py`, install again and restart the map server. An item the world
gives or sells must be one whose script calls no function the world does not load: The Mana World's item
scripts call functions defined in its NPC scripts, which this world leaves out, and using such an item stops
the map server. The banker lends one (the only item of the base that cannot be stored), so the world defines
that function itself, empty (`lends` in `world.json`).

## Licenses

The scripts and the map layouts of this folder are under the client's license (AGPL-3.0-or-later). The
tilesets, sprites, sounds and tables they refer to belong to The Mana World and keep their own licenses
(GPLv2 for both repositories; per graphic, the client data's `license.md`). See `CREDITS.md`.
