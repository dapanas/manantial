#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright © 2026 Daniel Pérez and contributors
"""Serves the web client (this repository) and the game data it uses.

  /              -> what the page uses at run time from the client folder (SERVED_FILES: the pages, the style
                    sheet, the manifest, the JavaScript modules and languages; no build step); not its tools,
                    documents, test world or anything else
  /data/PATH     -> the first file that exists among the data folders, in order: first the game's own content
                    and then the base. So a file of the game hides the base's file with the same path.
  /config.json   -> which game server and which WebSocket bridge the client connects to
  POST /log      -> only with --log FILE: appends to that file a diagnostics line sent by the client
                    (browser errors on a phone, where no console is in sight)
  /index/particles.json -> list of the particle effect files (for the particles.html gallery)
  /index/items.json -> every item of the game in a single file (name, icon, type and sprites), built at start
                    from the hundreds of item XML files; it saves the client asking for them one by one
  /LICENSE, /CREDITS.md -> the client's license and credits, which its license notice shows and links to (the
                    only documents of the client that are served)

Every rule looks at the request's path once normalised (request_path); a target that is not an absolute path
gets 400. A connection silent or stalled for TIMEOUT seconds is dropped.

Usage: tools/serve.py [--host 127.0.0.1] [--port 8093] [--client DIR] [--data DIR ...] [--game DIR]
         [--game-port 6901] [--bridge-port 8092] [--game-host IP] [--bridge IP:PORT]
         [--public NAME] [--log FILE] [--no-trade] [--verbose]
       tools/serve.py --index [--data DIR ...]    writes the item index to the output and exits

It listens on this machine only (127.0.0.1); --host 0.0.0.0 serves the whole network, and whoever reaches the
port then reaches the page and, with --bridge, the game server's login.
With --game, serves the game's own files from that folder: /game.json (name, language, texts it changes),
/icons/ and /game/ (for example its theme's stylesheet), and builds /manifest.webmanifest from that data.
The client itself carries nothing of any game.
With --game-host, /config.json tells the client which game server IP to ask the bridge to take it to (the only
one the bridge allows); so the page works when opened through any address of the machine (local network,
a VPN, a name). Without that option the client uses the name the page was opened with.
With --bridge, WebSocket connections that reach this port with a path /IP/port are passed as they are to that
WebSocket-TCP bridge, and /config.json tells the client that the bridge is right here: page and game through
a single port. With --game-host too, only paths that name that IP are passed. This pass keeps one thread per
connection, with no limit on how many nor on how long a silent one lasts (10 minutes without a byte): it is a
development server, and a public game wants a web server in front.
With --public, whoever asks for the page by that name (the tunnel's, with https://) is also told that the
bridge is at wss://NAME/.
--data is required: the game's data folders, in order of priority (the game's before the base).
To try it with the test world: test-world/README.md.
Uses only the Python 3 standard library.
"""
import argparse
import email.utils
import gzip
import json
import mimetypes
import os
import posixpath
import re
import select
import socket
import sys
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from xml.etree import ElementTree

CLIENT = Path(__file__).resolve().parent.parent      # the client's folder
# /IP/port, as ws-tcp-proxy expects it; with /bridge in front it works too, and /bridge/game is the game server
# of --game-host (for browsers or filters that do not let through a path shaped like an IP).
BRIDGE_PATH = re.compile(r"(?:/bridge)?(/[0-9.]{7,15}/[0-9]{1,5})|/bridge/(game|probe/[A-Za-z0-9./?=:_-]{1,40})")

mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("application/xml", ".tmx")
mimetypes.add_type("application/xml", ".tsx")
mimetypes.add_type("application/manifest+json", ".webmanifest")
# Sounds: the data's own and the other format a game may serve beside them (game.json "soundFallback"). Named
# here so the type does not depend on the machine's mime.types.
mimetypes.add_type("audio/ogg", ".ogg")
mimetypes.add_type("audio/mp4", ".m4a")
mimetypes.add_type("audio/mpeg", ".mp3")


# What the page uses at run time, by folder of the client ("" is the folder itself): the extensions of its
# files. Only these are served one by one, plus PUBLIC_DOCUMENTS: not the tools, the documents, the test world,
# Python's caches, nor a stray file (a screenshot, notes, a backup).
SERVED_FILES = {"": (".html", ".css", ".webmanifest"), "js": (".js",), "languages": (".js",)}
PUBLIC_DOCUMENTS = {"/LICENSE": "text/plain; charset=utf-8", "/CREDITS.md": "text/markdown; charset=utf-8"}
# Seconds a connection may stay silent while its request is read, or stalled while one write of at most
# CHUNK bytes goes out, before the server drops it: a slow or silent client cannot hold a thread forever.
# 60 s for 64 KiB is about 1 KiB/s, below a phone on a poor 2G link; nothing is sent in one larger write.
TIMEOUT = 60
CHUNK = 65536
MAX_DIGITS = 18                                       # a number read from a request: below 2**63


def covered(relative, allowed):
    """Whether a file of the client folder, by its path relative to it, is in a table like SERVED_FILES."""
    folder, _, name = relative.rpartition("/")
    kinds = allowed.get(folder, ())
    return not name.startswith(".") and any(name == kind if not kind.startswith(".") else
                                            name.endswith(kind) and len(name) > len(kind) for kind in kinds)


def ascii_number(text):
    """A whole number written in a request (a header, a range): only the ASCII digits 0-9, at most MAX_DIGITS of
    them; None for anything else (int() alone takes other scripts' digits, signs, spaces and underscores, and
    raises on more than 4300 digits)."""
    if not text or len(text) > MAX_DIGITS or not all("0" <= c <= "9" for c in text):
        return None
    return int(text)


def request_path(target):
    """The path a request target asks for, normalised: percent-decoded once, with "." and ".." segments, doubled
    and trailing slashes resolved, so that every rule of the server looks at the path that will be opened.
    None when the target is not an absolute path ("*", "http://...", "x"), when its encoding is not UTF-8, or
    when it holds a NUL, a control character or a backslash (which no file of the client or the data has)."""
    if not target.startswith("/"):
        return None
    raw = target.split("#", 1)[0].split("?", 1)[0]
    try:
        path = urllib.parse.unquote(raw, errors="strict")
    except UnicodeDecodeError:
        return None
    if "\\" in path or any(ord(c) < 32 or ord(c) == 127 for c in path):
        return None
    return "/" + posixpath.normpath(path).lstrip("/")


def player_address(handler):
    """Address of whoever asked: the connection's own, or the one a tunnel in front reports. The report is
    believed only from this machine or when serving under a public name (--public), where a tunnel is expected;
    anyone else could write whatever address into the log."""
    own = handler.client_address[0]
    trusted = handler.server.public or own == "::1" or own.startswith("127.")
    reported = (handler.headers.get("CF-Connecting-IP") or "") if trusted else ""
    if reported and len(reported) <= 45 and all(c in "0123456789abcdefABCDEF.:" for c in reported):
        return reported
    return handler.client_address[0]


def inside(root, path):
    """Path of the requested file if it exists inside root; None if it does not exist or leaves it."""
    clean = posixpath.normpath("/" + path).lstrip("/")
    # Nothing that starts with a dot (.git, .env): it is not part of the game.
    if any(part.startswith(".") for part in clean.split("/")):
        return None
    try:
        candidate = (root / clean).resolve()
        if candidate.is_file() and (candidate == root or root in candidate.parents):
            return candidate
    except (ValueError, OSError):      # a null byte or a very long path
        pass
    return None


def byte_range(header, size):
    """The part of a file of `size` bytes a Range header asks for: (first, last) byte, both included;
    "unsatisfiable" when it starts past the end; None when the header is not a single range of bytes this
    understands (then the whole file is sent, which HTTP allows)."""
    unit, _, spec = (header or "").strip().partition("=")
    if unit.strip().lower() != "bytes" or "," in spec:
        return None
    first, dash, last = spec.strip().partition("-")
    first, last = first.strip(), last.strip()
    start, stop = ascii_number(first), ascii_number(last)
    if not dash or (first and start is None) or (last and stop is None) or (start is None and stop is None):
        return None
    if start is None:                            # the last N bytes
        if stop == 0:
            return "unsatisfiable"
        return (max(0, size - stop), size - 1) if size else "unsatisfiable"
    end = min(stop, size - 1) if last else size - 1
    if start >= size:
        return "unsatisfiable"
    if end < start:
        return None
    return start, end


# What an item does, as the Mana client's item popup lists it (resources/itemdb.cpp, the fields[] table of
# TaItemDB): the attributes of an <item>, in that order. An attribute whose value says nothing (an attack range
# of 1) is left out, as there.
ITEM_FACTS = ("attack", "mattack", "criticalattack", "hit", "flee", "atkspeed", "attack-range", "defense",
              "mdefense", "criticaldefense", "hp", "maxhp", "mp", "maxmp", "str", "agi", "vit", "int", "dex", "luk",
              "level", "req-str", "req-agi", "req-vit", "req-int", "req-dex", "req-luk")
UNINFORMATIVE_FACTS = {"attack-range": "1"}


def whole_number(text):
    """An attribute read as a whole number, 0 when it is absent or not one."""
    try:
        return int((text or "").strip())
    except ValueError:
        return 0


def item_index(folders):
    """The items of the data XML files, by id: {"n": name, "d": description, "i": icon, "t": type,
    "s": {gender: sprite}, "a": the weapon's attack animation, "m": the particle effect its attack fires at the
    victim (missile-particle), "h" and "c": the effects its hit and its critical hit play on the victim
    (hit-effect-id, critical-hit-effect-id), "f": [[attribute, value]…] what it adds or needs
    (ITEM_FACTS, in that order), "e": the free text of its effect, "w": its weight, "o": {"hit": [file…],
    "strike": [file…]} the sounds of a weapon that hits or misses (paths under sfx/; the Mana client reads "miss"
    as "strike", resources/itemdb.cpp loadSoundRef), "r": [[sprite, direction, [[from, to]…]]…] its <replace>
    elements, the pieces it hides or changes while worn (attributes as written, "" when absent; from and to 0
    when absent, as resources/itemdb.cpp loadReplacement reads them)}. Follows the includes from
    settings.xml, like the Mana client; an item that appears twice keeps the first definition read."""
    def open_xml(path):
        for folder in folders:
            file = inside(folder, path)
            if file:
                try:
                    return ElementTree.parse(file).getroot()
                except ElementTree.ParseError as error:
                    sys.stderr.write("WARNING: %s: %s\n" % (file, error))
                    return None
        return None

    items, seen = {}, set()

    def read(path):
        if path in seen:
            return
        seen.add(path)
        root = open_xml(path)
        if root is None:
            return
        for node in root:
            if node.tag == "include":
                read(node.get("name") or node.get("file") or "")
            elif node.tag == "item" and node.get("id", "").isdigit() and int(node.get("id")) > 0:
                sprites = {}
                for sprite in node.findall("sprite"):
                    sprites.setdefault(sprite.get("gender", "unisex"), (sprite.text or "").strip())
                entry = {"n": node.get("name", ""), "t": node.get("type", "")}
                if node.get("description"):
                    entry["d"] = node.get("description")
                if node.get("image"):
                    entry["i"] = node.get("image")
                if sprites:
                    entry["s"] = sprites
                if node.get("attack-action"):
                    entry["a"] = node.get("attack-action")
                if (node.get("missile-particle") or "").strip():
                    entry["m"] = node.get("missile-particle").strip()
                for attribute, key in (("hit-effect-id", "h"), ("critical-hit-effect-id", "c")):
                    if re.fullmatch(r"-?\d+", (node.get(attribute) or "").strip()):
                        entry[key] = int(node.get(attribute).strip())
                facts = [[name, node.get(name).strip()] for name in ITEM_FACTS
                         if (node.get(name) or "").strip() and node.get(name).strip() != UNINFORMATIVE_FACTS.get(name)]
                if facts:
                    entry["f"] = facts
                if (node.get("effect") or "").strip():
                    entry["e"] = node.get("effect").strip()
                if (node.get("weight") or "").strip().isdigit():
                    entry["w"] = int(node.get("weight").strip())
                sounds = {}
                for sound in node.findall("sound"):
                    event = {"miss": "strike"}.get(sound.get("event"), sound.get("event"))
                    if event in ("hit", "strike") and (sound.text or "").strip():
                        sounds.setdefault(event, []).append(sound.text.strip())
                if sounds:
                    entry["o"] = sounds
                replacements = [[replace.get("sprite", ""), replace.get("direction", ""),
                                 [[whole_number(item.get("from")), whole_number(item.get("to"))]
                                  for item in replace.findall("item")]]
                                for replace in node.findall("replace")]
                if replacements:
                    entry["r"] = replacements
                items.setdefault(node.get("id"), entry)

    settings = open_xml("settings.xml")
    for node in settings if settings is not None else []:
        if node.tag == "include" and (node.get("file") or "").startswith("items"):
            read(node.get("file"))
    return items


class Handler(BaseHTTPRequestHandler):
    server_version = "WebClient/0"
    timeout = TIMEOUT          # set on the connection's socket (socketserver.StreamRequestHandler.setup)

    def do_GET(self):
        self._respond(True)

    def do_HEAD(self):
        self._respond(False)

    def do_POST(self):
        """Only /log, and only if started with --log: short lines to a file of bounded size."""
        length = ascii_number((self.headers.get("Content-Length") or "").strip())
        file = self.server.log
        if request_path(self.path) != "/log" or file is None or length is None or not 0 < length <= 2048:
            self._headers(405, "text/plain; charset=utf-8", 0)
            return
        text = self.rfile.read(length).decode("utf-8", "replace")
        text = "".join(c if c.isprintable() else " " for c in text)
        with self.server.lock:
            if not file.exists() or file.stat().st_size < 2 * 1024 * 1024:
                with file.open("a", encoding="utf-8") as f:
                    via = "".join(c for c in (self.headers.get("Host") or "?")[:80] if c.isprintable() and c != " ")
                    f.write("%s %s via=%s %s\n"
                            % (time.strftime("%Y-%m-%dT%H:%M:%S"), player_address(self), via, text))
        self._headers(204, "text/plain; charset=utf-8", 0)

    def _to_bridge(self, target):
        """Passes this WebSocket connection, as it is, to the WebSocket-TCP bridge: so the game travels through
        the same port as the page and the browser does not need to reach a second port."""
        try:
            bridge = socket.create_connection(self.server.bridge, timeout=5)
        except OSError:
            self._headers(502, "text/plain; charset=utf-8", 0)
            return
        self.close_connection = True
        client = self.connection
        try:
            bridge.settimeout(None)
            request = "GET %s HTTP/1.1\r\n%s\r\n" % (
                target, "".join("%s: %s\r\n" % pair for pair in self.headers.items()))
            bridge.sendall(request.encode("iso-8859-1"))
            while True:
                ready, _, _ = select.select([client, bridge], [], [], 600)
                if not ready:
                    break
                for source in ready:
                    data = source.recv(65536)
                    if not data:
                        return
                    (bridge if source is client else client).sendall(data)
        except OSError:
            pass
        finally:
            bridge.close()

    def _send(self, body):
        """Writes a body in parts of at most CHUNK bytes, each within TIMEOUT (see TIMEOUT)."""
        for start in range(0, len(body), CHUNK):
            self.wfile.write(body[start:start + CHUNK])

    def _respond(self, with_body):
        shape = BRIDGE_PATH.fullmatch(self.path) if with_body and self.server.bridge else None
        if shape and (self.headers.get("Upgrade") or "").lower() == "websocket":
            target = shape.group(1) or self.server.game_target
            # With --game-host, the bridge is asked for that IP only, whatever its own allow list says.
            if self.server.game_host and target.split("/")[1] != self.server.game_host:
                self._headers(403, "text/plain; charset=utf-8", 0)
                return
            self._to_bridge(target)
            return
        # Every rule below looks at the normalised path, the one that will be opened (see request_path).
        path = request_path(self.path)
        if path is None:
            self._headers(400, "text/plain; charset=utf-8", 0)
            return
        if path == "/config.json":
            name = (self.headers.get("Host") or "").rsplit(":", 1)[0].lower()
            config = self.server.public_config if name == self.server.public else self.server.config
            body = json.dumps(config).encode()
            self._headers(200, "application/json", len(body))
            if with_body:
                self._send(body)
            return
        if path == "/index/items.json":
            compressed = "gzip" in (self.headers.get("Accept-Encoding") or "")
            body = self.server.index_gzip if compressed else self.server.index
            self._headers(200, "application/json", len(body), "gzip" if compressed else None)
            if with_body:
                self._send(body)
            return
        if path == "/index/particles.json":
            # List of the particle effect files, for the gallery in particles.html.
            names = sorted({f.name for folder in self.server.data
                            for f in (folder / "graphics" / "particles").glob("*.xml")})
            body = json.dumps(names).encode()
            self._headers(200, "application/json", len(body))
            if with_body:
                self._send(body)
            return
        game = self.server.game
        if path == "/manifest.webmanifest" and self.server.manifest is not None:
            self._headers(200, "application/manifest+json", len(self.server.manifest))
            if with_body:
                self._send(self.server.manifest)
            return
        file = None
        if game and path == "/game.json":
            file = inside(game, "game.json")
        elif game and (path.startswith("/game/") or path.startswith("/icons/")):
            # The game's own files (icons, theme stylesheet) live outside the client.
            file = inside(game, path[len("/game/"):] if path.startswith("/game/") else path[1:])
        elif path.startswith("/data/"):
            for folder in self.server.data:
                file = inside(folder, path[len("/data/"):])
                if file:
                    break
        elif path in PUBLIC_DOCUMENTS:
            file = inside(self.server.client, path[1:])    # the license and the credits: the notice shows them
        elif path == "/" or covered(path[1:], SERVED_FILES):
            # Only what the page uses at run time; not its tools, documents or anything else.
            file = inside(self.server.client, "index.html" if path == "/" else path[1:])
        if file is None:
            self._headers(404, "text/plain; charset=utf-8", 0)
            return
        kind = PUBLIC_DOCUMENTS.get(path) or mimetypes.guess_type(file.name)[0] or "application/octet-stream"
        if kind.startswith("text/") and "charset" not in kind or kind in ("application/xml", "application/json"):
            kind += "; charset=utf-8"
        stat = file.stat()
        modified = email.utils.formatdate(stat.st_mtime, usegmt=True)
        if self.headers.get("If-Modified-Since") == modified:
            self._headers(304, kind, 0, modified=modified)      # the browser's copy is still good
            return
        # A part of the file (Range): media elements ask for parts, and Safari plays no <audio> from a server
        # that answers them with the whole file. An If-Range that names another version gets the whole file.
        wanted = self.headers.get("Range")
        if wanted and self.headers.get("If-Range") not in (None, modified):
            wanted = None
        part = byte_range(wanted, stat.st_size) if wanted else None
        if part == "unsatisfiable":
            self._headers(416, kind, 0, modified=modified, content_range="bytes */%d" % stat.st_size)
            return
        start, end = part or (0, stat.st_size - 1)
        if part:
            self._headers(206, kind, end - start + 1, modified=modified,
                          content_range="bytes %d-%d/%d" % (start, end, stat.st_size))
        else:
            self._headers(200, kind, stat.st_size, modified=modified)
        if with_body:
            with file.open("rb") as f:
                f.seek(start)
                left = end - start + 1
                while left > 0:
                    chunk = f.read(min(65536, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)

    def _headers(self, status, kind, length, encoding=None, modified=None, content_range=None):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        if status != 304:
            self.send_header("Content-Length", str(length))
        if modified:
            self.send_header("Accept-Ranges", "bytes")       # a file: parts of it can be asked for
        if content_range:
            self.send_header("Content-Range", content_range)
        if modified:
            self.send_header("Last-Modified", modified)
        self.send_header("X-Content-Type-Options", "nosniff")
        if encoding:
            self.send_header("Content-Encoding", encoding)
        # Everything is revalidated: a change in the repo shows on reloading the page, and a file that did not
        # change is answered with 304 instead of being sent again.
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()

    def log_message(self, format, *args):
        if self.server.verbose:
            sys.stderr.write("%s %s %s\n" % (time.strftime("%Y-%m-%dT%H:%M:%S"), player_address(self), format % args))


def parse_args(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--host", default="127.0.0.1",
                    help="address to listen on; 0.0.0.0 serves the whole network (default: this machine only)")
    ap.add_argument("--port", type=int, default=8093)
    ap.add_argument("--client", type=Path, default=CLIENT)
    ap.add_argument("--data", type=Path, action="append")
    ap.add_argument("--game", type=Path, help="folder with the game's own files: game.json, icons/, theme")
    ap.add_argument("--game-port", type=int, default=6901)
    ap.add_argument("--bridge-port", type=int, default=8092)
    ap.add_argument("--public", default="", help="public (https) name it is also served under")
    ap.add_argument("--game-host", default="", help="IP of the game server as seen from the bridge")
    ap.add_argument("--bridge", default="", metavar="IP:PORT",
                    help="WebSocket-TCP bridge to which WebSocket connections reaching this port are passed")
    ap.add_argument("--verbose", action="store_true", help="write every request")
    ap.add_argument("--index", action="store_true", help="write the item index and exit")
    ap.add_argument("--log", type=Path, help="file where the diagnostics the client sends are written")
    ap.add_argument("--no-trade", action="store_true",
                    help="turn trading between players off in the client: no trade in the player menu, requests declined")
    return ap.parse_args(argv)


def build_server(args, data, index):
    """The server of these options (parse_args), ready to serve_forever(): port 0 takes a free one, as
    tools/validate.py does to test it."""
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    try:
        configure(server, args, data, index)
    except BaseException:
        server.server_close()
        raise
    return server


def configure(server, args, data, index):
    """Gives the server what the handler reads from it."""
    server.index = index
    server.index_gzip = gzip.compress(index, 6, mtime=0)
    server.client = args.client.resolve()
    # The game's own files: name, language, texts and icons. The app manifest is also built from them.
    server.game = args.game.resolve() if args.game else None
    server.manifest = None
    if server.game:
        if not (server.game / "game.json").is_file():
            raise SystemExit("FAIL: %s: game.json is missing" % server.game)
        try:
            game = json.loads((server.game / "game.json").read_text(encoding="utf-8"))
            if not isinstance(game, dict):
                raise ValueError("not a JSON object")
        except (OSError, UnicodeDecodeError, ValueError) as error:
            # The client starts without it too (its defaults): a broken game file must not keep the page down.
            sys.stderr.write("WARNING: %s/game.json: %s; no app manifest\n" % (server.game, error))
            game = None
    if server.game and game is not None:
        color = game.get("themeColor", "#1c2027")     # the neutral look's --page-background
        server.manifest = json.dumps({
            "name": game.get("name", "Web client"),
            "short_name": game.get("shortName", game.get("name", "Web client")),
            "description": game.get("description", ""), "lang": game.get("language", "en"),
            "start_url": "./", "scope": "./", "display": "standalone", "orientation": "any",
            "background_color": color, "theme_color": color, "icons": game.get("icons", []),
        }, ensure_ascii=False).encode()
    server.data = [d.resolve() for d in data]
    # The bridge is looked for under the same name the page was opened with (local IP, a VPN, a name…),
    # but the target asked of it is always the IP the game server announces: it is the only one the bridge
    # allows. Without --game-host the client uses the page's name, which only works if they match.
    server.config = {"gamePort": args.game_port, "bridgePort": args.bridge_port, "data": "data/"}
    if args.no_trade:
        server.config["trade"] = False
    if args.game_host:
        server.config["gameHost"] = args.game_host
    server.bridge = None
    server.game_host = args.game_host
    server.game_target = "/%s/%d" % (args.game_host, args.game_port)
    if args.bridge:
        ip, _, port = args.bridge.rpartition(":")
        server.bridge = (ip, int(port))
        server.config["bridgeHere"] = True
    if args.public and not args.game_host:
        raise SystemExit("FAIL: --public also needs --game-host")
    server.public = args.public.lower() or None
    server.public_config = dict(server.config, gameHost=args.game_host,
                                bridge="wss://%s/" % args.public.lower())
    server.verbose = args.verbose
    server.log = args.log
    server.lock = threading.Lock()
    if args.log:
        server.config["log"] = server.public_config["log"] = "log"


def main():
    args = parse_args()
    if not args.data:
        raise SystemExit("FAIL: missing --data DIR (one or more folders with the game's data, its own first)")
    data = args.data
    for folder in [args.client, *data]:
        if not folder.is_dir():
            raise SystemExit("FAIL: %s: does not exist" % folder)
    index = json.dumps(item_index([d.resolve() for d in data]), ensure_ascii=False,
                       separators=(",", ":")).encode()
    if args.index:
        sys.stdout.buffer.write(index + b"\n")
        return
    server = build_server(args, data, index)
    print("web client on %s port %d; data: %s" % (args.host, args.port, ", ".join(str(d) for d in data)), flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
