# Deploying

What a game needs to put the client in front of players, what the license asks of whoever does, and the limits
and server risks known today.

## What it needs

- **A tmwAthena server**: `tmwa-login`, `tmwa-char` and `tmwa-map`, with the game's world.
- **The client data** the Mana client would use for that world: `.tmx` maps, XML sprites, images, sounds. The
  file server takes one or more folders with `--data`, the game's own before the base's, so a file of the game
  hides the base's file of the same path.
- **A WebSocket bridge.** A browser cannot open the server's TCP connections, so something must pass WebSocket
  connections on to them. The client speaks to `ws-tcp-proxy`, of the Mana project: it asks it for `/IP/port`,
  and the bridge must allow exactly the three ports of the game server and nothing else.
- **The game's folder** (`--game`): `game.json` and what it names. See [the game file](game-file.md) and
  [Theme](theme.md).

There is no build step: the modules are JavaScript that the browser loads as they are. `js/packets.js` is the
only generated file; it is regenerated with `tools/packets.py` when the server's protocol changes.

## The development file server

```
python3 tools/serve.py --host 0.0.0.0 --port 8093 \
  --data GAME_CLIENT_DATA --data BASE_CLIENT_DATA --game GAME_FOLDER \
  --game-host SERVER_IP --game-port 6901 --bridge SERVER_IP:BRIDGE_PORT --log web-client.log
```

It listens on the machine itself (`127.0.0.1`) unless told otherwise: `--host 0.0.0.0` serves every network
the machine is on, and whoever reaches that port reaches the page and, through `--bridge`, the game server's
login. `--game-host` is the IP the game server announces to its clients, and `--bridge` where the bridge listens; the
file server passes the page's WebSocket connections on to it, so players reach everything through one port.
With `--game-host`, only connections that ask for that IP are passed on, whatever the bridge's own allow list
says. `--public NAME` makes it answer to a public name too, behind a proxy that gives the player's address in
`CF-Connecting-IP`; that header is believed only then, or from the machine itself. What it serves and what it refuses is in [Testing](testing.md#tools).

It is a development server: one thread per connection and no TLS; nothing limits how many connections it
passes to the bridge, and a silent one is kept for ten minutes. `POST /log` (with `--log`) takes lines from
anyone who reaches the port, up to 2 MiB in all, after which it writes no more: a file for a test session, not
a record to rely on. In front of players it belongs behind a web
server or a proxy that gives it `https://`, and that web server may as well serve the files itself (see
[License](#license) for what it must then serve too).

## License

The client is under **AGPL-3.0 or later**. Why:

- `js/packets.js` is a mechanical extraction of tmwAthena's `tools/protocol.py`, which is AGPL-3.0 or later.
- The dyes in `js/resources.js` (`paletteColor`, `applyDye`), the particle engine in `js/particles.js` and the
  ambient layers, animated tiles and layer masks in `js/map.js` are translations of code of the Mana client,
  GPL-2.0 or later: they are derived works.
- Since the modules are loaded together in the browser, the served client is under AGPL-3.0 or later. Serving it
  is distributing it: it requires a license notice, accessible source and a visible link to the code from the
  client.

What the client does about it:

- **The license notice.** "License and source", under the login form and at the bottom of the settings window,
  opens a dialog over any screen (`<dialog id="license">`, `js/main.js` "license notice"): what the program is,
  its copyright line, the AGPL notice with its "without any warranty" sentence (in both languages; the Spanish
  one says it is a courtesy translation), a link to the full `LICENSE` (English), where the source is, the
  credits and the game's own lines (`credits` in the game file). It takes the focus, keeps Tab inside, closes
  with Escape or its button and gives the focus back to what opened it; on a phone its text scrolls inside it.
- **The credits** come from `CREDITS.md` and nowhere else: the server serves that file and the notice shows it
  (its copyright lines at the top, each row of its table as a box). A new derived file is credited by adding a
  row there.
- **The source.** The modules are served as they are written (no build, nothing minified); the notice says so
  and names the one generated file (`js/packets.js`, from `tools/packets.py` and tmwAthena's `protocol.py`, at
  the commit `CREDITS.md` gives) and the item index `serve.py` builds from the game's data. The notice links to
  the game's `sourceUrl`, or to manantial's repository (`https://github.com/dapanas/manantial`) when the game
  file gives none.
- **License headers.** Every code file of the client starts with `SPDX-License-Identifier: AGPL-3.0-or-later` and
  the copyright line of `CREDITS.md`; `js/map.js`, `js/particles.js` and `js/resources.js` say
  `AGPL-3.0-or-later AND GPL-2.0-or-later` and carry the Mana client's copyright lines; `js/packets.js` gets its
  header from `tools/packets.py`. `tools/validate.py` fails on a code file without them, and on a file of
  `CREDITS.md`'s table whose header does not point there. `manifest.webmanifest` is JSON, which has no comments:
  it has none.

**What it asks of you.** If you serve the client as it is in this repository, the default link is enough. If you
change it, however little, the AGPL (section 13) asks you to offer your players the source of the version they
are using: publish it and set `sourceUrl` in your game file to it. A server other than `serve.py` must also
serve `LICENSE` and `CREDITS.md` beside the page, since the notice reads them. The game's own content (maps,
art, texts, the game file, a theme) is not part of the client and keeps whatever license the game gives it.

A tmwAthena server that was modified has the same duty on its own: tmwAthena is under a combination of GPL-3.0
or later and AGPL-3.0 or later, and it answers `@source` with the address set at build time.

## Known limits

**The test API is always on.** `window.webClient` (see [Test API](test-api.md)) is there in every page, with
calls that send and feed packets. It gives a player nothing the browser's own tools do not: whoever plays
controls their browser and their connection, and the server is what has to hold the rules.

**Two tabs of one account changing the password at the same moment.** The char server sends the answer to a
password change (`0x62`, from the login server's `0x2741`) to the first connection of the account it finds
(`tmwa/src/char/char.cpp`), and the packet carries nothing that ties it to a request: with two connections of
the account on the character selection, both changing the password within the same seconds, one may take the
other's answer and announce "changed" or a refusal that was not its own. The client does not confirm every
"changed" with a login: that would cost every change a few more seconds and a turn of the login server's one
login every 5 s per address, which behind the bridge every player shares (they all arrive from the bridge's
address), and it could still not learn a password typed in the other tab. What the client does instead: an
answer that waits before a request is dropped, and after any answer the other password stays as an untested one
(two at most, so an answered change followed by a refused one keeps both), so if the password the session holds
is refused at its next login, it tries them and says which one works. At worst the tab that took the wrong
answer goes to the login screen at its next login, where the person types the password they know.

**Equipped ammunition cannot be unequipped.**

**Not measured on a phone:** the memory the map chunks take there, and whether 32 MiB of them suits every phone.

## Known server risks

These belong to the server, not to the client, but whoever puts a game in front of players meets them.

**A base item whose script calls a function that the world does not load takes down the whole server** when it
is used or equipped (`fatal: script: callfunc: function not found`). A world that loads the base's item table
but not all of the base's scripts has such items: giving arrows to a character was enough (`CheckAmmo`). Before
a shop, a monster or a script hands out a base item, check that the functions its script calls are loaded.

**The server's trade between players has weak points.** This client defends its own player against them (see
"Trade between players" in [features.md](features.md)); a player of another client is not protected. The
details are withheld here until they are reported to the server's project.

**Through the bridge, all players reach the server from the bridge's address.** The server's limit on password
attempts does not slow them down and nobody can be banned by IP: limiting by real address has to happen in the
web server that goes in front of the bridge. The login server also takes one login every 5 s per address, which
all of them share.

**The length of a new password.** The client asks for 8 characters for a new account's password or a change.
That is the client's check: the minimum that counts is the one the server enforces, so set it there too.

**Account creation is open** to anyone who reaches the login server, as on any tmwAthena that allows it.
