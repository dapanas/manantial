#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright © 2026 Daniel Pérez and contributors
"""Serves the web client (this repository) and the game data it uses.

  /              -> what the page uses at run time from the client folder (SERVED_FILES: the pages, the style
                    sheet, the manifest, the JavaScript modules and languages; no build step); not its tools,
                    documents, test world or anything else
  /data/PATH     -> the first file that exists among the data folders, in order: first the game's own content
                    and then the base. So a file of the game hides the base's file with the same path.
  /config.json   -> which server, or which list of servers, the client plays on, and each one's WebSocket bridge
  /servers/N/data/PATH, /servers/N/index/items.json
                 -> only with --servers: the client data and the item index of the server N of the list, when
                    it names data folders of its own
  PREFIX…        -> only with --companion PREFIX=HOST:PORT: every GET, POST and OPTIONS under that companion
                    prefix is handed on to the game's companion service at HOST:PORT, and its answer handed back
                    (see below)
  POST /log      -> only with --log FILE: appends to that file a diagnostics line sent by the client
                    (browser errors on a phone, where no console is in sight)
  /index/particles.json -> list of the particle effect files (for the particles.html gallery)
  /index/items.json -> every item of the game in a single file (name, icon, type and sprites), built at start
                    from the hundreds of item XML files; it saves the client asking for them one by one
  /LICENSE, /CREDITS.md -> the client's license and credits, which its license notice shows and links to (the
                    only documents of the client that are served)
  /version       -> the client version (client_version): a short code of the client's own files, which changes
                    when any of them does. Never kept by the browser (no-store): a running page asks it to learn
                    that it is out of date
  /v/VERSION/PATH -> a versioned address: the client's own code, style sheet or languages (VERSIONED_FILES) at PATH.
                    (Kept for good only when the file has not changed since the version was worked out.)
                    The pages are served with their references to those files rewritten to versioned addresses
                    and with the version in a <meta name="client-version">; so a new version is a new address, and
                    a browser that keeps files without asking again (WebKit, an app on an iPhone's home screen)
                    still loads the new ones. An address of the current version may be kept for good
                    (immutable); one of another version is served all the same (a page loading as the update
                    lands) but asked again every time

Every rule looks at the request's path once normalised (request_path); a target that is not an absolute path
gets 400. A connection silent or stalled for TIMEOUT seconds is dropped.

Usage: tools/serve.py [--host 127.0.0.1] [--port 8093] [--client DIR] [--data DIR ...] [--game DIR]
         [--game-port 6901] [--bridge-port 8092] [--game-host IP] [--bridge IP:PORT] | [--servers FILE]
         [--public NAME] [--log FILE] [--no-trade] [--verbose]
         [--companion PREFIX=HOST:PORT ...] [--companion-wait SECONDS] [--trusted-proxy ADDRESS ...]
       tools/serve.py --index [--data DIR ...]    writes the item index to the output and exits

It listens on this machine only (127.0.0.1); --host 0.0.0.0 serves the whole network, and whoever reaches the
port then reaches the page and, with --bridge, the game server's login.
With --game, serves the game's own files from that folder: /game.json (name, language, texts it changes),
/icons/ and /game/ (for example its theme's stylesheet), and builds /manifest.webmanifest from that data.
The client itself carries nothing of any game.
A file of the game's folder called news.txt (/game/news.txt, /game/updates/news.txt) is served to pages of any
origin (Access-Control-Allow-Origin: *): it is what a server's update host serves, public by its nature, and a
page whose game names no news file reads it from there (docs/features.md, "News").
With --game-host, /config.json tells the client which game server IP to ask the bridge to take it to (the only
one the bridge allows); so the page works when opened through any address of the machine (local network,
a VPN, a name). Without that option the client uses the name the page was opened with.
With --bridge, WebSocket connections that reach this port with a path /IP/port are passed as they are to that
WebSocket-TCP bridge, and /config.json tells the client that the bridge is right here: page and game through
a single port. With --game-host too, only paths that name that IP are passed. This pass keeps one thread per
connection, with no limit on how many nor on how long a silent one lasts (10 minutes without a byte): it is a
development server, and a public game wants a web server in front.
With --verbose (to the errors) and with --log (to that file, among the client's lines) each connection passed on
writes the pass-through log: a line when its handshake arrives (its number, the destination, the time to the
millisecond, which request of its HTTP connection it was and how long after that connection was made, how long
the bridge took, or that it could not be reached) and one when it ends (who closed it, ten minutes of silence, or an
error; after how long; the bytes each way). A connection that opened late shows there whether it was late reaching this server or beyond it.
With --servers FILE, in place of --game-host, --game-port, --bridge and --bridge-port, the page offers a list of
servers of the same game. FILE is a JSON list of objects (see read_servers): "name" and "description", "gameHost"
(the IPv4 address its game servers announce) and "gamePort" (its login server's, 6901 when absent), "bridge" (IP:PORT
of its WebSocket-TCP bridge, which this server passes connections on to, or a ws:// or wss:// address the browser
reaches by itself) and, optionally, "data" (folders with client data of its own, as --data), "trade" (false
turns trading off on it) and "viewRange" (its area_size when it is not the game's, 5 to 40). A WebSocket connection is passed on only when its path is /bridge/N/IP/port with N a
server of the list that names an IP:PORT bridge and IP that server's "gameHost"; it goes to that server's
bridge and nowhere else. A path without a number (/IP/port, /bridge/IP/port, /bridge/game) means the first
server. Nothing in a request chooses a bridge or a game host that the file does not name.
With --public, whoever asks for the page by that name (the tunnel's, with https://) is also told that the
bridge is at wss://NAME/, and the address a proxy in front reports for the player (CF-Connecting-IP) is believed
for the log. With --servers it changes only the latter: the bridges of the list are paths of this server, which
hold under any name.
Of a request passed on to a bridge only the WebSocket handshake's headers travel (Host, Upgrade, Connection,
Origin, Sec-WebSocket-*): no cookie, no credential, nothing a proxy in front added.
With --companion PREFIX=HOST:PORT (repeatable: a prefix each), the requests under the companion prefix PREFIX
(a path that starts and ends with "/", as /board/; not one of this server's own, as /data/ or /game/) are handed
on to the companion service at HOST:PORT (an IPv4 address or a host name), so that a game's companion pages reach
the player under the client's address (docs/features.md, "Companion pages"; the game file declares the same
prefix in "companionPages"). The service is asked for the same path and query. Only GET, POST and OPTIONS are
handed on, a POST with a body of at most 64 KiB and its length said. Of the request's headers only Accept,
Accept-Language, Content-Type, Origin, User-Agent, If-None-Match, If-Modified-Since and Access-Control-Request-*
travel: no cookie, no credential, no Referer, no header of the page's own (what a page has to say goes in the
body or the address), nothing a proxy in front added. The service learns the player's address from
X-Forwarded-For, which this server writes itself: the connection's own, or the one a proxy in front reports
(CF-Connecting-IP) when the connection comes from this machine or from a proxy named with --trusted-proxy
ADDRESS (repeatable). --public does not make it believed here, as it does for the log: a service may act on the
address, and whoever reaches the port directly could write any. A path that climbs
out of the prefix, or would for a service that decodes it once more ("..", "//", an encoded slash, backslash or percent sign),
gets 400 and is never handed on. The answer is handed back whole, at most 2 MiB (else 502), when the service
starts it within 10 s and ends it within three times that (else 504; 502 when the service cannot be reached;
--companion-wait SECONDS gives another wait, 1 to 300). A request the service was slow to answer may still have
been carried out: a POST that got 504 is not one that did nothing. A redirect is handed back only to a path
(Location: /board/…), never to another site (502), with its status and of its headers only the type, the caching
ones, Location, Vary, Retry-After, its Content-Security-Policy and Access-Control-* (but never
Access-Control-Allow-Credentials): no cookie is ever set. Every answer also carries "Content-Security-Policy:
sandbox allow-scripts allow-forms": the page runs apart from the client's origin however it is opened, in the
companion panel or in a tab of its own, so that it never reads what the client keeps in the browser. The
client's own pages are served with "Content-Security-Policy: frame-src 'self'": the companion panel's frame
shows this site alone, whatever its page does. A web server in front of a public game must do the same for the
prefix and for the page (docs/deploying.md).
/index/particles.json lists the common --data folders only, not a listed server's own.
--data is required: the game's data folders, in order of priority (the game's before the base).
To try it with the test world: test-world/README.md.
Uses only the Python 3 standard library.
"""
import argparse
import email.utils
import gzip
import hashlib
import http.client
import ipaddress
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
import types
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from xml.etree import ElementTree

CLIENT = Path(__file__).resolve().parent.parent      # the client's folder
# /IP/port, as ws-tcp-proxy expects it; with /bridge in front it works too, and /bridge/game is the game server
# of --game-host (for browsers or filters that do not let through a path shaped like an IP). /bridge/N/IP/port
# names the server N of the server list (from 0); without a number it is the first, or the only one.
BRIDGE_PATH = re.compile(r"(?:/bridge(?:/([0-9]{1,2}))?)?(/[0-9.]{7,15}/[0-9]{1,5})"
                         r"|/bridge/(game|probe/[A-Za-z0-9./?=:_-]{1,40})")
# The files of a server of the list that has data folders of its own: its client data and its item index.
SERVER_FILES = re.compile(r"/servers/([0-9]{1,2})/(?:data/(.+)|(index/items\.json))")
# The request headers passed on to a bridge, besides every Sec-WebSocket-* one: what the WebSocket handshake
# needs. ws-tcp-proxy reads the path and Sec-WebSocket-Protocol and nothing else; it knows its client by the
# connection's own address, not by a header, so nothing about the player's address is passed on.
BRIDGE_HEADERS = ("host", "upgrade", "connection", "origin")
MAX_SERVERS = 100                                     # the two digits a path can carry
SERVER_KEYS = {"name", "description", "gameHost", "gamePort", "bridge", "data", "trade", "viewRange"}
VIEW_RANGE = (5, 40)                                  # a server's viewRange: its area_size, as the page takes it
IPV4 = re.compile(r"(?:(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])")

mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("application/xml", ".tmx")
mimetypes.add_type("application/xml", ".tsx")
mimetypes.add_type("application/manifest+json", ".webmanifest")
# Sounds: the data's own and the other format a game may serve beside them (game.json "soundFallback"). Named
# here so the type does not depend on the machine's mime.types.
mimetypes.add_type("audio/ogg", ".ogg")
mimetypes.add_type("audio/mp4", ".m4a")
mimetypes.add_type("audio/mpeg", ".mp3")
mimetypes.add_type("font/woff2", ".woff2")
mimetypes.add_type("font/woff", ".woff")
mimetypes.add_type("font/ttf", ".ttf")
mimetypes.add_type("font/otf", ".otf")


# What the page uses at run time, by folder of the client ("" is the folder itself): the extensions of its
# files. Only these are served one by one, plus PUBLIC_DOCUMENTS: not the tools, the documents, the test world,
# Python's caches, nor a stray file (a screenshot, notes, a backup).
SERVED_FILES = {"": (".html", ".css", ".webmanifest"), "js": (".js",), "languages": (".js",)}
PUBLIC_DOCUMENTS = {"/LICENSE": "text/plain; charset=utf-8", "/CREDITS.md": "text/markdown; charset=utf-8",
                    # the texts of the licenses of the code the client translates (CREDITS.md)
                    "/LICENSES/GPL-2.0-or-later.txt": "text/plain; charset=utf-8",
                    "/LICENSES/GPL-3.0-or-later.txt": "text/plain; charset=utf-8"}
# What goes under a versioned address (/v/VERSION/PATH): the client's own code, style sheet and languages, the
# files a browser may keep without asking again. Not the pages, which are asked again every time and carry the
# version, nor the game's files and the client data (served with their own revalidation; a change of any of them
# would otherwise make every device load the whole client again).
VERSIONED_FILES = {"": (".css",), "js": (".js",), "languages": (".js",)}
VERSIONED = re.compile(r"/v/([0-9a-f]{1,40})(/.+)")
# In a page, a reference to one of those files, written relative to the page: an attribute (src, href) or a
# module's import (from '...', import('...')). It is rewritten to the versioned address.
VERSIONED_REFERENCE = re.compile(r"""(\b(?:src|href)\s*=\s*|\bfrom\s*|\bimport\s*\(\s*)(["'])(\./)?"""
                                 r"""((?:js|languages)/[A-Za-z0-9_.-]+\.js|[A-Za-z0-9_.-]+\.css)\2""")
VERSION_LENGTH = 12
VERSION_REUSE = 1.0           # seconds a client version worked out is reused before the files are looked at again
DATA_VERSION_REUSE = 10.0     # the same for the data's version (some thousands of files: some hundredths of a second)
KEPT_FOR_GOOD = "public, max-age=31536000, immutable"
# Seconds a connection may stay silent while its request is read, or stalled while one write of at most
# CHUNK bytes goes out, before the server drops it: a slow or silent client cannot hold a thread forever.
# 60 s for 64 KiB is about 1 KiB/s, below a phone on a poor 2G link; nothing is sent in one larger write.
TIMEOUT = 60
CHUNK = 65536
PASS_SILENCE = 600            # seconds a WebSocket passed on to a bridge may stay silent before it is dropped
LOG_LIMIT = 2 * 1024 * 1024   # bytes the --log file may reach; past them nothing more is written
# A companion prefix: whole segments of letters, digits, ".", "-" and "_", none starting with a dot, between
# slashes. Not under a folder this server answers itself.
COMPANION_PREFIX = re.compile(r"/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*/)+")
COMPANION_RESERVED = {"data", "game", "icons", "index", "servers", "v", "js", "languages", "bridge", "LICENSES",
                      "log"}
COMPANION_TARGET = 2048               # characters of a target handed on to a companion service
COMPANION_BODY = 64 * 1024            # bytes of a POST's body handed on
COMPANION_ANSWER = 2 * 1024 * 1024    # bytes of an answer handed back
COMPANION_WAIT = 10                   # seconds a companion service has to start its answer, unless
                                      # --companion-wait says otherwise; the whole answer has three times that
# What the client's own pages are served with: their frames show this site alone, so a companion page cannot take
# its frame (the companion panel's) to another site.
PAGE_POLICY = "frame-src 'self'"
# The request headers a companion service gets, besides the ones this server writes (Host, X-Forwarded-For,
# Accept-Encoding, Connection, Content-Length), and the headers of its answer the browser gets.
COMPANION_HEADERS = ("accept", "accept-language", "content-type", "origin", "user-agent", "if-none-match",
                     "if-modified-since", "access-control-request-method", "access-control-request-headers")
COMPANION_ANSWER_HEADERS = ("content-type", "cache-control", "etag", "last-modified", "location", "vary",
                            "retry-after", "content-language", "content-security-policy",
                            "access-control-allow-origin", "access-control-allow-methods",
                            "access-control-allow-headers", "access-control-max-age",
                            "access-control-expose-headers")
# What a companion page may do wherever it is shown: run scripts and send forms, in an origin of its own.
COMPANION_SANDBOX = "sandbox allow-scripts allow-forms"
MAX_DIGITS = 18                                       # a number read from a request: below 2**63


def covered(relative, allowed):
    """Whether a file of the client folder, by its path relative to it, is in a table like SERVED_FILES."""
    folder, _, name = relative.rpartition("/")
    kinds = allowed.get(folder, ())
    return not name.startswith(".") and any(name == kind if not kind.startswith(".") else
                                            name.endswith(kind) and len(name) > len(kind) for kind in kinds)


def data_version(folders):
    """The version of the data folders a server's page reads: a short code of the path, size and time of change of
    every file in them. The page asks for data files with it (?v=), which are then kept for good: data that changes
    changes it. Some thousands of files looked at, none read."""
    digest = hashlib.sha256()
    for folder in folders:
        for root, dirs, files in os.walk(folder):
            dirs[:] = sorted(d for d in dirs if not d.startswith("."))
            for name in sorted(files):
                if name.startswith("."):
                    continue
                try:
                    stat = os.stat(os.path.join(root, name))
                except OSError:
                    continue
                relative = os.path.relpath(os.path.join(root, name), folder)
                digest.update(("%s\0%d\0%d\n" % (relative, stat.st_size, stat.st_mtime_ns)).encode())
    return digest.hexdigest()[:VERSION_LENGTH]


class DataVersion:
    """The data's version of now, with the time (of the files' clock) the files were looked at for it: a file
    changed since then may not be in the version yet, and is not kept for good under it. Worked out once at the
    start, then again in the background when it is older than DATA_VERSION_REUSE seconds, the version before
    served meanwhile: no request waits for the walk through the folders (so data changed while serve.py runs gets
    a new version within seconds)."""

    def __init__(self, folders):
        self.folders = folders
        self.lock = threading.Lock()
        self.working = False
        self.at, self.looked = time.monotonic(), time.time_ns()
        self.version = data_version(folders)

    def _work_out(self):
        try:
            looked = time.time_ns()
            version = data_version(self.folders)
            with self.lock:
                self.version, self.looked, self.at = version, looked, time.monotonic()
        finally:
            with self.lock:
                self.working = False

    def now(self):
        with self.lock:
            if not self.working and time.monotonic() - self.at >= DATA_VERSION_REUSE:
                self.working = True
                threading.Thread(target=self._work_out, daemon=True).start()
            return self.version, self.looked

    def keeps(self, target, file):
        """Whether a data file asked for at `target` may be kept for good: asked for with the version of now, and
        not changed since it was worked out."""
        version, looked = self.now()
        try:
            return asked_version(target) == version and file.stat().st_mtime_ns < looked
        except OSError:
            return False


def client_version(folder):
    """The client version of a client folder: a short code of the path, size and time of change of every file it
    serves (SERVED_FILES), so that any change to one of them, a new one or one taken away changes it. About forty
    files looked at, no file read."""
    digest = hashlib.sha256()
    for sub in sorted(SERVED_FILES):
        try:
            entries = sorted(os.scandir(folder / sub if sub else folder), key=lambda entry: entry.name)
        except OSError:
            continue
        for entry in entries:
            relative = sub + "/" + entry.name if sub else entry.name
            try:
                if not covered(relative, SERVED_FILES) or not entry.is_file():
                    continue
                stat = entry.stat()
            except OSError:
                continue
            digest.update(("%s\0%d\0%d\n" % (relative, stat.st_size, stat.st_mtime_ns)).encode())
    return digest.hexdigest()[:VERSION_LENGTH]


def versioned_page(text, version):
    """A page of the client as it is served: its references to the client's code, style sheet and languages
    rewritten to versioned addresses, and the version in a <meta name="client-version"> at the top of its head."""
    text = VERSIONED_REFERENCE.sub(lambda m: "%s%s%sv/%s/%s%s" % (m.group(1), m.group(2), m.group(3) or "", version,
                                                                    m.group(4), m.group(2)), text)
    meta = '<meta name="client-version" content="%s">' % version
    head = re.search(r"<head\b[^>]*>", text, re.I)
    return text[:head.end()] + "\n" + meta + text[head.end():] if head else meta + "\n" + text


def clock():
    """The time of day to the millisecond, for the pass-through log (the log's own lines go to the second)."""
    now = time.time()
    return "%s.%03d" % (time.strftime("%H:%M:%S", time.localtime(now)), int(now * 1000) % 1000)


def ascii_number(text):
    """A whole number written in a request (a header, a range): only the ASCII digits 0-9, at most MAX_DIGITS of
    them; None for anything else (int() alone takes other scripts' digits, signs, spaces and underscores, and
    raises on more than 4300 digits)."""
    if not text or len(text) > MAX_DIGITS or not all("0" <= c <= "9" for c in text):
        return None
    return int(text)


def asked_version(target):
    """The version a request target names (?v=...), or None."""
    query = urllib.parse.urlsplit(target).query
    values = urllib.parse.parse_qs(query).get("v")
    return values[0] if values else None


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


def companion_option(text):
    """What a --companion option says: (prefix, (host, port)), or None when it is not PREFIX=HOST:PORT with a
    companion prefix that is not this server's own."""
    prefix, mark, address = text.partition("=")
    where = bridge_address(address) if mark else None
    if where is None or not COMPANION_PREFIX.fullmatch(prefix) or len(prefix) > 100:
        return None
    if prefix.split("/")[1] in COMPANION_RESERVED:
        return None
    return prefix, where


def companion_target(target, companions):
    """Which companion service a request target is handed on to: None when it is under no companion prefix (as
    written: this server's other rules then look at it), "refused" when it is under one but not a plain path
    below it, else the service's (host, port). Plain: printable ASCII, at most COMPANION_TARGET characters, no
    fragment, and every segment of its path, decoded once, a name: not empty (but the last), not "." or "..",
    and without a slash, a backslash, a percent sign or a control character. So neither this server nor a
    service that decodes the path again ever sees one that leaves the prefix."""
    path = target.split("?", 1)[0]
    service = next((where for prefix, where in companions if path.startswith(prefix)), None)
    if service is None:
        return None
    if len(target) > COMPANION_TARGET or "#" in target or any(not 0x21 <= ord(c) <= 0x7e for c in target):
        return "refused"
    segments = path.split("/")[1:]
    for at, segment in enumerate(segments):
        try:
            name = urllib.parse.unquote(segment, errors="strict")
        except UnicodeDecodeError:
            return "refused"
        if name in (".", "..") or (not name and at < len(segments) - 1):
            return "refused"
        if any(c in "/\\%" or ord(c) < 32 or ord(c) == 127 for c in name):
            return "refused"
    return service


def forwarded_address(handler):
    """The player's address a companion service is told (X-Forwarded-For). What a proxy in front reports
    (CF-Connecting-IP) is believed only when the connection comes from this machine or from a proxy named with
    --trusted-proxy; from anyone else the connection's own address is told. Stricter than player_address: a
    service may act on the address (a limit, a ban), and under a public name anyone who reaches the port
    directly could otherwise write whichever one."""
    own = handler.client_address[0]
    trusted = own == "::1" or own.startswith("127.") or own in handler.server.trusted_proxies
    reported = (handler.headers.get("CF-Connecting-IP") or "") if trusted else ""
    if reported and len(reported) <= 45 and all(c in "0123456789abcdefABCDEF.:" for c in reported):
        return reported
    return own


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


def worn_sprites(node):
    """The sprite an item shows on a character of each gender, as the Mana client hands out its <sprite>
    elements (resources/itemdb.cpp loadSpriteRef, resources/iteminfo.cpp getSprite): only those of the base
    race (race 0, or none written) count; "unisex", or no gender written, is for the three genders, "female"
    and "male" for their own, "other" or "hidden" for the neutral one; of two for the same gender the last
    written wins. {"unisex": sprite} when the three are the same, else {"female", "male", "other"} for those
    that have one."""
    drawn = {}
    for sprite in node.findall("sprite"):
        if (sprite.get("race") or "0").strip() != "0":
            continue
        gender, file = sprite.get("gender", "unisex"), (sprite.text or "").strip()
        for name, given in (("female", ("female", "unisex")), ("male", ("male", "unisex")),
                            ("other", ("other", "hidden", "unisex"))):
            if gender in given:
                drawn[name] = file
    if len(drawn) == 3 and len(set(drawn.values())) == 1:
        return {"unisex": drawn["female"]}
    return drawn


def item_index(folders):
    """The items of the data XML files, by id: {"n": name, "d": description, "i": icon, "t": type,
    "s": the sprite it shows by gender (worn_sprites), "a": the weapon's attack animation, "m": the particle effect its attack fires at the
    victim (missile-particle), "h" and "c": the effects its hit and its critical hit play on the victim
    (hit-effect-id, critical-hit-effect-id), "f": [[attribute, value]…] what it adds or needs
    (ITEM_FACTS, in that order), "e": the free text of its effect, "w": its weight, "o": {"hit": [file…],
    "strike": [file…]} the sounds of a weapon that hits or misses (paths under sfx/; the Mana client reads "miss"
    as "strike", resources/itemdb.cpp loadSoundRef), "r": [[sprite, direction, [[from, to]…]]…] its <replace>
    elements, the pieces it hides or changes while worn (attributes as written, "" when absent; from and to 0
    when absent, as resources/itemdb.cpp loadReplacement reads them), "p": [file…] the particle effects of its
    <particlefx> elements, which the player wearing it shows (its equipment glow), "u": 1 for an undroppable item
    (drop="false", an attribute of this client's own)}. Follows the includes from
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
                sprites = worn_sprites(node)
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
                if (node.get("drop") or "").strip() == "false":
                    entry["u"] = 1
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
                glows = [fx.text.strip() for fx in node.findall("particlefx") if (fx.text or "").strip()]
                if glows:
                    entry["p"] = glows
                items.setdefault(node.get("id"), entry)

    settings = open_xml("settings.xml")
    for node in settings if settings is not None else []:
        if node.tag == "include" and (node.get("file") or "").startswith("items"):
            read(node.get("file"))
    return items


def packed_index(folders):
    """The item index of those data folders as the server sends it: (JSON bytes, the same gzipped)."""
    index = json.dumps(item_index(folders), ensure_ascii=False, separators=(",", ":")).encode()
    return index, gzip.compress(index, 6, mtime=0)


def listed_server(name="", description="", game_host="", game_port=6901, bridge=None, bridge_url=None,
                  data=None, trade=None, view_range=None):
    """A server as the file server knows it. bridge: (IP, port) of the WebSocket-TCP bridge that connections for
    this server are passed on to, or None when none is; bridge_url: the address the browser reaches its bridge
    at by itself; data: its own data folders, or None for the common ones; trade: False turns trading off;
    view_range: its area_size, or None for the game's."""
    return types.SimpleNamespace(name=name, description=description, game_host=game_host, game_port=game_port,
                                 bridge=bridge, bridge_url=bridge_url, data=data, trade=trade, view_range=view_range,
                                 game_target="/%s/%d" % (game_host, game_port), index=None, index_gzip=None)


def bridge_address(text):
    """(IP or name, port) of a bridge written as IP:PORT, or None when it is not written so. The address is an
    IPv4 one or a host name (letters, digits, ".", "-", "_": a container's service name too); an IPv6 address
    in brackets is not understood, and never was."""
    found = re.fullmatch(r"([A-Za-z0-9._-]{1,253}):([0-9]{1,5})", text if isinstance(text, str) else "")
    if not found or not 1 <= int(found.group(2)) <= 65535:
        return None
    return found.group(1), int(found.group(2))


def read_servers(file):
    """The server list of --servers FILE: a JSON list of 1 to MAX_SERVERS objects with the keys of SERVER_KEYS.
    Anything else in it stops the server from starting (a typo must not leave a server half configured):
      name         required, 1 to 40 characters, no two alike (the browser remembers the chosen one by it)
      description  a line shown for the chosen server, up to 200 characters; "" when absent
      gameHost     required: the IPv4 address its game servers announce, and the only one asked of its bridge
      gamePort     its login server's port, 1 to 65535; 6901 when absent
      bridge       required: "IP:PORT" of its WebSocket-TCP bridge (connections are passed on to it), or a
                   ws:// or wss:// address that the browser reaches by itself (nothing is passed on)
      data         a folder, or a list of folders in order of priority, with client data of its own (a
                   relative one is looked for from the folder the server is started in)
      trade        false turns trading between players off on it
      viewRange    its area_size (battle_athena.conf), when it is not the game's: a whole number from 5 to 40
    Returns the servers as listed_server() makes them, in the file's order."""
    def fail(text):
        raise SystemExit("FAIL: --servers %s: %s" % (file, text))
    try:
        listed = json.loads(file.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, ValueError) as error:
        fail(error)
    if not isinstance(listed, list) or not 1 <= len(listed) <= MAX_SERVERS or not all(isinstance(e, dict) for e in listed):
        fail("it must be a JSON list of 1 to %d objects, one per server" % MAX_SERVERS)
    servers = []
    for at, entry in enumerate(listed):
        where = "server %d" % at
        unknown = sorted(set(entry) - SERVER_KEYS)
        if unknown:
            fail("%s: unknown key %s (the keys are %s)" % (where, ", ".join(unknown), ", ".join(sorted(SERVER_KEYS))))
        name = entry.get("name")
        if not isinstance(name, str) or not 1 <= len(name.strip()) <= 40 or not name.isprintable():
            fail("%s: \"name\" must be a text of 1 to 40 characters" % where)
        name = name.strip()
        if any(other.name == name for other in servers):
            fail("%s: the name %r is given twice" % (where, name))
        description = entry.get("description", "")
        if not isinstance(description, str) or len(description) > 200 or not description.isprintable():
            fail("%s: \"description\" must be a text of at most 200 characters" % where)
        host = entry.get("gameHost")
        if not isinstance(host, str) or not IPV4.fullmatch(host):
            fail("%s: \"gameHost\" must be the IPv4 address its game servers announce" % where)
        port = entry.get("gamePort", 6901)
        if type(port) is not int or not 1 <= port <= 65535:
            fail("%s: \"gamePort\" must be a port number" % where)
        bridge = entry.get("bridge")
        direct = bridge if isinstance(bridge, str) and re.fullmatch(r"wss?://[!-~]{1,200}", bridge) else None
        passed = None if direct else bridge_address(bridge)
        if not direct and not passed:
            fail("%s: \"bridge\" must be IP:PORT of its WebSocket-TCP bridge, or a ws:// or wss:// address" % where)
        data = entry.get("data")
        if data is not None:
            data = [data] if isinstance(data, str) else data
            if not isinstance(data, list) or not data or not all(isinstance(d, str) and d for d in data):
                fail("%s: \"data\" must be a folder or a list of folders" % where)
            data = [Path(d).resolve() for d in data]
            for folder in data:
                if not folder.is_dir():
                    fail("%s: the data folder %s does not exist" % (where, folder))
        trade = entry.get("trade")
        if trade is not None and type(trade) is not bool:
            fail("%s: \"trade\" must be true or false" % where)
        view_range = entry.get("viewRange")
        if view_range is not None and (type(view_range) is not int or not VIEW_RANGE[0] <= view_range <= VIEW_RANGE[1]):
            fail("%s: \"viewRange\" must be its area_size, a whole number from %d to %d" % ((where,) + VIEW_RANGE))
        servers.append(listed_server(name, description.strip(), host, port, passed, direct, data, trade, view_range))
    return servers


class Handler(BaseHTTPRequestHandler):
    server_version = "WebClient/0"
    timeout = TIMEOUT          # set on the connection's socket (socketserver.StreamRequestHandler.setup)

    def do_GET(self):
        if not self._companion("GET"):
            self._respond(True)

    def do_HEAD(self):
        if not self._companion("HEAD"):
            self._respond(False)

    def do_OPTIONS(self):
        """Only under a companion prefix: a page's preflight for its companion service."""
        if not self._companion("OPTIONS"):
            self._headers(405, "text/plain; charset=utf-8", 0)

    def _companion(self, method):
        """Hands the request on to a companion service when its target is under a companion prefix (see
        companion_target and the module's notes); False when it is not, and nothing was answered."""
        service = companion_target(self.path, self.server.companions) if self.server.companions else None
        if service is None:
            return False
        if (self.headers.get("Upgrade") or "").lower() == "websocket" and BRIDGE_PATH.fullmatch(self.path):
            return False                                    # a bridge's path: never a companion page
        self.close_connection = True
        refuse = lambda status: self._headers(status, "text/plain; charset=utf-8", 0, cache="no-store") or True
        if service == "refused":
            return refuse(400)
        if method == "HEAD":
            return refuse(405)
        lengths = self.headers.get_all("Content-Length") or []
        if self.headers.get("Transfer-Encoding"):
            return refuse(411)
        body = None
        if method == "POST":
            if not lengths:
                return refuse(411)
            length = ascii_number(lengths[0].strip()) if len(lengths) == 1 else None
            if length is None:
                return refuse(400)
            if length > COMPANION_BODY:
                return refuse(413)
            body = self.rfile.read(length)
            if len(body) != length:
                return refuse(400)
        elif any(length.strip() != "0" for length in lengths):
            return refuse(400)                              # a GET or an OPTIONS carries no body
        passed = {name: self.headers[name] for name in COMPANION_HEADERS if self.headers.get(name) is not None}
        # Written here, never taken from the request: whom the service answers, who asked, and an answer whose
        # size is the one counted.
        passed.update({"Host": "%s:%d" % service, "X-Forwarded-For": forwarded_address(self),
                       "Accept-Encoding": "identity", "Connection": "close"})
        wait = self.server.companion_wait
        link = http.client.HTTPConnection(service[0], service[1], timeout=wait)
        try:
            link.request(method, self.path, body=body, headers=passed)
            answer = link.getresponse()
            status = answer.status
            told = [(name, value) for name, value in answer.getheaders() if name.lower() in COMPANION_ANSWER_HEADERS]
            # Read as it comes, so that a service which drips its answer is given up on too.
            content, deadline = b"", time.monotonic() + 3 * wait
            while len(content) <= COMPANION_ANSWER:
                chunk = answer.read1(CHUNK)
                if not chunk:
                    break
                content += chunk
                if time.monotonic() > deadline:
                    raise TimeoutError
        except TimeoutError:
            return refuse(504)
        except (OSError, http.client.HTTPException, ValueError):   # down, no HTTP, or a header that is none
            return refuse(502)
        finally:
            link.close()
        if len(content) > COMPANION_ANSWER or not 200 <= status <= 599:
            return refuse(502)
        # A redirect stays under this address: only a path is handed back.
        if any(name.lower() == "location" and not re.fullmatch(r"/(?:[^/\\].*)?", value) for name, value in told):
            return refuse(502)
        self.send_response(status)
        for name, value in told:
            self.send_header(name, value)
        if not any(name.lower() == "cache-control" for name, _ in told):
            self.send_header("Cache-Control", "no-store")
        if status != 304:
            self.send_header("Content-Length", str(len(content)))
        self.send_header("Content-Security-Policy", COMPANION_SANDBOX)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        if status != 304:
            self._send(content)
        return True

    def do_POST(self):
        """A companion prefix's; else only /log, and only if started with --log: short lines to a file of
        bounded size."""
        if self._companion("POST"):
            return
        length = ascii_number((self.headers.get("Content-Length") or "").strip())
        file = self.server.log
        if request_path(self.path) != "/log" or file is None or length is None or not 0 < length <= 2048:
            self._headers(405, "text/plain; charset=utf-8", 0)
            return
        text = self.rfile.read(length).decode("utf-8", "replace")
        self._write_log("".join(c if c.isprintable() else " " for c in text))
        self._headers(204, "text/plain; charset=utf-8", 0)

    def _write_log(self, text):
        """Appends a line to the --log file while it is under LOG_LIMIT bytes: when, who, by which name, the text."""
        file = self.server.log
        with self.server.lock:
            if not file.exists() or file.stat().st_size < LOG_LIMIT:
                with file.open("a", encoding="utf-8") as f:
                    via = "".join(c for c in (self.headers.get("Host") or "?")[:80] if c.isprintable() and c != " ")
                    f.write("%s %s via=%s %s\n"
                            % (time.strftime("%Y-%m-%dT%H:%M:%S"), player_address(self), via, text))

    def _note(self, text):
        """A line of the file server's own about this connection: to the errors with --verbose, beside every
        request, and to the --log file, among the client's lines, so that both are read on one clock."""
        if self.server.verbose:
            # Under a lock of its own: two connections' lines must not run into each other, and a stalled
            # stderr must not hold up the --log file's writers.
            with self.server.stderr_lock:
                sys.stderr.write("%s %s %s\n" % (time.strftime("%Y-%m-%dT%H:%M:%S"), player_address(self), text))
        if self.server.log is not None:
            self._write_log(text)

    def setup(self):
        super().setup()
        self.made = time.monotonic()      # when this HTTP connection was taken
        self.requests = 0                 # the requests it carried before the one being handled

    def handle_one_request(self):
        try:
            super().handle_one_request()
        finally:
            self.requests += 1

    def _to_bridge(self, address, target):
        """Passes this WebSocket connection, as it is, to the WebSocket-TCP bridge at `address`: so the game
        travels through the same port as the page and the browser does not need to reach a second port. Both
        come from the caller's server of the list, never from the request (see _respond)."""
        # Only what the WebSocket handshake is made of goes on to the bridge (BRIDGE_HEADERS): it may be another
        # machine, and a cookie, a credential or what a proxy in front adds is none of its business.
        passed = [(name, value) for name, value in self.headers.items()
                  if name.lower() in BRIDGE_HEADERS or name.lower().startswith("sec-websocket-")]
        # The pass-through log (with --verbose or --log): when the handshake got here, on which request of its
        # HTTP connection and how long after that connection was made, how long the bridge took, and how it
        # ended. So a connection that is late tells whether it was late reaching this server or beyond it.
        with self.server.lock:
            self.server.passes_made += 1
            number = self.server.passes_made
        asked, at = time.monotonic(), clock()
        told = "pass-through %d %s asked at %s: request %d of its connection, made %.3f s before" % (
            number, target, at, self.requests + 1, asked - self.made)
        try:
            bridge = socket.create_connection(address, timeout=5)
        except OSError as error:
            self._note("%s; bridge not reached (%s)" % (told, error.strerror or error.__class__.__name__))
            self._headers(502, "text/plain; charset=utf-8", 0)
            return
        self._note("%s; bridge reached in %d ms" % (told, round((time.monotonic() - asked) * 1000)))
        self.close_connection = True
        client = self.connection
        up = down = 0
        ending = "ended by an error of the file server"     # unless the loop below says how it ended
        try:
            bridge.settimeout(None)
            request = "GET %s HTTP/1.1\r\n%s\r\n" % (target, "".join("%s: %s\r\n" % pair for pair in passed))
            bridge.sendall(request.encode("iso-8859-1"))
            while True:
                ready, _, _ = select.select([client, bridge], [], [], PASS_SILENCE)
                if not ready:
                    ending = "dropped after %d s of silence" % PASS_SILENCE
                    break
                for source in ready:
                    data = source.recv(65536)
                    if not data:
                        ending = "closed by the %s" % ("browser" if source is client else "bridge")
                        return
                    (bridge if source is client else client).sendall(data)
                    if source is client:
                        up += len(data)
                    else:
                        down += len(data)
        except OSError as error:
            ending = "broken (%s)" % (error.strerror or error.__class__.__name__)
        finally:
            bridge.close()
            self._note("pass-through %d %s at %s, after %.3f s: %d B up, %d B down" % (
                number, ending, clock(), time.monotonic() - asked, up, down))

    def _send(self, body):
        """Writes a body in parts of at most CHUNK bytes, each within TIMEOUT (see TIMEOUT)."""
        for start in range(0, len(body), CHUNK):
            self.wfile.write(body[start:start + CHUNK])

    def _respond(self, with_body):
        shape = BRIDGE_PATH.fullmatch(self.path) if with_body and self.server.passes else None
        if shape and (self.headers.get("Upgrade") or "").lower() == "websocket":
            # Which bridge, and which game host may be asked of it, come from the server of the list that the
            # path numbers (the first one without a number): the request names neither. A number past the list,
            # a server whose bridge the browser reaches by itself, or an IP that is not that server's game host
            # (with --game-host or --servers; whatever the bridge's own allow list says) is refused.
            listed = self.server.listed(shape.group(1))
            target = shape.group(2) or (listed.game_target if listed else "")
            if (listed is None or listed.bridge is None
                    or (listed.game_host and target.split("/")[1] != listed.game_host)):
                self._headers(403, "text/plain; charset=utf-8", 0)
                return
            self._to_bridge(listed.bridge, target)
            return
        # Every rule below looks at the normalised path, the one that will be opened (see request_path).
        path = request_path(self.path)
        if path is None:
            self._headers(400, "text/plain; charset=utf-8", 0)
            return
        if path == "/config.json":
            name = (self.headers.get("Host") or "").rsplit(":", 1)[0].lower()
            config = self.server.public_config if name == self.server.public else self.server.config
            # With the data's version of now, the whole and each server of a list its own.
            config = dict(config, dataVersion=self.server.data_version.now()[0])
            if "servers" in config:
                config["servers"] = [dict(entry, dataVersion=listed.data_version.now()[0])
                                     for entry, listed in zip(config["servers"], self.server.servers)]
            body = json.dumps(config).encode()
            self._headers(200, "application/json", len(body))
            if with_body:
                self._send(body)
            return
        # A server of the list with data folders of its own: its files are looked for there, and nowhere else.
        own = SERVER_FILES.fullmatch(path)
        own_server = self.server.listed(own.group(1)) if own else None
        if own and (own_server is None or own_server.data is None):
            self._headers(404, "text/plain; charset=utf-8", 0)
            return
        if path == "/index/items.json" or (own and own.group(3)):
            compressed = "gzip" in (self.headers.get("Accept-Encoding") or "")
            holder = own_server if own else self.server
            body = holder.index_gzip if compressed else holder.index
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
        if path == "/version":
            # What a running page asks to learn whether it is out of date: never kept.
            body = self.server.client_version().encode()
            self._headers(200, "text/plain; charset=utf-8", len(body), cache="no-store")
            if with_body:
                self._send(body)
            return
        if path == "/" or (path.endswith(".html") and covered(path[1:], SERVED_FILES)):
            self._page(path, with_body)
            return
        game = self.server.game
        if path == "/manifest.webmanifest" and self.server.manifest is not None:
            self._headers(200, "application/manifest+json", len(self.server.manifest))
            if with_body:
                self._send(self.server.manifest)
            return
        file = None
        cache = "no-cache"
        versioned = VERSIONED.fullmatch(path)
        if versioned:
            # A versioned address: the client's code, style sheet or languages. Kept for good when it is the
            # version served now; another version's is served all the same, but asked again.
            if covered(versioned.group(2)[1:], VERSIONED_FILES):
                file = inside(self.server.client, versioned.group(2)[1:])
                version, looked = self.server.version_and_time()
                # Only a file that has not changed since the version was worked out is surely of that version.
                if file and versioned.group(1) == version and file.stat().st_mtime_ns < looked:
                    cache = KEPT_FOR_GOOD
        elif game and path == "/game.json":
            file = inside(game, "game.json")
        elif game and (path.startswith("/game/") or path.startswith("/icons/")):
            # The game's own files (icons, theme stylesheet) live outside the client.
            file = inside(game, path[len("/game/"):] if path.startswith("/game/") else path[1:])
        elif own:
            for folder in own_server.data:
                file = inside(folder, own.group(2))
                if file:
                    break
            if file and own_server.data_version.keeps(self.path, file):
                cache = KEPT_FOR_GOOD
        elif path.startswith("/data/"):
            for folder in self.server.data:
                file = inside(folder, path[len("/data/"):])
                if file:
                    break
            # Asked for with the data's version of now (the page's Resources do): kept for good, the version
            # changes with the data.
            if file and self.server.data_version.keeps(self.path, file):
                cache = KEPT_FOR_GOOD
        elif path in PUBLIC_DOCUMENTS:
            file = inside(self.server.client, path[1:])    # the license and the credits: the notice shows them
        elif covered(path[1:], SERVED_FILES):
            # Only what the page uses at run time; not its tools, documents or anything else.
            file = inside(self.server.client, path[1:])
        if file is None:
            self._headers(404, "text/plain; charset=utf-8", 0)
            return
        kind = PUBLIC_DOCUMENTS.get(path) or mimetypes.guess_type(file.name)[0] or "application/octet-stream"
        if kind.startswith("text/") and "charset" not in kind or kind in ("application/xml", "application/json"):
            kind += "; charset=utf-8"
        stat = file.stat()
        modified = email.utils.formatdate(stat.st_mtime, usegmt=True)
        # The news of an update host is read by pages of other origins: by the name asked for, not by what a
        # link of the folder leads to.
        shared = bool(game) and path.startswith("/game/") and path.rsplit("/", 1)[-1] == "news.txt"
        if self.headers.get("If-Modified-Since") == modified:
            self._headers(304, kind, 0, modified=modified, shared=shared, cache=cache)   # the browser's copy is still good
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
                          content_range="bytes %d-%d/%d" % (start, end, stat.st_size), shared=shared, cache=cache)
        else:
            self._headers(200, kind, stat.st_size, modified=modified, shared=shared, cache=cache)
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

    def _page(self, path, with_body):
        """A page of the client (/ is index.html), with its references to the client's files rewritten to
        versioned addresses and the client version in it (versioned_page). Asked again every time; its entity
        tag is the version, which covers the page itself, so a page whose modules changed is never answered
        with 304."""
        file = inside(self.server.client, "index.html" if path == "/" else path[1:])
        if file is None:
            self._headers(404, "text/plain; charset=utf-8", 0)
            return
        version = self.server.client_version()
        tag = '"%s"' % version
        if tag in [t.strip() for t in (self.headers.get("If-None-Match") or "").split(",")]:
            self._headers(304, "text/html; charset=utf-8", 0, tag=tag, policy=PAGE_POLICY)
            return
        try:
            body = versioned_page(file.read_text(encoding="utf-8"), version).encode()
        except (OSError, UnicodeDecodeError):
            self._headers(404, "text/plain; charset=utf-8", 0)
            return
        self._headers(200, "text/html; charset=utf-8", len(body), tag=tag, policy=PAGE_POLICY)
        if with_body:
            self._send(body)

    def _headers(self, status, kind, length, encoding=None, modified=None, content_range=None, shared=False,
                 cache="no-cache", tag=None, policy=None):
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
        if tag:
            self.send_header("ETag", tag)
        self.send_header("X-Content-Type-Options", "nosniff")
        if policy:
            self.send_header("Content-Security-Policy", policy)
        if shared:
            self.send_header("Access-Control-Allow-Origin", "*")
        if encoding:
            self.send_header("Content-Encoding", encoding)
        # Everything else is revalidated: a change in the repo shows on reloading the page, and a file that did
        # not change is answered with 304 instead of being sent again. Some browsers keep files all the same
        # (WebKit did, for a page's modules): hence the versioned addresses, which may be kept for good.
        self.send_header("Cache-Control", cache)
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
    ap.add_argument("--game-port", type=int, help="the login server's port (default 6901)")
    ap.add_argument("--bridge-port", type=int, help="the bridge's port on the page's machine (default 8092)")
    ap.add_argument("--public", default="",
                    help="public (https) name it is also served under: whoever asks by it is told the bridge is at "
                    "wss://NAME/, and the player's address a proxy reports (CF-Connecting-IP) is believed. With "
                    "--servers only the second: the list's bridge paths hold under any name")
    ap.add_argument("--game-host", default="", help="IP of the game server as seen from the bridge")
    ap.add_argument("--bridge", default="", metavar="IP:PORT",
                    help="WebSocket-TCP bridge to which WebSocket connections reaching this port are passed "
                    "(an IPv4 address or a host name; no IPv6)")
    ap.add_argument("--servers", type=Path, metavar="FILE",
                    help="a JSON list of servers of the same game for the page to offer, each with its game "
                    "host, port and bridge; in place of --game-host, --game-port, --bridge and --bridge-port")
    ap.add_argument("--verbose", action="store_true", help="write every request, and the pass-through log")
    ap.add_argument("--index", action="store_true", help="write the item index and exit")
    ap.add_argument("--log", type=Path, help="file where the diagnostics the client sends are written, with the "
                    "pass-through log")
    ap.add_argument("--companion", action="append", default=[], metavar="PREFIX=HOST:PORT",
                    help="hand the GET, POST and OPTIONS requests under the companion prefix PREFIX (as /board/) "
                    "on to the companion service at HOST:PORT; repeatable")
    ap.add_argument("--companion-wait", type=int, default=COMPANION_WAIT, metavar="SECONDS",
                    help="how long a companion service has to start its answer (1 to 300; default %d); the "
                    "whole answer has three times that" % COMPANION_WAIT)
    ap.add_argument("--trusted-proxy", action="append", default=[], metavar="ADDRESS",
                    help="the address of a proxy in front whose report of the player's address "
                    "(CF-Connecting-IP) is believed for what a companion service is told; repeatable. This "
                    "machine's own is always believed")
    ap.add_argument("--no-trade", action="store_true",
                    help="turn trading between players off in the client: no trade in the player menu, requests declined")
    args = ap.parse_args(argv)
    if args.servers and (args.game_host or args.bridge or args.game_port is not None or args.bridge_port is not None):
        ap.error("--servers names each server's game host, port and bridge: leave out --game-host, --game-port, "
                 "--bridge and --bridge-port")
    args.game_port = 6901 if args.game_port is None else args.game_port
    args.bridge_port = 8092 if args.bridge_port is None else args.bridge_port
    return args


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
    servers = read_servers(args.servers) if getattr(args, "servers", None) else None
    server.client = args.client.resolve()
    # The client version, worked out again at most every VERSION_REUSE seconds: so a checkout of new files changes
    # it without restarting, and the forty requests of a page's loading look at the files once.
    # Beside it, the time (of the files' clock) the files were looked at: a file changed since then may not be in
    # the version yet, and is not kept for good under it.
    worked_out = {"at": -VERSION_REUSE, "version": None, "looked": 0}
    version_lock = threading.Lock()

    def version_and_time():
        with version_lock:
            if time.monotonic() - worked_out["at"] >= VERSION_REUSE:
                worked_out["looked"] = time.time_ns()
                worked_out["version"] = client_version(server.client)
                worked_out["at"] = time.monotonic()
            return worked_out["version"], worked_out["looked"]
    server.version_and_time = version_and_time
    server.client_version = lambda: version_and_time()[0]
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
    server.data_version = DataVersion(server.data)
    # The bridge is looked for under the same name the page was opened with (local IP, a VPN, a name…),
    # but the target asked of it is always the IP the game server announces: it is the only one the bridge
    # allows. Without --game-host the client uses the page's name, which only works if they match.
    server.config = {"gamePort": args.game_port, "bridgePort": args.bridge_port, "data": "data/"}
    if args.no_trade:
        server.config["trade"] = False
    if args.game_host:
        server.config["gameHost"] = args.game_host
    if servers is None:
        # One server, from the options: /config.json stays as it always was and the page shows no server choice.
        only = listed_server(game_host=args.game_host, game_port=args.game_port)
        if args.bridge:
            only.bridge = bridge_address(args.bridge)
            if only.bridge is None:
                raise SystemExit("FAIL: --bridge %s: not IP:PORT" % args.bridge)
            server.config["bridgeHere"] = True
        if args.public and not args.game_host:
            raise SystemExit("FAIL: --public also needs --game-host")
        server.servers = [only]
        server.public_config = dict(server.config, gameHost=args.game_host,
                                    bridge="wss://%s/" % args.public.lower())
    else:
        # The server list. Each entry tells the page everything about its server; a bridge that is passed on
        # is a path of this very server (relative, so it holds under any name the page is opened with), which
        # carries the server's number. The keys outside the list repeat the first server, for what reads only
        # them (diagnostics.html, tools).
        entries = []
        for at, listed in enumerate(servers):
            entry = {"name": listed.name, "description": listed.description, "gameHost": listed.game_host,
                     "gamePort": listed.game_port, "bridge": listed.bridge_url or "bridge/%d/" % at,
                     "data": "servers/%d/data/" % at if listed.data else "data/"}
            listed.data_version = DataVersion(listed.data) if listed.data else server.data_version
            if listed.data:
                entry["itemIndex"] = "servers/%d/index/items.json" % at
                listed.index, listed.index_gzip = packed_index(listed.data)
            # Each entry says its own: the page fills what an entry leaves out from the keys outside the list,
            # which repeat the first server.
            entry["trade"] = not (listed.trade is False or (listed.trade is None and args.no_trade))
            if listed.view_range is not None:
                entry["viewRange"] = listed.view_range
            entries.append(entry)
        first = servers[0]
        server.config = {"gameHost": first.game_host, "gamePort": first.game_port, "data": "data/", "servers": entries}
        server.config.update({"bridge": first.bridge_url} if first.bridge_url else {"bridgeHere": True})
        if not entries[0]["trade"]:
            server.config["trade"] = False
        server.servers = servers
        server.public_config = server.config
    # The servers a WebSocket connection may be passed on for, by their number in the list (see _respond).
    server.listed = lambda number: (lambda at: server.servers[at] if at < len(server.servers) else None)(
        int(number) if number else 0)
    server.passes = any(listed.bridge for listed in server.servers)
    server.public = args.public.lower() or None
    server.verbose = args.verbose
    server.log = args.log
    server.lock = threading.Lock()          # the --log file
    server.stderr_lock = threading.Lock()   # the lines of --verbose to the errors
    # The companion prefixes handed on, each with its companion service; the longest first, so that a prefix
    # under another has its own service.
    server.companions = []
    for option in getattr(args, "companion", None) or []:
        read = companion_option(option)
        if read is None:
            raise SystemExit("FAIL: --companion %s: not PREFIX=HOST:PORT with a prefix like /board/ that is none "
                             "of this server's own (/%s/)" % (option, "/, /".join(sorted(COMPANION_RESERVED))))
        if any(prefix == read[0] for prefix, _ in server.companions):
            raise SystemExit("FAIL: --companion %s: the prefix is given twice" % option)
        server.companions.append(read)
    server.companions.sort(key=lambda entry: -len(entry[0]))
    server.companion_wait = getattr(args, "companion_wait", COMPANION_WAIT)
    if not 1 <= server.companion_wait <= 300:
        raise SystemExit("FAIL: --companion-wait %s: not 1 to 300 seconds" % server.companion_wait)
    server.trusted_proxies = set()
    for address in getattr(args, "trusted_proxy", None) or []:
        try:
            server.trusted_proxies.add(str(ipaddress.ip_address(address)))
        except ValueError:
            raise SystemExit("FAIL: --trusted-proxy %s: not an IP address" % address) from None
    server.passes_made = 0        # WebSocket connections passed on so far: each one's number in the log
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
    index = packed_index([d.resolve() for d in data])[0]
    if args.index:
        sys.stdout.buffer.write(index + b"\n")
        return
    server = build_server(args, data, index)
    print("web client on %s port %d; data: %s" % (args.host, args.port, ", ".join(str(d) for d in data)), flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
