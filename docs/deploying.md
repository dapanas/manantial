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

There is no build step: the modules are JavaScript that the browser loads as they are (the development file
server only rewrites the pages' references to them, see [below](#updates-and-the-browsers-cache)). `js/packets.js` is the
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

## Updates and the browser's cache

A device must run the client that is served now, not one it kept. Revalidation alone (`Cache-Control: no-cache`)
was not enough: an iPhone, both in Safari and as an app added to the home screen, asked again for the page and the
game's style sheet on each start but took every module and `style.css` from its cache without asking, and kept
running the old client after an update, closed and opened again.

So `tools/serve.py` gives the client a **client version** and **versioned addresses**:

- The client version is a short code (12 hexadecimal digits) of the path, size and time of change of every file
  of the client folder that it serves (the pages, `style.css`, the manifest, `js/` and `languages/`). It is
  worked out again at most once a second, so a `git checkout` or a copy of new files changes it without
  restarting the server.
- The pages (`/`, `index.html` and the development pages) are served with their references to the client's code,
  style sheet and languages rewritten to `v/<version>/…` (`src` and `href` attributes, and the imports of an inline
  module), and with `<meta name="client-version" content="<version>">` at the top of the head. A module's own
  relative imports then resolve under the same prefix, so every module of a new version has a new address. A page
  is asked again every time (`no-cache`); its entity tag is the version, so it is answered with `304` only while
  nothing of the client changed.
- `v/<version>/PATH` serves the client's file at `PATH`, only for `js/*.js`, `languages/*.js` and the style
  sheets at the folder's top. For the version served now it may be kept for good
  (`public, max-age=31536000, immutable`), as long as the file has not changed since the version was worked out
  (one changed within that second is not surely in it, and is asked again); for another version (a page that loads as the update lands) the file
  of now is served, asked again every time.
- `version` answers the version served now, never kept (`no-store`).

What does **not** go under the client version: the game's own files (`game.json`, the theme's style sheet,
icons, news), which keep their revalidation with `Last-Modified` (the iPhone did follow it for the theme's style
sheet), and the client data, which has a version of its own.

**The data's version.** `serve.py` works out a short code of the path, size and time of change of every file of
the data folders (a few thousand files looked at, none read: some hundredths of a second), again at most every
10 seconds, and `/config.json` gives it (`dataVersion`, also in each entry of a server list, from that server's
folders). The client asks for every data file with it (`maps/town.tmx?v=…`), and `serve.py` answers a file asked
for with the version of now, unchanged since it was worked out, with
`Cache-Control: public, max-age=31536000, immutable`: the browser keeps it and asks nothing more, where it used to
ask again for every file of a map each time it was entered (a town of 23 tilesets: 45 questions, seconds over a
slow link). Asked for without the version, or with another one, it is asked again every time as before. Data
changed while `serve.py` runs (a map edited, new art) gets a new version within 10 seconds, and a page loaded
from then on reads the new files; a page already open keeps its version until it loads again. A server that
serves the data itself must change the data's address when the data changes, or not keep it for long.

A page that stays open learns of an update by itself (see [What the client does](features.md#a-new-version)): it
asks `version` at the start, when it shows again and every 5 minutes, reloads by itself on an untouched login
screen and shows the new version card in the game. The start line of the diagnostics log says the version each device runs
(`client version <version>`).

### Behind another web server

The client works as it is from any static web server: the pages then carry no client version, the modules
load from their plain addresses, and the page never asks `version` (a page without the meta has nothing to
compare). What is lost is the guarantee above: a device that keeps modules without asking again may run an old
client after an update. To keep it, a deployment can either

- put the files under a new path at each update and serve the page with it, as `serve.py` does: copy `js/`,
  `languages/` and `style.css` to `v/<version>/`, write the pages with their references rewritten and the meta,
  and a `version` file with the version (served `no-store`); the versioned folder may be served with
  `Cache-Control: public, max-age=31536000, immutable` and the pages with `no-cache`; or
- run `serve.py` behind the web server for the client's own paths (`/`, `*.html`, `/version`, `/v/`), and serve the
  rest as it likes.

Without either, serve every client file with `Cache-Control: no-cache` and an `ETag` or `Last-Modified`, which
is what most browsers follow.

## Several servers

A deployment may offer several servers **of the same game**: one game file, one theme, one set of texts, and a
list of places to play it (a main server and a testing one, two regions). The list is the deployment's: players
add no server of their own and the client downloads no public list. With one server, which is every deployment
that says nothing about it, nothing changes: `/config.json` and the options above stay as they were, and the
login screen shows no server choice.

With `serve.py`, the list is a JSON file given with `--servers FILE`, in place of `--game-host`, `--game-port`,
`--bridge` and `--bridge-port`:

```json
[
  {"name": "Main", "description": "Where everybody plays.",
   "gameHost": "203.0.113.5", "gamePort": 6901, "bridge": "203.0.113.5:8092"},
  {"name": "Testing", "description": "New content first; wiped now and then.",
   "gameHost": "203.0.113.6", "gamePort": 6901, "bridge": "203.0.113.6:8092",
   "data": ["TESTING_CLIENT_DATA", "BASE_CLIENT_DATA"], "trade": false}
]
```

| Key | What it is |
|---|---|
| `name` | Required, up to 40 characters, no two alike. The login screen shows it, and the browser remembers the last server chosen by it: renaming a server makes browsers that had chosen it start on the first one again. |
| `description` | A line shown under the list for the chosen server (up to 200 characters). |
| `gameHost` | Required: the IPv4 address that server's login, char and map servers announce to clients, as its bridge reaches them. It is the only address its bridge is ever asked for. |
| `gamePort` | Its login server's port; 6901 when absent. |
| `bridge` | Required. `IP:PORT` (an IPv4 address or a host name; no IPv6): where its WebSocket bridge listens, as the file server reaches it; the file server passes the page's connections on to it. That leg is plain TCP and carries the game's passwords: it is for a bridge on the same machine or on a private network. Or a `ws://` or `wss://` address: a bridge the browser reaches by itself; the file server passes nothing on for that server. A bridge somewhere else belongs here, as `wss://`. |
| `data` | Optional: a folder, or a list of folders in order of priority (as `--data`), with client data of its own; a relative one is looked for from the folder the file server is started in. Without it the server uses the common `--data` folders. Like those, such a folder is served whole (every file in it that does not start with a dot), not a closed list of kinds of file: give it only client data. |
| `trade` | `false` turns trading between players off on that server (`--no-trade` does it for every server that does not say). |
| `viewRange` | That server's `area_size` (its `battle_athena.conf`), when it is not the game's: a whole number from 5 to 40, over the game file's `viewRange` (see [the game file](game-file.md)). It decides how far the player may zoom out there, and so how much memory the page may keep for the map: about 32 MiB on a phone at its automatic zoom, 48 MiB with 20 (a zoom of 2), 88 MiB with 40 (a zoom of 1), never over 128 MiB. `serve.py` refuses to start with anything but a whole number from 5 to 40; the page leaves anything else for the game's, with a warning. |

An unknown key, a missing `gameHost` or `bridge`, a name given twice or a data folder that does not exist keeps
the file server from starting, with a line that says which entry is wrong.

**List only servers you trust alike.** Every server of the list sees the user and the password typed for it,
and a browser keeps one saved password for the whole page, whichever server it was typed for: it will offer the
main server's password while the testing one is chosen. A server run by somebody else belongs on a page (an
origin) of its own.

**The bridge condition.** A browser reaches a server only through a WebSocket bridge the page is allowed to
connect to, so every server of the list needs one: its own, on the machine of its game servers, allowing exactly
that server's three ports (two servers on one machine can share a bridge that allows the six). A page served
over `https://` can only open `wss://` connections: either the file server passes them on (the `IP:PORT` form,
behind the same proxy that gives the page its `https://`), or the bridge has a certificate of its own.

**What `/config.json` then says**, for a deployment that serves the client with another web server and writes
the file by hand: the same keys as always describe one server, and `servers` lists several, each entry with
`name`, `description` and the keys of a single server (`gameHost`, `gamePort`, `bridge`, `data`, `trade`); what
an entry leaves out is taken from the keys outside the list.

```json
{"servers": [
  {"name": "Main", "gameHost": "203.0.113.5", "gamePort": 6901, "bridge": "wss://play.example/bridge/0/"},
  {"name": "Testing", "gameHost": "203.0.113.6", "bridge": "wss://play.example/bridge/1/",
   "data": "data-testing/", "itemIndex": "index/items-testing.json", "trade": false}
]}
```

An entry may also name a news file of its own, `news`, a path of the page's server (`"news": "news-testing.txt"`),
read in place of the game's (see [News](#news)).

`bridge` is a `ws://` or `wss://` address, or a path of the page's own server (`serve.py` writes `bridge/0/`,
`bridge/1/`…), to which the client adds `/IP/port`. `data` is a path served by the same server as the page, and
`itemIndex` where the item index built from that data is (`serve.py --index --data …` writes one): client data
on another origin is not supported. `serve.py` serves a server's own data at `servers/N/data/` and its index at
`servers/N/index/items.json`. A name given twice in a hand-written list is shown with a number after it
("Main (2)"), since the browser remembers the chosen server by its name. The particle gallery
(`particles.html`, `/index/particles.json`) lists the common `--data` folders only.

**What the player sees** is in [features.md](features.md): the server choice above the user and the password,
each server's state from a server check, and the choice remembered in the browser.

### What the file server passes on, and to whom

The pass-through is the one place where a request could turn the file server into a way into a private network,
so what it connects to never comes from the request:

- A WebSocket connection is passed on only when its path is `/bridge/N/IP/port`, with `N` (one or two digits)
  the number of a server of the list, from 0, that names an `IP:PORT` bridge, and `IP` equal, as text, to that
  server's `gameHost`. It then goes to that server's bridge, and the bridge is asked for `/IP/port`.
- A path without a number (`/IP/port`, `/bridge/IP/port`, `/bridge/game`: the forms a single server always had,
  which `diagnostics.html` uses) means the first server of the list, under the same rule.
- A number past the end of the list, a server whose bridge the browser reaches by itself, or an IP that is not
  that server's game host gets `403` and no connection is opened anywhere. Any other path is not a bridge path
  and gets `404`.
- The port is not checked by the file server, with one server or several: the char and map servers' ports are
  told by the login server, not by the deployment. Which ports of the game host can be reached is the bridge's
  allow list (`--allow`), which should name exactly that server's three.

- Of the request, only the headers the WebSocket handshake is made of go on to the bridge: `Host`, `Upgrade`,
  `Connection`, `Origin` and the `Sec-WebSocket-*` ones. A cookie, an `Authorization` header and whatever a
  proxy in front adds (`CF-Connecting-IP`, `X-Forwarded-For`) stay here. `ws-tcp-proxy` reads the path and
  `Sec-WebSocket-Protocol` and knows its client only by the connection's address, so behind the file server it
  sees every player as the file server; the player's address a proxy reports is used by the file server alone,
  for its log (`--public`, which with a server list changes nothing else).

With `--game-host` and `--bridge` (one server) the rule is the one it always was: only that IP, only that
bridge. Without `--game-host`, as before, any IP is passed on and the bridge's allow list is the only limit:
give `--game-host`, or a server list, on any file server others can reach.

**A server check costs the server little, and tells little.** With several servers the login screen asks each
login server for its version (the request every login starts with, answered to anyone, account or not) once
when the screen appears and once more when the person presses "Check again": one short connection per server
(never opened again when it is held, as a login's may be: a check has its own 5 s), four at a time at most, closed at once, no timer. It does not count against the login server's one login every
5 s per address. Whoever reaches the page can make it ask; so can anyone who reaches the bridge.

With `--verbose` (to its errors) and with `--log` (to that file, among the client's lines, so both are read on
one clock) it writes the pass-through log: for each WebSocket connection it passes on, a line when its handshake
arrives and one when it ends:

```
… pass-through 12 /192.0.2.10/6122 asked at 13:34:22.458: request 1 of its connection, made 0.002 s before; bridge reached in 1 ms
… pass-through 12 closed by the browser at 13:34:22.473, after 0.015 s: 0 B up, 0 B down
```

The time is to the millisecond; "request N of its connection, made S s before" tells whether the browser sent
the handshake on a connection it had opened long before (S large), or opened the connection only then; "bridge
reached" how long the bridge took ("bridge not reached" when it could not be). The end says who closed it (the
browser, the bridge, ten minutes of silence, or an error) and the bytes each way after the handshake. With the
client's own line for a held connection ("open held …, opening again") a late connection shows whether its
handshake was late reaching the file server or beyond it.

It is a development server: one thread per connection and no TLS; nothing limits how many connections it
passes to the bridge, and a silent one is kept for ten minutes. `POST /log` (with `--log`) takes lines from
anyone who reaches the port, up to 2 MiB in all, after which it writes no more: a file for a test session, not
a record to rely on. In front of players it belongs behind a web
server or a proxy that gives it `https://`, and that web server may as well serve the files itself (see
[License](#license) for what it must then serve too).

## Companion pages

A game may have pages of its own that the client shows inside the game, in the companion panel (see
[features](features.md#companion-pages)): the game file declares a companion prefix (`"companionPages":
["/board/"]`) and an NPC's line links to a path under it. The pages must answer under the same address as the
client. With the development file server, a companion service (any HTTP server of the game's) gets the prefix
handed on:

```
python3 tools/serve.py … --companion /board/=127.0.0.1:8096
```

`--companion PREFIX=HOST:PORT` may be given several times, a prefix each (not one of the file server's own, as
`/data/` or `/game/`). The service is asked for the same path and query. What the file server does, a web
server in front of a public game must do too for that prefix:

- **Only `GET`, `POST` and `OPTIONS`**, a `POST` with its length said and a body of at most 64 KiB; an answer of
  at most 2 MiB, started within 10 s and ended within three times that (`502` and `504` otherwise;
  `--companion-wait SECONDS`, 1 to 300, gives a slower service longer). A request that got `504` may still
  have been carried out by the service: a `POST` that is not safe to send twice says so to the player itself
  (a receipt the page can ask about), since "it failed" may not be true.
- **No cookie and no credential travels**, either way: of the request only `Accept`, `Accept-Language`,
  `Content-Type`, `Origin`, `User-Agent`, `If-None-Match`, `If-Modified-Since` and `Access-Control-Request-*` are
  handed on, and of the answer only its type, the caching headers, `Location`, `Vary`, `Retry-After`, its
  `Content-Security-Policy` and `Access-Control-*` (never `Access-Control-Allow-Credentials`, never `Set-Cookie`).
  A header of the page's own (`X-Receipt: …`, `Authorization`) does not travel either: what a page has to say
  goes in the body or in the address.
- **A redirect only to a path** (`Location: /board/done`): one to another site, or written with a host, is
  answered `502`.
- **The player's address** reaches the service in `X-Forwarded-For`, written by the file server itself: the
  connection's own, or the one a proxy in front reports in `CF-Connecting-IP` when the connection comes from
  the machine itself (a tunnel that runs beside the file server) or from a proxy named with
  `--trusted-proxy ADDRESS` (an IP address; repeatable). `--public` alone does not make the report believed
  here, as it does for the log: a service may limit or ban by the address, and whoever reaches the port without
  passing the proxy could write any. Whatever `X-Forwarded-For` the request carried is dropped. A file server
  that listens on the network behind a proxy on another machine therefore needs `--trusted-proxy` with that
  proxy's address, or every player has the proxy's.
- **Nothing climbs out of the prefix**: a path with `..`, `//`, a backslash, or an encoded slash, backslash or
  percent sign gets `400` and is never handed on.
- **Every answer is sandboxed**: it carries `Content-Security-Policy: sandbox allow-scripts allow-forms`, with
  `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`. The companion panel already shows the
  page in a sandboxed frame, but the page has the client's address: opened in a tab of its own (somebody pastes
  the link, another page links to it) it would otherwise run in the client's origin and could read what the
  client keeps in the browser, a kept password among it. With the header it runs apart wherever it is shown.
  **A companion page served without that header is as trusted as the client itself**: a static page of the
  game's folder named as a companion prefix (`/game/pages/`) is such a one, and so is whatever a web server in
  front serves for the prefix unless it adds the header.

- **The client's page keeps its page frame at home**: `serve.py` serves the client's pages with
  `Content-Security-Policy: frame-src 'self'`, so the companion panel shows only pages of the client's address,
  whatever a companion page tries (a script that sends it elsewhere, a link, a form). `index.html` says the
  same in a `<meta>`, which holds behind any web server; one in front may send the header as well, and must not
  send a `frame-src` or `default-src` that leaves the client's own address out.

What that means for whoever writes the pages:

- The page runs in an origin of its own (`null`): no `localStorage`, no cookies, no session of the browser's. It
  keeps what it must remember in its address, or asks its service again.
- Its own requests to its service are cross-origin ones, with `Origin: null`: a form's `POST` and a page's
  navigation need nothing; a `fetch()` whose answer the page reads needs `Access-Control-Allow-Origin: *` (or
  `null`) from the service, and a preflight answered for anything but a simple request.
- The client tells the page nothing. A script that wants the page to know something (who asks, a receipt)
  writes it into the link: `mes "@@/board/write#r=" + @receipt$ + "|Write on the board@@";`. The fragment stays
  in the browser; the query reaches the service and the logs on the way. Anybody can write such an address by
  hand, and send it to somebody else: what it carries proves neither who opened the page nor that an NPC gave
  it, unless the service can check it against the game server (a receipt the server wrote down, spent once).
- Always a label in the link, and the address as it is asked for: printable ASCII, anything else
  percent-encoded, a `|` (`%7C`) and an `@@` too, since they end the address in a link.
- **A script that says a player's text in a dialog takes `@@` out of it** (a prompt's answer, a name, a note
  for others): a dialog's lines are where companion links are read, so a player's `@@/board/…|…@@` said back
  by a `mes` is a link for whoever reads it. The chat, whispers, the party chat, a quest's text and the news
  never make one.
- The page may ask its panel to close, `parent.postMessage({type: "companion-close"}, "*")`, and nothing else;
  it does so itself on Escape if it wants the key to close the panel while the focus is in the page.
- The page must let itself be shown in the panel: no `X-Frame-Options` (the file server hands none back) and,
  in a `Content-Security-Policy` of its own, no `frame-ancestors` but `'self'` (`frame-ancestors 'none'`
  leaves the panel blank after "Loading the page…").
- A `GET` must change nothing: the client asks for the page once before the frame does.
- It cannot open windows, start downloads, ask for the camera or the place, or take the tab elsewhere; a link
  with `target="_blank"` does nothing.
- The client's theme does not reach it: the page brings its own look.

## News

The news is a text file in the Mana client's `news.txt` format ([the game file](game-file.md), `news`). The
simple way is a file beside the game's own: name it in `game.json` (`"news": "news.txt"`) and replace the file
whenever there is something to tell; every player sees it once, at the next login. Serve it as `text/plain`
and let it be revalidated (no long cache lifetime: the client asks for it without using a stored copy, but a
proxy in front may keep one). A deployment with several servers can give each its own (`news` in its entry of
`/config.json`).

When neither is named, the client asks for `news.txt` at the update host the login server announces
(`update_host:` in `login_local.conf`), which is how a server run for the Mana client already publishes its
news. That host is another site, so the browser hands the page its file only if the host answers with
`Access-Control-Allow-Origin: *` (or the page's origin) for it, and, when the page is served over `https`, only
if the host is too. Otherwise there is no news, and nothing else changes, except that the first login of a
browser waits 1.5 s for it. The address must be a plain one of the public web (no user, query or fragment; no
private or local host unless the page is served from one; see [features](features.md)). Whoever serves the
update host sees the address of every player who logs in, as the Mana client's players' too. A deployment
whose server announces an update host it does not want asked (another project's, one that allows no page to
read it) says `"updateHostNews": false` in its game file, or in `/config.json` beside a server's keys. `serve.py` sends that header for a
file called `news.txt` of the game's folder, so one deployment's file server can be another page's update host.

The text is shown as text only, and a link asks before it opens, but it is still what every player reads right
after typing a password: whoever can write the file can tell them anything. Keep it where only the game's
people can write.

## License

The client is under **AGPL-3.0 or later**. Why:

- `js/packets.js` is a mechanical extraction of tmwAthena's `tools/protocol.py`, which is AGPL-3.0 or later.
- The dyes in `js/resources.js` (`paletteColor`, `applyDye`), the particle engine in `js/particles.js` and the
  ambient layers, animated tiles and layer masks in `js/map.js` are translations of code of the Mana client,
  GPL-2.0 or later: they are derived works.
- `js/path-search.js` is a translation of tmwAthena's path search (`src/map/path.cpp`), GPL-3.0 or later: a
  derived work too. The AGPL and the GPL, version 3, let a work combine the two (section 13 of each).
- The GPL asks that its text go with the code: `LICENSES/GPL-2.0-or-later.txt` and
  `LICENSES/GPL-3.0-or-later.txt`, beside the client's own `LICENSE`.
- Since the modules are loaded together in the browser, the served client is under AGPL-3.0 or later. Serving it
  is distributing it: it requires a license notice, accessible source and a visible link to the code from the
  client.

What the client does about it:

- **The license notice.** "License and source", under the login form and at the bottom of the settings window,
  opens a dialog over any screen (`<dialog id="license">`, `js/main.js` "license notice"): what the program is,
  its copyright line, the AGPL notice with its "without any warranty" sentence (in both languages; the Spanish
  one says it is a courtesy translation), a link to the full `LICENSE` (English) and to the texts of the GPL,
  versions 2 and 3, of the code it translates (`LICENSES/`, English), where the source is, the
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
  `AGPL-3.0-or-later AND GPL-2.0-or-later` and carry the Mana client's copyright lines; `js/path-search.js` says
  `AGPL-3.0-or-later AND GPL-3.0-or-later` and carries those of tmwAthena's `path.cpp`; `js/packets.js` gets its
  header from `tools/packets.py`. `tools/validate.py` fails on a code file without them, and on a file of
  `CREDITS.md`'s table whose header does not point there, and when a header names a license whose text is not in
  `LICENSES/` or that `CREDITS.md` does not name. `manifest.webmanifest` is JSON, which has no comments:
  it has none.

**What it asks of you.** If you serve the client as it is in this repository, the default link is enough. If you
change it, however little, the AGPL (section 13) asks you to offer your players the source of the version they
are using: publish it and set `sourceUrl` in your game file to it. A server other than `serve.py` must also
serve `LICENSE`, `CREDITS.md` and the two files of `LICENSES/` beside the page, since the notice reads and links
them. The game's own content (maps,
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
