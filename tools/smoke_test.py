#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright © 2026 Daniel Pérez and contributors
"""Smoke test for the web client: drives a real game session in headless Chromium and gives a verdict.

It plays through the main things a player does (log in, create a character, walk by touch and by keyboard,
watch the camera follow, die and respawn (a death fed), play with the keys of a computer, open the windows, chat, talk to an NPC that asks for input, buy in a shop opened from a dialog, use the shortcut
bar, fight a monster and pick up loot, lose the connection and come back, hear the fight and the effects, use the
settings window) against a running game server, reading the game only through the client's test API (window.webClient, see
js/main.js) and acting with real touches and key presses. Because it does not depend on internal names,
it keeps working, and keeps meaning something, while the client is refactored.

Needs a headless Chromium listening for the DevTools protocol (the caller starts it), for example:
  docker run -d -p 127.0.0.1:9333:9222 --shm-size=1g chromedp/headless-shell:158.0.8127.18 \\
    --disable-gpu --window-size=390,844

Usage:
  smoke_test.py --url URL --account-prefix PREFIX --user USER [--character NAME] [--cdp-port 9333] [--npc NAME] [--prompt-npc NAME] [--shopkeeper NAME]
                [--layered-npc NAME --layered-npc-sprites N --layered-npc-color RRGGBB]
                [--summoner NAME] [--announcer NAME] [--painter NAME --painter-item ID]
                [--test-news]
                [--storage-chest NAME] [--banker NAME --unstorable-item ID]
                [--gender-npc NAME [--gendered-item ID]]
                [--teacher NAME [--teacher-texts FILE]] [--outfitter NAME --outfitter-items KEY=ID,...]
                [--fight [X,Y]] [--portal X,Y [--portal-back X,Y]]
                [--second-user USER [--second-character NAME]]
                [--creation-user USER [--creation-character NAME]] [--screenshots DIR]
                [--servers-url URL --server NAME --silent-server NAME]
                [--only STEP]... [--group NAME]... [--skip STEP]... [--log FILE]
  smoke_test.py --list
  The password is read from the SMOKE_PASSWORD environment variable, never from the command line. The
  password change step changes that account's password and changes it back; if it fails in between it tries to
  put it back through the char server and says which password the account was left with.
  --account-prefix PREFIX (required): every account given (--user, --second-user, --creation-user) must start
  with it, or the test refuses to start: it logs in with them, creates characters and deletes some.

  --character NAME    the name of --user's character. With it the test can start on a world just installed:
                      an account the server does not know is created through the login screen's "new
                      account" form, and its character on the character creation screen. Without it the
                      account and its character must exist already
  NAME can be "Name" or "Name@x,y": with a tile, the test first walks there to bring the NPC into view.
  --npc NAME          an NPC to talk to: the dialog must open and be walked through to its end
  --layered-npc NAME  an NPC whose class has several <sprite> entries in the client data (body, hair,
                      clothes): the client must load all of them, --layered-npc-sprites says how many, and
                      draw them, which the test sees as pixels of --layered-npc-color (RRGGBB, a color that
                      only one of the upper sprites has, such as a tone of the shirt's dye) around the NPC
  --prompt-npc NAME   an NPC whose script asks for a number, then a text, then offers a menu whose first
                      option opens a shop
  --shopkeeper NAME   an NPC that is a plain shop: the test buys the cheapest item and sells it back. The
                      shortcut bar step uses up one usable item of that shop and buys it back, which costs
                      the account that item's price on every run
  --list              print every step in the order they run, with its groups, the steps it needs and the
                      options it takes, then the groups; needs no browser nor any other option (with the
                      options of a run, it also says which steps that run leaves out)
  --only STEP         run the step with this name; may be repeated
  --group NAME        run the steps of this group; may be repeated, and added to --only
  --skip STEP         leave this step out; may be repeated
                      With --only or --group the run is those steps, the steps of the group core (page, login
                      and, last, health) and every step one of them needs (the second player's login for a
                      step the second player takes part in): a NOTE line names what was added. A step that
                      another one of the run needs cannot be skipped, nor can page and login. The second
                      player's tab closes after the last step of the run that it takes part in.
  --log FILE          also write the run to FILE (written anew): the address, when it started, its options
                      (never a password: they are not options), the steps chosen, every line said, when it ended
  --fight [X,Y]       attack the nearest monster until it loses health, then pick up anything it drops;
                      with a tile, walk there first (where the monsters live)
  --summoner NAME     an NPC that puts a monster next to whoever talks to it; the fight and sound steps talk
                      to it first. Monsters wander off from where they spawn, so after some hours a tile alone
                      no longer finds one
  --announcer NAME    an NPC whose script makes the server announce: its menu's first option an announcement
                      signed with the NPC's name, the second one unsigned (announce in the script). Without it,
                      or while the server has not loaded it, the announcements of the server notices step are
                      fed to the client as packets and the step says SKIP
  --painter NAME      an NPC whose lines carry text codes, as the test world's: a plain line; colors ##1 ##2 ##3
                      ##0 and ##B ##b; ##4 to ##9; ##1##B; a plain line; an unknown code and a lone ## at the
                      end; links to the item --painter-item ID (one of the character's, by its name and by a
                      label) and a lone @@; ##1, a link whose label sets ##2, and text after it; text that would be markup in a page; a separator; ###keyTalk; and a
                      key nobody has. Then a text prompt whose answer it says back, and a choice whose options
                      carry codes
  --storage-chest NAME
                      an NPC that opens the storage with no dialog (openstorage and nothing else). The storage
                      steps store and retrieve what the character carries (a piece of equipment and 3 or more
                      of another item) and end with the storage empty: what a run that failed left there is
                      retrieved by the next. Without it they say SKIP, or check only what is fed
  --gender-npc NAME   an NPC with a menu of three options that give the character a gender: female, male and
                      neutral, in that order (set Sex, 0; set Sex, 1; set Sex, 3). The character carries or
                      wears the item --gendered-item ID (default 1202), a piece of equipment the client data
                      draws differently on a female character. The step ends with the character neutral
  --teacher NAME      an NPC with a menu of four options: magic (SKILL_MAGIC 1), war magic (SKILL_MAGIC_WAR 1),
                      the focus skill (SKILL_POOL 1) and two focus skills (SKILL_BRAWLING and SKILL_SPEED 1)
                      given with 5 skill points, job level 3, job experience 7 and full MP; brawling activated
                      as a focus (poolskill); deactivated (unpoolskill); every one of those taken away, with the
                      points and the job level (1). The spells step also casts the spells "#glow" (5 MP, a
                      cooldown, "Glow cast on NAME." or "on yourself.", "You know no magic." without magic) and
                      "#dart" (an attack spell: look 1704, reach 4, icon 2000), and needs skills.xml to have a
                      tab Spells with Glow ("#glow <TARGET>") and Dart, as the test world's
  --teacher-texts FILE  a JSON object with the words of a --teacher of another game, in place of the test world's:
                      "tabs" ({"basic", "magic", "focus", "spells"}: the skill sets' names), "magic" and
                      "magicLevel1" (magic's name and its level 1 description), "brawlingLevel2", "glow" and
                      "dart" (the spells' names in skills.xml), "glowWords" and "dartWords" (what is typed), "glowMp",
                      "noMagic", "castOn" (with {name}) and "yourself"; keys left out keep the test world's
  --outfitter NAME    an NPC with a menu of two options: lend equipment for every equipment slot but the torso's
                      and the shield's (a two-handed weapon, a one-handed one, ammunition, a necklace, two
                      rings, a hat, gloves, boots and trousers), and take all of it back. --outfitter-items
                      names some of them by id: twoHanded, oneHanded, ammunition, glow (an item whose client
                      data gives it a particle effect) and headGlow (a hat with one), as KEY=ID separated by
                      commas. The equipment window, outfits and equipment glows steps take only what it lends
  --banker NAME       an NPC with a menu of four options: the storage opened with its dialog waiting (it then
                      says a line that holds "closed again"), the storage opened after closing the dialog,
                      an item no storage takes given (--unstorable-item ID, its id), and that item taken back
  --second-user USER  a second account, played in a second tab at the same time: the two players must see
                      each other, see each other sit, hear each other's chat, whisper to each other,
                      trade (both bags and coins end as they began) and make a party (both end in none). Its
                      password is read from SMOKE_SECOND_PASSWORD. If the account does not exist yet, it is
                      created through the login screen's "new account" form and the character creation
                      screen, with a character called --second-character (default: the user name). Without
                      this option those checks are skipped and say so.
  --creation-user USER
                      an account kept WITHOUT a character, for the character creation screen: the test logs
                      in with it in another tab, picks a look, is refused a name that is taken, creates a
                      character called --creation-character (default: the user name) and enters the game.
                      Before and after, the test deletes that account's characters straight through the
                      char server, so every run sees the screen again: give it an account of its own. Its
                      password is read from SMOKE_CREATION_PASSWORD. The first run creates the account.
                      Without this option the step is skipped and says so. The several characters step
                      uses the same account (empty at its start): it creates two characters, changes
                      character, enters with each, deletes one after typing its name, and at the end
                      deletes only the characters it created.

  --client-folder DIR the client folder the page at --url is served from. The new version step gives js/main.js a
                      new time of change there, a few times, as an update does (its text stays as it is), to see
                      the client version change; without the option it says SKIP, so that no run touches the
                      folder of a game in front of players by accident

  --servers-url URL   where a second file server serves the same client with a list of two servers
                      (serve.py --servers): the one this test plays on, called --server NAME, and one where
                      nothing listens, called --silent-server NAME and listed first. The server list step
                      plays there with the second account; without the option it says SKIP

One run at a time: a run locks the browser (its DevTools port) and the world (its login server) through two
files in the system's temporary folder, and a second run against either says so and ends at once (status 2).
The locks go with the process, however it ends. A full run against the test world takes about 15
minutes on a Raspberry Pi 5; each line says how many seconds its step took.

The waits: a step waits for what it can observe (a window open, the player standing still, the server's answer)
and polls it ten times a second. What is left as seconds is there for a reason: a pace the server enforces and
answers with silence (one login every 5 s per address, a trade request, a party creation or a party invitation
every 2 s, sit or stand and an emote every
second, @pvp every 5 s, a click on an NPC every 500 ms, a chat line every 300 ms, and its ban for many chat lines
in a row), the proof that something does not happen (nothing walks, opens or is sent for a while), a time the
client itself takes (a notice read before it is tapped, the 6 s between two logins, the 10 s for a lost answer)
and the measures of what a frame costs.

Exit status: 0 if every step passed, 1 if one failed, 2 if the run did not start (wrong options, steps that
cannot be chosen so, another run in the way), 130 if it was interrupted. Standard library only (plus cdp.py next
to this file).
"""
import argparse
import base64
import json
import os
import random
import re
import select
import shlex
import socket
import struct
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cdp as devtools  # noqa: E402

PHONE = {"width": 390, "height": 844, "deviceScaleFactor": 3, "mobile": True}
DESKTOP = {"width": 1440, "height": 900, "deviceScaleFactor": 1, "mobile": False}
# Keys the test presses by name: the code, the Windows key number and the location (1: the left one of a pair).
NAMED_KEYS = {"ArrowUp": ("ArrowUp", 38, 0), "ArrowDown": ("ArrowDown", 40, 0), "ArrowLeft": ("ArrowLeft", 37, 0),
              "ArrowRight": ("ArrowRight", 39, 0), "Enter": ("Enter", 13, 0), "Escape": ("Escape", 27, 0),
              " ": ("Space", 32, 0), "Control": ("ControlLeft", 17, 1), "Shift": ("ShiftLeft", 16, 1),
              "Tab": ("Tab", 9, 0), "Alt": ("AltLeft", 18, 1), "-": ("Minus", 189, 0), "=": ("Equal", 187, 0),
              "[": ("BracketLeft", 219, 0), "]": ("BracketRight", 221, 0)}
NAMED_KEYS.update({"F%d" % n: ("F%d" % n, 111 + n, 0) for n in range(1, 13)})
MODIFIERS = {"Alt": 1, "Control": 2, "Meta": 4, "Shift": 8}
PHONE_USER_AGENT = ("Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 "
                    "(KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1")


class Failure(Exception):
    """A step did not do what a player would expect."""


class Skip(Exception):
    """A step that cannot run with the options given; it does not count as a failure."""


# A secret handed to the page (Session.hand_secret), as an expression names it: never the value itself.
SECRET = "window.smokeSecrets[%s]"


def secret(name):
    return SECRET % json.dumps(name)


class Session:
    """One browser tab with the client loaded, plus the few gestures the test needs."""

    # Every tab of a run is driven through one connection to the browser. A connection of its own per tab
    # sometimes was not accepted for more than 30 s once the browser already had two, which failed whatever
    # step opened the third tab.
    connection = None
    tabs = 0

    def __init__(self, port, url, init_script=None, user_agent=PHONE_USER_AGENT, platform="iPhone", touch=True):
        """init_script: JavaScript that runs in the page before any of its own (to make the client believe
        something of the browser, as step_sound_fallback does). user_agent and platform: the browser the page
        takes this one for (an iPhone's Safari unless said); touch False: a screen without touch, from the start."""
        self.url = url
        if Session.connection is None:
            version = json.load(urllib.request.urlopen("http://127.0.0.1:%d/json/version" % port, timeout=30))
            path = urllib.parse.urlparse(version["webSocketDebuggerUrl"]).path
            try:
                Session.connection = devtools.WS("ws://127.0.0.1:%d%s" % (port, path))
            except OSError as error:
                raise Failure("the browser did not open a debugging connection: %s" % error)
        self.cdp = devtools.CDP(Session.connection)
        Session.tabs += 1
        self.cdp.n = Session.tabs * 1000000      # the tabs share the connection: their call ids must not repeat
        self.target = self.cdp.call("Target.createTarget", url="about:blank")["targetId"]
        self.cdp.session = self.cdp.call("Target.attachToTarget", targetId=self.target, flatten=True)["sessionId"]
        for domain in ("Page", "Runtime"):
            self.cdp.call(domain + ".enable")
        self.cdp.call("Emulation.setDeviceMetricsOverride", **PHONE)
        self.cdp.call("Emulation.setTouchEmulationEnabled", enabled=touch, maxTouchPoints=5)
        self.cdp.call("Emulation.setUserAgentOverride", userAgent=user_agent, platform=platform)
        if init_script:
            self.cdp.call("Page.addScriptToEvaluateOnNewDocument", source=init_script)
        self.cdp.call("Page.navigate", url=url)

    def close(self):
        if getattr(self, "closed", False):
            return
        self.closed = True
        self.cdp.session = None
        self.cdp.call("Target.closeTarget", targetId=self.target)

    def js(self, expression):
        result = self.cdp.call("Runtime.evaluate", returnByValue=True, awaitPromise=True, expression=expression)
        if "exceptionDetails" in result:
            raise Failure("JavaScript error in %s: %s" % (expression[:60], json.dumps(result["exceptionDetails"])[:200]))
        return result["result"].get("value")

    def hand_secret(self, name, value):
        """Puts a secret (a password) in the page, where SECRET % name reaches it, so that the expressions which
        use it carry only that name: js() quotes the start of an expression when it fails. Nothing this call may
        raise holds the value."""
        expression = "(window.smokeSecrets = window.smokeSecrets || {})[%s] = %s, true" % (
            json.dumps(name), json.dumps(value))
        try:
            result = self.cdp.call("Runtime.evaluate", returnByValue=True, expression=expression)
        except SystemExit:
            raise Failure("the browser did not take the secret %s" % name) from None
        if "exceptionDetails" in result:
            raise Failure("JavaScript error while handing the page the secret %s" % name)

    def read(self, call):
        """Calls window.webClient.<call> and returns its value."""
        text = self.js("JSON.stringify(window.webClient.%s ?? null)" % call)
        return json.loads(text) if text else None

    def wait(self, seconds):
        self.cdp.pump(seconds)

    def until(self, what, condition, timeout=10.0, step=0.1):
        """Polls condition() until it returns something truthy; fails with `what` if it never does."""
        deadline = time.time() + timeout
        while time.time() < deadline:
            value = condition()
            if value:
                return value
            self.wait(step)
        raise Failure("timed out waiting for " + what)

    def tap(self, point, hold_ms=80):
        if not point:
            raise Failure("nothing to tap: the control is not on screen")
        touch = [{"x": point["x"], "y": point["y"], "id": 1, "radiusX": 8, "radiusY": 8, "force": 1}]
        self.cdp.call("Input.dispatchTouchEvent", type="touchStart", touchPoints=touch)
        self.wait(hold_ms / 1000.0)
        self.cdp.call("Input.dispatchTouchEvent", type="touchEnd", touchPoints=[])

    def tap_control(self, name, settled=True):
        """Taps a control. A button of a dialog is tapped once it takes taps (a dialog that came without the
        player's doing takes none for a moment), unless settled is False."""
        if settled and name.startswith("dialogButton"):
            self.until("the dialog to take taps", lambda: not self.read("dialog()").get("deaf"), 2, step=0.03)
        point = self.read("controlPoint(%s)" % json.dumps(name))
        if not point:
            raise Failure("nothing to tap: the control %s is not on screen" % name)
        self.tap(point)

    def double_tap(self, name):
        """Two quick taps on a control, about 0.1 s apart: what a finger does (two tap_control()s, each asking
        where the control is, may come far apart on a loaded machine)."""
        point = self.read("controlPoint(%s)" % json.dumps(name))
        self.tap(point, hold_ms=30)
        self.tap(point, hold_ms=30)

    def click(self, point):
        """A click of the mouse's main button, for a computer's screen (see desktop())."""
        if not point:
            raise Failure("nothing to click: the control is not on screen")
        for kind in ("mouseMoved", "mousePressed", "mouseReleased"):
            self.cdp.call("Input.dispatchMouseEvent", type=kind, x=point["x"], y=point["y"], button="left",
                          buttons=0 if kind == "mouseMoved" else 1, clickCount=1)
            self.wait(0.05)

    def desktop(self, on):
        """Turns the tab into a computer's screen (1440 x 900, a mouse, no touch) or back into the phone."""
        self.cdp.call("Emulation.setTouchEmulationEnabled", enabled=not on, maxTouchPoints=5)
        self.cdp.call("Emulation.setEmitTouchEventsForMouse", enabled=False)
        shape = DESKTOP if on else PHONE
        self.cdp.call("Emulation.setDeviceMetricsOverride", **shape)
        # The page has the new screen once it has its width and knows its pointer; then two frames, for what is
        # drawn to follow. A page that never says so (one without a pointer of that kind) gets the second this
        # used to wait.
        deadline = time.time() + 1.0
        while time.time() < deadline and not self.js(
                "innerWidth === %d && document.body.classList.contains('keyboard-first') === %s"
                % (shape["width"], json.dumps(on))):
            self.wait(0.05)
        self.frames(2)

    def frames(self, count, timeout=0.5):
        """Waits for the page to draw `count` frames (or for `timeout` seconds, in a tab that draws none)."""
        self.js("Promise.race([new Promise((done) => { let left = %d; const next = () => (left-- > 0 "
                "? requestAnimationFrame(next) : done(true)); next(); }), "
                "new Promise((done) => setTimeout(done, %d))])" % (count, int(timeout * 1000)))

    def key(self, key, down, modifiers=0):
        """Presses (down) or releases a key, as the keyboard would: `key` is a letter, a digit or a name of
        NAMED_KEYS; modifiers is the sum of MODIFIERS of the keys held at the same time."""
        if key in NAMED_KEYS:
            code, number, location = NAMED_KEYS[key]
        else:
            code, number, location = ("Digit" if key.isdigit() else "Key") + key.upper(), ord(key.upper()), 0
        self.cdp.call("Input.dispatchKeyEvent", type="keyDown" if down else "keyUp", key=key, code=code,
                      windowsVirtualKeyCode=number, location=location, modifiers=modifiers)

    def type(self, text):
        """Types into whatever has the focus, as a keyboard would."""
        self.cdp.call("Input.insertText", text=text)

    def screenshot(self, path):
        self.cdp.call("Page.bringToFront")       # with two tabs, the one behind would give a stale picture
        data = self.cdp.call("Page.captureScreenshot", format="png")["data"]
        Path(path).write_bytes(base64.b64decode(data))


    def pixels(self, x, y, width, height):
        """The colors on screen in a rectangle given in CSS pixels: a list of (r, g, b)."""
        self.cdp.call("Page.bringToFront")
        clip = {"x": x, "y": y, "width": width, "height": height, "scale": 1}
        return png_pixels(base64.b64decode(self.cdp.call("Page.captureScreenshot", format="png", clip=clip)["data"]))


def png_pixels(data):
    """Decodes an 8-bit RGB or RGBA PNG without interlacing, which is what the browser captures."""
    at, chunks, header = 8, [], None
    while at < len(data):
        length, kind = struct.unpack(">I4s", data[at:at + 8])
        if kind == b"IHDR":
            header = struct.unpack(">IIBBBBB", data[at + 8:at + 21])
        elif kind == b"IDAT":
            chunks.append(data[at + 8:at + 8 + length])
        at += 12 + length
    width, height, depth, color, _, _, interlace = header
    if depth != 8 or color not in (2, 6) or interlace:
        raise Failure("unexpected kind of PNG from the browser (depth %d, color %d)" % (depth, color))
    size = 4 if color == 6 else 3
    raw = zlib.decompress(b"".join(chunks))
    stride = width * size
    before, pixels = bytearray(stride), []
    for row in range(height):
        start = row * (stride + 1)
        kind, line = raw[start], bytearray(raw[start + 1:start + 1 + stride])
        for i in range(stride):
            left = line[i - size] if i >= size else 0
            up, corner = before[i], before[i - size] if i >= size else 0
            if kind == 1:
                line[i] = (line[i] + left) & 255
            elif kind == 2:
                line[i] = (line[i] + up) & 255
            elif kind == 3:
                line[i] = (line[i] + (left + up) // 2) & 255
            elif kind == 4:
                guess = left + up - corner
                nearest = min((left, up, corner), key=lambda v: abs(guess - v))
                line[i] = (line[i] + nearest) & 255
        pixels.extend((line[i], line[i + 1], line[i + 2]) for i in range(0, stride, size))
        before = line
    return pixels


def being(session, name):
    for b in session.read("beings()"):
        if b["name"] == name:
            return b
    return None


def position(session):
    player = session.read("player()")
    return player["x"], player["y"]


def walk_ends(session, start, begins=0.8, ends=4.0):
    """After a tap on the ground: waits for the player to leave the tile `start`, then to stand still. Returns
    False when the player never left it within `begins` seconds (the tap landed on something that is not
    ground, or on its own tile)."""
    try:
        session.until("the player to start walking", lambda: (lambda p: p["moving"] or (p["x"], p["y"]) != start)(
            session.read("player()")), begins, step=0.05)
        session.until("the player to stop", lambda: not session.read("player()")["moving"], ends, step=0.05)
    except Failure:
        pass
    return position(session) != start


def walk_next_to(session, target, reach=3, taps=30):
    """Walks by tapping the ground until the player is within `reach` tiles of a being or of a tile. A tile whose
    tap walked nowhere (it landed on something that is not ground: an NPC taller than its tile, a chest that
    opens the storage) is not tapped again from the same place."""
    useless = set()
    for _ in range(taps):
        clear_windows(session)       # a tap may have landed on an NPC: a shop or a dialog left open hides the HUD
        x, y = position(session)
        if max(abs(target["x"] - x), abs(target["y"] - y)) <= reach:
            return
        dx, dy = target["x"] - x, target["y"] - y
        longest = max(abs(dx), abs(dy))
        step = min(5, longest - reach + 1)
        goal = (x + round(dx * step / longest), y + round(dy * step / longest))
        # A tap that lands on someone talks to them, or attacks them, instead of walking: tap the free tile
        # closest to the goal (a being covers its own tile and the two above it).
        others = [b for b in session.read("beings()") if not b["dead"]]
        covered = lambda tx, ty: any(abs(b["x"] - tx) <= 1 and 0 <= b["y"] - ty <= 2 for b in others)
        ring = sorted(((ox, oy) for ox in range(-4, 5) for oy in range(-4, 5)), key=lambda o: abs(o[0]) + abs(o[1]))
        # ...and that is nearer to the target than the player already is: otherwise the tap can land on the
        # player's own tile and the walk never advances.
        nearer = lambda tx, ty: max(abs(target["x"] - tx), abs(target["y"] - ty)) < longest
        goal = next(((goal[0] + ox, goal[1] + oy) for ox, oy in ring
                     if not covered(goal[0] + ox, goal[1] + oy) and nearer(goal[0] + ox, goal[1] + oy)
                     and (x, y, goal[0] + ox, goal[1] + oy) not in useless), goal)
        session.tap(session.read("tilePoint(%d, %d)" % goal))
        if not walk_ends(session, (x, y)):
            useless.add((x, y) + goal)
    raise Failure("could not walk next to %s" % target.get("name", "(%d, %d)" % (target["x"], target["y"])))


PLAYER_MENU_DEAF_S = 0.6           # a little more than the moment the player menu ignores taps after opening
# The server takes one click on an NPC every 500 ms from a player and drops the rest without a word
# (clif_check_packet_flood, rate 500 of 0x0090): the test leaves that much between two taps on a being.
BEING_TAP_EVERY = 0.6


def tap_being(session, being_id, opened, what):
    """Taps a being once the player stands still and the camera is at rest (the camera follows the player, and
    goes on for a moment after it stops, so a tap computed before can miss) and waits for `opened()`; taps again
    if the first one missed."""
    for _ in range(3):
        session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
        camera_at_rest(session)
        session.wait(max(0.3, BEING_TAP_EVERY - (time.time() - getattr(session, "last_being_tap", 0))))
        session.tap(session.read("beingPoint(%d)" % being_id))
        session.last_being_tap = time.time()
        try:
            shown = session.until(what, opened, 4)
        except Failure:
            clear_windows(session)
            continue
        if session.read("windows()")["playerMenu"]:
            session.wait(PLAYER_MENU_DEAF_S)     # the player menu takes no tap right after it opens
        return shown
    raise Failure("tapping the being three times never brought up " + what)


def clear_windows(session):
    """Closes a storage window, a shop or a dialog that a stray tap may have opened, so the ground can be tapped
    again."""
    windows = session.read("windows()")
    if windows.get("storage"):
        session.tap_control("closeStorage")
        try:
            session.until("the storage window to close", lambda: not session.read("windows()")["storage"], 2, step=0.05)
        except Failure:
            pass
    if windows["shop"]:
        session.tap_control("closeShop")
        try:
            session.until("the shop to close", lambda: not session.read("windows()")["shop"], 2, step=0.05)
        except Failure:
            pass
    if windows["dialog"]:
        close_dialog(session)


def find_being(session, spec):
    """Finds a being by name. spec is "Name" or "Name@x,y": with a tile, the player walks there first,
    because the server only tells the client about beings near the player."""
    name, _, where = spec.partition("@")
    if where:
        x, y = (int(n) for n in where.split(","))
        walk_next_to(session, {"x": x, "y": y}, reach=4)
    found = session.until("the being %r to come into view" % name, lambda: being(session, name), 8)
    walk_next_to(session, found)
    return being(session, name) or found


def close_dialog(session, limit=10.0):
    """Presses the first dialog button until the dialog goes away. After each press it waits for the dialog to
    change (the button pressed goes at once; the server's next lines or its close come a moment later)."""
    deadline = time.time() + limit
    while time.time() < deadline:
        dialog = session.read("dialog()")
        if not dialog["open"]:
            return
        if session.read("windows()").get("storage"):   # the option pressed opened the storage: the dialog waits behind
            session.tap_control("closeStorage")
            session.wait(0.3)
            continue
        if dialog["buttons"]:
            session.tap_control("dialogButton:0")
        try:
            session.until("the dialog to go on", lambda: session.read("dialog()") != dialog, 0.8, step=0.05)
        except Failure:
            pass
    raise Failure("the dialog never closed")


# --- gender -------------------------------------------------------------------------------------------

GENDERS = (("F", 0, ("female", "unisex")), ("M", 1, ("male", "unisex")), (None, 3, ("other", "hidden", "unisex")))
GENDER_NAMES = {"F": "female", "M": "male", None: "neutral"}


def gender_sprites(session, hair_style, item):
    """What the client data draws for each gender, read from the data itself and not through the client's
    choice: {gender as player() tells it: {"body", "head" (the hair style's sprite file, without its dye),
    "piece" (the item's sprite)}}, each None when the data has no drawing a character of that gender would get.
    A drawing is for the genders its <sprite gender> names; "unisex", or none named, is for all."""
    def sprites(text, only=None):
        found = {}
        for attributes, sprite in re.findall(r"<sprite\b([^>]*)>([^<]*)</sprite>", text or ""):
            race = re.search(r'\brace="(-?\d+)"', attributes)
            if only is not None and race and race.group(1) != only:
                continue
            gender = re.search(r'\bgender="(\w+)"', attributes)
            found.setdefault(gender.group(1) if gender else "unisex", sprite.strip())
        return found

    race = session.js("window.webClient.dataFile('items/racesprite/item00100_Deprecated.xml')") or ""
    base = re.search(r'<item\b[^>]*\bid="-100"[^>]*>(.*?)</item>', race, re.S)
    bodies = sprites(base.group(1)) if base else {}
    listed = session.js("window.webClient.dataFile('items/hairsprite/_include.xml')") or ""
    file = next((name for name in re.findall(r'name="([^"]+)"', listed)
                 if name.startswith("items/hairsprite/item%02d_" % hair_style)), None)
    hair = sprites(session.js("window.webClient.dataFile(%s)" % json.dumps(file)), only="0") if file else {}
    worn = item_index(session).get(str(item), {}).get("s", {})
    pick = lambda drawings, names: next((drawings[name] for name in names if drawings.get(name)), None)
    return {gender: {"body": pick(bodies, names), "head": pick(hair, names), "piece": pick(worn, names)}
            for gender, _, names in GENDERS}


def drawn_as(seen, wanted, gender, slot, who):
    """Fails unless a player, as player() or beings() tells it, has that gender and is drawn with that gender's
    body, hair and piece of the data."""
    if not seen:
        raise Failure("%s is not in view" % who)
    name = GENDER_NAMES[gender]
    if seen.get("gender") != gender:
        raise Failure("%s has the gender %r, not %r (%s)" % (who, seen.get("gender"), gender, name))
    want = wanted[gender]
    if want["body"] and seen.get("body") != want["body"]:
        raise Failure("%s, %s, is drawn with the body %r, not %r" % (who, name, seen.get("body"), want["body"]))
    head = (seen.get("pieces", {}).get("head") or "").split("|")[0]
    if want["head"] and head != want["head"].split("|")[0]:
        raise Failure("%s, %s, is drawn with the hair %r, not %r" % (who, name, head, want["head"]))
    if slot and want["piece"] and seen.get("pieces", {}).get(slot) != want["piece"]:
        raise Failure("%s, %s, wears on its %s %r, not %r" % (who, name, slot, seen.get("pieces", {}).get(slot), want["piece"]))


def distinct_drawings(wanted):
    """How many different bodies, hairs and pieces the three genders have in this data, as a text."""
    count = lambda key: len({wanted[gender][key] for gender, _, _ in GENDERS if wanted[gender][key]})
    return "%d bodies, %d drawings of the hair and %d of the piece" % (count("body"), count("head"), count("piece"))


def step_genders_in_view(session, args):
    """A player of each gender, as the server tells them (0 female, 1 male, anything else neutral), is drawn
    with that gender's body, hair and piece of the client data: the neutral one with the data's own neutral
    drawings ("other", or "unisex" where there is none), not as a male one. Players that only this client sees."""
    clear_windows(session)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    me = session.read("player()")
    hair_style = 19 if session.js("window.webClient.dataFile('items/hairsprite/_include.xml')") and "item19_" in session.js(
        "window.webClient.dataFile('items/hairsprite/_include.xml')") else me["hairStyle"] or 1
    wanted = gender_sprites(session, hair_style, args.gendered_item)
    if not wanted["F"]["body"]:
        raise Skip("the client data has no body for a female character (items/racesprite)")
    seen_as = lambda: next((b for b in session.read("beings()") if b["id"] == FAKE_PLAYER), None)
    try:
        for value, gender in ((0, "F"), (1, "M"), (3, None), (2, None), (0, "F"), (4, None)):
            add_fake_player(session, me["x"] - 1, me["y"], "Gender %d" % value,
                            look={"sex": value, "hair style": hair_style, "head mid": args.gendered_item})
            def right():
                seen = seen_as()
                try:
                    drawn_as(seen, wanted, gender, "torso", "a player of sex %d" % value)
                except Failure:
                    return False
                return seen.get("sprites", 0) >= 3
            try:
                session.until("a player of sex %d drawn as %s" % (value, GENDER_NAMES[gender]), right, 6)
            except Failure:
                drawn_as(seen_as(), wanted, gender, "torso", "a player of sex %d" % value)
                raise Failure("a player of sex %d has only %r of its sprites loaded: %r" % (value, (seen_as() or {}).get("sprites"), seen_as()))
    finally:
        remove_fakes(session)
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    said = ["players of sex 0, 1, 3, 2 and 4 drawn female, male and neutral (%s), a change followed" % distinct_drawings(wanted)]
    # What each gender wears of pieces drawn for some genders only: the test world's own items (generate.py,
    # catalog_files), through the item index the file server builds of them.
    got = session.js("window.webClient.catalogs('catalogs', [], [], {items: [9101, 9102, 9103, 9104]})")
    if got:
        chest = lambda name: "equipment/chest/%s.xml" % name
        worn = {
            "9101": {"F": chest("hers"), "M": chest("all"), "N": chest("theirs")},      # a drawing for each
            "9102": {"F": chest("hers"), "M": chest("his"), "N": chest("his")},          # none for neutral: it still shows
            "9103": {"F": chest("all"), "M": chest("all"), "N": chest("all")},           # another race's are not this one's
            "9104": {"F": chest("all"), "M": chest("all"), "N": chest("all")},           # the last written wins
        }
        if got["pieces"] != worn:
            wrong = {k: v for k, v in got["pieces"].items() if worn.get(k) != v}
            raise Failure("the test items are worn as %r, not %r" % (wrong, {k: worn.get(k) for k in wrong}))
        said.append("of the test items: a neutral drawing where there is one, another gender's where there is none "
                    "nor one for all, none of another race, the last written of two")
    return "; ".join(said)


def step_own_updates(session, args):
    """What the server tells the local player about itself, as it tells the others in view (clif_fixpcpos: after
    a spell replaces its attack, after a script changes its gender), fed: its look is taken (a weapon in place
    of the one held, which stays through a change of the inventory and goes when the server says so; gender
    and hair), and where it stands or walks is not."""
    clear_windows(session)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    before = session.read("player()")
    index = item_index(session)
    weapon = next((int(i) for i, e in sorted(index.items(), key=lambda p: int(p[0]))
                   if e.get("t") in ("equip-1hand", "equip-2hand") and e.get("s")), None)
    if weapon is None:
        raise Skip("the item index has no weapon with a sprite")
    shown = before["shown"]
    if shown.get("weapon"):
        raise Skip("the character holds a weapon: the step needs its hands free")
    fields = {"hair style": before["hairStyle"], "hair color": before["hairColor"],
              "sex": {"F": 0, "M": 1}.get(before["gender"], 3), "shield": shown.get("shield", 0),
              "head bottom": shown.get("legs", 0), "head top": shown.get("hat", 0), "head mid": shown.get("torso", 0)}
    me = before["id"]
    still = lambda: (lambda p: (p["x"], p["y"], p["moving"]) == (before["x"], before["y"], False) and p)(session.read("player()"))

    def told(packet, what, look, **place):
        feed(session, packet, dict(fields, **{"block id": me, "species": 0, "speed": 150}, **look, **place))
        session.wait(0.3)
        now = still()
        if not now:
            raise Failure("%s moved the local player: %r, was at (%d, %d)" % (what, position(session), before["x"], before["y"]))
        return now

    said = []
    try:
        told("SMSG_PLAYER_UPDATE_1", "an update about itself that places it elsewhere", {"weapon": weapon},
             pos=pos1(before["x"] + 4, before["y"] + 3))
        session.until("the weapon the server told", lambda: session.read("player()")["shown"].get("weapon") == weapon
                      and session.read("player()")["pieces"].get("weapon"), 5)
        # The inventory changes (fed: something taken from a slot it does not have): the weapon told stays.
        feed(session, "SMSG_PLAYER_INVENTORY_REMOVE", {"ioff2": 999, "amount": 1})
        session.wait(0.4)
        if session.read("player()")["shown"].get("weapon") != weapon:
            raise Failure("a change of the inventory took away the weapon the server told the local player shows: %r"
                          % session.read("player()")["shown"])
        said.append("a weapon told by the server (%d) is shown and stays through a change of the inventory" % weapon)
        # The same told by a change of look (SMSG_BEING_CHANGE_LOOKS2, as a spell's end tells it): taken too.
        feed(session, "SMSG_BEING_CHANGE_LOOKS2", {"block id": me, "look type": 2, "weapon or name id or value": 0,
                                                   "shield": shown.get("shield", 0)})
        session.until("the weapon gone by a change of look", lambda: not session.read("player()")["shown"].get("weapon"), 3)
        feed(session, "SMSG_BEING_CHANGE_LOOKS2", {"block id": me, "look type": 2, "weapon or name id or value": weapon,
                                                   "shield": shown.get("shield", 0)})
        session.until("the weapon back by a change of look", lambda: session.read("player()")["shown"].get("weapon") == weapon, 3)
        said.append("a change of look about itself takes the weapon away and gives it back")
        other_gender = "F" if before["gender"] != "F" else "M"
        told("SMSG_PLAYER_MOVE", "a walk told about itself", {"weapon": 0, "sex": {"F": 0, "M": 1}[other_gender]},
             pos2=pos2(before["x"], before["y"], before["x"] + 5, before["y"]))
        now = session.until("the weapon gone and the gender told", lambda: (lambda p: not p["shown"].get("weapon")
                            and p["gender"] == other_gender and p)(session.read("player()")), 5)
        if not still():
            raise Failure("a walk told about itself moved the local player to %r" % (position(session),))
        said.append("it goes when the server says so, with the gender told by a walk; neither moved the player")
    finally:
        feed(session, "SMSG_PLAYER_UPDATE_1", dict(fields, **{"block id": me, "species": 0, "speed": 150, "weapon": 0,
                                                              "pos": pos1(before["x"], before["y"])}))
    after = session.until("the look of before", lambda: (lambda p: p["gender"] == before["gender"]
                          and p["shown"] == before["shown"] and p)(session.read("player()")), 5)
    if (after["x"], after["y"]) != (before["x"], before["y"]):
        raise Failure("the local player ended at %r" % ((after["x"], after["y"]),))
    return "; ".join(said)


def step_gender(session, args):
    """The local player's gender is its character's, and follows the server. The NPC of --gender-npc gives the
    character each gender in turn, for real: at once the local player is drawn with that gender's body, hair
    and piece of equipment (the item --gendered-item, worn), nothing it wears comes off, and the second player
    sees the same. As female it leaves for the character selection, whose card shows the female body, comes
    back in, and loses its connection: the gender stays. It ends neutral, as every character is born."""
    other = second_player(args)
    for player in (session, other):
        clear_windows(player)
        close_chat(player)
    name = session.read("player()")["name"]
    npc = find_being(session, args.gender_npc)
    here = session.read("player()")
    walk_next_to(other, {"x": here["x"], "y": here["y"], "name": name}, reach=3, taps=80)
    item = args.gendered_item
    worn = lambda: next((e for e in session.read("inventory()") if e["item"] == item and e["equipped"]), None)
    if not worn():
        bag = select_in_bag(session, item)
        button = next((i for i, b in enumerate(bag["selected"]["buttons"]) if b["action"] and not b["disabled"]), None)
        if button is None:
            raise Failure("the bag offers no button to equip the item %d: %r" % (item, bag["selected"]["buttons"]))
        session.tap_control("bagButton:%d" % button)
        session.until("the item %d to be worn" % item, worn, 5)
    close_bag(session)
    slot = next((s for s, shown in session.read("player()")["shown"].items() if shown == item), None)
    if not slot:
        raise Failure("the item %d is worn and no equipment slot shows it: %r" % (item, session.read("player()")["shown"]))
    wanted = gender_sprites(session, session.read("player()")["hairStyle"], item)
    if not (wanted["F"]["piece"] and wanted["F"]["piece"] != wanted["M"]["piece"]):
        raise Failure("the client data draws the item %d the same on a female and a male character: %r" % (item, wanted))

    def give(option, gender):
        """Asks the NPC for a gender and checks both players' sight of it."""
        npc_now = find_being(session, args.gender_npc)
        tap_being(session, npc_now["id"], lambda: len(session.read("dialog()")["buttons"]) >= 3, "the NPC's three genders")
        session.tap_control("dialogButton:%d" % option)
        what = GENDER_NAMES[gender]
        try:
            session.until("the local player to be %s" % what, lambda: session.read("player()")["gender"] == gender
                          and session.read("player()")["body"] == wanted[gender]["body"], 6)
        except Failure:
            drawn_as(session.read("player()"), wanted, gender, slot, "the local player")
            raise
        close_dialog(session)
        both_see(gender)
        if not worn():
            raise Failure("becoming %s took the item %d off, which every gender may wear" % (what, item))

    def both_see(gender):
        def settled(read, who):
            def right():
                try:
                    drawn_as(read(), wanted, gender, slot, who)
                except Failure:
                    return False
                return read().get("sprites", 3) >= 3
            try:
                return session.until("%s drawn as %s" % (who, GENDER_NAMES[gender]), right, 8)
            except Failure:
                drawn_as(read(), wanted, gender, slot, who)
                raise
        settled(lambda: session.read("player()"), "the local player")
        settled(lambda: being(other, name), "%s as the second player sees it" % name)

    said = []
    give(1, "M")
    give(0, "F")
    said.append("male then female by the NPC, each drawn at once for the local player and for the second (%s)"
                % distinct_drawings(wanted))
    # Out to the character selection and back in: the card and the game draw the character's own gender.
    change_character(session)
    card = next((c for c in selection(session)["characters"] if c["name"] == name), None)
    drawn_as(card, wanted, "F", None, "the card of %s in the character selection" % name)
    enter_with(session, name)
    in_view(session)
    both_see("F")
    said.append("female on its card of the character selection and back in the game")
    comebacks = connection(session)["comebacks"]
    session.js("window.webClient.dropConnection()")
    session.until("the client to come back after a lost connection",
                  lambda: connection(session)["comebacks"] > comebacks and connection(session)["status"] == "connected", 60)
    both_see("F")
    said.append("after a reconnection")
    # A gender changed while the connection was lost: the char server's list says male at the next reconnection
    # (fed: the server still has female), and the local player is drawn male without any packet about itself.
    comebacks = connection(session)["comebacks"]
    session.js("window.webClient.feedReconnectionLook({gender: 1})")
    session.js("window.webClient.dropConnection()")
    session.until("the client to come back after a second lost connection",
                  lambda: connection(session)["comebacks"] > comebacks and connection(session)["status"] == "connected", 60)
    try:
        session.until("the local player to be male as the character list said", lambda: session.read("player()")["gender"] == "M"
                      and session.read("player()")["body"] == wanted["M"]["body"], 8)
    except Failure:
        drawn_as(session.read("player()"), wanted, "M", slot, "the local player after a reconnection whose character list says male")
        raise
    said.append("and the gender the character list gives at a reconnection is taken")
    give(2, None)
    said.append("neutral again with the data's neutral drawings")
    for player in (session, other):
        if player.read("errors()"):
            raise Failure("JavaScript errors: %s" % "; ".join(player.read("errors()")[:3]))
    return "; ".join(said)


# --- skills and magic ---------------------------------------------------------------------------------

TEACH, FOCUS, UNFOCUS, FORGET = range(4)      # the options of the --teacher NPC's menu, in order
SKILL_POOL, SKILL_MAGIC, SKILL_MAGIC_WAR, SKILL_BRAWLING, SKILL_SPEED = 339, 340, 342, 350, 352
TAUGHT = {SKILL_MAGIC, SKILL_MAGIC_WAR, SKILL_POOL, SKILL_BRAWLING, SKILL_SPEED}
SC_COOLDOWN, ATTACK_ICON = 71, 2000            # status effects of a spell's cooldown and of an attack spell
SPACED_NAME = "Ana  Paz the long one"          # a fake player's name: two spaces in a row, and long
SPELL_LINE_MAX = 200                           # letters of a spell's line (js/shortcuts.js)
OVERRIDE_DART = 1704                           # the weapon a dart spell shows (the test world's attack spell)
# The words of the --teacher NPC's skills.xml and spells, the test world's; --teacher-texts FILE (JSON) names others
# (a game's own, in its language), key by key.
TEACHER_TEXTS = {
    "tabs": {"basic": "Basic", "magic": "Magic", "focus": "Focus", "spells": "Spells"},
    "magic": "Magic", "magicLevel1": "Casts level 1 spells.", "brawlingLevel2": "Fists hit much harder.",
    "glow": "Glow", "dart": "Dart", "glowWords": "#glow", "dartWords": "#dart", "glowMp": 5,
    "noMagic": "You know no magic.", "castOn": "Glow cast on {name}.", "yourself": "yourself",
}


def taught(key):
    return TEACHER_TEXTS[key]


def tab_name(key):
    return TEACHER_TEXTS["tabs"][key]


def cast_on(name=None):
    return TEACHER_TEXTS["castOn"].format(name=name or TEACHER_TEXTS["yourself"])


# The names of a game's four skill sets, in Spanish, the last made longer: they take two rows on a phone
# unless the row scrolls.
LONG_SET_NAMES = ["Básico", "Magia", "Concentración", "Hechizos y encantamientos"]
GAME_SET_NAMES = ["Básico", "Magia", "Concentración", "Hechizos"]     # a game's own, as they are


def skills_of(session):
    return session.read("skills()")


def known_skills(session):
    return {s["id"]: s for s in skills_of(session)["known"]}


def teacher(session, args, option, done, what):
    """Talks to the --teacher NPC, picks an option of its menu and waits for done()."""
    close_skills(session)
    clear_windows(session)
    close_chat(session)
    npc = find_being(session, args.teacher)
    tap_being(session, npc["id"], lambda: len(session.read("dialog()")["buttons"]) >= 4, "the teacher's menu")
    session.tap_control("dialogButton:%d" % option)
    close_dialog(session)
    return session.until(what, done, 6)


def open_skills(session):
    if not skills_of(session)["open"]:
        clear_windows(session)
        close_chat(session)
        session.tap_control("skills")
        session.until("the skills window", lambda: skills_of(session)["open"], 4)


def close_skills(session):
    if skills_of(session)["open"]:
        session.tap_control("closeSkills")
        session.until("the skills window to close", lambda: not skills_of(session)["open"], 4)


def skill_tab(session, name):
    """Picks the tab of a skill set; returns the window as it shows then."""
    window = skills_of(session)
    if name not in window["tabs"]:
        raise Failure("the skills window has no tab %r: %r" % (name, window["tabs"]))
    session.tap_control("skillTab:%d" % window["tabs"].index(name))
    return session.until("the tab %r" % name, lambda: (lambda w: w["tabs"][w["tab"]] == name and w)(skills_of(session)), 3)


def skill_row(session, skill):
    return next((r for r in skills_of(session)["rows"] if r["id"] == skill), None)


def skills_fit(session, what):
    """The skills window is inside the screen, its rows, tabs and buttons on top and not cut off, and no button
    of the HUD beside it."""
    box = session.read("controlBox('skillsWindow')")
    width, height = session.js("innerWidth"), session.js("innerHeight")
    if not box or box["x"] < 0 or box["y"] < 0 or box["x"] + box["width"] > width + 0.5 or box["y"] + box["height"] > height + 0.5:
        raise Failure("%s: the skills window is not inside the screen: %r in %d x %d" % (what, box, width, height))
    for control in ("closeSkills", "skillTab:%d" % skills_of(session)["tab"], "skillRow:0", "skillsRaise"):
        there = session.read("controlBox(%s)" % json.dumps(control))
        if not there or not session.read("controlOnTop(%s)" % json.dumps(control)):
            raise Failure("%s: the skills window's %s does not show on top: %r" % (what, control, there))
        if there["x"] + there["width"] > box["x"] + box["width"] + 0.5 or there["y"] < box["y"] - 0.5:
            raise Failure("%s: the skills window's %s sticks out of it: %r in %r" % (what, control, there, box))
    for control in ("bag", "chat", "minimap", "quests", "settings", "skills", "shortcut:0"):
        if session.read("controlPoint(%s)" % json.dumps(control)):
            raise Failure("%s: the HUD's %s shows with the skills window open" % (what, control))


def step_skills_window(session, args):
    """The skills window, as the Mana client's, with what the --teacher NPC gives for real: a tab per skill set of
    the client data's skills.xml (also those of a file it includes), each skill the character has with its icon,
    name, level and the description of the level reached; the skill points and the raise, which the server
    answers (the points go down by the level, the level and its description go up); a focus skill activated and
    deactivated by the NPC, marked and unmarked; the job level and job experience and the skill points in the
    status window; every skill taken away, and the rows gone from the window open. On a phone, sideways and on a
    computer, also made tall and with long texts."""
    said = []
    if not session.read("controlPoint('skills')"):
        raise Failure("the client data describes skills and the HUD shows no skills button")
    teacher(session, args, FORGET, lambda: not (TAUGHT & set(known_skills(session))), "the skills taken away")
    teacher(session, args, TEACH, lambda: TAUGHT <= set(known_skills(session)) and skills_of(session)["points"] == 5,
            "the teacher's skills and 5 skill points")
    open_skills(session)
    window = skills_of(session)
    for name in (tab_name(k) for k in ("basic", "magic", "focus", "spells")):
        if name not in window["tabs"]:
            raise Failure("the skills window's tabs are %r: no %r" % (window["tabs"], name))
    magic = skill_tab(session, tab_name("magic"))
    rows = {r["id"]: r for r in magic["rows"]}
    if set(rows) != {SKILL_MAGIC, SKILL_MAGIC_WAR}:
        raise Failure("the tab Magic shows %r, not magic and war magic" % [(r["id"], r["name"]) for r in magic["rows"]])
    if rows[SKILL_MAGIC]["name"] != taught("magic") or rows[SKILL_MAGIC]["level"] != 1 \
            or rows[SKILL_MAGIC]["description"] != taught("magicLevel1"):
        raise Failure("magic at level 1 shows as %r" % rows[SKILL_MAGIC])
    session.until("the icons of the tab drawn", lambda: all(r["icon"] for r in skills_of(session)["rows"]), 4)
    session.tap_control("skillRow:%d" % [r["id"] for r in magic["rows"]].index(SKILL_MAGIC))
    session.until("magic picked", lambda: (skill_row(session, SKILL_MAGIC) or {}).get("selected"), 3)
    if skills_of(session)["canRaise"]:
        raise Failure("magic, which the server says cannot be raised, has the raise button on")
    said.append("tabs %s; magic and war magic at level 1 with the description of their level, magic not raisable"
                % ", ".join(window["tabs"]))
    focus = skill_tab(session, tab_name("focus"))
    if {r["id"] for r in focus["rows"]} != {SKILL_POOL, SKILL_BRAWLING, SKILL_SPEED}:
        raise Failure("the tab Focus shows %r" % [(r["id"], r["name"]) for r in focus["rows"]])
    if focus["pointsText"] != page_text(session, "skills.points", {"n": 5}):
        raise Failure("the skill points read %r, not %r" % (focus["pointsText"], page_text(session, "skills.points", {"n": 5})))
    session.tap_control("skillRow:%d" % [r["id"] for r in focus["rows"]].index(SKILL_BRAWLING))
    session.until("brawling picked and raisable", lambda: (skill_row(session, SKILL_BRAWLING) or {}).get("selected")
                  and skills_of(session)["canRaise"], 3)
    # What the raise costs is on its button, and the job level beside the skill points.
    if skills_of(session)["raiseText"] != page_text(session, "skills.raiseCost", {"n": 1}):
        raise Failure("the raise of brawling at level 1 reads %r, not %r" % (
            skills_of(session)["raiseText"], page_text(session, "skills.raiseCost", {"n": 1})))
    job = page_text(session, "skills.jobLevel", {"n": session.read("player()")["jobLevel"]})
    if skills_of(session)["jobText"] != job:
        raise Failure("the skills window says %r for the job level, not %r" % (skills_of(session)["jobText"], job))
    raises = sent(session, "CMSG_SKILL_LEVELUP_REQUEST")
    # A double tap raises once: the second tap comes before the server's answer to the first.
    session.double_tap("skillsRaise")
    try:
        session.until("brawling at level 2 and 4 points", lambda: skill_row(session, SKILL_BRAWLING)["level"] == 2
                      and skills_of(session)["points"] == 4, 5)
    except Failure:
        raise Failure("after a double tap on the raise (%d requests sent) brawling shows as %r, with the points %r and the "
                      "server's %r" % (sent(session, "CMSG_SKILL_LEVELUP_REQUEST") - raises, skill_row(session, SKILL_BRAWLING),
                                       skills_of(session)["points"], known_skills(session).get(SKILL_BRAWLING)))
    session.wait(0.5)
    if sent(session, "CMSG_SKILL_LEVELUP_REQUEST") != raises + 1 or skill_row(session, SKILL_BRAWLING)["level"] != 2:
        raise Failure("a double tap on the raise sent %d requests and left brawling at level %d"
                      % (sent(session, "CMSG_SKILL_LEVELUP_REQUEST") - raises, skill_row(session, SKILL_BRAWLING)["level"]))
    session.until("the raise on again after the server's answer", lambda: skills_of(session)["canRaise"], 3)
    if skill_row(session, SKILL_BRAWLING)["description"] != taught("brawlingLevel2"):
        raise Failure("brawling at level 2 says %r" % skill_row(session, SKILL_BRAWLING)["description"])
    session.tap_control("skillsRaise")
    session.until("brawling at level 3 and 2 points", lambda: skill_row(session, SKILL_BRAWLING)["level"] == 3
                  and skills_of(session)["points"] == 2, 5)
    if sent(session, "CMSG_SKILL_LEVELUP_REQUEST") != raises + 2:
        raise Failure("a double tap and a tap sent %d requests, not 2" % (sent(session, "CMSG_SKILL_LEVELUP_REQUEST") - raises))
    if skills_of(session)["canRaise"]:
        raise Failure("brawling at level 3 with 2 points has the raise on (the server asks for 3)")
    if skills_of(session)["raiseText"] != page_text(session, "skills.raiseCost", {"n": 3}):
        raise Failure("the raise of brawling at level 3, off for want of points, reads %r, not its cost of 3"
                      % skills_of(session)["raiseText"])
    said.append("brawling raised twice (a double tap sent one request), the points from 5 to 4 to 2, its description that of "
                "level 2, then no raise for want of points; the raise said its cost (1, then 3) and the window the job level")

    close_skills(session)
    teacher(session, args, FOCUS, lambda: known_skills(session).get(SKILL_BRAWLING, {}).get("active"), "brawling active")
    open_skills(session)
    skill_tab(session, tab_name("focus"))
    if not skill_row(session, SKILL_BRAWLING)["active"] or skill_row(session, SKILL_SPEED)["active"]:
        raise Failure("with brawling active the window marks %r" % [(r["name"], r["active"]) for r in skills_of(session)["rows"]])
    close_skills(session)
    teacher(session, args, UNFOCUS, lambda: not known_skills(session)[SKILL_BRAWLING]["active"], "brawling no longer active")
    open_skills(session)
    skill_tab(session, tab_name("focus"))
    if skill_row(session, SKILL_BRAWLING)["active"]:
        raise Failure("brawling deactivated is still marked")
    said.append("brawling marked while the server says it is the active focus, and unmarked")

    def screen(what):
        session.frames(3)
        skills_fit(session, what)
        session.js("window.webClient.stretchWindows(Math.round(innerHeight * 0.78))")
        try:
            session.frames(3)
            skills_fit(session, what + ", made tall")
        finally:
            session.js("window.webClient.stretchWindows(null)")
        session.js("window.webClient.setSkillData(%d, %s)" % (SKILL_SPEED, json.dumps({
            "name": "A skill whose name goes on and on far beyond what a row can hold",
            "description": "And a description that is longer still, so that it has to wrap over several lines "
                           "inside the row, without pushing the level or the window out of the screen."})))
        try:
            session.frames(3)
            skills_fit(session, what + ", with long texts")
            row = session.read("controlBox('skillRow:%d')" % [r["id"] for r in skills_of(session)["rows"]].index(SKILL_SPEED))
            window = session.read("controlBox('skillsWindow')")
            if row["x"] + row["width"] > window["x"] + window["width"] + 0.5:
                raise Failure("%s: a skill with long texts sticks out of the window: %r in %r" % (what, row, window))
        finally:
            session.js("window.webClient.setSkillData(%d, null)" % SKILL_SPEED)
        # The tabs in one row, in Spanish with a game's longer names of the sets: the row scrolls sideways, and the
        # tab shown is in view.
        session.read("useLanguage('es')")
        # A game's four sets, as named in Spanish: on a phone the last one shows only in part, and a tap on that part
        # (the edge of the row, where its fade is) picks it.
        try:
            session.js("window.webClient.setSkillSetNames(%s)" % json.dumps(GAME_SET_NAMES))
            session.tap_control("skillTab:0")
            session.until("the first tab", lambda: skills_of(session)["tab"] == 0, 3)
            session.frames(3)
            strip = session.read("controlBox('skillsTabs')")
            last = session.read("controlBox('skillTab:3')")
            if last["x"] + last["width"] > strip["x"] + strip["width"] + 1:
                session.tap({"x": strip["x"] + strip["width"] - 8, "y": strip["y"] + strip["height"] / 2})
                session.until("a tap on the part of %r that shows to pick it" % GAME_SET_NAMES[3],
                              lambda: skills_of(session)["tab"] == 3, 3)
                session.tap_control("skillTab:0")
                session.until("the first tab again", lambda: skills_of(session)["tab"] == 0, 3)
            session.tap_control("skillTab:3")
            session.until("the tab %r tapped as the test taps" % GAME_SET_NAMES[3], lambda: skills_of(session)["tab"] == 3, 3)
        except Failure:
            session.js("window.webClient.setSkillSetNames(null)")
            session.read("useLanguage(null)")
            raise
        session.js("window.webClient.setSkillSetNames(%s)" % json.dumps(LONG_SET_NAMES))
        try:
            # The last tab, partly out of the row's view: a tap on the part that shows picks it and scrolls it into view.
            session.tap_control("skillTab:%d" % (len(LONG_SET_NAMES) - 1))
            session.until("the last tab", lambda: skills_of(session)["tab"] == len(LONG_SET_NAMES) - 1, 3)
            session.frames(3)
            tabs = [session.read("controlBox('skillTab:%d')" % n) for n in range(len(LONG_SET_NAMES))]
            strip = session.read("controlBox('skillsTabs')")
            if len({round(b["y"]) for b in tabs if b}) != 1 or not all(tabs):
                raise Failure("%s: the tabs %r take more than one row: %r" % (what, LONG_SET_NAMES, tabs))
            shown = tabs[-1]
            # A pixel of leeway: the row scrolls by whole pixels.
            if shown["x"] < strip["x"] - 1 or shown["x"] + shown["width"] > strip["x"] + strip["width"] + 1:
                raise Failure("%s: the tab shown is out of the row's view: %r in %r" % (what, shown, strip))
            skills_fit(session, what + ", in Spanish with long names of the sets")
        finally:
            session.js("window.webClient.setSkillSetNames(null)")
            session.read("useLanguage(null)")
            session.tap_control("skillTab:%d" % skills_of(session)["tabs"].index(tab_name("focus")))

    sideways = dict(PHONE, width=PHONE["height"], height=PHONE["width"])
    screen("a phone")
    if args.screenshots:
        session.screenshot(args.screenshots / "phone-skills.png")
    session.cdp.call("Emulation.setDeviceMetricsOverride", **sideways)
    try:
        session.until("the screen turned", lambda: session.js("innerWidth") == sideways["width"], 3)
        screen("a phone held sideways")
        if args.screenshots:
            session.screenshot(args.screenshots / "sideways-skills.png")
    finally:
        session.cdp.call("Emulation.setDeviceMetricsOverride", **PHONE)
        session.until("the screen turned back", lambda: session.js("innerWidth") == PHONE["width"], 3)
        session.frames(3)
    session.desktop(True)
    try:
        screen("a computer")
        close_skills(session)
        press(session, "F5")
        session.until("F5 to open the skills window", lambda: skills_of(session)["open"], 3)
        press(session, "F5")
        session.until("F5 to close it", lambda: not skills_of(session)["open"], 3)
        # Typing a spell's line, F5 neither reloads the page nor closes the window.
        open_skills(session)
        session.tap_control("spellLine")
        session.until("the spell's field to take the keys", lambda: session.read("focused()") == "spellLine", 3)
        if not cancels(session, "F5", "F5", inside_field=True):
            raise Failure("F5 typed in the spell's field was left to the browser, which reloads the page")
        session.wait(0.3)
        if not skills_of(session)["open"]:
            raise Failure("F5 typed in the spell's field closed the skills window")
        session.js("document.activeElement.blur()")
    finally:
        session.desktop(False)
    said.append("inside the screen on a phone, sideways and on a computer, also made tall and with long texts; F5 opens and "
                "closes it, and typing a spell it is neither the browser's nor the window's")

    close_skills(session)
    session.tap_control("status")
    session.until("the status window", lambda: session.read("windows()")["status"], 3)
    rows = {r["name"]: r["value"] for r in session.read("statusWindow()")["rows"]}
    me = session.read("player()")
    wanted = {page_text(session, "status.jobLevel"): "3",
              page_text(session, "status.jobExperience"): "%d / %d" % (7, me["nextJobExperience"]),
              page_text(session, "status.skillPoints"): "2"}
    for name, value in wanted.items():
        if rows.get(name) != value:
            raise Failure("the status window says %r for %r, not %r: %r" % (rows.get(name), name, value, rows))
    if not me["nextJobExperience"]:
        raise Failure("the server told no job experience for the next job level: %r" % me)
    session.tap_control("closeStatus")
    said.append("the status window: job level 3, job experience 7 / %d, 2 skill points" % me["nextJobExperience"])

    open_skills(session)
    skill_tab(session, tab_name("focus"))
    session.js("window.webClient.receivePacket('SMSG_PLAYER_SKILLS', {}, new Uint8Array(0))")
    session.until("every row gone from the open window when the server lists no skill",
                  lambda: not skills_of(session)["rows"] and not skills_of(session)["known"], 3)
    close_skills(session)
    teacher(session, args, FORGET, lambda: not (TAUGHT & set(known_skills(session))) and skills_of(session)["points"] == 0,
            "the skills taken away")
    open_skills(session)
    skill_tab(session, tab_name("magic"))
    if skills_of(session)["rows"]:
        raise Failure("the skills taken away still show: %r" % skills_of(session)["rows"])
    close_skills(session)
    said.append("a list without them takes every row away, and so does the teacher taking them")

    # Client data without skills.xml (a set of the test world's that has none): no skills button, and F5 shows the
    # Mana client's one skill, "basic", in one tab.
    if not session.js("window.webClient.skillsDataFrom('catalogs-plain')"):
        session.js("window.webClient.skillsDataFrom(null)")
        said.append("no test data without skills.xml here (the test world's catalogs-plain): that case not tried")
    else:
        try:
            session.until("no skills button without skills.xml", lambda: not session.read("controlPoint('skills')"), 3)
            press(session, "F5")
            session.until("F5 to open the skills window", lambda: skills_of(session)["open"], 3)
            window = skills_of(session)
            if window["tabs"] != [page_text(session, "skills.fallbackTab")] or [r["name"] for r in window["rows"]] != ["basic"]:
                raise Failure("without skills.xml the skills window shows the tabs %r and the rows %r" % (
                    window["tabs"], [r["name"] for r in window["rows"]]))
            close_skills(session)
        finally:
            session.js("window.webClient.skillsDataFrom(null)")
        session.until("the skills button back with skills.xml", lambda: session.read("controlPoint('skills')"), 3)
        said.append("without skills.xml: no skills button, and F5 shows %r in the tab %r" % ("basic", window["tabs"][0]))
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    return "; ".join(said)


def script_said(session, text, since, kinds=("script", "server")):
    """Waits for a line of the chat history after the first `since` that holds `text`, from the server or a
    script."""
    return session.until("the chat to say %r" % text, lambda: next((l for l in chat_lines(session)[since:]
                                                                      if l["kind"] in kinds and text in l["text"]), None), 6)


def spell_shortcuts(session):
    return [s for s in shortcuts(session) if s and s.get("spell")]


def add_written_spell(session, line, place=None):
    """Writes a spell's line in the skills window and adds it, to `place` or the first empty place the place choice
    shows, when the choice comes (a line refused brings none); returns the notices said meanwhile."""
    open_skills(session)
    before = session.read("notices()")
    session.js("window.webClient.setSpellLine(%s)" % json.dumps(line))
    session.js("document.getElementById('spell-add').scrollIntoView({block: 'nearest'})")   # under many spell shortcuts
    session.tap_control("spellAdd")
    session.wait(0.4)
    if place_choice(session)["open"]:
        choose_place(session, place)
    return new_notices(session, before, 0)


def remove_spell_shortcut(session, line):
    """Takes the spell shortcut of that line off the shortcut bar, from the skills window."""
    if not any(s["spell"] == line for s in spell_shortcuts(session)):
        return
    open_skills(session)
    index = [s["spell"] for s in spell_shortcuts(session)].index(line)
    session.js("document.querySelectorAll('#spell-shortcuts button')[%d].scrollIntoView({block: 'nearest'})" % index)
    session.tap_control("spellShortcut:%d" % index)
    session.until("the spell shortcut %r gone" % line, lambda: all(s["spell"] != line for s in spell_shortcuts(session)), 3)


def row_of(session, me, reach):
    """A direction from the local player along which the `reach` tiles after it are walkable, or None."""
    return next(((dx, dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
                 if all(session.read("walkable(%d, %d)" % (me["x"] + dx * k, me["y"] + dy * k)) for k in range(1, reach + 1))),
                None)


def fake_monster_at(session, x, y):
    feed(session, "SMSG_BEING_VISIBLE", {"block id": FAKE_MONSTER, "species": FAKE_MONSTER_SPECIES, "speed": 150,
                                         "pos": pos1(x, y), "hp": 50, "max hp": 50})


def distance_to_fake(session):
    me = session.read("player()")
    them = next((b for b in session.read("beings()") if b["id"] == FAKE_MONSTER), None)
    return max(abs(them["x"] - me["x"]), abs(them["y"] - me["y"])) if them else None


def follow_fake(session, reach, start, moved, what):
    """Attacks a fake monster `start` tiles away along a free row, then moves it to `moved` tiles: returns the
    distance at which the local player stood after the first tap and after following it, and the walks sent."""
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 8)
    me = session.read("player()")
    way = row_of(session, me, moved + 1)
    if way is None:
        raise Skip("no free row of %d tiles beside the player for %s" % (moved + 1, what))
    at = lambda k: (me["x"] + way[0] * k, me["y"] + way[1] * k)
    fake_monster_at(session, *at(start))
    session.until("the fake monster in view", lambda: distance_to_fake(session) == start, 3)
    walks, acts = sent(session, "CMSG_PLAYER_CHANGE_DEST"), sent(session, "CMSG_PLAYER_CHANGE_ACT")
    tap_being(session, FAKE_MONSTER, lambda: sent(session, "CMSG_PLAYER_CHANGE_ACT") > acts, "the attack on the fake monster (%s)" % what)
    session.wait(0.8)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 8)
    first = (distance_to_fake(session), sent(session, "CMSG_PLAYER_CHANGE_DEST") - walks)
    fake_monster_at(session, *at(moved))
    session.wait(0.5)
    session.until("the player to stop after following", lambda: not session.read("player()")["moving"], 8)
    session.wait(0.3)
    return first, (distance_to_fake(session), sent(session, "CMSG_PLAYER_CHANGE_DEST") - walks)


def step_spells(session, args):
    """Spells for real, with the --teacher NPC's skills and the test world's two spells. Typed in the chat, a
    spell reaches the server, which swallows it: MP goes down, the cooldown's status effect starts and the
    script says so; without magic, the script's refusal shows. From the skills window, the spell a skill of
    skills.xml gives and a line the player writes become spell shortcuts; a tap casts it on the target (an NPC
    picked with a key) or, without one, on nobody named; two taps closer than the server takes chat lines send
    one. The attack spell shows the weapon and the status icon the server tells and reaches as far as it says;
    attacking a monster fires the item's missile and hurts it, and the attack is the weapon's again after the
    last charge."""
    said = []
    if spell_shortcuts(session):
        raise Failure("the shortcut bar holds spells at the start: %r" % shortcuts(session))
    teacher(session, args, FORGET, lambda: SKILL_MAGIC not in known_skills(session), "magic taken away")
    since = len(chat_lines(session))
    send_chat(session, taught("glowWords"))
    script_said(session, taught("noMagic"), since)
    close_chat(session)
    teacher(session, args, TEACH, lambda: SKILL_MAGIC in known_skills(session)
            and session.read("player()")["mp"] == session.read("player()")["maxMp"], "magic and full MP")
    me = session.read("player()")
    since = len(chat_lines(session))
    send_chat(session, taught("glowWords"))
    seen = {"cooldown": False, "spent": False}

    def cast():
        now = session.read("player()")
        seen["cooldown"] |= any(e["id"] == SC_COOLDOWN for e in now["statusEffects"])
        seen["spent"] |= now["mp"] == me["mp"] - taught("glowMp")
        return seen["cooldown"] and seen["spent"]
    session.until("%d MP spent and the cooldown on" % taught("glowMp"), cast, 4, step=0.05)
    script_said(session, cast_on(), since)
    if any(taught("glowWords") in l["text"] for l in chat_lines(session)[since:]):
        raise Failure("the spell's line shows in the chat: %r" % chat_lines(session)[since:])
    close_chat(session)
    said.append("typed: refused without magic by the script's message; with it, %d MP spent, the cooldown on, the "
                "script's line, and the spell itself never in the chat" % taught("glowMp"))

    try:
        open_skills(session)
        spells = skill_tab(session, tab_name("spells"))
        if [r["name"] for r in spells["rows"]] != [taught("glow"), taught("dart")] or any(r["level"] for r in spells["rows"]):
            raise Failure("the tab Spells shows %r" % spells["rows"])
        session.tap_control("skillShortcut:0")
        choose_place(session)
        session.until("the glow on the shortcut bar", lambda: [s["spell"] for s in spell_shortcuts(session)] == [taught("glowWords") + " <TARGET>"], 3)
        session.js("window.webClient.setSpellLine('  %s  ')" % taught("glowWords"))
        session.tap_control("spellAdd")
        choose_place(session)
        session.until("the line written on the shortcut bar", lambda: [s["spell"] for s in spell_shortcuts(session)]
                      == [taught("glowWords") + " <TARGET>", taught("glowWords")], 3)
        close_skills(session)
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-spell-shortcuts.png")
        places = [i for i, s in enumerate(shortcuts(session)) if s and s.get("spell")]
        on_target, plain = places
        npc = find_being(session, args.teacher)
        # N picks the nearest NPC: next to the teacher, so that another NPC as near is not picked instead.
        walk_next_to(session, npc, reach=1)
        session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
        press(session, "n")
        session.until("the teacher as the target", lambda: (being(session, npc["name"]) or {}).get("target"), 3)
        session.wait(0.4)
        since = len(chat_lines(session))
        session.tap_control("shortcut:%d" % on_target)
        script_said(session, cast_on(npc["name"]), since)
        session.wait(0.4)
        since, before = len(chat_lines(session)), sent(session, "CMSG_CHAT_MESSAGE")
        session.double_tap("shortcut:%d" % plain)
        script_said(session, cast_on(), since)
        session.wait(0.6)
        if sent(session, "CMSG_CHAT_MESSAGE") != before + 1:
            raise Failure("two quick taps sent %d lines" % (sent(session, "CMSG_CHAT_MESSAGE") - before))
        press(session, "Shift")      # the left Shift stops the attack and drops the target
        session.until("no target", lambda: not any(b.get("target") for b in session.read("beings()")), 3)
        session.wait(0.4)
        since = len(chat_lines(session))
        session.tap_control("shortcut:%d" % on_target)
        script_said(session, cast_on(), since)
        said.append("the glow from skills.xml and a line written put on the shortcut bar; a tap cast it on the "
                    "teacher picked with N, two quick taps sent one line, and without a target nobody was named")

        # A line that starts with "/" is a chat command: refused as a spell, with a word why.
        told = add_written_spell(session, "/w <TARGET> hello")
        if page_text(session, "spells.command") not in told or any(s["spell"].startswith("/") for s in spell_shortcuts(session)):
            raise Failure("a spell written with a / was taken as %r, with the notices %r" % (spell_shortcuts(session), told))
        close_skills(session)
        said.append("a line with / refused: %r" % page_text(session, "spells.command"))

        # A player picked by opening its player menu (fake: a name with two spaces, which the server's names
        # allow): the target's mark on it, its name sent as written; a line too long with it is not sent.
        me = session.read("player()")
        fx, fy = free_tiles(session, me, 1, apart=2)[0]
        add_fake_player(session, fx, fy, SPACED_NAME)
        try:
            session.until("the fake player in view", lambda: being(session, SPACED_NAME), 3)
            tap_being(session, FAKE_PLAYER, lambda: session.read("playerMenu()")["open"], "the fake player's menu")
            session.tap_control("closePlayerMenu")
            session.until("the fake player marked as the target", lambda: (being(session, SPACED_NAME) or {}).get("target"), 3)
            session.wait(0.4)
            since = len(chat_lines(session))
            session.tap_control("shortcut:%d" % on_target)
            script_said(session, cast_on(SPACED_NAME), since)
            long_line = taught("glowWords") + " <TARGET> " + "x" * (SPELL_LINE_MAX - len(taught("glowWords") + " <TARGET> "))
            add_written_spell(session, long_line)
            close_skills(session)
            place = next(i for i, s in enumerate(shortcuts(session)) if s and s.get("spell") == long_line)
            session.wait(0.4)
            before, noticed_before = sent(session, "CMSG_CHAT_MESSAGE"), session.read("notices()")
            session.tap_control("shortcut:%d" % place)
            told = session.until("a notice that the line is too long", lambda: new_notices(session, noticed_before, 0), 3)
            session.wait(0.5)
            if sent(session, "CMSG_CHAT_MESSAGE") != before or page_text(session, "spells.tooLong") not in told:
                raise Failure("a spell too long with the target's name sent %d lines and said %r"
                              % (sent(session, "CMSG_CHAT_MESSAGE") - before, told))
            remove_spell_shortcut(session, long_line)
            close_skills(session)
        finally:
            remove_fakes(session)
        said.append("a player picked by its menu marked as the target, its name %r sent as written; with a line too long "
                    "nothing sent and %r said" % (SPACED_NAME, page_text(session, "spells.tooLong")))

        # The attack spell, against a monster the summoner puts beside the player.
        teacher(session, args, TEACH, lambda: session.read("player()")["mp"] == session.read("player()")["maxMp"], "full MP")
        monsters = lambda: [b for b in session.read("beings()") if b["type"] == "monster" and not b["dead"]]
        summoner = find_being(session, args.summoner)
        tap_being(session, summoner["id"], lambda: session.read("dialog()")["open"], "the summoner's dialog")
        close_dialog(session)
        x, y = position(session)
        session.until("a monster beside the player", lambda: any(max(abs(m["x"] - x), abs(m["y"] - y)) <= 3 for m in monsters()), 5)
        weapon = session.read("player()")["shown"].get("weapon")
        send_chat(session, taught("dartWords"))
        close_chat(session)
        session.until("the dart's look, icon and reach", lambda: (lambda p: p["shown"].get("weapon") == OVERRIDE_DART
                      and p["attackRange"] == 4)(session.read("player()"))
                      and any(i["id"] == ATTACK_ICON and i["drawn"] for i in session.read("statusIcons()")), 5)
        # Followed as far as the dart reaches (a fake monster: the server ignores the attack on it, and the dart's
        # charges stay): 4 tiles away, the attack goes without a step; moved to 6, the player walks 2 and stops at 4;
        # told by the server to come nearer (out of its line of fire), the player comes one tile nearer.
        try:
            (first, walked), (followed, walks) = follow_fake(session, 4, 4, 6, "the dart")
            if first != 4 or walked:
                raise Failure("attacking a monster 4 tiles away with the dart, the player sent %d walks and stands %r tiles "
                              "from it" % (walked, first))
            if followed != 4 or not walks:
                raise Failure("with the dart, a monster that moved to 6 tiles was followed to %r tiles (%d walks)" % (followed, walks))
            them = next(b for b in session.read("beings()") if b["id"] == FAKE_MONSTER)
            me = session.read("player()")
            walks = sent(session, "CMSG_PLAYER_CHANGE_DEST")
            feed(session, "SMSG_PLAYER_MOVE_TO_ATTACK", {"block id": FAKE_MONSTER, "bl x": them["x"], "bl y": them["y"],
                                                         "sd x": me["x"], "sd y": me["y"], "range": 4})
            session.until("one tile nearer when the server says so", lambda: distance_to_fake(session) == 3
                          and not session.read("player()")["moving"], 5)
            if sent(session, "CMSG_PLAYER_CHANGE_DEST") != walks + 1:
                raise Failure("coming nearer as the server said sent %d walks" % (sent(session, "CMSG_PLAYER_CHANGE_DEST") - walks))
        finally:
            press(session, "Shift")
            remove_fakes(session)
        said.append("the dart: a monster 4 tiles away attacked without a step, followed to 4 tiles, one tile nearer when "
                    "the server said so")
        session.until("the dart still on", lambda: session.read("player()")["attackRange"] == 4, 3)
        mine = session.read("player()")["id"]
        # The test API keeps the last 16 missiles and blows: the dart's are the last three of the player's.
        session.until("the attack button", lambda: session.read("controlPoint('attack')"), 5)
        session.tap_control("attack")
        session.until("the dart's charges spent", lambda: session.read("player()")["shown"].get("weapon") != OVERRIDE_DART, 20)
        press(session, "Shift")      # the attack goes on with the fists: stopped, so that their blows are few
        session.wait(0.5)
        # Its blows and missiles among the player's last ones (a blow of the fists may follow them).
        flown = [m["file"] for m in session.read("missiles()")["fired"] if m["from"] == mine][-5:]
        dealt = [b["damage"] for b in session.read("blows()") if b["from"] == mine][-5:]
        if sum(f.endswith("dart.particle.xml") for f in flown) < 3:
            raise Failure("the dart's attacks fired %r and dealt %r" % (flown, dealt))
        if dealt.count(7) < 3:
            raise Failure("the dart's attacks dealt %r, not 7 three times" % dealt)
        flown = [f for f in flown if f.endswith("dart.particle.xml")]
        session.until("the dart spent and the weapon back", lambda: (lambda p: p["shown"].get("weapon") == weapon
                      and p["attackRange"] < 4)(session.read("player()"))
                      and not any(i["id"] == ATTACK_ICON for i in session.read("statusIcons()")), 15)
        press(session, "Shift")
        said.append("the dart: weapon %d, status icon %d and reach 4 as told; its three missiles (%s) each did 7 damage to the monster; "
                    "after its charges the weapon and the reach came back" % (OVERRIDE_DART, ATTACK_ICON, flown[0].split("/")[-1]))
        # The fists again: a monster 3 tiles away, and moved 2 more, is attacked from beside it.
        try:
            reach = session.read("player()")["attackRange"]
            (first, _), (followed, _) = follow_fake(session, reach, 3, 5, "the fists")
            if first != reach or followed != reach:
                raise Failure("with a reach of %d, a monster 3 tiles away was attacked from %r tiles, and followed to %r"
                              % (reach, first, followed))
        finally:
            press(session, "Shift")
            remove_fakes(session)
        said.append("with the fists (reach %d), a monster 3 tiles away and moved 2 more attacked from beside it" % reach)
    finally:
        close_chat(session)
        clear_windows(session)
        for _ in range(6):
            if not spell_shortcuts(session):
                break
            open_skills(session)
            session.tap_control("spellShortcut:0")
            session.wait(0.2)
        close_skills(session)
    if spell_shortcuts(session):
        raise Failure("the spell shortcuts could not be removed: %r" % shortcuts(session))
    teacher(session, args, FORGET, lambda: SKILL_MAGIC not in known_skills(session), "magic taken away")
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    return "; ".join(said)


# (skill id, btype, type, the texts of what failed and why, or None for none)
SKILL_FAILURES = [
    (1, 1, 0, "skills.failed.emote", "skills.failed.why.0"),
    (1, 5, 1, "skills.failed.shout", "skills.failed.why.1"),
    (1, 2, 9, "skills.failed.sit", "skills.failed.why.9"),
    (1, 3, 5, "skills.failed.chat", "skills.failed.why.5"),
    (1, 0, 4, None, "skills.failed.why.4"),
    (1, 4, 0, "skills.failed.party", "skills.failed.why.0"),
    (1, 7, 42, None, "skills.failed.why.other"),
    (27, 0, 0, "skills.failed.27", None),
]


def step_skill_failures(session, args):
    """What the server says when a skill is missing (SMSG_SKILL_FAILED), fed with several kinds and reasons: the
    words of each, what failed and why, as the Mana client composes them, in a notice and in the chat history;
    an attack too soon says only why; a skill that is not the basic one has its own words."""
    said = []
    for skill, btype, kind, what, why in SKILL_FAILURES:
        parts = [page_text(session, key) for key in (what, why) if key]
        wanted = " ".join(parts)
        since = len(chat_lines(session))
        shown = feed_for_notice(session, "the notice of a skill failure (%d, %d, %d)" % (skill, btype, kind),
                                "SMSG_SKILL_FAILED", {"skill id": skill, "btype": btype, "type": kind})
        if shown != wanted:
            raise Failure("skill %d, btype %d, type %d: the notice says %r, not %r" % (skill, btype, kind, shown, wanted))
        lines = [l for l in chat_lines(session)[since:] if l["kind"] == "server"]
        if [l["text"] for l in lines] != [wanted]:
            raise Failure("skill %d, btype %d, type %d: the chat history got %r" % (skill, btype, kind, lines))
        said.append(wanted)
    return "; ".join(said)


def step_spell_on_player(session, args):
    """A spell cast on the second player for real: the player whose player menu was opened becomes the target,
    marked, and the glow's shortcut names it, which the script says back."""
    other = second_player(args)
    name = other.read("player()")["name"]
    teacher(session, args, TEACH, lambda: SKILL_MAGIC in known_skills(session)
            and session.read("player()")["mp"] == session.read("player()")["maxMp"], "magic and full MP")
    first = session.read("player()")
    walk_next_to(other, {"x": first["x"], "y": first["y"], "name": first["name"]}, reach=2, taps=80)
    other.until("the second player to stop", lambda: not other.read("player()")["moving"], 6)
    seen = session.until("the second player in view", lambda: being(session, name), 6)
    glow = taught("glowWords") + " <TARGET>"
    try:
        open_skills(session)
        spells = skill_tab(session, tab_name("spells"))
        session.tap_control("skillShortcut:%d" % [r["name"] for r in spells["rows"]].index(taught("glow")))
        choose_place(session)
        session.until("the glow on the shortcut bar", lambda: any(s["spell"] == glow for s in spell_shortcuts(session)), 3)
        close_skills(session)
        press(session, "Shift")      # no target left from before
        tap_being(session, seen["id"], lambda: session.read("playerMenu()")["open"], "the second player's menu")
        session.tap_control("closePlayerMenu")
        session.until("the second player marked as the target", lambda: (being(session, name) or {}).get("target"), 3)
        session.wait(0.4)
        since = len(chat_lines(session))
        session.tap_control("shortcut:%d" % next(i for i, s in enumerate(shortcuts(session)) if s and s.get("spell") == glow))
        script_said(session, cast_on(name), since)
    finally:
        press(session, "Shift")
        close_chat(session)
        remove_spell_shortcut(session, glow)
        close_skills(session)
    teacher(session, args, FORGET, lambda: SKILL_MAGIC not in known_skills(session), "magic taken away")
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    return "%s, picked by the player menu, marked as the target; the glow's shortcut cast on %s" % (name, name)


def step_skill_damage(session, args):
    """A blow dealt by a skill (SMSG_SKILL_DAMAGE: a monster's poison or self-destruction, skill.cpp), fed: told
    as a blow, as the Mana client does, with its damage over the one struck."""
    clear_windows(session)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    me = session.read("player()")
    x, y = free_tiles(session, me, 1, apart=1)[0]
    try:
        fake_monster_at(session, x, y)
        session.until("the fake monster in view", lambda: distance_to_fake(session) is not None, 3)
        feed(session, "SMSG_SKILL_DAMAGE", {"skill id": 175, "src id": FAKE_MONSTER, "dst id": me["id"], "tick": 0,
                                            "sdelay": 0, "ddelay": 0, "damage": 6, "skill level": 1, "div": 1,
                                            "type or hit": 5})
        blow = session.until("the skill's blow told", lambda: next((b for b in session.read("blows()")[-1:]
                                                                    if b["from"] == FAKE_MONSTER and b["to"] == me["id"]), None), 3)
        shown = session.read("floatingTexts()")
        if blow["damage"] != 6 or not any(t["text"] == "6" for t in shown):
            raise Failure("a skill's blow of 6 was told as %r, with the texts %r" % (blow, shown))
    finally:
        remove_fakes(session)
    return "a monster's skill blow of 6 on the player told as a blow, its damage shown"


# --- steps --------------------------------------------------------------------------------------------

def step_page(session, args):
    session.until("the page and its test API", lambda: session.js("typeof window.webClient === 'object'"), 15)
    # The login screen shows once the game file has said its language and name (or was given up).
    session.until("the game file to be read", lambda: session.js("!document.body.classList.contains('loading')"), 15)
    session.wait(0.2)
    leftover = session.read("untranslated()")
    if leftover:
        raise Failure("untranslated text on the login page: %s" % ", ".join(leftover[:5]))
    return "page loaded, title %r" % session.js("document.title")


def in_game(session):
    return session.js("window.webClient.ready()")


def at_creation(session):
    """True while the character creation screen shows."""
    return bool((session.read("windows()") or {}).get("characterCreation"))


def login_refused(session):
    status = session.read("loginStatus()")
    return status["error"] and not status["busy"]


def creation(session):
    return session.read("characterCreation()")


def creation_refused(session):
    status = creation(session)["status"]
    return status["error"] and not status["busy"]


# The login server takes one login every 5 s from an address and answers "busy" to the others (recent_ips in
# tmwa's login.cpp, emptied every conn_limit_interval); the client then waits 6 s and tries again by itself. So
# the test leaves 6 s between the logins it knows of: the ones it asks for, the ones it makes itself through
# the login server, and those the client makes on its own (a reconnection, a change of character), noted when
# the test sees them done. Only what is left of those 6 s is waited.
LOGIN_EVERY = 6.0
last_login = [0.0]


def login_made():
    """Notes that a login from this machine reached the login server just now, or may have."""
    last_login[0] = time.time()


def login_slot(session):
    """Waits until the login server takes another login from this address."""
    left = LOGIN_EVERY - (time.time() - last_login[0])
    if left > 0:
        session.wait(left)


def in_view(session, timeout=10):
    """Waits for the game just entered to be drawn: its map known and a few frames of it."""
    session.until("the map of the game just entered", lambda: (lambda s: s["connected"] and s["map"])(
        session.read("state()")), timeout)
    session.frames(5, 1.0)


def submit_login(session, call, user, password, news=False):
    """webClient.login or webClient.createAccount, with the password handed to the page as a secret. news: the
    login stops at the news notice when the news is new, as a player's does; without it the login goes on from
    whatever news there is (the test API's default), so that no step meets a notice it does not play."""
    login_made()
    session.hand_secret("login", password)
    session.js("window.webClient.%s(%s, %s, {news: %s})" % (call, json.dumps(user), secret("login"), json.dumps(news)))


def log_in(session, user, password, character=None):
    """Logs in. With a character name, an account the server does not know is created through the login
    screen's "new account" form, and an account without a character gets one with that name through the
    character creation screen. Returns True if the account was created."""
    done = lambda: in_game(session) or at_creation(session) or login_refused(session)
    submit_login(session, "login", user, password)
    session.until("the login to finish", done, 60)
    created = False
    if not in_game(session) and not at_creation(session):
        if not character:
            raise Failure("login did not reach the game: %r" % session.read("loginStatus()")["text"])
        login_slot(session)
        submit_login(session, "createAccount", user, password)
        session.until("the new account to be taken", done, 60)
        if not in_game(session) and not at_creation(session):
            raise Failure("could neither log in nor create the account: %r" % session.read("loginStatus()")["text"])
        created = True
    if at_creation(session):
        if not character:
            raise Failure("the account has no character and the test was given no name to create one")
        # The button takes no tap until the client data gave the looks to choose from and the preview shows one
        # (on a machine that never loaded that data, some seconds).
        session.until("the character creation ready", lambda: creation(session)["preview"]["ready"]
                      and not creation(session)["status"]["busy"], 60)
        session.js("window.webClient.setCreationName(%s)" % json.dumps(character))
        session.tap_control("creationCreate")
        session.until("the new character to enter the game", lambda: in_game(session) or creation_refused(session), 90)
        if not in_game(session):
            raise Failure("the character was not created: %r" % creation(session)["status"]["text"])
    return created


def step_login(session, args):
    log_in(session, args.user, os.environ["SMOKE_PASSWORD"], args.character)
    session.wait(2.0)
    state = session.read("state()")
    if not state["connected"]:
        raise Failure("the map connection is closed right after login")
    frames = state["frames"]
    session.wait(1.0)
    if session.read("state()")["frames"] - frames < 10:
        raise Failure("the game is not drawing frames")
    player = session.read("player()")
    # What the server tells of the character on entering has arrived: a maximum MP and what the next level needs.
    if "maxMp" in player and not ((player["maxMp"] or 0) > 0 and (player["nextExperience"] or 0) > 0):
        raise Failure("three seconds into the game the server's maximum MP (%r) or next level (%r) has not arrived" % (
            player["maxMp"], player["nextExperience"]))
    return "in %s as %s, level %d, at (%d, %d)" % (state["map"], player["name"], player["level"], player["x"], player["y"])


def tap_free_ground(session, start, begins=2.0, taps=6):
    """Taps the ground near the player, standing on `start`, until it walks. A tap that lands on someone talks
    to them (an NPC's dialog, a chest's storage) instead of walking, and nothing walks after that: only walkable
    tiles that no being covers are tapped (a being covers its own tile and the two above it, as in
    walk_next_to), those three tiles away first, and whatever a tap opened all the same is closed before the
    next. Returns whether the player walked, and what was tried."""
    others = [b for b in session.read("beings()") if not b["dead"]]
    covered = lambda tx, ty: any(abs(b["x"] - tx) <= 1 and 0 <= b["y"] - ty <= 2 for b in others)
    ring = sorted(((dx, dy) for dx in range(-4, 5) for dy in range(-4, 5) if max(abs(dx), abs(dy)) >= 2),
                  key=lambda o: (abs(max(abs(o[0]), abs(o[1])) - 3), abs(o[0]) + abs(o[1])))
    free = [(start[0] + dx, start[1] + dy) for dx, dy in ring
            if not covered(start[0] + dx, start[1] + dy) and session.read("walkable(%d, %d)" % (start[0] + dx, start[1] + dy))]
    opened = []
    for goal in free[:taps]:
        session.tap(session.read("tilePoint(%d, %d)" % goal))
        if walk_ends(session, start, begins=begins):
            return True, "walked at the tap on %s" % (goal,)
        windows = session.read("windows()")
        stray = [name for name in ("storage", "shop", "dialog", "playerMenu") if windows.get(name)]
        if stray:
            opened.append("%s at %s" % (", ".join(stray), goal))
            clear_windows(session)
            if session.read("windows()").get("playerMenu"):
                press(session, "Escape")
            try:
                session.until("what a stray tap opened to close", lambda: session.read("state()")["canAct"], 6)
            except Failure:
                break
    return False, "tiles tapped: %s%s" % (free[:taps] or "none free and walkable",
                                         "; taps that opened something: %s" % "; ".join(opened) if opened else "")


def step_touch_walk(session, args):
    start = position(session)
    walked, why = tap_free_ground(session, start, begins=2.5)
    if walked:
        return "walked from %s to %s by tapping the ground" % (start, position(session))
    raise Failure("tapping the ground did not move the player from %s (%s)" % (start, why))


def step_keyboard_walk(session, args):
    for key in ("ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"):
        start = position(session)
        session.key(key, True)
        try:                       # held until the player has walked a few tiles, 1.5 s at most
            session.until("the key to walk the player", lambda: (lambda at: max(
                abs(at[0] - start[0]), abs(at[1] - start[1])) >= 3)(position(session)), 1.5, step=0.05)
        except Failure:
            pass
        session.key(key, False)
        session.wait(1.0)
        moved = position(session)
        if moved != start:
            session.wait(1.0)
            if position(session) != moved and session.read("player()")["moving"]:
                raise Failure("the player kept walking after the key was released")
            return "key %s moved the player from %s to %s" % (key, start, moved)
    raise Failure("the arrow keys did not move the player")


# --- keys of a computer ----------------------------------------------------------------------------------
# The Mana client's keys (keyboardconfig.cpp) for the actions this client has. Real key presses go through the
# browser's input; whether the client cancels the browser's own action for a key is checked with a key event
# made by the page itself, so that the browser does nothing with a chord the client leaves alone.

def press(session, key, modifiers=0):
    session.key(key, True, modifiers)
    session.key(key, False, modifiers)


def type_key(session, key):
    """A key that types its character into the field that has the focus, as a keyboard's would."""
    code, number, _ = NAMED_KEYS[key]
    for kind in ("keyDown", "keyUp"):
        session.cdp.call("Input.dispatchKeyEvent", type=kind, key=key, code=code, windowsVirtualKeyCode=number,
                         **({"text": key} if kind == "keyDown" else {}))


def cancels(session, key, code, inside_field=False, **held):
    """Whether the client cancels the browser's own action for a key (held: ctrlKey, metaKey, altKey,
    shiftKey). With inside_field the key comes from the element that has the focus."""
    init = dict(key=key, code=code, bubbles=True, cancelable=True, **held)
    where = "document.activeElement" if inside_field else "window"
    down = "!%s.dispatchEvent(new KeyboardEvent('keydown', %s))" % (where, json.dumps(init))
    result = session.js(down)
    session.js("%s.dispatchEvent(new KeyboardEvent('keyup', %s))" % (where, json.dumps(init)))
    return result


def window_open(session, name):
    return session.read("windows()")[name]


def step_desktop_keys(session, args):
    """The keys that need nothing around the player: only the arrows walk, S sits, the F keys open their
    windows and Escape closes them, Enter writes in the chat and Escape leaves it, and the client cancels the
    browser's action only for the keys it uses, never while typing."""
    clear_windows(session)
    close_chat(session)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    for key in ("w", "d"):
        start = position(session)
        session.key(key, True)
        session.wait(1.2)
        session.key(key, False)
        session.wait(0.5)
        if position(session) != start or session.read("player()")["moving"]:
            raise Failure("the key %s moved the player from %s to %s: only the arrows walk"
                          % (key.upper(), start, position(session)))
    press(session, "s")
    session.until("S to sit the player down", lambda: session.read("player()")["sitting"], 4)
    session.wait(1.2)          # the server ignores a second sit/stand request that comes too soon
    press(session, "s")
    session.until("S to stand the player up", lambda: not session.read("player()")["sitting"], 4)

    # Windows: an F key opens its window (and replaces the one open), Escape closes it.
    press(session, "F3")
    session.until("F3 to open the bag", lambda: window_open(session, "bag"), 4)
    press(session, "Escape")
    session.until("Escape to close the bag", lambda: not window_open(session, "bag"), 4)
    press(session, "F2")
    session.until("F2 to open the status", lambda: window_open(session, "status"), 4)
    press(session, "F3")
    session.until("F3 to put the bag in place of the status",
                  lambda: window_open(session, "bag") and not window_open(session, "status"), 4)
    press(session, "F3")
    session.until("F3 again to close the bag", lambda: not window_open(session, "bag"), 4)
    press(session, "F1")
    session.until("F1 to open the keys window", lambda: window_open(session, "keys"), 4)
    leftover = session.read("untranslated()")
    if leftover:
        raise Failure("untranslated text in the keys window: %s" % ", ".join(leftover[:5]))
    listed = session.read("keys()")
    if not listed or any(not row.get("keys") or not row.get("action") for row in listed):
        raise Failure("the keys window lists %r" % (listed,))
    press(session, "Escape")
    session.until("Escape to close the keys window", lambda: not window_open(session, "keys"), 4)
    press(session, "F6")
    session.until("F6 to enlarge the minimap", lambda: window_open(session, "minimapLarge"), 4)
    press(session, "F6")
    session.until("F6 again to shrink the minimap", lambda: not window_open(session, "minimapLarge"), 4)

    # The chat: Enter puts the player in its field, where no key plays; Escape leaves it.
    press(session, "Enter")
    session.until("Enter to put the player in the chat field",
                  lambda: session.read("chat()")["open"] and session.read("chat()")["typing"], 4)
    press(session, "s")
    if cancels(session, "F3", "F3", inside_field=True):
        raise Failure("the client cancelled F3 typed in the chat field")
    # F5, a reload in a browser, is never the browser's while playing, also typing; nor does it open the skills.
    if not cancels(session, "F5", "F5", inside_field=True):
        raise Failure("F5 typed in the chat field was left to the browser, which reloads the page")
    session.wait(1.0)
    if session.read("player()")["sitting"] or window_open(session, "bag") or window_open(session, "skills"):
        raise Failure("a key typed in the chat field played: sitting %r, bag %r, skills %r"
                      % (session.read("player()")["sitting"], window_open(session, "bag"), window_open(session, "skills")))
    press(session, "Escape")
    session.until("Escape to leave the chat", lambda: not session.read("chat()")["open"]
                  and not session.read("chat()")["typing"], 4)
    press(session, "F7")
    session.until("F7 to open the chat", lambda: session.read("chat()")["open"], 4)
    press(session, "Escape")
    session.until("Escape to close the chat", lambda: not session.read("chat()")["open"], 4)

    # The browser keeps its chords and the keys the client does not use.
    for key, code, held in (("r", "KeyR", {"ctrlKey": True}), ("l", "KeyL", {"ctrlKey": True}),
                            ("s", "KeyS", {"metaKey": True}), ("F12", "F12", {})):
        if cancels(session, key, code, **held):
            raise Failure("the client cancelled the browser's %s%s" % ("".join(k[:-3] + "+" for k in held), key))
    if not cancels(session, "F2", "F2"):
        raise Failure("the client did not cancel the browser's action for F2, which it uses")
    session.until("the status opened by F2", lambda: window_open(session, "status"), 4)
    press(session, "Escape")
    session.until("Escape to close the status", lambda: not window_open(session, "status"), 4)
    # F5, a reload in a browser, is the skills window's key, as in the Mana client.
    if not cancels(session, "F5", "F5"):
        raise Failure("the client did not cancel the browser's reload for F5, the skills window's key")
    session.until("the skills opened by F5", lambda: window_open(session, "skills"), 4)
    press(session, "Escape")
    session.until("Escape to close the skills", lambda: not window_open(session, "skills"), 4)
    if session.read("player()")["sitting"]:
        raise Failure("Cmd+S sat the player down")

    if args.screenshots:
        # A computer's screen: the keys window and the game around it.
        args.screenshots.mkdir(parents=True, exist_ok=True)
        session.cdp.call("Emulation.setDeviceMetricsOverride", **DESKTOP)
        session.wait(1.0)
        press(session, "F1")
        session.until("the keys window on a computer's screen", lambda: window_open(session, "keys"), 4)
        session.wait(0.5)
        session.screenshot(args.screenshots / "desktop-keys.png")
        press(session, "Escape")
        session.wait(0.5)
        session.screenshot(args.screenshots / "desktop-game.png")
        session.cdp.call("Emulation.setDeviceMetricsOverride", **PHONE)
        session.wait(1.0)
    errors = session.read("errors()")
    if errors:
        raise Failure("JavaScript errors: %s" % "; ".join(errors[:3]))
    return ("W and D did not walk; S sat and stood; F3, F2, F1, F6 and F7 opened their windows and Escape closed "
            "them; Enter put the player in the chat field, where S, F3 and F5 did nothing (F5 not the browser's either); the browser kept Ctrl+R, "
            "Ctrl+L, Cmd+S and F12, and F5 opened the skills; the keys window lists %d rows" % len(listed))


def step_keys_talk(session, args):
    """N targets the nearest NPC, T talks to it and Space presses the dialog's main button."""
    if not args.npc:
        raise Skip("no NPC given (--npc)")
    npc = find_being(session, args.npc)
    walk_next_to(session, npc, reach=1)
    clear_windows(session)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    press(session, "n")
    targeted = session.until("N to target an NPC", lambda: next(
        (b for b in session.read("beings()") if b["target"]), None), 4)
    if targeted["type"] != "npc" or targeted["name"] != npc["name"]:
        raise Failure("N targeted %r, not %s, the nearest NPC" % (targeted, npc["name"]))
    press(session, "t")
    session.until("T to open the dialog with %s" % npc["name"], lambda: session.read("dialog()")["open"]
                  and session.read("dialog()")["buttons"], 8)
    answers = lambda: sum(sent(session, p) for p in ("CMSG_NPC_NEXT_REQUEST", "CMSG_NPC_CLOSE"))
    spaces = 0
    for _ in range(12):
        dialog = session.read("dialog()")
        if not dialog["open"]:
            break
        if len(dialog["buttons"]) > 1:      # a choice: Space has no main button to press
            close_dialog(session)
            break
        if not dialog["buttons"]:
            session.wait(0.5)
            continue
        before = answers()
        press(session, " ")
        session.until("Space to press %r" % dialog["buttons"][0], lambda: answers() > before, 3, step=0.1)
        spaces += 1
        session.wait(0.8)
    if not spaces or session.read("dialog()")["open"]:
        raise Failure("Space pressed %d buttons and the dialog is %s" % (spaces, "open" if session.read("dialog()")["open"] else "closed"))
    if not session.read("state()")["canAct"]:
        raise Failure("the player is still locked after the dialog closed")
    return "N targeted %s, T opened the dialog and Space went through it (%d buttons)" % (npc["name"], spaces)


def step_keys_fight(session, args):
    """A targets the nearest monster without attacking it, Ctrl attacks it, the arrows walk with Ctrl held and
    the attack goes on when they are released, and Left Shift stops it."""
    if not args.summoner:
        raise Skip("no NPC that puts a monster next to the player (--summoner)")
    monsters = lambda: [b for b in session.read("beings()") if b["type"] == "monster" and not b["dead"]]
    npc = find_being(session, args.summoner)
    tap_being(session, npc["id"], lambda: session.read("dialog()")["open"], "the dialog with %s" % npc["name"])
    close_dialog(session)
    x, y = position(session)
    session.until("%s to put a monster next to the player" % npc["name"],
                  lambda: any(max(abs(m["x"] - x), abs(m["y"] - y)) <= 3 for m in monsters()), 5)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    press(session, "Shift")
    press(session, "a")
    target = session.until("A to target a monster", lambda: next((m for m in monsters() if m["target"]), None), 4)
    session.wait(1.0)
    now = next((m for m in monsters() if m["id"] == target["id"]), None)
    if now and now["attacked"]:
        raise Failure("A attacked the monster: it only targets it")
    press(session, "Control", MODIFIERS["Control"])
    session.until("Ctrl to attack the monster targeted",
                  lambda: any(m["id"] == target["id"] and m["attacked"] for m in monsters()), 8)

    # Ctrl held: the arrows still walk, and the attack goes on once they are released.
    session.key("Control", True, MODIFIERS["Control"])
    try:
        moved = None
        for arrow in ("ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft"):
            start = position(session)
            session.key(arrow, True, MODIFIERS["Control"])
            session.wait(1.0)
            session.key(arrow, False, MODIFIERS["Control"])
            session.wait(0.5)
            if position(session) != start:
                moved = (arrow, start, position(session))
                break
        if not moved:
            raise Failure("with Ctrl held the arrows did not move the player")
        if not monsters():
            raise Failure("no monster left to attack after walking with Ctrl held")
        attacked = session.until("the attack to go on with Ctrl held once the arrow was released",
                                 lambda: next((m for m in monsters() if m["attacked"]), None), 8)
    finally:
        session.key("Control", False)
    stops = sent(session, "CMSG_PLAYER_STOP_ATTACK")
    press(session, "Shift")
    session.until("Left Shift to stop the attack", lambda: not any(m["attacked"] or m["target"] for m in monsters())
                  and sent(session, "CMSG_PLAYER_STOP_ATTACK") > stops, 4)
    return ("A targeted monster %d, Ctrl attacked it, %s walked from %s to %s with Ctrl held and the attack went on "
            "(monster %d), Left Shift stopped it" % (target["id"], moved[0], moved[1], moved[2], attacked["id"]))


def step_windows(session, args):
    opened = []
    for name, opener, closer in (("bag", "bag", "closeBag"), ("status", "status", "closeStatus"),
                                 ("quests", "quests", "closeQuests")):
        session.tap_control(opener)
        session.until("the %s window" % name, lambda n=name: session.read("windows()")[n], 4)
        session.wait(0.3)
        session.tap_control(closer)
        session.until("the %s window to close" % name, lambda n=name: not session.read("windows()")[n], 4)
        opened.append(name)
    leftover = session.read("untranslated()")
    if leftover:
        raise Failure("untranslated text in the game: %s" % ", ".join(leftover[:5]))
    return "opened and closed: %s" % ", ".join(opened)


def step_sit(session, args):
    session.tap_control("sit")
    session.until("the player to sit", lambda: session.read("player()")["sitting"], 4)
    session.wait(1.0)          # the server ignores a second sit/stand request that comes too soon
    session.tap_control("sit")
    session.until("the player to stand", lambda: not session.read("player()")["sitting"], 4)
    return "sat down and stood up"


def step_effect(session, args):
    session.js("window.webClient.playEffect(0)")
    session.until("particles on screen", lambda: session.read("state()")["particles"] > 0, 5, step=0.1)
    return "the level-up effect put particles on screen"


# --- chat ---------------------------------------------------------------------------------------------
# The server bans for an hour whoever sends many chat lines in a few seconds or repeats itself (chat_spam_*
# in its battle configuration), so these steps say little, never the same thing twice, and in lowercase.

def step_stall(session, args):
    """The browser stalls (a slow phone, a tab in the background) while the player walks: once it draws again,
    the player is where the server has it, not behind. The page's own thread is blocked for longer than the
    whole walk, so the walk must be over in the first frames after it."""
    stall_ms = 1500
    for dx, dy in ((6, 0), (0, 6), (-6, 0), (0, -6), (6, 6), (-6, -6)):
        session.until("the player to stand still", lambda: not session.read("player()")["moving"], 8)
        start = position(session)
        goal = (start[0] + dx, start[1] + dy)
        # A tap near a being would talk to it, open its shop or attack it, not walk: such a way is skipped.
        if any(max(abs(b["x"] - goal[0]), abs(b["y"] - goal[1])) <= 2 for b in session.read("beings()")):
            continue
        session.tap(session.read("tilePoint(%d, %d)" % goal))
        try:
            session.until("the player to start walking", lambda: session.read("player()")["moving"], 2, step=0.05)
        except Failure:
            continue
        session.js("(() => { const end = performance.now() + %d; while (performance.now() < end) {} })()" % stall_ms)
        session.wait(0.2)
        after = session.read("player()")
        session.until("the player to stand still", lambda: not session.read("player()")["moving"], 8)
        end = position(session)
        steps = max(abs(end[0] - start[0]), abs(end[1] - start[1]))
        if steps < 4:
            continue                       # too short a walk to tell; try another way
        if after["moving"] or (after["x"], after["y"]) != end:
            raise Failure("after a %d ms stall the player was at (%d, %d)%s, behind the end of its %d-tile walk "
                          "at %s" % (stall_ms, after["x"], after["y"], " still walking" if after["moving"] else "",
                                     steps, end))
        return "a %d ms stall in the middle of a %d-tile walk: the player was at its end %s right after" % (
            stall_ms, steps, end)
    raise Failure("found no direction to walk 4 tiles or more")



# --- camera -----------------------------------------------------------------------------------------------

def camera(session):
    return session.read("camera()")


def camera_at_rest(session, timeout=3.0):
    """Waits for the camera to be where it is heading, and not shaking: the smooth camera goes on for a moment
    after the player stops, and what is on screen moves with it. Returns the camera."""
    return session.until("the camera to come to rest", lambda: (lambda c: not c["shaking"] and on_goal(c) and c)(
        camera(session)), timeout, step=0.05)


def on_goal(shot):
    return (shot["x"], shot["y"]) == (shot["goal"]["x"], shot["goal"]["y"])


def record_camera(session, ms, first=""):
    """The camera of every frame drawn in the next `ms` milliseconds, each with `at`, the page's clock; `first` is
    JavaScript run in the page as the recording starts."""
    return json.loads(session.js(
        "new Promise((done) => { const seen = []; const end = performance.now() + %d; const next = () => { "
        "const shot = window.webClient.camera(); "
        "if (!seen.length || seen[seen.length - 1].frame !== shot.frame) seen.push({ ...shot, at: performance.now() }); "
        "if (performance.now() < end) requestAnimationFrame(next); else done(JSON.stringify(seen)); }; "
        "next(); %s })" % (ms, first)))


def outside_map(shots):
    """The first camera of `shots` that shows something outside the map, or None (a map smaller than the screen
    is centred, which the camera's goal says)."""
    for shot in shots:
        for axis, size, total in (("x", "width", "mapWidth"), ("y", "height", "mapHeight")):
            if shot[total] <= shot[size]:
                if shot[axis] != shot["goal"][axis]:
                    return shot
            elif shot[axis] < 0 or shot[axis] + shot[size] > shot[total]:
                return shot
    return None


def fed_map_change(name, x, y):
    return "window.webClient.receivePacket('SMSG_PLAYER_WARP', {'map name': %s, x: %d, y: %d});" % (
        json.dumps(name + ".gat"), x, y)


def recorded_walk(session, first=None, tiles=6):
    """Walks `tiles` in a straight line where the camera is free to follow, by a tap, and returns (axis, way,
    shots): the camera of every frame from the tap until well after the walk. first: the (axis, way) to try
    before the others."""
    ways = [("x", 1), ("x", -1), ("y", 1), ("y", -1)]
    for axis, way in sorted(ways, key=lambda a: a != first):
        session.until("the player to stand still", lambda: not session.read("player()")["moving"], 8)
        start_camera = camera_at_rest(session)
        start = position(session)
        goal = (start[0] + way * tiles, start[1]) if axis == "x" else (start[0], start[1] + way * tiles)
        if not all(session.read("walkable(%d, %d)" % ((start[0] + way * n, start[1]) if axis == "x" else (start[0], start[1] + way * n)))
                   for n in range(1, tiles + 1)):
            continue
        # A tap near a being would talk to it, open its shop or attack it, not walk: such a way is skipped.
        if any(max(abs(b["x"] - goal[0]), abs(b["y"] - goal[1])) <= 2 for b in session.read("beings()")):
            continue
        session.tap(session.read("tilePoint(%d, %d)" % goal))
        shots = record_camera(session, 3500)
        if position(session) != goal:
            continue
        # The camera must have been free all the way: at an edge of the map it stays put, and tells nothing.
        if abs(shots[-1]["goal"][axis] - start_camera["goal"][axis]) != tiles * 32:
            continue
        return axis, way, shots
    raise Failure("found no straight walk of %d tiles on which the camera is free to follow" % tiles)


def smooth_switch(session, on):
    """Sets the smooth camera with its switch of the settings window, by touch."""
    session.tap_control("settings")
    session.until("the settings window", lambda: window_open(session, "settings"), 4)
    if settings(session)["smoothCamera"] != on:
        session.tap_control("settingCamera")
        session.until("the smooth camera switch to turn %s" % ("on" if on else "off"),
                      lambda: settings(session)["smoothCamera"] == on, 3)
    session.tap_control("closeSettings")
    session.until("the settings window to close", lambda: not window_open(session, "settings"), 3)


def reduced_motion(session, on):
    """Has the browser say, or no longer say, that the device asks for reduced motion."""
    session.cdp.call("Emulation.setEmulatedMedia",
                     features=[{"name": "prefers-reduced-motion", "value": "reduce" if on else ""}])


def load_page_again(session):
    """Loads the page again and waits for its login screen. The game entered afterwards has everything around
    announced anew by the server, which a map change fed to the client took away."""
    errors = session.read("errors()")
    if errors:
        raise Failure("JavaScript errors during the session: %s" % "; ".join(errors[:3]))
    session.js("window.smokeBeforeReload = true")      # gone with the page: tells the new one from the old
    session.cdp.call("Page.reload")

    def page_again():
        try:
            return session.js("!window.smokeBeforeReload && typeof window.webClient === 'object' "
                              "&& !window.webClient.ready()")
        except (Failure, SystemExit):      # asked while the old page was going away
            return False
    session.until("the page again", page_again, 15)


def step_smooth_camera(session, args):
    """The smooth camera. While the player walks the camera trails it, never ahead of it, and after the player
    stops it ends centred on it within about a second; with the switch of the settings window off it is on the player
    in every frame. A camera jump: a map change fed to a tile near by, and to the corners of the map, shows at
    once, without a glide, and the camera never shows anything outside the map. The switch is kept: after loading
    the page again it is still off, and the game starts with the camera on the player. Never chosen, it follows
    the device: off where it asks for reduced motion."""
    clear_windows(session)
    close_chat(session)
    camera(session)
    if not settings(session).get("smoothCamera"):
        raise Failure("the smooth camera is off on a device that does not ask for reduced motion: %r" % settings(session))
    shot = camera_at_rest(session)
    if not shot["smooth"]:
        raise Failure("the settings say the smooth camera is on, the camera says it is not: %r" % shot)

    # On: the camera trails the player and catches up with it once it stops.
    axis, way, shots = recorded_walk(session)
    out = outside_map(shots)
    if out:
        raise Failure("the camera showed outside the map during a walk: %r" % out)
    behind = [(s["goal"][axis] - s[axis]) * way for s in shots]
    if max(behind) < 8:
        raise Failure("with the smooth camera on, the camera never trailed the walking player by more than %.1f px"
                      % max(behind))
    if max(behind) > 96:
        raise Failure("the smooth camera fell %.1f px behind the walking player, more than 3 tiles" % max(behind))
    if min(behind) < -0.5:
        raise Failure("the smooth camera went %.1f px ahead of the player" % -min(behind))
    other = "y" if axis == "x" else "x"
    if any(s[other] != s["goal"][other] for s in shots):
        raise Failure("the camera left the player's line across a straight walk")
    last_goal = shots[-1]["goal"]
    stopped = next(s["at"] for s in shots if s["goal"] == last_goal)
    resting = next((s["at"] for i, s in enumerate(shots) if all(on_goal(later) for later in shots[i:])), None)
    if resting is None or not on_goal(shots[-1]):
        raise Failure("the camera never came to rest on the player: %r" % shots[-1])
    if resting - stopped > 1300:
        raise Failure("the camera took %d ms to end centred on the player after it stopped" % (resting - stopped))
    if resting - stopped < 50:
        raise Failure("the camera was on the player %d ms after it stopped: that is no soft delay" % (resting - stopped))
    result = ["trailed a walk by up to %.0f px, never ahead, and ended centred %d ms after the player stopped"
              % (max(behind), resting - stopped)]

    # Camera jumps, with the smooth camera on: a map change within the map, fed, shows in the very frame that
    # has the player there, near by (less than half the screen away) as well as far, and in the corners of the
    # map the camera stops at its edges. They take away the beings around, which the server does not know it
    # should announce again: the game entered after loading the page again, below, has them back.
    here = session.read("state()")["map"]
    at = session.read("player()")
    size = session.read("mapDrawing()")
    session.js("window.webClient.loseMapPackets(['CMSG_MAP_LOADED'])")
    try:
        places = (("near by", (at["x"] + 3, at["y"] + 2)), ("the top left corner", (1, 1)),
                  ("the bottom right corner", (size["width"] - 2, size["height"] - 2)), ("back", (at["x"], at["y"])))
        for what, (x, y) in places:
            before = camera_at_rest(session)
            shots = record_camera(session, 500, fed_map_change(here, x, y))
            moved = [s for s in shots if s["goal"] != before["goal"]]
            if not moved:
                raise Failure("a map change fed to %s (%d, %d) did not move the camera's goal" % (what, x, y))
            glide = next((s for s in moved if not on_goal(s)), None)
            if glide:
                raise Failure("after a map change to %s the camera glided instead of jumping: %r" % (what, glide))
            if outside_map(shots):
                raise Failure("after a map change to %s the camera showed outside the map: %r" % (what, outside_map(shots)))
            shot = moved[-1]
            if what == "the top left corner" and ((shot["x"] != 0 and shot["mapWidth"] > shot["width"])
                                                  or (shot["y"] != 0 and shot["mapHeight"] > shot["height"])):
                raise Failure("in the top left corner of the map the camera is at (%r, %r), not at its edge" % (shot["x"], shot["y"]))
            if what == "the bottom right corner" and (
                    (shot["x"] + shot["width"] != shot["mapWidth"] and shot["mapWidth"] > shot["width"])
                    or (shot["y"] + shot["height"] != shot["mapHeight"] and shot["mapHeight"] > shot["height"])):
                raise Failure("in the bottom right corner of the map the camera is at (%r, %r), not at its edge" % (shot["x"], shot["y"]))
    finally:
        session.js(fed_map_change(here, at["x"], at["y"]))
        session.js("window.webClient.loseMapPackets()")
    result.append("map changes fed near by and to two corners jumped, and the camera stopped at the map's edges")

    # Off, by its switch: on the player in every frame.
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
        session.tap_control("settings")
        session.until("the settings window", lambda: window_open(session, "settings"), 4)
        session.screenshot(args.screenshots / "phone-settings-camera.png")
        session.tap_control("closeSettings")
        session.until("the settings window to close", lambda: not window_open(session, "settings"), 3)
    smooth_switch(session, False)
    try:
        axis, way, shots = recorded_walk(session, first=(axis, -way))      # back to where the step began
        late = next((s for s in shots if not on_goal(s) or s["smooth"] or s["shaking"]), None)
        if late:
            raise Failure("with the smooth camera off, a frame was drawn with the camera away from the player: %r" % late)
        if outside_map(shots):
            raise Failure("the camera showed outside the map during a walk: %r" % outside_map(shots))
        result.append("off: on the player in each of %d frames of a walk" % len(shots))

        # Kept in the browser: the page loaded again has it off, before and after logging in.
        load_page_again(session)
        if settings(session)["smoothCamera"]:
            raise Failure("the smooth camera turned off was on again after loading the page again")
        # Never chosen: as the device asks.
        session.js("window.webClient.forgetSetting('smoothCamera')")
        if not settings(session)["smoothCamera"]:
            raise Failure("a smooth camera nobody chose is off on a device that does not ask for reduced motion")
        reduced_motion(session, True)
        try:
            session.until("the smooth camera to be off by default where the device asks for reduced motion",
                          lambda: not settings(session)["smoothCamera"], 3)
            session.js("window.webClient.setSetting('smoothCamera', true)")
            if not settings(session)["smoothCamera"]:
                raise Failure("the smooth camera chosen on did not win over the device's reduced motion")
            session.js("window.webClient.forgetSetting('smoothCamera')")
            if settings(session)["smoothCamera"]:
                raise Failure("a choice forgotten did not go back to the device's reduced motion")
        finally:
            reduced_motion(session, False)
        session.until("the smooth camera to be on by default again", lambda: settings(session)["smoothCamera"], 3)
        session.js("window.webClient.setSetting('smoothCamera', false)")
        result.append("kept off after loading the page again; never chosen, off only where the device asks for reduced motion")
        login_slot(session)
        log_in(session, args.user, os.environ["SMOKE_PASSWORD"])
        session.frames(2)
        shot = camera(session)
        if shot["smooth"] or not on_goal(shot):
            raise Failure("after loading the page again with the smooth camera off, the camera is %r" % shot)
    finally:
        if session.read("ready()"):
            smooth_switch(session, True)
        else:
            session.js("window.webClient.setSetting('smoothCamera', true)")
    shot = camera_at_rest(session)
    if not shot["smooth"]:
        raise Failure("the switch turned on again, the camera says it is not smooth: %r" % shot)
    return "; ".join(result)


def step_camera_shake(session, args):
    """The camera shake: the local player's death, fed, swings the smooth camera around its place for less than a
    second and a half and leaves it where it was; a death told again while dead does not shake again; with the
    smooth camera off nothing shakes. The deaths are ended by a map change fed to the same tile, without the
    server hearing of either."""
    clear_windows(session)
    close_chat(session)
    session.until("the player to stand still", lambda: not session.read("player()")["moving"], 8)
    before = settings(session)
    here = session.read("state()")["map"]
    me = session.read("player()")
    death = "window.webClient.receivePacket('SMSG_BEING_REMOVE', {'block id': %d, type: 1});" % me["id"]
    alive = fed_map_change(here, me["x"], me["y"])
    session.js("window.webClient.loseMapPackets(['CMSG_MAP_LOADED'])")
    try:
        if not before.get("smoothCamera"):
            session.js("window.webClient.setSetting('smoothCamera', true)")
        rest = camera_at_rest(session)
        shots = record_camera(session, 2000, death)
        if not death_shown(session):
            raise Failure("the death fed did not show the death card")
        shaken = [s for s in shots if s["shaking"]]
        if not shaken:
            raise Failure("the local player's death did not shake the camera")
        if outside_map(shots):
            raise Failure("the camera shake showed outside the map: %r" % outside_map(shots))
        if any(s["goal"] != rest["goal"] for s in shots):
            raise Failure("the camera shake moved where the camera is heading")
        away = [max(abs(s["x"] - s["goal"]["x"]), abs(s["y"] - s["goal"]["y"])) for s in shots]
        if max(away) < 3:
            raise Failure("the camera shake moved the camera by %.1f px at most: nobody would see it" % max(away))
        if max(away) > 64:
            raise Failure("the camera shake moved the camera by %.1f px, more than two tiles" % max(away))
        # A swing: the camera goes to both sides of its place.
        swings = [s[axis] - s["goal"][axis] for axis in ("x", "y") for s in shaken]
        if not (min(swings) < 0 < max(swings)):
            raise Failure("the camera shake only pushed the camera one way: %r" % swings[:10])
        lasted = shaken[-1]["at"] - shaken[0]["at"]
        if lasted > 1500 or shots[-1]["shaking"] or not on_goal(shots[-1]):
            raise Failure("the camera shake was not over after %d ms: %r" % (lasted, shots[-1]))
        if lasted < 200:
            raise Failure("the camera shake lasted %d ms: too short to see" % lasted)
        still = next((s for s in shots if s["at"] > shaken[-1]["at"] and not on_goal(s)), None)
        if still:
            raise Failure("the camera did not end where it was after the shake: %r" % still)
        result = ["a death shook the camera for %d ms, up to %.0f px to both sides, and left it in place" % (lasted, max(away))]
        again = record_camera(session, 600, death)
        if any(s["shaking"] or not on_goal(s) for s in again):
            raise Failure("a death told again while dead shook the camera again")
        session.js(alive)
        session.until("the death fed to end", lambda: not death_shown(session)
                      and session.read("state()")["canAct"], 4)
        # A new death shakes again, once the player was drawn alive: one that comes with the map change is the
        # death of a player moved while dead, which nobody saw happen.
        session.frames(2)
        if not any(s["shaking"] for s in record_camera(session, 300, death)):
            raise Failure("a second death did not shake the camera")
        session.js(alive)
        camera_at_rest(session)
        session.js("window.webClient.setSetting('smoothCamera', false)")
        quiet = record_camera(session, 800, death)
        if any(s["shaking"] or not on_goal(s) for s in quiet):
            raise Failure("with the smooth camera off, a death shook the camera")
        if not death_shown(session):
            raise Failure("with the smooth camera off, the death fed did not show the death card")
        result.append("told again while dead it did not shake again, the next death did; with the smooth camera off nothing shook")
    finally:
        session.js(alive)
        session.js("window.webClient.loseMapPackets()")
        if settings(session).get("smoothCamera") != before.get("smoothCamera"):
            session.js("window.webClient.setSetting('smoothCamera', %s)" % json.dumps(bool(before.get("smoothCamera"))))
    session.until("the death fed to end", lambda: not death_shown(session)
                  and session.read("state()")["canAct"], 4)
    # The map changes fed took away the beings around, which the server does not know it should announce again:
    # the game entered after loading the page again has them back.
    load_page_again(session)
    login_slot(session)
    log_in(session, args.user, os.environ["SMOKE_PASSWORD"])
    now = session.read("player()")
    if (now["x"], now["y"]) != (me["x"], me["y"]) or settings(session) != before:
        raise Failure("after the deaths fed and the page loaded again the player is at (%d, %d), not at (%d, %d), with "
                      "the settings %r" % (now["x"], now["y"], me["x"], me["y"], settings(session)))
    return "; ".join(result)


# --- death --------------------------------------------------------------------------------------------------
# The server refuses a dead player's walk, attack, sitting, pick-up, talk to an NPC and every use, equipping or
# dropping of an item (clif.cpp, the pc_isdead checks), and relays its chat, whispers, party chat and emotes as
# anyone's. The deaths of these steps are fed: the server goes on holding the player alive, so what the client
# must not send is counted, and what it may send is really sent.

DEAD_PACKETS = ("CMSG_PLAYER_CHANGE_DEST", "CMSG_PLAYER_CHANGE_ACT", "CMSG_ITEM_PICKUP", "CMSG_NPC_TALK",
                "CMSG_PLAYER_INVENTORY_USE", "CMSG_PLAYER_INVENTORY_DROP", "CMSG_PLAYER_EQUIP",
                "CMSG_PLAYER_UNEQUIP", "CMSG_TRADE_REQUEST", "CMSG_PLAYER_CHANGE_DIR", "CMSG_PLAYER_STOP_ATTACK")
RESPAWN_AGAIN = 3.0                # the death card's respawn can be asked again after this (js/main.js)
CARD_DEAF_S = 0.6                  # a little more than the moment the death card's buttons ignore taps after they change


def death_shown(session):
    return session.read("windows()")["deathCard"]


def death_of(session):
    return session.read("death()")


def sent_of(session, names):
    sent = session.read("packetsSent()")
    return {name: sent.get(name, 0) for name in names}


def fed_death(session):
    feed(session, "SMSG_BEING_REMOVE", {"block id": session.read("player()")["id"], "type": 1})
    session.until("the death card", lambda: death_shown(session), 3)


def card_clear(session, what, others=(), limit=0.2):
    """The death card covers no control of the HUD that shows, nor the other controls given, nor the local
    player, and leaves most of the screen to the map."""
    clear_of_hud(session, ("deathCard",), what)
    box = session.read("controlBox('deathCard')")
    for other in others:
        there = session.read("controlBox(%s)" % json.dumps(other))
        if not there:
            raise Failure("%s: the control %s does not show" % (what, other))
        if boxes_overlap(box, there):
            raise Failure("%s: the death card covers the control %s: %r, %r" % (what, other, box, there))
    me = session.read("player()")
    feet = session.read("tilePoint(%d, %d)" % (me["x"], me["y"]))
    if feet and box["x"] <= feet["x"] <= box["x"] + box["width"] and box["y"] <= feet["y"] <= box["y"] + box["height"]:
        raise Failure("%s: the death card covers the local player: %r over %r" % (what, box, feet))
    screen = session.js("innerWidth * innerHeight")
    if box["width"] * box["height"] > screen * limit:
        raise Failure("%s: the death card takes %d x %d px of the screen" % (what, box["width"], box["height"]))
    return box


def step_death(session, args):
    """The local player dead, by a death fed: the death card shows instead of an overlay, small, clear of the
    HUD, of the chat field and of the local player; a tap on the map and the sit button send nothing and say
    why; the chat sends a line, Enter writes in it and respawns nothing, an emote goes out; the windows open
    and the bag's items cannot be used, equipped or dropped; a trade request is declined unseen and a party
    invitation shows beside the card; one tap respawns without a party, and in a party the card asks first;
    the party list and window mark a member dead at HP 0 until its HP comes back; a change of character the
    server refuses and a lost connection leave the card right."""
    clear_windows(session)
    close_chat(session)
    no_party(session)
    session.until("the player to stand still", lambda: not session.read("player()")["moving"], 8)
    text = lambda key, **values: session.read("text(%s, %s)" % (json.dumps(key), json.dumps(values)))
    me = session.read("player()")
    here = session.read("state()")["map"]
    alive = fed_map_change(here, me["x"], me["y"])
    base = 0x7fffff00
    result = []
    failed = True

    def respawned(what):
        session.js(alive)
        session.until("the death card to go (%s)" % what, lambda: not death_shown(session)
                      and session.read("state()")["canAct"], 4)

    # A shortcut on the bar, for the taps and the number key of a dead player: one this step adds is removed.
    added = None
    if not any(session.read("shortcuts()")):
        session.tap_control("bag")
        session.until("the bag", lambda: session.read("bag()")["open"], 4)
        index = next((i for i, e in enumerate(session.read("bag()")["items"]) if e["usable"] or e["equipment"]), None)
        if index is None:
            raise Failure("the bag holds nothing that can be used or equipped, for a shortcut")
        session.tap_control("bagItem:%d" % index)
        session.until("the bag's shortcut button", lambda: session.read("bag()")["shortcut"] == "add", 3)
        added = session.read("bag()")["selected"]["item"]
        session.tap_control("bagShortcut")
        choose_place(session)
        session.until("the shortcut on the bar", lambda: any(session.read("shortcuts()")), 3)
        session.tap_control("closeBag")
        session.until("the bag to close", lambda: not session.read("bag()")["open"], 4)
    place = next(i for i, shortcut in enumerate(session.read("shortcuts()")) if shortcut and not shortcut.get("spell"))
    # And a spell shortcut, where the client data describes skills: a dead player may still cast (a chat line).
    spell = None
    if session.read("controlPoint('skills')"):
        spell = "#%s" % token()
        add_written_spell(session, spell)
        close_skills(session)
    spell_place = next((i for i, s in enumerate(session.read("shortcuts()")) if s and s.get("spell") == spell), None)

    try:
        # The server holds the player alive: it must hear nothing of what is fed here.
        session.js("window.webClient.loseMapPackets(%s, [])" % json.dumps(
            PARTY_PACKETS + ["CMSG_MAP_LOADED", "CMSG_PLAYER_REBOOT", "CMSG_TRADE_RESPONSE", "CMSG_NAME_REQUEST"]))
        camera_at_rest(session)
        fed_death(session)
        windows = session.read("windows()")
        if windows["overlay"]:
            raise Failure("the death fed covered the game with an overlay")
        state = death_of(session)
        if state["text"] != text("game.dead") or state["asking"]:
            raise Failure("the death card says %r (asking: %r)" % (state["text"], state["asking"]))
        if not session.read("player()")["dead"] or session.read("state()")["canAct"]:
            raise Failure("the local player dead is told as %r, can act %r" % (
                session.read("player()")["dead"], session.read("state()")["canAct"]))
        session.wait(1.6)                       # the camera shake ends: the taps below go where they are aimed
        camera_at_rest(session)
        box = card_clear(session, "the death card")
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-death-card.png")
        result.append("death card of %d x %d px instead of the overlay, clear of the HUD and of the player" % (box["width"], box["height"]))

        # Nothing the server would refuse is sent: a tap on the ground, the sit button.
        before = sent_of(session, DEAD_PACKETS)
        goal = next(((me["x"] + dx, me["y"] + dy) for dx, dy in ((3, 0), (-3, 0), (0, 3), (0, -3), (2, 2), (-2, -2))
                     if session.read("walkable(%d, %d)" % (me["x"] + dx, me["y"] + dy))), None)
        if not goal:
            raise Failure("no walkable tile near (%d, %d) to tap" % (me["x"], me["y"]))
        session.tap(session.read("tilePoint(%d, %d)" % goal))
        noticed(session, text("game.deadCannot"), "a tap on the map while dead")
        session.tap_control("sit")
        session.wait(0.6)
        dim = [session.read("controlOpacity(%s)" % json.dumps(name)) for name in ("sit", "shortcut:%d" % place)]
        if any(value is None or value > 0.6 for value in dim) or session.read("controlOpacity('chat')") != 1:
            raise Failure("dead, the sit button and the shortcut are drawn at opacity %r, the chat button at %r" % (
                dim, session.read("controlOpacity('chat')")))
        if spell_place is not None and session.read("controlOpacity('shortcut:%d')" % spell_place) != 1:
            raise Failure("dead, the spell shortcut is drawn at opacity %r, as if it could not be cast"
                          % session.read("controlOpacity('shortcut:%d')" % spell_place))
        session.wait(2.2)                       # the notice is said once in a while: the next one is the shortcut's
        session.until("the notice to go", lambda: text("game.deadCannot") not in session.read("notices()"), 4)
        session.tap_control("shortcut:%d" % place)
        noticed(session, text("game.deadCannot"), "a tap on a shortcut while dead")
        press(session, str(place + 1))
        # A computer's keys: sit, attack, pick up, talk, the arrows, Alt and an arrow.
        for key in ("s", "x", "z", "t"):
            press(session, key)
        for key in ("ArrowRight", "ArrowDown"):
            session.key(key, True)
            session.wait(0.25)
            session.key(key, False)
        # A tap on an NPC in view (a banker, a chest): no talk is sent.
        # The nearest one: one at the edge of the screen may be under a button of the HUD, which the tap would press.
        standing = session.read("player()")
        npc = min((b for b in session.read("beings()") if b["type"] == "npc" and session.read("beingPoint(%d)" % b["id"])),
                  key=lambda b: max(abs(b["x"] - standing["x"]), abs(b["y"] - standing["y"])), default=None)
        if npc:
            session.tap(session.read("beingPoint(%d)" % npc["id"]))
            session.wait(0.3)
            if session.read("windows()")["dialog"] or session.read("windows()").get("storage"):
                raise Failure("dead, a tap on the NPC %s opened something: %r" % (npc["name"], session.read("windows()")))
        session.key("ArrowLeft", True, MODIFIERS["Alt"])
        session.key("ArrowLeft", False, MODIFIERS["Alt"])
        session.wait(0.4)
        after = sent_of(session, DEAD_PACKETS)
        now = session.read("player()")
        if after != before or (now["x"], now["y"]) != (me["x"], me["y"]) or now["moving"]:
            raise Failure("dead, a tap on the map, the sit button, a shortcut and the keys sent %r" % {
                name: after[name] - before[name] for name in after if after[name] != before[name]})
        # A walk that was still under way at the death (fed, as the server's go-ahead): the arrow released
        # sends no stop for it.
        feed(session, "SMSG_WALK_RESPONSE", {"tick": 0, "pos2": pos2(me["x"], me["y"], goal[0], goal[1])})
        session.until("the fed walk under way", lambda: session.read("player()")["moving"], 2, step=0.03)
        session.key("ArrowUp", True)
        session.key("ArrowUp", False)
        session.until("the fed walk to end", lambda: not session.read("player()")["moving"], 4)
        if sent_of(session, DEAD_PACKETS) != before:
            raise Failure("dead, an arrow released while a walk ended sent %r" % sent_of(session, ("CMSG_PLAYER_CHANGE_DEST",)))
        respawned("after the walk fed")
        fed_death(session)
        session.wait(1.6)
        camera_at_rest(session)
        result.append("a tap on the map, the sit button, a shortcut, its number key and the keys of a computer sent nothing; "
                      "the sit button and the item's shortcut dimmed, not the spell's")

        # The chat: a line goes out and comes back; the card leaves the field and its button free.
        said = "%s said while dead" % token()
        send_chat(session, said)
        session.until("the line said while dead in the history",
                      lambda: any(l["text"] == said and l["kind"] == "local" for l in chat_lines(session)), 5)
        # A line for everyone closes the chat, for its bubble to be seen: the dead player's own shows too.
        session.until("the bubble of the line said while dead", lambda: session.read("player()")["speechBox"], 4)
        open_chat(session)
        card_clear(session, "the death card with the chat open", ("chatInput", "chatSend"))
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-death-card-chat.png")
        # A phone held sideways: the card still clear of the HUD, and of the chat field with the chat open.
        landscape = dict(PHONE, width=PHONE["height"], height=PHONE["width"])
        session.cdp.call("Emulation.setDeviceMetricsOverride", **landscape)
        try:
            session.until("the screen turned", lambda: session.js("innerWidth") == landscape["width"], 3)
            session.frames(3)
            card_clear(session, "the death card on a phone held sideways, the chat open", ("chatInput", "chatSend"), limit=0.3)
            if args.screenshots:
                session.screenshot(args.screenshots / "phone-landscape-death-card-chat.png")
            close_chat(session)
            session.frames(3)
            card_clear(session, "the death card on a phone held sideways", limit=0.3)
            if args.screenshots:
                session.screenshot(args.screenshots / "phone-landscape-death-card.png")
        finally:
            session.cdp.call("Emulation.setDeviceMetricsOverride", **PHONE)
            session.until("the screen turned back", lambda: session.js("innerWidth") == PHONE["width"], 3)
            session.frames(3)
        open_chat(session)
        session.tap_control("chatWho")
        session.until("the online list while dead", lambda: session.read("chat()")["online"] is not None, 5)
        session.tap_control("closeChatOnline")
        close_chat(session)
        if not death_shown(session):
            raise Failure("the death card went away with the chat")
        # A computer: Enter writes in the chat and sends the line, and never respawns; an emote goes out.
        session.desktop(True)
        try:
            reboots = sent_of(session, ("CMSG_PLAYER_REBOOT", "CMSG_PLAYER_EMOTE"))
            card_clear(session, "the death card on a computer")
            press(session, "Enter")
            session.until("Enter to put the focus in the chat field while dead", lambda: session.read("chat()")["typing"], 3)
            typed = "%s typed while dead" % token()
            session.wait(CHAT_EVERY)
            session.type(typed)
            # Enter as a keyboard types it (with its character): that is what submits a field's form.
            session.cdp.call("Input.dispatchKeyEvent", type="keyDown", key="Enter", code="Enter",
                             windowsVirtualKeyCode=13, text="\r")
            session.cdp.call("Input.dispatchKeyEvent", type="keyUp", key="Enter", code="Enter", windowsVirtualKeyCode=13)
            session.until("the line typed while dead in the history",
                          lambda: any(l["text"] == typed for l in chat_lines(session)), 5)
            press(session, "Escape")
            session.until("Escape to close the chat", lambda: not session.read("chat()")["open"], 3)
            press(session, "Enter")
            session.until("Enter to open the chat again", lambda: session.read("chat()")["typing"], 3)
            press(session, "Escape")
            session.until("Escape to close the chat", lambda: not session.read("chat()")["open"], 3)
            if sent_of(session, ("CMSG_PLAYER_REBOOT",))["CMSG_PLAYER_REBOOT"] != reboots["CMSG_PLAYER_REBOOT"] \
                    or not death_shown(session):
                raise Failure("Enter pressed while dead respawned the player")
            session.key("1", True, MODIFIERS["Alt"])
            session.key("1", False, MODIFIERS["Alt"])
            session.until("the emote of a dead player to go out", lambda: sent_of(
                session, ("CMSG_PLAYER_EMOTE",))["CMSG_PLAYER_EMOTE"] == reboots["CMSG_PLAYER_EMOTE"] + 1, 3)
            for key, name in (("F2", "status"), ("F3", "bag"), ("F9", "settings"), ("F11", "party")):
                press(session, key)
                session.until("%s to open its window while dead" % key, lambda: window_open(session, name), 4)
                press(session, "Escape")
                session.until("Escape to close the window", lambda: not window_open(session, name), 4)
        finally:
            session.desktop(False)
        result.append("chat by touch and by Enter with its bubble, the online list, an emote; Enter respawned nothing")

        # The windows, by touch; the bag shows its items and offers nothing to do with them.
        for control, name, close in (("status", "status", "closeStatus"), ("quests", "quests", "closeQuests"),
                                     ("settings", "settings", "closeSettings"), ("party", "party", "closeParty")):
            session.tap_control(control)
            session.until("the %s window while dead" % name, lambda: window_open(session, name), 4)
            session.tap_control(close)
            session.until("the %s window to close" % name, lambda: not window_open(session, name), 4)
        before = sent_of(session, DEAD_PACKETS)
        session.tap_control("bag")
        session.until("the bag while dead", lambda: session.read("bag()")["open"], 4)
        bag = session.read("bag()")
        if not bag["items"] or bag["available"]:
            raise Failure("the bag of a dead player lists %d items, available: %r" % (len(bag["items"]), bag["available"]))
        tried = 0
        for index, entry in enumerate(bag["items"]):
            if not (entry["usable"] or entry["equipment"]) and tried:
                continue
            session.tap_control("bagItem:%d" % index)
            shown = session.until("the bag's detail of %s" % entry["name"], lambda: (lambda b: b["selected"]
                                  and b["selected"]["slot"] == entry["slot"] and b["selected"])(session.read("bag()")), 3)
            acts = [b for b in shown["buttons"] if b["action"]]
            if not acts or any(not b["disabled"] for b in acts) or shown["note"] != text("bag.dead"):
                raise Failure("the bag of a dead player offers %r for %s, and says %r" % (shown["buttons"], entry["name"], shown["note"]))
            session.tap_control("bagButton:0")
            tried += 1
        session.wait(0.5)
        if sent_of(session, DEAD_PACKETS) != before:
            raise Failure("the bag of a dead player sent %r" % sent_of(session, DEAD_PACKETS))
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-death-bag.png")
        session.tap_control("closeBag")
        session.until("the bag to close", lambda: not session.read("bag()")["open"], 4)
        result.append("status, quests, settings, party and bag open; %d bag items shown unavailable" % tried)

        # A trade request is declined unseen, said in a notice; a party invitation shows beside the card.
        answers = sent_of(session, ("CMSG_TRADE_RESPONSE",))["CMSG_TRADE_RESPONSE"]
        feed(session, "SMSG_TRADE_REQUEST", {"char name": "Trader test"})
        noticed(session, text("trade.declinedDead", name="Trader test"), "a trade request while dead")
        if trade_of(session) is not None or session.read("windows()")["tradeRequest"] \
                or sent_of(session, ("CMSG_TRADE_RESPONSE",))["CMSG_TRADE_RESPONSE"] != answers + 1:
            raise Failure("a trade request while dead was not declined: %r" % trade_of(session))
        # Asked again and again by the same player: declined each time, said once per death; another player's, said.
        session.until("the notice to go", lambda: text("trade.declinedDead", name="Trader test") not in session.read("notices()"), 5)
        feed(session, "SMSG_TRADE_REQUEST", {"char name": "Trader test"})
        session.until("the second request declined", lambda: sent_of(
            session, ("CMSG_TRADE_RESPONSE",))["CMSG_TRADE_RESPONSE"] == answers + 2, 3)
        session.wait(0.5)
        if text("trade.declinedDead", name="Trader test") in session.read("notices()"):
            raise Failure("the same player's second trade request to a dead player was said again")
        feed(session, "SMSG_TRADE_REQUEST", {"char name": "Other test"})
        noticed(session, text("trade.declinedDead", name="Other test"), "another player's trade request while dead")
        # A player of its own: after a decline the client hushes that account's invitations for a while, and
        # the other steps invite from the fake player they share.
        inviter = base + 9
        feed(session, "SMSG_PLAYER_UPDATE_1", {"block id": inviter, "species": 0, "speed": 150, "sex": 1, "hair style": 1,
                                               "hair color": 1, "gm bits": 0, "pos": pos1(me["x"] + 1, me["y"])})
        feed(session, "SMSG_BEING_NAME_RESPONSE", {"block id": inviter, "char name": "Inviter test"})
        feed(session, "SMSG_PARTY_INVITED", {"account id": inviter, "party name": "Fed party"})
        session.until("the party invitation while dead", lambda: session.read("windows()")["partyInvitation"], 4)
        card_clear(session, "the death card beside a party invitation", ("partyAccept", "partyDecline", "partyInvitationText"))
        clear_of_hud(session, ("partyAccept", "partyDecline", "partyInvitationText"), "a party invitation beside the death card")
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-death-card-invitation.png")
        session.tap_control("partyDecline")
        session.until("the party invitation declined", lambda: not session.read("windows()")["partyInvitation"], 4)
        # /trade with a player in sight asks nothing.
        session.until("the notice to go", lambda: text("game.deadCannot") not in session.read("notices()"), 5)
        asked = sent_of(session, ("CMSG_TRADE_REQUEST",))
        send_chat(session, "/trade %s" % quoted("Inviter test"))
        noticed(session, text("game.deadCannot"), "/trade while dead")
        close_chat(session)
        if sent_of(session, ("CMSG_TRADE_REQUEST",)) != asked or trade_of(session) is not None:
            raise Failure("/trade while dead asked for a trade: %r" % trade_of(session))
        result.append("a trade request declined unseen and said once per player, a party invitation beside the card, /trade refused")

        # Without a party one tap respawns: the request goes out once, and the card goes with the map change.
        reboots = sent_of(session, ("CMSG_PLAYER_REBOOT",))["CMSG_PLAYER_REBOOT"]
        session.tap_control("deathRespawn")
        session.until("the respawn asked of the server", lambda: sent_of(
            session, ("CMSG_PLAYER_REBOOT",))["CMSG_PLAYER_REBOOT"] == reboots + 1, 3)
        if death_of(session)["asking"]:
            raise Failure("without a party the death card asked before respawning")
        # The server's answer is awaited: the button asks nothing more for a while, then can ask again.
        if not death_of(session)["waiting"]:
            raise Failure("the respawn asked, the death card does not wait for the answer: %r" % death_of(session))
        session.tap_control("deathRespawn")
        session.wait(0.3)
        if sent_of(session, ("CMSG_PLAYER_REBOOT",))["CMSG_PLAYER_REBOOT"] != reboots + 1:
            raise Failure("the respawn was asked twice within its wait")
        session.until("the respawn to be askable again", lambda: not death_of(session)["waiting"], RESPAWN_AGAIN + 1.5)
        session.wait(CARD_DEAF_S)
        session.tap_control("deathRespawn")
        session.until("the respawn asked again after its wait", lambda: sent_of(
            session, ("CMSG_PLAYER_REBOOT",))["CMSG_PLAYER_REBOOT"] == reboots + 2, 3)
        respawned("the respawn without a party")
        # A resurrection (a spell, an administrator) ends the death as well: the card goes.
        fed_death(session)
        feed(session, "SMSG_BEING_RESURRECT", {"block id": me["id"], "type": 0})
        session.until("the death card to go with a resurrection", lambda: not death_shown(session)
                      and session.read("state()")["canAct"] and not session.read("player()")["dead"], 3)

        # In a party the card asks first; "Wait" leaves it as it was.
        members = [(me["id"], me["name"], here, 0, 1), (base + 1, "Lead test", here, 1, 1), (base + 2, "Near test", here, 0, 1)]
        fed_party(session, "Fed party", members)
        session.until("the fed party", lambda: party_of(session)["name"] == "Fed party", 3)
        fed_death(session)
        session.wait(1.6)
        card_clear(session, "the death card under the party list")
        reboots = sent_of(session, ("CMSG_PLAYER_REBOOT",))["CMSG_PLAYER_REBOOT"]
        # A double tap on "Respawn": the question, not its answer. What takes the button's place under the
        # finger is "Wait", and the button that respawns takes no tap for a moment.
        point = session.read("controlPoint('deathRespawn')")
        session.tap(point, hold_ms=40)
        session.until("the death card to ask", lambda: death_of(session)["asking"], 3)
        box = session.read("controlBox('deathCancel')")
        if not box or abs(box["x"] - point["x"] + box["width"] / 2) > 2 or abs(box["y"] - point["y"] + box["height"] / 2) > 2:
            raise Failure("where \"Respawn\" was tapped the asking card has something else than \"Wait\": %r, %r" % (point, box))
        session.tap_control("deathCancel")
        session.until("the question taken back", lambda: not death_of(session)["asking"], 3)
        session.wait(CARD_DEAF_S)
        session.tap(point, hold_ms=40)
        session.tap(point, hold_ms=40)
        session.wait(0.4)
        if sent_of(session, ("CMSG_PLAYER_REBOOT",))["CMSG_PLAYER_REBOOT"] != reboots or not death_shown(session):
            raise Failure("a double tap on \"Respawn\" in a party respawned without the question being read")
        if not death_of(session)["asking"]:
            session.tap_control("deathRespawn")
        asked = session.until("the death card to ask before respawning in a party",
                              lambda: (lambda d: d["asking"] and d)(death_of(session)), 3)
        if asked["text"] != text("game.respawnAsk"):
            raise Failure("the death card asks %r" % asked["text"])
        # Right after the question shows, its "Respawn" takes no tap.
        session.tap_control("deathCancel")
        session.until("the question taken back", lambda: not death_of(session)["asking"], 3)
        session.wait(CARD_DEAF_S)
        session.tap_control("deathRespawn")
        session.until("the death card to ask again", lambda: death_of(session)["asking"], 3)
        session.tap_control("deathConfirm")
        session.wait(0.3)
        if sent_of(session, ("CMSG_PLAYER_REBOOT",))["CMSG_PLAYER_REBOOT"] != reboots or not death_of(session)["asking"]:
            raise Failure("the question's \"Respawn\" took a tap right after it showed")
        card_clear(session, "the death card asking")
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-death-card-asking.png")
        session.tap_control("deathCancel")
        session.until("the question taken back", lambda: not death_of(session)["asking"], 3)
        session.wait(0.4)
        if sent_of(session, ("CMSG_PLAYER_REBOOT",))["CMSG_PLAYER_REBOOT"] != reboots or not death_shown(session):
            raise Failure("the question of the death card, or its cancel, respawned the player")
        # Escape, with nothing else to close, takes the question back.
        session.wait(CARD_DEAF_S)
        session.tap_control("deathRespawn")
        session.until("the death card to ask again", lambda: death_of(session)["asking"], 3)
        press(session, "Escape")
        session.until("Escape to take the question back", lambda: not death_of(session)["asking"], 3)
        # Kicked while the card asks: the question goes, and the "Respawn" that comes where "Wait" was takes
        # no tap for a moment (a tap on its way to "Wait" must not respawn).
        session.wait(CARD_DEAF_S)
        session.tap_control("deathRespawn")
        session.until("the death card to ask again", lambda: death_of(session)["asking"], 3)
        wait_point = session.read("controlPoint('deathCancel')")
        feed(session, "SMSG_PARTY_LEAVE", {"account id": me["id"], "char name": me["name"], "flag": 0})
        session.until("the question to go with the party", lambda: not death_of(session)["asking"], 3, step=0.03)
        session.tap(wait_point, hold_ms=40)
        session.wait(0.4)
        if sent_of(session, ("CMSG_PLAYER_REBOOT",))["CMSG_PLAYER_REBOOT"] != reboots or not death_shown(session):
            raise Failure("a tap meant for \"Wait\" respawned the player once the party was gone")
        fed_party(session, "Fed party", members)
        session.until("the fed party again", lambda: party_of(session)["name"] == "Fed party", 3)
        session.wait(CARD_DEAF_S)
        session.tap_control("deathRespawn")
        session.until("the death card to ask again", lambda: death_of(session)["asking"], 3)
        session.wait(CARD_DEAF_S)
        session.tap_control("deathConfirm")
        session.until("the respawn asked of the server after the question", lambda: sent_of(
            session, ("CMSG_PLAYER_REBOOT",))["CMSG_PLAYER_REBOOT"] == reboots + 1, 3)
        respawned("the respawn in a party")
        if death_of(session)["asking"]:
            raise Failure("the death card still asks after the respawn")
        result.append("one tap respawned without a party, once per wait of %d s; a resurrection ended a death; in a party the card "
                      "asked first, also at a double tap, and Wait, Escape or a kick kept the player there" % RESPAWN_AGAIN)

        # A party member at HP 0 is marked dead in the party list and window, until its HP comes back.
        feed(session, "SMSG_PARTY_UPDATE_HP", {"account id": base + 1, "hp": 0, "max hp": 120})
        feed(session, "SMSG_PARTY_UPDATE_HP", {"account id": base + 2, "hp": 40, "max hp": 120})
        rows = session.until("the party list to mark the member dead", lambda: (lambda rows: rows.get("Lead test", {}).get("dead")
                             and rows)({row["name"]: row for row in party_of(session)["list"]["rows"]}), 3)
        if rows["Near test"]["dead"] or text("party.dead") not in session.read("controlText('partyRow:0')"):
            raise Failure("the party list shows %r, the dead member's row saying %r" % (rows, session.read("controlText('partyRow:0')")))
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-party-list-dead.png")
        clear_of_hud(session, ("partyList",), "the party list with a dead member")
        open_party_window(session, "partyList")
        listed = {row["name"]: row["dead"] for row in party_of(session)["window"]["members"]}
        if listed != {me["name"]: False, "Lead test": True, "Near test": False}:
            raise Failure("the party window marks dead %r" % listed)
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-party-window-dead.png")
        feed(session, "SMSG_PARTY_UPDATE_HP", {"account id": base + 1, "hp": 60, "max hp": 120})
        session.until("the party window to take the mark back", lambda: not any(
            row["dead"] for row in party_of(session)["window"]["members"]), 3)
        close_party_window(session)
        session.until("the party list to take the mark back", lambda: not any(
            row["dead"] for row in party_of(session)["list"]["rows"]), 3)
        # A member last told dead that is no longer so, out of sight, where nobody tells its HP: it moved (a
        # dead player does not), or it went to another map and came back.
        marked = lambda name: next(row["dead"] for row in party_of(session)["list"]["rows"] if row["name"] == name)
        feed(session, "SMSG_PARTY_UPDATE_COORDS", {"account id": base + 1, "x": me["x"] + 8, "y": me["y"]})
        feed(session, "SMSG_PARTY_UPDATE_HP", {"account id": base + 1, "hp": 0, "max hp": 120})
        session.until("the member marked dead again", lambda: marked("Lead test"), 3)
        feed(session, "SMSG_PARTY_UPDATE_COORDS", {"account id": base + 1, "x": me["x"] + 8, "y": me["y"]})
        session.wait(0.7)
        if not marked("Lead test"):
            raise Failure("the place of a dead member told again, the same, took its mark back")
        feed(session, "SMSG_PARTY_UPDATE_COORDS", {"account id": base + 1, "x": me["x"] + 9, "y": me["y"]})
        session.until("a member that moved to be dead no more", lambda: not marked("Lead test"), 3)
        feed(session, "SMSG_PARTY_UPDATE_HP", {"account id": base + 1, "hp": 0, "max hp": 120})
        session.until("the member marked dead again", lambda: marked("Lead test"), 3)
        fed_party(session, "Fed party", [m if m[0] != base + 1 else (base + 1, "Lead test", "elsewhere-1", 1, 1) for m in members])
        fed_party(session, "Fed party", members)
        session.wait(0.7)
        lead = next(m for m in party_of(session)["members"] if m["name"] == "Lead test")
        if marked("Lead test") or lead["hp"] is not None:
            raise Failure("a member back from another map is still told dead, with the HP of before: %r" % lead)
        # A member that dies in sight and goes out of sight before its HP is told: still dead, until it moves.
        feed(session, "SMSG_PLAYER_UPDATE_1", {"block id": base + 2, "species": 0, "speed": 150, "sex": 1, "hair style": 1,
                                               "hair color": 1, "gm bits": 0, "pos": pos1(me["x"] + 2, me["y"])})
        feed(session, "SMSG_BEING_NAME_RESPONSE", {"block id": base + 2, "char name": "Near test"})
        feed(session, "SMSG_BEING_REMOVE", {"block id": base + 2, "type": 1})
        session.until("the member seen dying marked dead", lambda: marked("Near test"), 3)
        feed(session, "SMSG_BEING_REMOVE", {"block id": base + 2, "type": 0})
        session.wait(0.7)
        if not marked("Near test"):
            raise Failure("a member seen dead is told alive once out of sight, its HP of 0 never told")
        feed(session, "SMSG_PARTY_UPDATE_COORDS", {"account id": base + 2, "x": me["x"] + 5, "y": me["y"]})
        session.until("the member that moved to be dead no more", lambda: not marked("Near test"), 3)
        box = session.read("controlBox('partyList')")
        feed(session, "SMSG_PARTY_UPDATE_HP", {"account id": base + 1, "hp": 0, "max hp": 120})
        feed(session, "SMSG_PARTY_UPDATE_HP", {"account id": base + 2, "hp": 40, "max hp": 120})
        feed(session, "SMSG_PARTY_UPDATE_HP", {"account id": base + 1, "hp": 60, "max hp": 120})
        session.wait(0.7)
        rows = [session.read("controlBox('partyRow:%d')" % n)["height"] for n in (0, 1)]
        feed(session, "SMSG_PARTY_UPDATE_HP", {"account id": base + 1, "hp": 0, "max hp": 120})
        session.until("the member marked dead", lambda: marked("Lead test"), 3)
        session.wait(0.6)
        dead_rows = [session.read("controlBox('partyRow:%d')" % n)["height"] for n in (0, 1)]
        if dead_rows != rows:
            raise Failure("the party list's rows are %r px tall with a dead member, %r without" % (dead_rows, rows))
        feed(session, "SMSG_PARTY_UPDATE_HP", {"account id": base + 1, "hp": 60, "max hp": 120})
        session.until("the mark taken back", lambda: not marked("Lead test"), 3)
        # The local player dead is marked in the party window too.
        fed_death(session)
        open_party_window(session, "partyList")
        own = next(row for row in party_of(session)["window"]["members"] if row["name"] == me["name"])
        if not own["dead"]:
            raise Failure("the party window does not mark the local player dead: %r" % own)
        close_party_window(session)
        result.append("the party list and window marked a member dead at HP 0, its row as tall as before, and no longer when its "
                      "HP came back, when it moved or came back from another map; one seen dying stayed marked out of sight")

        # A change of character the server refuses: back to the game with the death card, no overlay left.
        session.tap_control("settings")
        session.until("the settings window", lambda: window_open(session, "settings"), 4)
        session.tap_control("changeCharacter")
        session.until("the change of character under way", lambda: session.read("windows()")["overlay"], 3)
        feed(session, "SMSG_MAP_QUIT_RESPONSE", {"okay": 1})
        noticed(session, text("characters.notNow"), "a change of character refused while dead")
        if session.read("windows()")["overlay"] or not death_shown(session):
            raise Failure("after a change of character refused while dead: overlay %r, death card %r" % (
                session.read("windows()")["overlay"], death_shown(session)))
        # A lost connection: the overlay of the reconnection takes the card's place, and the player comes back
        # as the server has it, alive.
        feed(session, "SMSG_PARTY_LEAVE", {"account id": me["id"], "char name": me["name"], "flag": 0})
        session.js("window.webClient.loseMapPackets([], [])")
        session.js("window.webClient.dropConnection()")
        session.until("the lost connection to take the death card away", lambda: not death_shown(session)
                      and session.read("windows()")["overlay"], 5)
        back_in_game(session, "after a lost connection while dead")
        session.until("the game without a death card", lambda: not death_shown(session)
                      and not session.read("windows()")["overlay"] and session.read("state()")["canAct"], 5)
        result.append("a change of character refused left the card, a lost connection took it away")
        failed = False
    finally:
        if session.read("state()")["connected"]:
            if party_of(session)["name"] is not None:
                feed(session, "SMSG_PARTY_LEAVE", {"account id": me["id"], "char name": me["name"], "flag": 0})
            if session.read("player()")["dead"]:
                session.js("window.webClient.loseMapPackets(['CMSG_MAP_LOADED'], [])")
                session.js(alive)
                session.wait(0.5)
            session.js("window.webClient.loseMapPackets([], [])")
        try:
            close_chat(session)
            for close, name in (("closeBag", "bag"), ("closeParty", "party"), ("closeSettings", "settings"),
                                ("closeStatus", "status"), ("closeQuests", "quests")):
                if window_open(session, name):
                    session.tap_control(close)
        except (Failure, SystemExit, KeyError, TypeError):
            pass
        if failed:
            # The map changes fed took away the beings around, which only the lost connection at the end of
            # the step brings back: a step that failed before it enters the game anew, for the steps after it.
            try:
                load_page_again(session)
                login_slot(session)
                log_in(session, args.user, os.environ["SMOKE_PASSWORD"])
            except (Failure, SystemExit, KeyError, TypeError):
                pass
        if spell is not None:
            try:
                remove_spell_shortcut(session, spell)
                close_skills(session)
            except (Failure, SystemExit, KeyError, TypeError, ValueError):
                pass
        if added is not None:
            try:
                session.tap_control("bag")
                session.until("the bag", lambda: session.read("bag()")["open"], 4)
                index = next(i for i, e in enumerate(session.read("bag()")["items"]) if e["item"] == added)
                session.tap_control("bagItem:%d" % index)
                session.until("the bag's shortcut button", lambda: session.read("bag()")["shortcut"] == "remove", 3)
                session.tap_control("bagShortcut")
                session.tap_control("closeBag")
                session.until("the bag to close", lambda: not session.read("bag()")["open"], 4)
            except (Failure, SystemExit, KeyError, TypeError, StopIteration):
                pass
    now = session.read("player()")
    if session.read("state()")["map"] != here or (now["x"], now["y"]) != (me["x"], me["y"]):
        raise Failure("after the deaths fed the player is on %s at (%d, %d), not on %s at (%d, %d)" % (
            session.read("state()")["map"], now["x"], now["y"], here, me["x"], me["y"]))
    return "; ".join(result)


def step_dead_player(session, args):
    """What others see of a dead player: the second player, held dead by the first one's client through a
    death fed, keeps its name over the map, and the line it really says shows in a bubble right above where it
    lies, lower than over its head when standing; as a party member (fed) it is marked dead in the party list,
    and no longer once it is told alive again."""
    other = second_player(args)
    clear_windows(session)
    close_chat(session)
    no_party(session)
    me, them = session.read("player()"), other.read("player()")
    here = session.read("state()")["map"]
    seen = session.until("%s in sight" % them["name"], lambda: being(session, them["name"]), 8)
    look = lambda: being(session, them["name"])
    gap = lambda b: b["nameBox"]["y"] - (b["speechBox"]["y"] + b["speechBox"]["height"])
    before = settings(session)
    try:
        for name in ("names", "bubbles"):
            if not before.get(name):
                session.js("window.webClient.setSetting(%s, true)" % json.dumps(name))
        camera_at_rest(session)
        standing_line = "%s standing" % token()
        send_chat(other, standing_line)
        close_chat(other)
        standing = session.until("the bubble of the standing player", lambda: (lambda b: b and b["speechBox"]
                                 and b["nameBox"] and b["speech"] == standing_line and b)(look()), 6)
        feed(session, "SMSG_BEING_REMOVE", {"block id": seen["id"], "type": 1})
        fallen = session.until("the name of the dead player", lambda: (lambda b: b and b["dead"] and b["nameBox"] and b)(look()), 4)
        if fallen["nameColor"] != standing["nameColor"]:
            raise Failure("the dead player's name is drawn in %r, not in %r" % (fallen["nameColor"], standing["nameColor"]))
        dead_line = "%s lying" % token()
        send_chat(other, dead_line)
        close_chat(other)
        lying = session.until("the bubble of the dead player", lambda: (lambda b: b and b["speechBox"]
                              and b["nameBox"] and b["speech"] == dead_line and b)(look()), 6)
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-dead-player-bubble.png")
        if gap(lying) < 0 or gap(lying) >= gap(standing):
            raise Failure("the bubble of a dead player ends %d px above its name; of a standing one, %d px" % (
                gap(lying), gap(standing)))
        result = ["a dead player kept its name; its bubble ends %d px above it, %d px when standing" % (gap(lying), gap(standing))]
        # As a party member in sight it is marked dead by what is seen of it, whatever HP was last told.
        session.js("window.webClient.loseMapPackets(%s, [])" % json.dumps(PARTY_PACKETS))
        fed_party(session, "Fed party", [(me["id"], me["name"], here, 1, 1), (them["id"], them["name"], here, 0, 1)])
        feed(session, "SMSG_PARTY_UPDATE_HP", {"account id": them["id"], "hp": 50, "max hp": 100})
        row = session.until("the party list's row of the dead player", lambda: next(
            (r for r in party_of(session)["list"]["rows"] if r["name"] == them["name"] and r["dead"]), None), 4)
        feed(session, "SMSG_BEING_RESURRECT", {"block id": seen["id"], "type": 0})
        session.until("the player told alive again", lambda: not look()["dead"], 3)
        session.until("the party list to take the mark back", lambda: not any(
            r["dead"] for r in party_of(session)["list"]["rows"]), 3)
        result.append("in the party list it was marked dead while it lay (%r), not once alive again" % row["name"])
    finally:
        feed(session, "SMSG_BEING_RESURRECT", {"block id": seen["id"], "type": 0})
        if party_of(session)["name"] is not None:
            feed(session, "SMSG_PARTY_LEAVE", {"account id": me["id"], "char name": me["name"], "flag": 0})
        session.js("window.webClient.loseMapPackets([], [])")
        for name in ("names", "bubbles"):
            if settings(session).get(name) != before.get(name):
                session.js("window.webClient.setSetting(%s, %s)" % (json.dumps(name), json.dumps(bool(before.get(name)))))
        try:
            close_chat(session)
            close_chat(other)
        except (Failure, SystemExit, KeyError, TypeError):
            pass
    return "; ".join(result)


def name_heights(session):
    """The height on screen (CSS pixels) of every being's name drawn over the map."""
    return {b["name"]: b["nameBox"]["height"] for b in session.read("beings()") if b.get("nameBox")}


def step_screen_changes(session, args):
    """The screen changes while playing: the screen density changes (a window dragged to another monitor,
    the browser's zoom), the phone is turned, a desktop window is resized across sizes. Names over beings
    keep their size in points, and the map fills the screen at the new zoom."""
    shapes = [("phone, density 1", dict(PHONE, deviceScaleFactor=1)), ("phone, density 2", dict(PHONE, deviceScaleFactor=2)),
              ("phone turned", dict(PHONE, width=PHONE["height"], height=PHONE["width"])), ("phone", PHONE),
              ("desktop", DESKTOP), ("desktop, density 2", dict(DESKTOP, deviceScaleFactor=2)),
              ("small desktop window", dict(DESKTOP, width=800, height=600)), ("phone again", PHONE)]
    try:
        base = session.until("a name drawn over a being", lambda: name_heights(session), 3)
    except Failure:
        # Nobody named in view: walk to one of the test NPCs given.
        spec = next((s for s in (args.shopkeeper, args.summoner, args.npc, args.layered_npc) if s), None)
        if not spec:
            raise Skip("no named being in view and no NPC given to walk to")
        find_being(session, spec)
        base = session.until("a name drawn over a being", lambda: name_heights(session), 10)
    name, height = sorted(base.items())[0]
    seen = []
    try:
        for label, shape in shapes:
            session.cdp.call("Emulation.setDeviceMetricsOverride", **shape)
            # The screen settles within a few frames (the browser may hold its frames a moment after the
            # change): judge what is drawn once it has had 2 s and at least a few new frames.
            frames, deadline = session.read("state()")["frames"], time.time() + 2.0
            while True:
                session.wait(0.2)
                now = name_heights(session).get(name)
                view = session.read("view()")
                fits = abs(view["width"] - shape["width"] * shape["deviceScaleFactor"]) <= 2 and \
                    abs(view["height"] - shape["height"] * shape["deviceScaleFactor"]) <= 2
                right = now is not None and 0.75 * height <= now <= 1.33 * height and fits
                if (right and session.read("state()")["frames"] - frames >= 5) or time.time() > deadline:
                    break
            if now is None:
                raise Failure("%s: the name of %s is no longer drawn" % (label, name))
            if not 0.75 * height <= now <= 1.33 * height:
                raise Failure("%s: the name of %s is %.1f points high, it was %.1f" % (label, name, now, height))
            if not fits:
                raise Failure("%s: the map is drawn at %dx%d real pixels on a %dx%d screen" % (
                    label, view["width"], view["height"], shape["width"] * shape["deviceScaleFactor"],
                    shape["height"] * shape["deviceScaleFactor"]))
            seen.append("%s %.0f" % (label, now))
    finally:
        session.cdp.call("Emulation.setDeviceMetricsOverride", **PHONE)
        session.wait(0.5)
    return "the name of %s kept its size (%.0f points): %s" % (name, height, ", ".join(seen))


def token():
    return "".join(random.choice("bcdfghjklmnpqrstvwxz") for _ in range(6))


def announcer_npc(session, args):
    """The announcer NPC (--announcer) in view, or None if the server does not have it (its script not loaded)."""
    if not args.announcer:
        return None
    name, _, where = args.announcer.partition("@")
    if where:
        x, y = (int(n) for n in where.split(","))
        walk_next_to(session, {"x": x, "y": y}, reach=4)
    try:
        found = session.until("the being %r to come into view" % name, lambda: being(session, name), 4)
    except Failure:
        return None
    walk_next_to(session, found)
    return being(session, name) or found


def announce_through(session, npc, option):
    """Asks the announcer NPC for an announcement (option 0: with its name, 1: without one) and returns the
    announcement that came, as announcements() gives it."""
    before = {a["text"] for a in session.read("announcements()")}
    tap_being(session, npc["id"], lambda: len(session.read("dialog()")["buttons"]) >= 2, "the announcer's choice")
    session.tap_control("dialogButton:%d" % option)
    shown = session.until("the server's announcement on screen", lambda: [a for a in session.read("announcements()")
                                                                     if a["text"] not in before], 5, step=0.1)[0]
    close_dialog(session)
    return shown


def step_server_notices(session, args):
    """What the server tells every player. The message of the day (tmwAthena's free software line) is in the
    chat history once and never over the map. An announcement (an administrator's broadcast, a script's
    announce) stands apart from chat: its own kind in the history, with who announced it, and a moment on
    screen even with the chat closed, not in the chat log. The announcements come from the server, asked for
    to the announcer NPC (--announcer), one signed with its name and one without; while the server does not
    have that NPC, they are fed to the client as packets of the server (receivePacket) and the step says SKIP."""
    close_chat(session)
    lines = chat_lines(session)
    motd = [l for l in lines if l["kind"] == "messageOfTheDay"]
    if len(motd) != 1:
        raise Failure("the message of the day is %d times in the chat history: %r" % (
            len(motd), [l for l in lines if l["kind"] in ("server", "messageOfTheDay")]))
    if any(motd[0]["text"] in line for line in session.read("chat()")["log"]):
        raise Failure("the message of the day shows over the map")
    result = ["message of the day once in the history (%r), not over the map" % motd[0]["text"][:40]]
    npc = announcer_npc(session, args)
    for option, who in ((0, npc["name"] if npc else "Tester"), (1, None)):
        if npc:
            shown = announce_through(session, npc, option)
            said = shown["text"]
        else:
            said = "%s notice for everyone" % token()
            packet = "%s : %s" % (who, said) if who else said
            session.js("window.webClient.receivePacket('SMSG_GM_CHAT', {}, %s)" % json.dumps(packet))
            shown = session.until("the announcement on screen", lambda: [a for a in session.read("announcements()")
                                                                         if said in a["text"]], 3, step=0.1)[0]
        if (shown["from"] or None) != who:
            raise Failure("the announcement on screen says it comes from %r, not %r" % (shown["from"], who))
        line = next((l for l in reversed(chat_lines(session)) if l["kind"] == "announcement" and said in l["text"]), None)
        if not line or (line["kind"], line["speaker"] or None, line["text"]) != ("announcement", who, said):
            raise Failure("the announcement is in the history as %r" % line)
        if any(said in text for text in session.read("chat()")["log"]):
            raise Failure("the announcement also shows as an ordinary chat line over the map")
        box, card = session.read("controlBox('announcement')"), session.read("controlBox('status')")
        if not box or boxes_overlap(box, card):
            raise Failure("the announcement covers the player card or does not show: %r" % box)
    session.until("the announcement to leave the screen", lambda: not session.read("announcements()"), 16)
    open_chat(session)
    open_tab(session, "general")
    if not session.read("controlPoint('chatLine:%d')" % (len(shown_lines(session)) - 1)):
        raise Failure("the announcement cannot be seen in the chat history")
    close_chat(session)
    if not npc:
        raise Skip("%s; the announcer NPC %s is not in the game (the server must restart to load its script): "
                   "the two announcements were checked fed to the client instead of sent by the server"
                   % (result[0], args.announcer or "(no --announcer)"))
    result.append("two announcements sent by the server through %s (with and without who) shown on screen and "
                  "in the history as their own kind, not as chat, gone after a moment" % npc["name"])
    return "; ".join(result)


def chat_lines(session):
    return session.read("chat()")["lines"]


def open_chat(session):
    if not session.read("chat()")["open"]:
        session.tap_control("chat")
        session.until("the chat window", lambda: session.read("chat()")["open"], 4)
        session.wait(0.3)


def close_chat(session):
    if session.read("chat()")["open"]:
        session.tap_control("closeChat")
        session.until("the chat window to close", lambda: not session.read("chat()")["open"], 4)


def chat_tabs(session):
    return session.read("chat()")["tabs"]


def shown_lines(session):
    """The lines of the open chat tab, as drawn (in the order of chatLine:N)."""
    return session.read("chat()")["shown"]


def line_tab(line):
    return (line["tab"]["kind"], line["tab"]["name"])


def tab_index(session, kind, name=None):
    """The place of a chat tab in the strip (chatTab:N), or None when it is not there."""
    for index, tab in enumerate(chat_tabs(session)):
        if tab["kind"] == kind and (name is None or tab["name"].lower() == name.lower()):
            return index
    return None


def is_open_tab(session, kind, name=None):
    tab = session.read("chat()")["tab"]
    return tab["kind"] == kind and (name is None or tab["name"].lower() == name.lower())


def tap_tab(session, index, close=False):
    """Taps a chat tab (or its ✕), first bringing it into the strip's view as a finger swiping it would."""
    session.js("document.querySelectorAll('#chat-tabs .chat-tab')[%d].scrollIntoView({inline: 'nearest', block: 'nearest'})" % index)
    session.wait(0.2)
    session.tap_control(("chatTabClose:%d" if close else "chatTab:%d") % index)


def close_whisper_tabs(session):
    """Closes every whisper tab, by its ✕."""
    for tab in [t for t in chat_tabs(session) if t["kind"] == "whisper"]:
        close_tab(session, tab["name"])


def open_tab(session, kind, name=None):
    """Opens the chat window if needed and taps a chat tab; waits for it to be the open one."""
    open_chat(session)
    index = tab_index(session, kind, name)
    if index is None:
        raise Failure("there is no %s tab%s: %r" % (kind, " of %s" % name if name else "", chat_tabs(session)))
    if not is_open_tab(session, kind, name):
        tap_tab(session, index)
        session.until("the %s tab to open" % (name or kind), lambda: is_open_tab(session, kind, name), 3)


def close_tab(session, name):
    """Closes the whisper tab of a player with its ✕, if it is there."""
    index = tab_index(session, "whisper", name)
    if index is None:
        return
    open_chat(session)
    tap_tab(session, index, close=True)
    session.until("the tab of %s to close" % name, lambda: tab_index(session, "whisper", name) is None, 3)


CHAT_EVERY = 0.5


def send_chat(session, text):
    """Writes a line in the chat field and sends it, by touch and by keyboard: opens the chat if needed, taps
    the field, types, taps Send."""
    open_chat(session)
    session.tap_control("chatInput")
    session.until("the focus in the chat field", lambda: session.read("chat()")["typing"], 3, step=0.05)
    session.type(text)
    session.until("the typed text in the chat field", lambda: session.read("chat()")["input"] == text, 3, step=0.05)
    # The server takes one line of chat every 300 ms from a player (clif_check_packet_flood, rate 300 of 0x008c
    # and of 0x0096) and drops the rest without a word.
    since = time.time() - getattr(session, "last_chat", 0)
    if since < CHAT_EVERY:
        session.wait(CHAT_EVERY - since)
    session.tap_control("chatSend")
    session.last_chat = time.time()
    session.until("the chat field to empty", lambda: session.read("chat()")["input"] == "", 3, step=0.05)


def quoted(name):
    return '"%s"' % name if " " in name else name


def second_player(args):
    if not args.second:
        raise Skip("no second player given (--second-user)" if not args.second_user
                   else "the second player is not in the game: its step did not pass")
    return args.second


def step_second_player(session, args):
    """A second tab logs in with another account and walks up to the first player."""
    if not args.second_user:
        raise Skip("no second player given (--second-user)")
    if "SMOKE_SECOND_PASSWORD" not in os.environ:
        raise Failure("set the second account's password in the SMOKE_SECOND_PASSWORD environment variable")
    other = Session(args.cdp_port, args.url)
    args.second_session = other          # closed at the end even if this step fails
    step_page(other, args)
    login_slot(session)
    created = log_in(other, args.second_user, os.environ["SMOKE_SECOND_PASSWORD"],
                     args.second_character or args.second_user)
    in_view(other)
    here, there = session.read("state()"), other.read("state()")
    if here["map"] != there["map"]:
        raise Failure("the players are on different maps (%s and %s)" % (here["map"], there["map"]))
    first = session.read("player()")
    walk_next_to(other, {"x": first["x"], "y": first["y"], "name": first["name"]}, reach=2, taps=80)
    other.until("the second player to stop", lambda: not other.read("player()")["moving"], 6)
    args.second = other
    second = other.read("player()")
    return "%s %s as %s and walked to (%d, %d), next to %s" % (
        "created the account" if created else "logged in", args.second_user, second["name"], second["x"],
        second["y"], first["name"])


def step_players_meet(session, args):
    """What one player alone could never check: each sees the other, as a player, and sees the other sit."""
    other = second_player(args)
    pairs = ((session, other), (other, session))
    for watcher, watched in pairs:
        name = watched.read("player()")["name"]
        seen = watcher.until("%s to see %s" % (watcher.read("player()")["name"], name), lambda: being(watcher, name), 10)
        if seen["type"] != "player":
            raise Failure("%s is seen as a %s, not as a player" % (name, seen["type"]))
        if seen["id"] != watched.read("player()")["id"]:
            raise Failure("%s is seen with another id" % name)
    for watcher, watched in pairs:
        name = watched.read("player()")["name"]
        watched.until("%s to stand still" % name, lambda: not watched.read("player()")["moving"], 6)
        watched.tap_control("sit")
        watched.until("%s to sit" % name, lambda: watched.read("player()")["sitting"], 4)
        watcher.until("the other player to see %s sit" % name, lambda: being(watcher, name)["sitting"], 4)
        watched.wait(1.0)      # the server ignores a second sit/stand request that comes too soon
        watched.tap_control("sit")
        watcher.until("the other player to see %s stand up" % name, lambda: not being(watcher, name)["sitting"], 4)
    return "each sees the other as a player, sit down and stand up"


def step_chat(session, args):
    """A line of map chat: a bubble over the local player, a line in the history and, if there is a second
    player, both for that player too."""
    me = session.read("player()")
    before = len(chat_lines(session))
    # Longer than a bubble holds, so the cut and the wrapping are seen too.
    text = "%s %s" % (token(), " ".join("palabra%d" % n for n in range(1, 16)))
    send_chat(session, text)
    said = session.until("a bubble over the local player", lambda: session.read("player()")["speechBox"]
                         and session.read("player()"), 5, step=0.1)
    if not said["speech"].endswith("…") or not text.startswith(said["speech"][:-1].rstrip()):
        raise Failure("the bubble does not show the line cut with an ellipsis: %r" % said["speech"])
    box, feet = said["speechBox"], session.read("beingPoint(%d)" % me["id"])
    if not 1 <= len(box["lines"]) <= 4 or len(box["lines"]) < 2:
        raise Failure("a long line was not wrapped into 2 to 4 lines: %r" % box["lines"])
    if box["y"] + box["height"] > feet["y"] - 30 or box["x"] < 0 or box["x"] + box["width"] > 390 or box["y"] < 0:
        raise Failure("the bubble is not over the player's head, inside the screen: %r (the player is at %r)" % (box, feet))
    lines = chat_lines(session)
    mine = lines[-1] if len(lines) > before else None
    if not mine or (mine["kind"], mine["speaker"], mine["text"]) != ("local", me["name"], text):
        raise Failure("the line is not in the history as the local player's: %r" % mine)
    if session.read("chat()")["open"]:
        raise Failure("the chat window stayed open after a line said to everyone")
    result = "bubble of %d lines over %s, line in the history" % (len(box["lines"]), me["name"])
    if args.second:
        other = args.second
        heard = other.until("the second player to hear the line",
                            lambda: next((l for l in chat_lines(other) if l["text"] == text), None), 5)
        if (heard["kind"], heard["speaker"]) != ("player", me["name"]):
            raise Failure("the second player has the line as %r" % heard)
        if not (being(other, me["name"]) or {}).get("speechBox"):
            raise Failure("the second player sees no bubble over %s" % me["name"])
        result += "; the second player sees and hears it"
    close_chat(session)
    if not any(text in line for line in session.read("chat()")["log"]):
        raise Failure("with the chat closed, the line does not show over the map")
    # The history is still there when the chat is opened again.
    open_chat(session)
    shown = shown_lines(session)
    if shown[-1]["text"] != text or not session.read("controlPoint('chatLine:%d')" % (len(shown) - 1)):
        raise Failure("the history did not survive closing and reopening the chat")
    close_chat(session)
    return result


def step_whisper(session, args):
    """A whisper there and back: sent with /w, which leaves the tab open as it was; answered by touch from the
    whisperer's tab; a whisper to nobody refused."""
    other = second_player(args)
    me, them = session.read("player()")["name"], other.read("player()")["name"]
    for player in (session, other):
        close_whisper_tabs(player)       # those an earlier run left kept
    close_chat(other)
    sent = "%s secreto" % token()
    send_chat(session, "/w %s %s" % (quoted(them), sent))
    got = other.until("the whisper to arrive", lambda: next((l for l in chat_lines(other) if l["text"] == sent), None), 6)
    if (got["kind"], got["speaker"]) != ("whisper", me):
        raise Failure("the whisper arrived as %r" % got)
    mine = session.until("the server's answer to the whisper",
                         lambda: next((l for l in chat_lines(session) if l["text"] == sent and l["status"] != "sent"), None), 6)
    if (mine["kind"], mine["to"], mine["status"]) != ("whisperSent", them, "delivered"):
        raise Failure("the whisper sent is in the history as %r" % mine)
    if any(them in notice for notice in session.read("notices()")):
        raise Failure("a notice told that the whisper was delivered: %r" % session.read("notices()"))
    if not session.read("chat()")["open"]:
        raise Failure("the chat window closed after a whisper")
    for watcher, name in ((session, None), (other, me)):
        speech = (watcher.read("player()") if name is None else being(watcher, name))["speech"]
        if speech and sent in speech:
            raise Failure("the whisper shows as a bubble")
    if session.read("chat()")["recipient"] is not None or not is_open_tab(session, "general"):
        raise Failure("/w with a text changed the open tab, or who the next lines go to")
    if line_tab(mine) != ("whisper", them) or tab_index(session, "whisper", them) is None:
        raise Failure("the whisper sent is not in a tab of %s: %r, tabs %r" % (them, mine["tab"], chat_tabs(session)))
    # The answer, by touch: open the chat (1), tap the whisperer's tab (2); then only typing and Send are left.
    other.tap_control("chat")
    other.until("the second player's chat window", lambda: other.read("chat()")["open"], 4)
    other.wait(0.3)
    index = tab_index(other, "whisper", me)
    if index is None or not chat_tabs(other)[index]["unread"]:
        raise Failure("the whisper did not open a tab of %s marked unread: %r" % (me, chat_tabs(other)))
    tap_tab(other, index)
    other.until("the whisperer to become the recipient", lambda: other.read("chat()")["recipient"] == me, 4)
    other.tap_control("chatInput")
    other.until("the focus in the chat field", lambda: other.read("chat()")["typing"], 3, step=0.05)
    answer = "%s respuesta" % token()
    other.type(answer)
    other.until("the answer in the chat field", lambda: other.read("chat()")["input"] == answer, 3)
    other.tap_control("chatSend")
    back = session.until("the answer to arrive", lambda: next((l for l in chat_lines(session) if l["text"] == answer), None), 6)
    if (back["kind"], back["speaker"]) != ("whisper", them):
        raise Failure("the answer arrived as %r" % back)
    theirs = next(l for l in chat_lines(other) if l["text"] == answer)
    if (theirs["kind"], theirs["to"]) != ("whisperSent", me):
        raise Failure("the answer is in the second player's history as %r" % theirs)
    # Back to everyone with the general tab.
    open_tab(other, "general")
    if other.read("chat()")["recipient"] is not None:
        raise Failure("the general tab does not speak to everyone nearby")
    close_chat(other)
    # A whisper to nobody: the server says the recipient is not online.
    nobody = "nadie" + token()
    lost = "%s perdido" % token()
    session.wait(2.0)
    send_chat(session, "/w %s %s" % (nobody, lost))
    failed = session.until("the server's answer to a whisper to nobody",
                           lambda: next((l for l in chat_lines(session) if l["text"] == lost and l["status"] != "sent"), None), 6)
    if failed["status"] != "failed" or not any(nobody in notice for notice in session.read("notices()")):
        raise Failure("a whisper to a player who does not exist ended as %r, notices %r" % (failed, session.read("notices()")))
    close_tab(session, nobody)
    for player, name in ((session, them), (other, me)):
        close_tab(player, name)
        close_chat(player)
    return "/w %s arrived and was delivered, in a tab of its own; answered from the whisperer's tab; a whisper to nobody was refused" % quoted(them)


def step_who(session, args):
    """Who is online: with /who and with the button in the chat window."""
    me = session.read("player()")["name"]
    expected = [me] + ([args.second.read("player()")["name"]] if args.second else [])
    listed = lambda: session.read("chat()")["online"]
    send_chat(session, "/who")
    names = [p["name"] for p in session.until("the answer to /who", listed, 6)]
    if any(name not in names for name in expected):
        raise Failure("/who lists %r, without %r" % (names, expected))
    session.tap_control("closeChatOnline")
    session.until("the online list to close", lambda: listed() is None, 4)
    session.tap_control("chatWho")
    names = [p["name"] for p in session.until("the online list, by touch", listed, 6)]
    result = "/who and the button list %d online: %s" % (len(names), ", ".join(names))
    if args.second:
        # Tapping a name opens that player's tab; the general tab goes back to everyone.
        session.tap_control("onlinePlayer:%d" % names.index(expected[1]))
        session.until("the tapped player's tab to open", lambda: is_open_tab(session, "whisper", expected[1]), 4)
        if listed() is not None or session.read("chat()")["recipient"] != expected[1]:
            raise Failure("after choosing a player the list still shows, or the recipient is %r" % session.read("chat()")["recipient"])
        close_tab(session, expected[1])
        if not is_open_tab(session, "general") or session.read("chat()")["recipient"] is not None:
            raise Failure("closing the open whisper tab did not go back to the general tab")
        result += "; tapping a name opens that player's tab"
    else:
        session.tap_control("closeChatOnline")
    close_chat(session)
    return result


def step_commands(session, args):
    """An unknown command gives a notice and sends nothing; /help and /clear work on the history alone."""
    command = "/" + token()
    open_chat(session)
    sent, lines = session.read("packetsSent()"), len(chat_lines(session))
    send_chat(session, command + " hello")
    session.until("a notice about the unknown command",
                  lambda: any(command in notice for notice in session.read("notices()")), 3, step=0.1)
    session.wait(0.5)
    if len(chat_lines(session)) != lines:
        raise Failure("the unknown command left a line in the history")
    # What the client sends on its own all the time (heartbeat, asking the name of a being that comes into
    # view) does not count.
    after = session.read("packetsSent()")
    more = sorted(name for name in after if after[name] != sent.get(name, 0)
                  and name not in ("CMSG_MAP_PING", "CMSG_NAME_REQUEST"))
    if more:
        raise Failure("the unknown command sent something to the server: %s" % ", ".join(more))
    if args.second and any(command in l["text"] for l in chat_lines(args.second)):
        raise Failure("the unknown command reached the second player as chat")
    before = len(chat_lines(session))
    send_chat(session, "/help")
    helped = session.until("the help in the history", lambda: len(chat_lines(session)) > before and chat_lines(session)[before:], 3)
    if any(l["kind"] != "info" for l in helped) or not all(any(c in l["text"] for l in helped) for c in ("/w", "/who", "/me", "/ignore", "/unignore", "/clear", "/help")):
        raise Failure("/help did not list the commands: %r" % helped)
    send_chat(session, "/clear")
    session.until("the open tab to empty", lambda: not shown_lines(session)
                  and not [l for l in chat_lines(session) if line_tab(l) == ("general", "")], 3)
    leftover = session.read("untranslated()")
    if leftover:
        raise Failure("untranslated text in the chat: %s" % ", ".join(leftover[:5]))
    close_chat(session)
    return "%s gave a notice and sent nothing; /help listed %d lines; /clear emptied the open tab" % (command, len(helped))


def chat_fits(session, what):
    """The chat window is inside the screen with its tab strip in one row, and its controls and the open tab on
    top and inside it."""
    width, height = session.js("innerWidth"), session.js("innerHeight")
    box = session.read("controlBox('chatWindow')")
    if not box or box["x"] < -0.5 or box["y"] < -0.5 or box["x"] + box["width"] > width + 0.5 or box["y"] + box["height"] > height + 0.5:
        raise Failure("%s: the chat window is not inside the screen: %r in %d x %d" % (what, box, width, height))
    strip = session.read("controlBox('chatTabs')")
    if not strip or strip["height"] > 64:
        raise Failure("%s: the tab strip is not one row: %r" % (what, strip))
    opened = next(i for i, tab in enumerate(chat_tabs(session)) if tab["open"])
    for control in ("chatInput", "chatSend", "closeChat", "chatWho", "chatTab:%d" % opened):
        there = session.read("controlBox(%s)" % json.dumps(control))
        if not there or not session.read("controlOnTop(%s)" % json.dumps(control)):
            raise Failure("%s: the chat's %s does not show on top: %r" % (what, control, there))
        if there["x"] < box["x"] - 0.5 or there["x"] + there["width"] > box["x"] + box["width"] + 0.5:
            raise Failure("%s: the chat's %s sticks out of the window: %r in %r" % (what, control, there, box))


def three_screens(session, args, check, shot):
    """Runs check(what) on a phone, a phone held sideways and a computer's screen, with a screenshot of each."""
    check("a phone")
    if args.screenshots:
        session.screenshot(args.screenshots / ("phone-%s.png" % shot))
    sideways = dict(PHONE, width=PHONE["height"], height=PHONE["width"])
    session.cdp.call("Emulation.setDeviceMetricsOverride", **sideways)
    try:
        session.until("the screen turned", lambda: session.js("innerWidth") == sideways["width"], 3)
        session.frames(3)
        check("a phone held sideways")
        if args.screenshots:
            session.screenshot(args.screenshots / ("sideways-%s.png" % shot))
    finally:
        session.cdp.call("Emulation.setDeviceMetricsOverride", **PHONE)
        session.until("the screen turned back", lambda: session.js("innerWidth") == PHONE["width"], 3)
        session.frames(3)
    session.desktop(True)
    try:
        session.frames(3)
        check("a computer")
        if args.screenshots:
            session.screenshot(args.screenshots / ("desktop-%s.png" % shot))
    finally:
        session.desktop(False)


def step_chat_tabs(session, args):
    """Chat tabs, as the Mana client's: a whisper goes to its partner's tab only and marks it, and the chat log
    over the map still shows it; the open tab decides the recipient; a line said nearby goes to the general tab
    and marks it; a line of a player tapped opens its tab; [ and ] go through the tabs outside a text field, and
    open the chat; ✕ closes a whisper tab with its lines and the next whisper opens it again; many tabs with long
    names scroll sideways at a phone's width, and the window fits the three screens; the whisper tabs and their
    lines come back after the page is loaded again, for their own account only."""
    other = second_player(args)
    me, them = session.read("player()")["name"], other.read("player()")["name"]
    for player in (session, other):
        clear_windows(player)
        close_whisper_tabs(player)       # those an earlier run left kept
        close_chat(player)
    result = []
    # 1. A whisper that arrives with the chat closed: over the map, and in the whisperer's tab only, marked.
    first = "%s a tu pestaña" % token()
    send_chat(other, "/w %s %s" % (quoted(me), first))
    got = session.until("the whisper", lambda: next((l for l in chat_lines(session) if l["text"] == first), None), 6)
    if line_tab(got) != ("whisper", them):
        raise Failure("the whisper went to the tab %r, not to %s's" % (got["tab"], them))
    if not any(first in text for text in session.read("chat()")["log"]):
        raise Failure("with the chat closed, the whisper does not show over the map")
    open_chat(session)
    if not is_open_tab(session, "general"):
        raise Failure("a whisper that arrived changed the open tab to %r" % session.read("chat()")["tab"])
    if tab_index(session, "whisper", them) is None:
        raise Failure("the whisper opened no tab of %s: %r" % (them, chat_tabs(session)))
    if not chat_tabs(session)[tab_index(session, "whisper", them)]["unread"] or chat_tabs(session)[0]["unread"]:
        raise Failure("the whisper marked the tabs as %r" % chat_tabs(session))
    if any(l["text"] == first for l in shown_lines(session)):
        raise Failure("the whisper shows in the general tab too")
    mine = next(l for l in chat_lines(other) if l["text"] == first)
    there = tab_index(other, "whisper", me)
    if line_tab(mine) != ("whisper", me) or there is None or chat_tabs(other)[there]["unread"] \
            or not is_open_tab(other, "general"):
        raise Failure("for the whisperer the whisper sent is in %r, its tabs %r" % (mine["tab"], chat_tabs(other)))
    if args.screenshots:
        session.screenshot(args.screenshots / "phone-chat-tabs-unread.png")
    result.append("a whisper over the map and in %s's tab only, marked; the whisperer's own tab not marked" % them)

    # 2. The open tab decides the recipient: a line typed in the whisper tab is a whisper to that player.
    open_tab(session, "whisper", them)
    if chat_tabs(session)[tab_index(session, "whisper", them)]["unread"] or session.read("chat()")["recipient"] != them:
        raise Failure("the whisper tab opened still marked, or it does not whisper to %s" % them)
    if not any(l["text"] == first for l in shown_lines(session)):
        raise Failure("the whisper tab does not show the whisper")
    sent = session.read("packetsSent()")
    answer = "%s desde la pestaña" % token()
    send_chat(session, answer)
    back = other.until("the answer", lambda: next((l for l in chat_lines(other) if l["text"] == answer), None), 6)
    after = session.read("packetsSent()")
    counts = [after.get(name, 0) - sent.get(name, 0) for name in ("CMSG_CHAT_WHISPER", "CMSG_CHAT_MESSAGE")]
    if (back["kind"], line_tab(back)) != ("whisper", ("whisper", me)) or counts != [1, 0]:
        raise Failure("a line typed in the whisper tab arrived as %r, and went as %r whispers and map lines" % (back, counts))
    if not session.read("chat()")["open"]:
        raise Failure("the chat closed after a line of the whisper tab")
    if not chat_tabs(other)[tab_index(other, "whisper", me)]["unread"]:
        raise Failure("the answer did not mark the whisperer's tab, while its general tab is open: %r" % chat_tabs(other))
    # What a command answers goes to the tab it was typed in, and opens no tab of its own.
    tabs = [(tab["kind"], tab["name"]) for tab in chat_tabs(session)]
    before = len(chat_lines(session))
    send_chat(session, "/help")
    helped = session.until("the help", lambda: [l for l in chat_lines(session)[before:] if l["kind"] == "info"], 3)
    session.wait(0.3)
    if [(tab["kind"], tab["name"]) for tab in chat_tabs(session)] != tabs or any(not tab["name"] for tab in chat_tabs(session) if tab["kind"] == "whisper"):
        raise Failure("/help typed in a whisper tab changed the tabs from %r to %r" % (tabs, chat_tabs(session)))
    if any(line_tab(l) != ("whisper", them) for l in helped) or session.read("chat()")["recipient"] != them:
        raise Failure("/help in %s's tab answered in %r, and the tab now whispers to %r" % (
            them, sorted({line_tab(l) for l in helped}), session.read("chat()")["recipient"]))
    result.append("a line typed in the whisper tab went as a whisper; /help answered there and opened no tab")

    # 3. A line said nearby goes to the general tab, which it marks while another tab is open; a line of a
    # player tapped there opens that player's tab.
    nearby = "%s para todos" % token()
    send_chat(other, nearby)
    heard = session.until("the line said nearby", lambda: next((l for l in chat_lines(session) if l["text"] == nearby), None), 6)
    if line_tab(heard) != ("general", "") or not chat_tabs(session)[0]["unread"] \
            or any(l["text"] == nearby for l in shown_lines(session)):
        raise Failure("a line said nearby, with a whisper tab open, went to %r; tabs %r" % (heard["tab"], chat_tabs(session)))
    open_tab(session, "general")
    if chat_tabs(session)[0]["unread"] or session.read("chat()")["recipient"] is not None:
        raise Failure("the general tab opened still marked, or it does not speak to everyone nearby")
    index = max(i for i, l in enumerate(shown_lines(session)) if l["text"] == nearby)
    session.tap_control("chatLine:%d" % index)
    session.until("the tab of the player whose line was tapped", lambda: is_open_tab(session, "whisper", them), 3)
    result.append("a line said nearby marked the general tab; its line tapped opened %s's tab" % them)

    # 4. Keys: [ and ] go to the tab before and after, going round, outside a text field only; with the chat
    # closed they open it on that tab.
    session.desktop(True)
    try:
        session.js("document.activeElement && document.activeElement.blur()")
        order = [(tab["kind"], tab["name"].lower()) for tab in chat_tabs(session)]
        at = order.index(("whisper", them.lower()))
        opened = lambda: (lambda tab: (tab["kind"], tab["name"].lower()))(session.read("chat()")["tab"])
        for key, by in (("]", 1), ("[", -1), ("[", -1), ("]", 1)):
            wanted = order[(order.index(opened()) + by) % len(order)]
            press(session, key)
            session.until("%s to open the tab %r" % (key, wanted), lambda: opened() == wanted, 2)
        if opened() != order[at]:
            raise Failure("going round with [ and ] ended on %r, not %r" % (opened(), order[at]))
        session.click(session.read("controlPoint('chatInput')"))
        session.until("the focus in the chat field", lambda: session.read("chat()")["typing"], 2)
        session.js("window.webClient.setChatInput('a')")
        type_key(session, "]")
        session.wait(0.3)
        if opened() != order[at] or not session.read("chat()")["input"].endswith("]"):
            raise Failure("] typed in the chat field changed the tab, or was not typed: %r" % session.read("chat()")["input"])
        session.js("window.webClient.setChatInput('')")
        session.js("document.activeElement.blur()")
        # On a German Mac ] is Alt + 6, an emote's chord here: the tab key wins and no emote goes.
        emotes = session.read("packetsSent()").get("CMSG_PLAYER_EMOTE", 0)
        if not cancels(session, "]", "Digit6", altKey=True):
            raise Failure("] typed with Alt (a German Mac) was left to the browser")
        session.until("] typed with Alt to change the tab", lambda: opened() == order[(at + 1) % len(order)], 2)
        if session.read("packetsSent()").get("CMSG_PLAYER_EMOTE", 0) != emotes:
            raise Failure("] typed with Alt (a German Mac) also sent an emote")
        cancels(session, "[", "Digit5", altKey=True)
        session.until("[ typed with Alt to go back", lambda: opened() == order[at], 2)
        press(session, "Escape")
        session.until("Escape to close the chat", lambda: not session.read("chat()")["open"], 2)
        press(session, "]")
        session.until("] to open the chat", lambda: session.read("chat()")["open"], 2)
        if opened() != order[(at + 1) % len(order)] or session.read("chat()")["typing"]:
            raise Failure("] with the chat closed opened it on %r (focus in the field: %r)" % (opened(), session.read("chat()")["typing"]))
        press(session, "Escape")
        session.until("Escape to close the chat", lambda: not session.read("chat()")["open"], 2)
    finally:
        session.desktop(False)
    result.append("[ and ] went round %d tabs, not from the field, and opened the chat" % len(order))

    # 5. The ✕ of a whisper tab closes it, with its lines; the next whisper from that player opens it again.
    open_tab(session, "whisper", them)
    held = "%s para ti solo" % token()
    session.js("window.webClient.setChatInput(%s)" % json.dumps(held))
    close_tab(session, them)
    if not is_open_tab(session, "general") or any(line_tab(l) == ("whisper", them) for l in chat_lines(session)):
        raise Failure("closing the open whisper tab left %r open, or its lines" % session.read("chat()")["tab"])
    # The line being written to that player is held once, not said to everyone nearby.
    said = session.read("packetsSent()").get("CMSG_CHAT_MESSAGE", 0)
    session.wait(CHAT_EVERY)
    session.tap_control("chatSend")
    chat_noted(session, session.read("text('chat.tabClosedHeld')"), "a line of a whisper tab closed")
    session.wait(0.5)
    if session.read("chat()")["input"] != held or session.read("packetsSent()").get("CMSG_CHAT_MESSAGE", 0) != said:
        raise Failure("a line written in a whisper tab closed was sent to everyone, or left the field")
    # The note stays by the field, longer than a notice lasts, until the player types.
    session.wait(NOTICE_SECONDS + 1)
    if session.read("chat()")["note"] != session.read("text('chat.tabClosedHeld')"):
        raise Failure("the chat note went by itself: %r" % session.read("chat()")["note"])
    session.tap_control("chatInput")
    session.until("the focus in the chat field", lambda: session.read("chat()")["typing"], 2)
    session.type("!")
    session.until("typing to take the chat note away", lambda: not session.read("chat()")["note"], 2)
    session.js("window.webClient.setChatInput('')")
    session.js("document.activeElement.blur()")
    again = "%s otra vez" % token()
    open_tab(other, "whisper", me)
    send_chat(other, again)
    session.until("the whisper to open the tab again", lambda: tab_index(session, "whisper", them) is not None, 6)
    tab = chat_tabs(session)[tab_index(session, "whisper", them)]
    kept = [l["text"] for l in chat_lines(session) if line_tab(l) == ("whisper", them)]
    if not tab["unread"] or kept != [again]:
        raise Failure("the tab opened again is %r with the lines %r" % (tab, kept))
    result.append("✕ closed the tab and its lines; the next whisper opened it again, marked")

    # 6. Many tabs with long names: the strip scrolls sideways at a phone's width, the open tab in view; the
    # chat window fits the three screens.
    names = ["Un nombre muy largo %02d" % n for n in range(1, 5)] + ["General"]
    for name in names:
        send_chat(session, "/w %s" % quoted(name))
        session.until("/w %s alone to open its tab" % name, lambda: is_open_tab(session, "whisper", name), 3)
    strip = session.read("chat()")["strip"]
    if strip["scrollWidth"] <= strip["clientWidth"] + 1:
        raise Failure("with %d tabs of long names the strip does not scroll sideways: %r" % (len(chat_tabs(session)), strip))
    if not chat_tabs(session)[tab_index(session, "whisper", names[-1])]["inView"]:
        raise Failure("the tab just opened is out of the strip's view: %r" % chat_tabs(session))
    marks = [(tab["kind"], tab["mark"]) for tab in chat_tabs(session)]
    if any(mark != (kind == "whisper") for kind, mark in marks):
        raise Failure("the whisper tabs (one of a player named General) are not all marked, or another tab is: %r" % marks)
    if not strip["unreadLeft"] or strip["unreadRight"] or chat_tabs(session)[tab_index(session, "whisper", them)]["inView"]:
        raise Failure("the marked tab of %s, out of view on the left, does not mark that edge only: %r" % (them, strip))
    three_screens(session, args, lambda what: chat_fits(session, what), "chat-tabs")
    for name in names:
        close_tab(session, name)
    result.append("%d tabs of long names scrolled sideways; the chat window fits a phone, sideways and a computer" % (len(names) + 2))

    # 7. Kept on the device: the second player's page loaded again brings back its tab of the first player with
    # its lines, not marked; a tab the first player has, of a whisper to nobody, never shows for the second.
    nobody = "nadie" + token()
    send_chat(session, "/w %s %s" % (nobody, "hola"))
    session.until("the whisper to nobody refused", lambda: next((l for l in chat_lines(session)
                  if line_tab(l) == ("whisper", nobody) and l["status"] == "failed"), None), 6)
    if not any(tab["name"] == nobody for tab in session.read("keptWhispers()")):
        raise Failure("the tab of the whisper to nobody is not kept: %r" % session.read("keptWhispers()"))
    lines = [l["text"] for l in chat_lines(other) if line_tab(l) == ("whisper", me)]
    load_page_again(other)
    login_slot(other)
    log_in(other, args.second_user, os.environ["SMOKE_SECOND_PASSWORD"])
    in_view(other)
    open_chat(other)
    tabs = [(tab["kind"], tab["name"]) for tab in chat_tabs(other)]
    if ("whisper", me) not in tabs or any(name == nobody for _, name in tabs):
        raise Failure("after loading the page again the second player's tabs are %r" % tabs)
    restored = [l["text"] for l in chat_lines(other) if line_tab(l) == ("whisper", me)]
    if restored != lines or any(tab["unread"] for tab in chat_tabs(other)):
        raise Failure("the tab of %s came back with %r (it had %r), marked: %r" % (me, restored, lines, chat_tabs(other)))
    result.append("the second player's tab came back with its %d lines after a reload; the first player's tab of %s did not" % (len(lines), nobody))
    # The setting "Keep whispers on this device": off, the account's kept whispers leave the device; on, they are
    # kept again.
    stored = lambda: session.js("Object.keys(localStorage).filter((k) => k.startsWith('whispers:') && k.endsWith(':%s')).length" % args.user)
    session.js("window.webClient.setSetting('keepWhispers', false)")
    if stored() or session.read("keptWhispers()"):
        raise Failure("with the setting off the account's whispers are still kept")
    session.js("window.webClient.setSetting('keepWhispers', true)")
    if not stored() or not any(tab["name"] == nobody for tab in session.read("keptWhispers()")):
        raise Failure("with the setting on again the account's whisper tabs are not kept")
    result.append("the setting off took the kept whispers off the device, on kept them again")
    # 8. Storage that throws (blocked, full): whispers still arrive and go, in their tab.
    session.js("window.smokeStorage = [Storage.prototype.setItem, Storage.prototype.getItem];"
               "Storage.prototype.setItem = Storage.prototype.getItem = function () { throw new DOMException('no', 'QuotaExceededError'); }")
    try:
        blocked = "%s sin almacenamiento" % token()
        open_tab(other, "whisper", me)
        send_chat(other, blocked)
        session.until("a whisper with the storage blocked", lambda: any(l["text"] == blocked and line_tab(l) == ("whisper", them)
                                                                       for l in chat_lines(session)), 6)
        open_tab(session, "whisper", them)
        reply = "%s igual responde" % token()
        send_chat(session, reply)
        other.until("the answer with the storage blocked", lambda: any(l["text"] == reply for l in chat_lines(other)), 6)
        session.read("keptWhispers()")              # a write tried meanwhile
        if session.read("errors()"):
            raise Failure("storage that throws gave JavaScript errors: %r" % session.read("errors()")[:3])
    finally:
        session.js("[Storage.prototype.setItem, Storage.prototype.getItem] = window.smokeStorage")
    result.append("with the storage throwing, a whisper came and went in its tab")
    for player, names in ((session, (nobody, them)), (other, (me,))):
        for name in names:
            close_tab(player, name)
        close_chat(player)
    if any(tab["name"] in (nobody, them) for tab in session.read("keptWhispers()")):
        raise Failure("closed tabs are still kept: %r" % session.read("keptWhispers()"))
    return "; ".join(result)


def chat_link_index(session, target, text=None):
    """The place (chatLink:N) of the first link to `target` among the lines of the open tab (in the line with
    that text, if given), or None."""
    n = 0
    for line in shown_lines(session):
        for link in line["links"]:
            if link["target"] == target and (text is None or line["text"] == text):
                return n
            n += 1
    return None


def tap_link(session, index):
    """Taps the link chatLink:N, scrolled into the history's view first, as a finger would find it."""
    session.js("document.querySelectorAll('#chat-history .text-link')[%d].scrollIntoView({block: 'nearest'})" % index)
    session.wait(0.2)
    session.tap_control("chatLink:%d" % index)


def item_card(session):
    return session.read("itemCard()")


def close_item_card(session):
    if item_card(session)["open"]:
        session.tap_control("closeItemCard")
        session.until("the item card to close", lambda: not item_card(session)["open"], 3)


def card_fits(session, what):
    """The item card is inside the screen, its ✕ on top, nothing of it cut off."""
    width, height = session.js("innerWidth"), session.js("innerHeight")
    box = session.read("controlBox('itemCard')")
    if not box or box["x"] < -0.5 or box["y"] < -0.5 or box["x"] + box["width"] > width + 0.5 or box["y"] + box["height"] > height + 0.5:
        raise Failure("%s: the item card is not inside the screen: %r in %d x %d" % (what, box, width, height))
    if not session.read("controlOnTop('closeItemCard')"):
        raise Failure("%s: the item card's ✕ is not on top" % what)


def step_item_links(session, args):
    """Item links, as the Mana client's: [Name] typed becomes a link to the item of that name when the line is
    sent (in any case, with the label as typed; an unknown name stays as written), through the server to the
    other player, whose tap on it opens the item card, to read only; a whisper carries links too; the bag's "Show
    in chat" writes [Name] in the field; a line too long for the chat once its links are in is not sent and stays
    in the field. Text codes are painted in chat lines; a monster link opens the monster card; the links of a
    dialog and of a quest's text open the item card too; the card fits the three screens, with long texts."""
    other = second_player(args)
    me, them = session.read("player()")["name"], other.read("player()")["name"]
    carried = next((i for i in session.read("inventory()") if i["name"]), None)
    if not carried:
        raise Failure("the character carries nothing an item link could stand for")
    item, name = carried["item"], carried["name"]
    for player in (session, other):
        clear_windows(player)
        open_tab(player, "general")
        close_chat(player)
    result = []
    # 1. [Name] typed, in another case, becomes a link with the label as typed; an unknown [name] stays text.
    typed_name = name.lower() if name.lower() != name else name.upper()
    unknown = "nada%s" % token()
    said = "%s mira [%s] y [%s]" % (token(), typed_name, unknown)
    send_chat(session, said)
    heard = other.until("the line with a link", lambda: next((l for l in chat_lines(other) if l["text"] == said), None), 6)
    wanted = [{"target": str(item), "label": typed_name}]
    if heard["links"] != wanted:
        raise Failure("[%s] typed reached the other player as the links %r, not %r" % (typed_name, heard["links"], wanted))
    own = next(l for l in chat_lines(session) if l["text"] == said)
    if own["links"] != wanted:
        raise Failure("the line said has the links %r" % own["links"])
    result.append("[%s] went as a link to item %d, [%s] as written" % (typed_name, item, unknown))

    # 2. Tapping the link opens the item card: to read only, with the bag's facts; the tab stays.
    open_tab(other, "general")
    index = chat_link_index(other, str(item), said)
    if index is None:
        raise Failure("the line with a link shows no link to tap: %r" % [l for l in shown_lines(other) if l["text"] == said])
    drawn = next(l for l in shown_lines(other) if l["text"] == said)["links"]
    if drawn != wanted:
        raise Failure("the line with a link draws the links %r, not %r" % (drawn, wanted))
    tap_link(other, index)
    card = other.until("the item card with its icon", lambda: (lambda c: c["open"] and c["icon"] and c)(item_card(other)), 3)
    if (card["kind"], card["id"], card["name"]) != ("item", item, name) or card["buttons"]:
        raise Failure("the link opened the card %r" % card)
    if card["facts"] != other.read("itemFacts(%d)" % item) or not card["icon"]:
        raise Failure("the item card shows the facts %r and an icon %r" % (card["facts"], card["icon"]))
    if not is_open_tab(other, "general"):
        raise Failure("tapping a link in a line also opened the tab %r" % other.read("chat()")["tab"])
    card_fits(other, "a phone")
    # Escape with the focus in the chat field closes the card first, and leaves the chat open.
    other.tap_control("chatInput")
    other.until("the focus in the chat field", lambda: other.read("chat()")["typing"], 3, step=0.05)
    press(other, "Escape")
    other.until("Escape to close the item card", lambda: not item_card(other)["open"], 2)
    if not other.read("chat()")["open"]:
        raise Failure("Escape in the chat field with the item card open closed the chat too")
    result.append("its tap opened the item card of %r, read only; Escape from the field closed the card only" % name)

    # 3. A whisper carries a link too: /w converts it before it goes.
    whispered = "%s y esto [%s]" % (token(), name)
    send_chat(session, "/w %s %s" % (quoted(them), whispered))
    got = other.until("the whisper with a link", lambda: next((l for l in chat_lines(other) if l["text"] == whispered), None), 6)
    if got["kind"] != "whisper" or got["links"] != [{"target": str(item), "label": name}]:
        raise Failure("the whisper with [%s] arrived as %r" % (name, got))
    open_tab(other, "whisper", me)
    drawn = next(l for l in shown_lines(other) if l["text"] == whispered)["links"]
    if drawn != [{"target": str(item), "label": name}]:
        raise Failure("the whisper with a link draws the links %r" % drawn)
    close_tab(other, me)
    close_chat(other)
    close_tab(session, them)
    close_chat(session)

    # 4. The bag's "Show in chat": the chat opens with [Name] in the field, which goes as a link.
    select_in_bag(session, item)
    session.tap_control("bagShowInChat")
    session.until("the chat with the item in its field", lambda: session.read("chat()")["open"]
                  and session.read("chat()")["input"] == "[%s] " % name, 3)
    if session.read("windows()")["bag"] or not session.read("chat()")["typing"]:
        raise Failure("Show in chat left the bag open, or the focus out of the field")
    shown = "%s ahí" % token()
    session.type(shown)
    session.tap_control("chatSend")
    got = other.until("the line from the bag", lambda: next((l for l in chat_lines(other) if l["text"] == "[%s] %s" % (name, shown)), None), 6)
    if got["links"] != [{"target": str(item), "label": name}]:
        raise Failure("the line from Show in chat arrived with the links %r" % got["links"])
    result.append("the bag's Show in chat wrote [%s] in the field and it went as a link" % name)

    # 5. A line too long for the chat once its links are in: not sent, said, kept in the field.
    open_chat(session)
    long = "x" * (200 - len(name) - 3) + " [%s]" % name
    session.js("window.webClient.setChatInput(%s)" % json.dumps(long))
    before = session.read("packetsSent()").get("CMSG_CHAT_MESSAGE", 0)
    session.wait(CHAT_EVERY)
    session.tap_control("chatSend")
    noticed(session, session.read("text('chat.linksTooLong')"), "a line too long with its links")
    session.wait(0.5)
    if session.read("chat()")["input"] != long or session.read("packetsSent()").get("CMSG_CHAT_MESSAGE", 0) != before:
        raise Failure("a line too long with its links was sent, or left the field")
    session.js("window.webClient.setChatInput('')")
    result.append("a line of %d letters too long with its link was not sent and stayed in the field" % len(long))
    # The server's chat_maxline as the client follows it (255 unless the game file says otherwise): a line one
    # byte longer than what it allows would be dropped and reported to the administrators, so it is not sent; one
    # of exactly that many bytes is. With 255, 227 bytes for a map line and 253 for a whisper; with 512, 484 each.
    limits = session.read("chat()")["chatBytes"]
    for kind, most, line_for in (("map", limits["map"], lambda t: t),
                                 ("whisper", limits["whisper"], lambda t: "/w %s %s" % (quoted(them), t))):
        head = token() + " "
        room = most - len(head.encode())
        fits = head + "€" * (room // 3) + "a" * (room % 3)      # three bytes a letter: under the field's 200 letters
        over = fits + "a"
        if len(fits.encode()) != most:
            raise Failure("the test made a line of %d bytes, not %d" % (len(fits.encode()), most))
        open_chat(session)
        before = session.read("packetsSent()")
        session.js("window.webClient.setChatInput(%s)" % json.dumps(line_for(over)))
        session.wait(CHAT_EVERY)
        session.tap_control("chatSend")
        noticed(session, session.read("text('chat.tooLong')"), "a %s line of %d bytes" % (kind, most + 1))
        if session.read("packetsSent()").get("CMSG_CHAT_MESSAGE", 0) != before.get("CMSG_CHAT_MESSAGE", 0) \
                or session.read("packetsSent()").get("CMSG_CHAT_WHISPER", 0) != before.get("CMSG_CHAT_WHISPER", 0) \
                or session.read("chat()")["input"] != line_for(over):
            raise Failure("a %s line of %d bytes was sent, or left the field" % (kind, most + 1))
        open_chat(session)
        session.js("window.webClient.setChatInput(%s)" % json.dumps(line_for(fits)))
        session.wait(CHAT_EVERY)
        session.tap_control("chatSend")
        other.until("the %s line of %d bytes" % (kind, most), lambda: any(l["text"] == fits for l in chat_lines(other)), 6)
    close_tab(session, them)
    close_tab(other, me)
    close_chat(other)
    open_chat(session)
    result.append("with chat_maxline %d, a map line of %d bytes and a whisper of %d not sent; of %d and %d, heard" % (
        session.read("chat()")["chatMaxLine"], limits["map"] + 1, limits["whisper"] + 1, limits["map"], limits["whisper"]))

    # 6. Text codes painted in a chat line; a monster link opens the monster card.
    me_at = session.read("player()")
    add_fake_player(session, me_at["x"] + 1, me_at["y"], "Typist")
    try:
        session.until("the fake player", lambda: being(session, "Typist"), 3)
        feed(session, "SMSG_BEING_CHAT", {"block id": FAKE_PLAYER}, "Typist : Pc1 ##1rojo ##Bfuerte##b @@%d|@@ y @@m1002|@@" % item)
        line = session.until("the painted line", lambda: next((l for l in shown_lines(session) if l["text"].startswith("Pc1")), None), 3)
        monster = next((r["text"] for r in line["runs"] if r["link"] == "m1002"), None)
        got = [(r["text"], r["code"], r["bold"], r["link"]) for r in line["runs"]]
        wanted = [("Pc1 ", None, False, None), ("rojo ", 1, False, None), ("fuerte", 1, True, None), (" ", 1, False, None),
                  (name, None, False, str(item)), (" y ", 1, False, None), (monster, None, False, "m1002")]
        if got != wanted or not monster:
            raise Failure("a player's line with codes is drawn as %r, not %r" % (got, wanted))
        codes, link = session.read("chatCodeColors()"), session.read("themeColor('--chat-link')")
        for run in line["runs"]:
            color = (link if run["link"] else line["color"]) if run["code"] is None else codes[run["code"]]
            if run["color"] != color:
                raise Failure("in a chat line %r (code %r) is drawn in %s, not %s" % (run["text"], run["code"], run["color"], color))
        tap_link(session, chat_link_index(session, "m1002"))
        card = session.until("the monster card", lambda: (lambda c: c["open"] and c["drawn"] and c)(item_card(session)), 5)
        if (card["kind"], card["id"], card["name"]) != ("monster", 1002, monster) or card["buttons"]:
            raise Failure("the monster link opened the card %r" % card)
        card_fits(session, "a phone, a monster")
        close_item_card(session)
    finally:
        remove_fakes(session)
    close_chat(session)
    result.append("a chat line painted in the chat's colors; the link to %r opened the monster card, drawn" % monster)

    # 7. The links of a dialog and of a quest's text open the item card.
    npc = 0x7fffff00 + 11
    feed(session, "SMSG_NPC_MESSAGE", {"block id": npc}, "Trae [@@%d|@@], por favor.\0" % item)
    feed(session, "SMSG_NPC_CLOSE", {"block id": npc})
    session.until("the fed dialog with a link", lambda: session.read("dialog()")["open"] and session.read("dialog()")["links"], 3)
    session.tap_control("dialogLink:0")
    card = session.until("the item card from the dialog", lambda: (lambda c: c["open"] and c)(item_card(session)), 3)
    if card["id"] != item:
        raise Failure("the dialog's link opened the card of %r" % card["id"])
    close_item_card(session)
    session.tap_control("dialogButton:0")
    session.until("the fed dialog closed", lambda: not session.read("dialog()")["open"], 3)
    try:
        session.js("window.webClient.setQuestData(%d, %s)" % (QUEST_VARIABLE, json.dumps({
            "name": "Links quest", "text": ["Busca [@@%d|@@]" % item]})))
        feed(session, "SMSG_QUEST_SET_VAR", {"variable": QUEST_VARIABLE, "value": 1})
        session.tap_control("quests")
        session.until("the quests window", lambda: window_open(session, "quests"), 4)
        session.tap_control("questLink:0")
        card = session.until("the item card from the quest", lambda: (lambda c: c["open"] and c)(item_card(session)), 3)
        if card["id"] != item:
            raise Failure("the quest's link opened the card of %r" % card["id"])
        if not session.read("controlOnTop('closeItemCard')"):
            raise Failure("the item card is under the quests window")
        close_item_card(session)
    finally:
        session.js("window.webClient.setQuestData && window.webClient.setQuestData(%d, null)" % QUEST_VARIABLE)
        feed(session, "SMSG_QUEST_SET_VAR", {"variable": QUEST_VARIABLE, "value": 0})
        if window_open(session, "quests"):
            session.tap_control("closeQuests")
    result.append("the links of a dialog and of a quest's text opened the item card")

    # 8. The card on the three screens, with a long name and description.
    open_tab(session, "general")
    index = chat_link_index(session, str(item))
    session.js("window.webClient.setItemText(%d, %s)" % (item, json.dumps({
        "name": "An item whose name goes on and on far beyond a line",
        "description": " ".join(["A description long enough to wrap over many lines of the card."] * 8)})))
    try:
        def check(what):
            tap_link(session, index)
            session.until("the item card", lambda: item_card(session)["open"], 3)
            session.frames(2)
            card_fits(session, what + ", with long texts")
            close_item_card(session)
        three_screens(session, args, check, "item-card")
    finally:
        session.js("window.webClient.setItemText(%d, null)" % item)
    close_chat(session)
    result.append("the card fits a phone, sideways and a computer with long texts")
    return "; ".join(result)


# --- parties -----------------------------------------------------------------------------------------------
# The server takes one party creation and one party invitation every 2 s from a player and drops the rest
# without a word (clif_check_packet_flood, rate 2000 of 0x00f9 and of 0x00fc): the client paces its own, and
# the test waits that long before it asks again.

INVITE_EVERY = 2.3
PARTY_ROWS = 4                     # the party list's row cap (js/main.js)
HUD_CONTROLS = ("status", "quests", "settings", "minimap", "chat", "bag", "sit", "party", "partyList")


def party_of(session):
    return session.read("party()")


def party_waits(player, waits=None):
    """Shortens the client's own waits for a party (ms, by name), or with None puts them back."""
    player.js("window.webClient.setPartyWaits(%s)" % json.dumps(waits))


def no_party(player):
    """Leaves whatever party the player has and declines an invitation that waits, through the server: a party
    left behind by a run that ended half way would refuse the next run's invitations. After a lost connection
    it waits for the game, and a moment more for the party the server tells on entering."""
    player.until("the player back in the game", lambda: player.read("state()")["connected"], 75)
    player.wait(0.6)
    if party_of(player)["invitation"] and player.read("controlPoint('partyDecline')"):
        player.tap_control("partyDecline")
    else:
        player.js("window.webClient.sendPacket('CMSG_PARTY_INVITED', {'account id': 0, flag: 0})")
    if party_of(player)["name"] is not None:
        player.js("window.webClient.sendPacket('CMSG_PARTY_LEAVE')")
    player.until("the player to be in no party", lambda: party_of(player)["name"] is None
                 and party_of(player)["invitation"] is None and party_of(player)["starting"] is None, 8)
    if player.read("windows()")["party"]:
        player.tap_control("closeParty")


def invite_pace(player):
    last = getattr(player, "last_invite", 0)
    if time.time() - last < INVITE_EVERY:
        player.wait(INVITE_EVERY - (time.time() - last))
    player.last_invite = time.time()


def invite_by_menu(inviter, name):
    seen = inviter.until("%s in sight" % name, lambda: being(inviter, name), 6)
    tap_being(inviter, seen["id"], lambda: inviter.read("windows()")["playerMenu"], "the player menu")
    if inviter.read("playerMenu()")["name"] != name:
        raise Failure("the player menu opened for %r, not for %r" % (inviter.read("playerMenu()")["name"], name))
    if not inviter.read("controlPoint('playerMenuInvite')"):
        raise Failure("the player menu of %s does not offer to invite it to the party" % name)
    invite_pace(inviter)
    inviter.tap_control("playerMenuInvite")


def noticed(session, text, what, timeout=5):
    try:
        session.until("the notice %r (%s)" % (text, what), lambda: text in session.read("notices()"), timeout, step=0.05)
    except Failure as failure:
        said = [line["text"] for line in chat_lines(session) if line["kind"] == "info"][-4:]
        raise Failure("%s; the notices now: %r; the client's last lines in the chat: %r" % (failure, session.read("notices()"), said))


NOTICE_SECONDS = 3.5       # what a notice without a button lasts on screen, and a little more (js/main.js NOTICE_MS)


def chat_noted(session, text, what, timeout=3):
    """The chat note says `text`: right above the chat field, inside the chat window, on top."""
    session.until("the chat note %r (%s)" % (text, what), lambda: session.read("chat()")["note"] == text, timeout, step=0.05)
    note, field = session.read("controlBox('chatNote')"), session.read("controlBox('chatInput')")
    chat = session.read("controlBox('chatWindow')")
    if not note or not field or not session.read("controlOnTop('chatNote')"):
        raise Failure("the chat note (%s) does not show on top: %r" % (what, note))
    if note["y"] + note["height"] > field["y"] + 0.5 or field["y"] - (note["y"] + note["height"]) > 24 \
            or note["x"] < chat["x"] - 0.5 or note["x"] + note["width"] > chat["x"] + chat["width"] + 0.5:
        raise Failure("the chat note (%s) is not right above the chat field: %r, the field %r" % (what, note, field))
    if text in session.read("notices()"):
        raise Failure("the chat note (%s) also went up as a notice" % what)


def told(session, text, what, timeout=5):
    """What happens to the party is said in a notice and kept as a line of the chat history."""
    session.until("the chat history to say %r (%s)" % (text, what),
                  lambda: any(l["kind"] == "info" and l["text"] == text for l in chat_lines(session)), timeout)


def member_names(session):
    return sorted(m["name"] for m in party_of(session)["members"])


def open_party_window(session, control):
    session.until("the control %s" % control, lambda: session.read("controlPoint(%s)" % json.dumps(control)), 4)
    session.tap_control(control)
    session.until("the party window", lambda: session.read("windows()")["party"]
                  and party_of(session)["window"]["open"], 4)
    session.wait(0.2)


def close_party_window(session):
    if session.read("windows()")["party"]:
        session.tap_control("closeParty")
        session.until("the party window to close", lambda: not session.read("windows()")["party"], 4)


def clear_of_hud(session, controls, what):
    """Fails when one of `controls` covers a control of the HUD that shows."""
    for control in controls:
        box = session.read("controlBox(%s)" % json.dumps(control))
        if not box:
            raise Failure("%s: the control %s does not show" % (what, control))
        for other in HUD_CONTROLS:
            if other != control and session.read("controlPoint(%s)" % json.dumps(other)) \
                    and boxes_overlap(box, session.read("controlBox(%s)" % json.dumps(other))):
                raise Failure("%s: %s covers the control %s" % (what, control, other))


SP_EXPERIENCE, SP_MP, SP_MAX_MP, SP_LEVEL, SP_NEXT_EXPERIENCE = 1, 7, 8, 11, 22   # tmwa's SP numbers


def hud_bars_placed(session, what):
    """The three bars of the player card are inside it, one under another without touching, thin (MP and
    experience), and the card covers no other control of the HUD."""
    card = session.read("controlBox('status')")
    boxes = [session.read("controlBox(%s)" % json.dumps(name)) for name in ("hpBar", "mpBar", "experienceBar")]
    if not card or not all(boxes):
        raise Failure("%s: the player card or one of its bars does not show: %r, %r" % (what, card, boxes))
    for name, box in zip(("HP", "MP", "experience"), boxes):
        if box["x"] < card["x"] or box["y"] < card["y"] or box["x"] + box["width"] > card["x"] + card["width"] \
                or box["y"] + box["height"] > card["y"] + card["height"]:
            raise Failure("%s: the %s bar is not inside the player card: %r in %r" % (what, name, box, card))
    for above, below in zip(boxes, boxes[1:]):
        if below["y"] < above["y"] + above["height"] + 1:
            raise Failure("%s: two bars of the player card touch: %r, %r" % (what, above, below))
    if boxes[1]["height"] > 6 or boxes[2]["height"] > 6 or boxes[1]["width"] != boxes[0]["width"]:
        raise Failure("%s: the MP and experience bars are %r and %r, the HP bar %r" % (what, boxes[1], boxes[2], boxes[0]))
    if card["height"] > 72:
        raise Failure("%s: the player card is %d px tall" % (what, card["height"]))
    clear_of_hud(session, ("status",), what)
    return card


def step_hud_bars(session, args):
    """MP and experience always in view: two thin bars under the HP bar of the player card, as the Mana client's
    mini status shows HP, MP and experience (ministatuswindow.cpp), with no number in sight on any screen (the
    numbers are the status window's) and an accessible name and value each. They show what the status window's
    numbers say; stat updates fed move them (MP down and up, past its maximum, a maximum of 0; experience
    gained, past what the level needs, a level-up that starts it over, a next level of 0, which is the last
    level: full, as there); and the card with them stays clear of the HUD on a phone, sideways, on a computer
    and with the party list showing."""
    clear_windows(session)
    close_chat(session)
    no_party(session)
    text = lambda key, **values: session.read("text(%s, %s)" % (json.dumps(key), json.dumps(values)))
    if not session.js("typeof window.webClient.bars === 'function'"):
        raise Failure("the test API does not tell the HUD's bars (bars())")
    bars = lambda: session.read("bars()")
    me = session.read("player()")
    if me.get("maxMp") is None or me.get("nextExperience") is None:
        raise Failure("player() does not tell the MP or what the next level needs: %r, %r" % (me.get("maxMp"), me.get("nextExperience")))
    # The real server's own numbers, for a rested character: a wrong number for MP or its maximum would leave 0.
    if not (me["maxMp"] > 0 and me["mp"] > 0 and me["nextExperience"] > 0):
        raise Failure("the server's MP and next level did not arrive: MP %r of %r, next level %r" % (
            me["mp"], me["maxMp"], me["nextExperience"]))
    stat = lambda sp, value: feed(session, "SMSG_PLAYER_STAT_UPDATE_1", {"sp type": sp, "value": value})
    share = lambda value, most: 100.0 if most <= 0 else max(0.0, min(100.0, 100.0 * value / most))
    near = lambda bar, percent: abs(bars()[bar]["percent"] - percent) <= 1.0

    def status_rows():
        session.tap_control("status")
        session.until("the status window", lambda: window_open(session, "status"), 4)
        rows = {row["name"]: row["value"] for row in session.read("statusWindow()")["rows"]}
        session.tap_control("closeStatus")
        session.until("the status window to close", lambda: not window_open(session, "status"), 4)
        return rows

    def of_row(value):
        """A row's "12 / 40" as its share in percent; a number alone has no maximum."""
        parts = [int(n) for n in value.replace(",", "").split("/")]
        return share(parts[0], parts[1]) if len(parts) == 2 else 100.0

    # 1. What the server told: the bars against the status window's numbers.
    rows = status_rows()
    names = {"hp": text("status.hp"), "mp": text("status.mana"), "experience": text("status.experience")}
    missing = [name for name in names.values() if name not in rows]
    if missing:
        raise Failure("the status window has no row %s: %r" % (", ".join(missing), rows))
    shown = bars()
    for bar, name in names.items():
        if abs(shown[bar]["percent"] - of_row(rows[name])) > 1.0:
            raise Failure("the %s bar is %.1f %% wide and the status window says %s" % (bar, shown[bar]["percent"], rows[name]))
    for bar in ("mp", "experience"):
        if shown[bar]["text"] or shown[bar]["title"]:
            raise Failure("the %s bar shows %r (title %r): its numbers are the status window's alone" % (
                bar, shown[bar]["text"], shown[bar]["title"]))
    labels = {"hp": text("hud.hp"), "mp": text("hud.mp"), "experience": text("hud.experience")}
    for bar, label in labels.items():
        if shown[bar]["label"] != label or shown[bar]["role"] != "progressbar" or not shown[bar]["valueText"] \
                or abs(shown[bar]["now"] - shown[bar]["percent"]) > 1.5:
            raise Failure("the %s bar's accessible name and value are %r" % (bar, shown[bar]))
    if shown["mp"]["valueText"] != "%d / %d" % (me["mp"], me["maxMp"]):
        raise Failure("the MP bar's value is told as %r with %d of %d MP" % (shown["mp"]["valueText"], me["mp"], me["maxMp"]))
    if len({shown[bar]["color"] for bar in shown}) != 3:
        raise Failure("two of the three bars are the same color: %r" % {bar: shown[bar]["color"] for bar in shown})
    result = ["HP %s, MP %s and experience %s in the status window and bars of %.0f, %.0f and %.0f %%, the two thin "
              "ones without a number" % (rows[names["hp"]], rows[names["mp"]], rows[names["experience"]],
                                         shown["hp"]["percent"], shown["mp"]["percent"], shown["experience"]["percent"])]
    card = hud_bars_placed(session, "the player card on a phone")

    # 2. Stat updates fed, as the server sends them.
    try:
        stat(SP_MAX_MP, 40)
        stat(SP_MP, 10)
        session.until("the MP bar at a quarter", lambda: near("mp", 25), 3)
        if bars()["mp"]["valueText"] != "10 / 40":
            raise Failure("10 of 40 MP are told as %r" % bars()["mp"]["valueText"])
        stat(SP_MP, 30)
        session.until("the MP bar at three quarters", lambda: near("mp", 75), 3)
        stat(SP_MP, 55)
        session.until("the MP bar full with more MP than its maximum", lambda: near("mp", 100), 3)
        stat(SP_MP, 0)
        session.until("the MP bar empty", lambda: near("mp", 0), 3)
        stat(SP_MAX_MP, 0)
        session.until("the MP bar full with a maximum of 0, as the Mana client's", lambda: near("mp", 100), 3)
        if not session.read("controlBox('mpBar')"):
            raise Failure("with a maximum MP of 0 the MP bar went away")
        if status_rows().get(names["mp"], "").replace(" ", "") != "0/0":
            raise Failure("with a maximum MP of 0 the status window's MP row is %r" % status_rows().get(names["mp"]))
        stat(SP_NEXT_EXPERIENCE, 200)
        stat(SP_EXPERIENCE, 50)
        session.until("the experience bar at a quarter", lambda: near("experience", 25), 3)
        stat(SP_EXPERIENCE, 150)
        session.until("the experience bar at three quarters after a gain", lambda: near("experience", 75), 3)
        stat(SP_EXPERIENCE, 250)
        session.until("the experience bar full with more than the level needs", lambda: near("experience", 100), 3)
        # A level-up, as the server tells it: the level, what the next one needs, the experience left over.
        stat(SP_LEVEL, me["level"] + 1)
        stat(SP_NEXT_EXPERIENCE, 400)
        stat(SP_EXPERIENCE, 50)
        session.until("the experience bar started over after the level-up", lambda: near("experience", 12.5), 3)
        if session.read("player()")["level"] != me["level"] + 1:
            raise Failure("the level fed did not arrive")
        fed = status_rows()
        if fed[names["experience"]].replace(" ", "") != "50/400":
            raise Failure("the status window says %r of experience after the level-up fed" % fed[names["experience"]])
        stat(SP_NEXT_EXPERIENCE, 0)
        session.until("the experience bar full at the last level (a next level of 0)", lambda: near("experience", 100), 3)
        result.append("fed: MP 10, 30, 55 and 0 of 40 gave 25, 75, 100 and 0 %, a maximum of 0 a full bar; experience 50, "
                      "150 and 250 of 200 gave 25, 75 and 100 %, a level-up started it over at 12.5 %, a next level "
                      "of 0 filled it")
    finally:
        stat(SP_LEVEL, me["level"])
        stat(SP_NEXT_EXPERIENCE, me["nextExperience"])
        stat(SP_EXPERIENCE, me["experience"])
        stat(SP_MAX_MP, me["maxMp"])
        stat(SP_MP, me["mp"])
    session.until("the bars back where the server has them",
                  lambda: near("mp", share(me["mp"], me["maxMp"])) and near("experience", share(me["experience"], me["nextExperience"])), 3)

    # 3. The card with its three bars, clear of the HUD wherever it is drawn.
    here = session.read("state()")["map"]
    base = 0x7fffff00
    try:
        session.js("window.webClient.loseMapPackets(%s, [])" % json.dumps(PARTY_PACKETS))
        fed_party(session, "Bars party", [(me["id"], me["name"], here, 1, 1)] + [
            (base + n, "Bars test %d" % n, here, 0, 1) for n in range(1, 6)])
        session.until("the party list", lambda: party_of(session)["list"]["shown"], 3)
        hud_bars_placed(session, "the player card with the party list")
        clear_of_hud(session, ("partyList",), "the party list under the player card")
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-hud-bars-party.png")
        landscape = dict(PHONE, width=PHONE["height"], height=PHONE["width"])
        session.cdp.call("Emulation.setDeviceMetricsOverride", **landscape)
        try:
            session.until("the screen turned", lambda: session.js("innerWidth") == landscape["width"], 3)
            session.frames(3)
            sideways = hud_bars_placed(session, "the player card on a phone held sideways, the party list showing")
            clear_of_hud(session, ("partyList",), "the party list on a phone held sideways")
        finally:
            session.cdp.call("Emulation.setDeviceMetricsOverride", **PHONE)
            session.until("the screen upright again", lambda: session.js("innerWidth") == PHONE["width"], 3)
            session.frames(3)
    finally:
        feed(session, "SMSG_PARTY_LEAVE", {"account id": me["id"], "char name": me["name"], "flag": 0})
        session.js("window.webClient.loseMapPackets([], [])")
    session.until("the fed party to go", lambda: party_of(session)["name"] is None, 3)
    session.desktop(True)
    try:
        desktop = hud_bars_placed(session, "the player card on a computer")
        hover(session, session.read("controlPoint('mpBar')"))
        session.wait(0.6)
        shown = bars()
        if any(shown[bar]["text"] or shown[bar]["title"] for bar in ("mp", "experience")):
            raise Failure("on a computer the MP and experience bars show %r and %r" % (shown["mp"], shown["experience"]))
    finally:
        session.desktop(False)
    # After a reconnection the server tells them again, to a world that knows nothing yet.
    comebacks = connection(session)["comebacks"]
    session.js("window.webClient.dropConnection()")
    session.until("the client to come back after a lost connection",
                  lambda: connection(session)["comebacks"] > comebacks and connection(session)["status"] == "connected", 60)
    back = session.until("MP and its maximum told again after the reconnection",
                         lambda: (lambda now: (now.get("maxMp") or 0) > 0 and now["mp"] > 0 and (now.get("nextExperience") or 0) > 0
                                  and now)(session.read("player()")), 6)
    session.until("the MP bar after the reconnection", lambda: near("mp", share(back["mp"], back["maxMp"])), 3)
    result.append("MP %d of %d told by the server at the login and again after a reconnection" % (back["mp"], back["maxMp"]))
    result.append("the card of %d x %d px on a phone (%d x %d sideways, %d x %d on a computer) clear of the HUD, also with "
                  "the party list; nothing shown under the pointer" % (
                      card["width"], card["height"], sideways["width"], sideways["height"], desktop["width"], desktop["height"]))
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    return "; ".join(result)


def step_party(session, args):
    """A party between the two players, against the server: inviting from the player menu creates it, with
    experience shared and items not; the party invitation shows and is declined; invited again with /party and
    accepted; both see the party members, the party leader and the sharing; the party list shows the other's HP
    and follows it; party chat by the button beside the chat field and by /p, never through the map chat; a
    lost connection, after which the server tells the party again and the next lines still go to it; the party
    window, both sharing switches tapped at once, a kick with a confirmation; a line meant for the party not
    said to everyone once kicked; two invitations in a row both reaching the server; inviting with an
    invitation waiting declines it first; an ignored player's invitation from out of sight; leaving. Both end
    in no party."""
    other = second_player(args)
    players = (session, other)
    me, them = session.read("player()"), other.read("player()")
    text = lambda player, key, **values: player.read("text(%s, %s)" % (json.dumps(key), json.dumps(values)))
    both = sorted([me["name"], them["name"]])
    for player in players:
        clear_windows(player)
        close_chat(player)
        no_party(player)
        party_waits(player, {"quiet": 300})       # a declined player is asked again within the step
    try:
        if tab_index(session, "party") is not None or party_of(session)["list"]["shown"]:
            raise Failure("without a party the client shows the party list or the chat's party tab")
        # Without a party, the HUD's button opens the party window, which says how to start one.
        open_party_window(session, "party")
        if party_of(session)["window"]["members"] or not party_of(session)["window"]["text"]:
            raise Failure("without a party the party window does not say how to start one: %r" % party_of(session)["window"])
        close_party_window(session)

        # Inviting creates the party.
        sent = session.read("packetsSent()")
        invite_by_menu(session, them["name"])
        mine = session.until("the party to be created", lambda: party_of(session)["name"] and party_of(session), 8)
        if mine["name"] != me["name"] or not mine["isLeader"]:
            raise Failure("the party created is %r led by %r, not %r led by its creator" % (mine["name"], mine["leader"], me["name"]))
        session.until("the new party to share experience and not items",
                      lambda: party_of(session)["sharing"] == {"experience": True, "items": False}, 6)
        invitation = other.until("the party invitation to show", lambda: other.read("windows()")["partyInvitation"]
                                 and party_of(other)["invitation"], 8)
        if invitation != {"from": me["name"], "party": mine["name"]}:
            raise Failure("the party invitation says %r" % invitation)
        shown = other.read("controlText('partyInvitationText')")
        if me["name"] not in shown or mine["name"] not in shown:
            raise Failure("the party invitation's card names neither who invites nor the party: %r" % shown)
        if args.screenshots:
            other.screenshot(args.screenshots / "phone-party-invitation.png")
        clear_of_hud(other, ("partyAccept", "partyDecline", "partyDeclineIgnore"), "the party invitation")
        after = session.read("packetsSent()")
        counts = [after.get(name, 0) - sent.get(name, 0) for name in ("CMSG_PARTY_CREATE", "CMSG_PARTY_SETTINGS", "CMSG_PARTY_INVITE")]
        if counts != [1, 1, 1]:
            raise Failure("inviting without a party sent %r of create, settings and invite, not one of each" % counts)
        other.tap_control("partyDecline")
        other.until("the declined invitation to go", lambda: not other.read("windows()")["partyInvitation"], 4)
        noticed(session, text(session, "party.response.1", name=them["name"]), "the invitation declined")
        if member_names(session) != [me["name"]] or party_of(other)["name"] is not None:
            raise Failure("after a declined invitation the parties are %r and %r" % (member_names(session), party_of(other)["name"]))

        # Invited again, by command, and accepted.
        invite_pace(session)
        send_chat(session, "/party %s" % quoted(them["name"]))
        close_chat(session)
        other.until("the second invitation to show", lambda: party_of(other)["invitation"], 8)
        other.tap_control("partyAccept")
        for player in players:
            player.until("both players in the party", lambda: member_names(player) == both, 8)
            state = party_of(player)
            if state["name"] != mine["name"] or state["leader"] != me["name"] or state["isLeader"] != (player is session):
                raise Failure("%s sees the party %r led by %r (leader itself: %r)" % (
                    player.read("player()")["name"], state["name"], state["leader"], state["isLeader"]))
            player.until("the sharing as the party leader set it",
                         lambda: party_of(player)["sharing"] == {"experience": True, "items": False}, 6)
            if any(not m["online"] or not m["here"] for m in state["members"]):
                raise Failure("a party member beside the other shows offline or on another map: %r" % state["members"])
        told(other, text(other, "party.joined", party=mine["name"]), "joining")
        told(session, text(session, "party.memberJoined", name=them["name"]), "the other joining")
        told(session, text(session, "party.started", party=mine["name"]), "starting the party")
        result = ["inviting from the player menu created %r (experience shared, items not); declined, then /party and accepted"
                  % mine["name"]]

        # A party member's name in its color, the party in the player menu, and no second invitation offered.
        color = session.read("theme()")["nameParty"]
        session.until("the other's name in the party members' color",
                      lambda: (being(session, them["name"]) or {}).get("nameColor") == color, 5)
        seen = being(session, them["name"])
        tap_being(session, seen["id"], lambda: session.read("windows()")["playerMenu"], "the player menu")
        if mine["name"] not in session.read("playerMenu()")["facts"]:
            raise Failure("the player menu of a party member does not say its party: %r" % session.read("playerMenu()")["facts"])
        if session.read("controlPoint('playerMenuInvite')"):
            raise Failure("the player menu offers to invite a player who is in the party already")
        session.tap_control("closePlayerMenu")

        # The party list: the other's name and HP, as the server tells it, and following a change.
        for player, watched in ((session, other), (other, session)):
            rows = player.until("the party list with the other's HP", lambda: party_of(player)["list"]["shown"]
                                and party_of(player)["list"]["rows"][0]["hp"] is not None
                                and party_of(player)["list"]["rows"], 8)
            hp = watched.read("player()")
            percent = round(100 * hp["hp"] / hp["maxHp"])
            if [r["name"] for r in rows] != [hp["name"]] or abs(rows[0]["hp"] - percent) > 1 or rows[0]["state"] != "here":
                raise Failure("the party list shows %r, not %s at %d %% of its HP" % (rows, hp["name"], percent))
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-party-list.png")
        clear_of_hud(session, ("partyList",), "the party list")
        # Each has the other's party dot on the minimap, where the other stands.
        for player, watched in ((session, other), (other, session)):
            there = watched.read("player()")
            dot = player.until("the party dot of %s" % there["name"], lambda: party_dots(player).get(there["name"]), 4)
            if (dot["x"], dot["y"]) != (there["x"], there["y"]) or not dot["seen"]:
                raise Failure("the party dot of %s is at (%r, %r), not at (%d, %d)" % (there["name"], dot["x"], dot["y"], there["x"], there["y"]))
        full = other.read("player()")
        # A quarter of the other's HP, as a whole number: with a small maximum it is not quite 25 %.
        quarter = full["maxHp"] // 4
        feed(session, "SMSG_PARTY_UPDATE_HP", {"account id": them["id"], "hp": quarter, "max hp": full["maxHp"]})
        session.until("the party list to follow an HP change",
                      lambda: abs(party_of(session)["list"]["rows"][0]["hp"] - 100 * quarter / full["maxHp"]) <= 1, 3)
        feed(session, "SMSG_PARTY_UPDATE_HP", {"account id": them["id"], "hp": full["hp"], "max hp": full["maxHp"]})
        # A trade request while in a party: its card covers neither the party list nor anything else of the HUD.
        feed(session, "SMSG_TRADE_REQUEST", {"char name": "A Rather Long Name Here"})
        session.until("the fed trade request", lambda: session.read("windows()")["tradeRequest"], 3)
        clear_of_hud(session, ("tradeAccept", "tradeDecline", "tradeRequestText"), "a trade request in a party")
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-party-list-trade-request.png")
        session.tap_control("tradeDecline")
        session.until("the fed trade request declined", lambda: trade_of(session) is None, 4)
        result.append("name in the party color, party list with the other's HP, clear of a trade request")

        # Party chat: from the party tab, then /p from the other; never the map chat, and only in the party tab.
        said, answered = "%s to the party" % token(), "%s from the other" % token()
        before = session.read("packetsSent()")
        open_chat(session)
        if tab_index(session, "party") is None or session.read("chat()")["toParty"]:
            raise Failure("in a party the chat shows no party tab, or starts on it: %r" % chat_tabs(session))
        open_tab(session, "party")
        session.until("the next line to go to the party", lambda: session.read("chat()")["toParty"], 3)
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-chat-party.png")
        send_chat(session, said)
        for player in players:
            line = player.until("the party line", lambda: next((l for l in chat_lines(player) if l["text"] == said), None), 6)
            if (line["kind"], line["speaker"], line_tab(line)) != ("party", me["name"], ("party", "")):
                raise Failure("the party line is in the history as %r" % line)
        party_tab = chat_tabs(other)[tab_index(other, "party")]
        if not party_tab["unread"] or any(l["text"] == said for l in shown_lines(other)) or not is_open_tab(other, "general"):
            raise Failure("for the other, on its general tab, the party line did not mark the party tab only: %r" % party_tab)
        after = session.read("packetsSent()")
        if after.get("CMSG_CHAT_MESSAGE", 0) != before.get("CMSG_CHAT_MESSAGE", 0) \
                or after.get("CMSG_PARTY_MESSAGE", 0) != before.get("CMSG_PARTY_MESSAGE", 0) + 1:
            raise Failure("the party line did not go as one party message and no map chat")
        if not session.read("chat()")["open"]:
            raise Failure("the chat window closed after a party line")
        if session.read("player()")["speech"] or (being(other, me["name"]) or {}).get("speech"):
            raise Failure("a party line shows as a speech bubble")
        if not any(said in line for line in other.read("chat()")["log"]):
            raise Failure("with the chat closed, the party line does not show over the map")
        send_chat(other, "/p %s" % answered)
        line = session.until("the /p line", lambda: next((l for l in chat_lines(session) if l["text"] == answered), None), 6)
        if (line["kind"], line["speaker"]) != ("party", them["name"]) or other.read("chat()")["toParty"]:
            raise Failure("/p arrived as %r, or changed who the next lines go to" % line)
        close_chat(other)
        result.append("party chat from the party tab and by /p, without map chat or bubble, in the party tab only")

        # A lost connection forgets the party; the server tells it again on coming back, sharing included, and
        # the next lines still go to the party, as the player had chosen.
        lines = len(chat_lines(session))
        session.js("window.webClient.dropConnection()")
        session.until("the lost connection to forget the party", lambda: party_of(session)["name"] is None, 5)
        other.until("the other to see the leader offline",
                    lambda: any(not m["online"] for m in party_of(other)["members"]), 8)
        if party_of(other)["list"]["rows"][0]["state"] != "offline" or party_of(other)["list"]["rows"][0]["hp"] is not None:
            raise Failure("the party list shows a member offline as %r" % party_of(other)["list"]["rows"][0])
        back_in_game(session, "after a lost connection in a party")
        session.until("the party told again after coming back", lambda: member_names(session) == both
                      and party_of(session)["isLeader"] and party_of(session)["sharing"] == {"experience": True, "items": False}, 8)
        other.until("the other to see the leader online again", lambda: all(m["online"] for m in party_of(other)["members"]), 8)
        session.until("the other's HP in the party list again", lambda: party_of(session)["list"]["rows"][0]["hp"] is not None, 8)
        news = [l for l in chat_lines(session)[lines:] if l["kind"] == "info"]
        if news:
            raise Failure("the party told on coming back was said as news: %r" % news)
        open_chat(session)
        if not session.read("chat()")["toParty"] or not is_open_tab(session, "party"):
            raise Failure("after coming back the next lines no longer go to the party, which the player had chosen")
        open_tab(session, "general")
        session.until("the next line to go to everyone again", lambda: not session.read("chat()")["toParty"], 3)
        close_chat(session)
        result.append("a lost connection forgot the party, the server told it again and the chat still wrote to it")

        # The party window: members, the leader's mark, the sharing switches (the leader's), the kick.
        open_party_window(session, "partyList")
        open_party_window(other, "partyList")
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-party-window.png")
        for player in players:
            window = party_of(player)["window"]
            rows = {row["name"]: row for row in window["members"]}
            if sorted(rows) != both or not rows[me["name"]]["leader"] or rows[them["name"]]["leader"]:
                raise Failure("the party window lists %r" % window["members"])
            if window["title"] != mine["name"] or window["canShare"] != (player is session):
                raise Failure("the party window's title is %r and its sharing can%s be changed" % (
                    window["title"], "" if window["canShare"] else "not"))
            if [row["name"] for row in window["members"] if row["kick"]] != ([them["name"]] if player is session else []):
                raise Failure("the party window offers to kick %r" % [row["name"] for row in window["members"] if row["kick"]])
        # Both switches tapped before the server answers the first: both changes are made.
        for wanted in ({"experience": False, "items": True}, {"experience": True, "items": False}):
            session.tap_control("partyShareExperience")
            session.tap_control("partyShareItems")
            for player in players:
                player.until("the sharing at %r after both switches were tapped" % wanted,
                             lambda: party_of(player)["sharing"] == wanted, 5)
            session.wait(0.6)
            if party_of(session)["sharing"] != wanted:
                raise Failure("two switches tapped at once left the sharing at %r" % party_of(session)["sharing"])
        told(other, text(other, "party.itemsOn"), "item sharing turned on")
        asked = other.read("packetsSent()").get("CMSG_PARTY_SETTINGS", 0)
        other.tap_control("partyShareItems")          # not the leader: its switch does nothing
        other.wait(0.8)
        if party_of(session)["sharing"]["items"] or other.read("packetsSent()").get("CMSG_PARTY_SETTINGS", 0) != asked:
            raise Failure("a party member who is not the leader changed the sharing")
        close_party_window(other)
        session.tap_control("partyKick:0")
        session.until("the kick to ask first", lambda: party_of(session)["window"]["kicking"] == them["name"], 3)
        session.tap_control("partyKickCancel")
        session.until("the kick left", lambda: party_of(session)["window"]["kicking"] is None, 3)
        session.wait(0.5)
        if member_names(other) != both:
            raise Failure("a kick that was not confirmed took the member out")
        # The kicked player had chosen the party chat and has a line typed: it must not go to everyone.
        unsent = "%s only for the party" % token()
        open_tab(other, "party")
        other.until("the other's next line to go to the party", lambda: other.read("chat()")["toParty"], 3)
        other.tap_control("chatInput")
        other.until("the focus in the other's chat field", lambda: other.read("chat()")["typing"], 3, step=0.05)
        other.type(unsent)
        said_before = other.read("packetsSent()").get("CMSG_CHAT_MESSAGE", 0)
        session.tap_control("partyKick:0")
        session.until("the kick to ask again", lambda: party_of(session)["window"]["kicking"] == them["name"], 3)
        session.tap_control("partyKickConfirm")
        other.until("the kicked member to be in no party", lambda: party_of(other)["name"] is None, 6)
        session.until("the party with one member", lambda: member_names(session) == [me["name"]], 6)
        told(other, text(other, "party.removed", party=mine["name"]), "being kicked")
        told(session, text(session, "party.memberKicked", name=them["name"]), "the kick")
        other.tap_control("chatSend")
        chat_noted(other, text(other, "party.notInParty"), "a line for a party the player is no longer in")
        other.wait(0.8)
        if other.read("chat()")["input"] != unsent or other.read("packetsSent()").get("CMSG_CHAT_MESSAGE", 0) != said_before \
                or any(l["text"] == unsent for l in chat_lines(session)):
            raise Failure("a line typed for the party went to everyone, or was lost, once its player was kicked")
        if other.read("chat()")["toParty"]:
            raise Failure("out of the party, the chat still says the next line goes to the party")
        other.js("window.webClient.setChatInput('')")
        close_chat(other)
        if tab_index(other, "party") is not None or party_of(other)["list"]["shown"]:
            raise Failure("out of the party, the kicked player still has the party list or the party tab")
        session.until("the kicked player's name back in a player's color",
                      lambda: (being(session, them["name"]) or {}).get("nameColor") == session.read("theme()")["namePlayer"], 4)
        close_party_window(session)
        result.append("the party window: both switches at once, the leader's only; a kick asked first; the kicked player's party line not said to everyone")

        # Two invitations one right after the other: the client holds the second for the server's 2 s, so the
        # server answers it (the other already has an invitation waiting) instead of dropping it.
        invite_pace(session)
        invites = session.read("packetsSent()").get("CMSG_PARTY_INVITE", 0)
        for _ in (1, 2):
            session.js("window.webClient.setChatInput(%s)" % json.dumps("/party %s" % quoted(them["name"])))
            open_chat(session)
            session.tap_control("chatSend")
        close_chat(session)
        other.until("the first of two invitations to show", lambda: party_of(other)["invitation"], 6)
        noticed(session, text(session, "party.response.0", name=them["name"]), "the server's answer to the second invitation", 6)
        if session.read("packetsSent()").get("CMSG_PARTY_INVITE", 0) != invites + 2:
            raise Failure("two invitations asked for did not go out as two packets")
        session.last_invite = time.time()

        # With that invitation waiting, the other invites: the invitation is declined first, and the other
        # starts a party of its own. Accepting it afterwards would leave the server and the client apart.
        invite_by_menu(other, me["name"])
        # The notice first: it comes with the decline and goes in under 3 s, while the party of its own may take
        # longer to be created (the server takes one creation every 2 s).
        noticed(session, text(session, "party.response.1", name=them["name"]), "the waiting invitation declined", 6)
        other.until("the invitation that waited to be declined and a party of its own started",
                    lambda: party_of(other)["invitation"] is None and party_of(other)["name"] == them["name"], 8)
        noticed(other, text(other, "party.response.0", name=me["name"]), "inviting a player who is in a party", 6)
        other.wait(1.0)
        if member_names(session) != [me["name"]] or member_names(other) != [them["name"]]:
            raise Failure("each in its own party, the clients show %r and %r" % (member_names(session), member_names(other)))
        no_party(other)
        result.append("two invitations in a row both reached the server; inviting with an invitation waiting declined it first")

        # An ignored player's invitation from out of sight: the packet names only an account, which the client
        # still knows by name. Sent as a client that invites whom it cannot see would.
        send_chat(other, "/ignore %s" % quoted(me["name"]))
        other.until("the leader ignored", lambda: me["name"] in other.read("chat()")["ignored"], 3)
        close_chat(other)
        here = position(other)
        # A walkable tile about 20 tiles to one side, far from --portal when it is given (a walk into it changes
        # the map): on a game's map the tile straight across may be inside a building.
        portal = tile_option(args.portal) if args.portal else None
        tiles = [(here[0] + dx, here[1] + dy) for dx in (20, -20, 22, -22, 24, -24) for dy in (0, 2, -2, 4, -4)]
        tiles = [t for t in tiles if t[0] >= 1 and t[1] >= 1 and other.read("walkable(%d, %d)" % t)]
        if portal:
            tiles = [t for t in tiles if abs(t[0] - portal[0]) + abs(t[1] - portal[1]) >= 8]
        if not tiles:
            raise Failure("no walkable tile about 20 tiles from %r" % (here,))
        away = {"x": tiles[0][0], "y": tiles[0][1], "name": "a place out of sight"}
        walk_next_to(other, away, reach=1, taps=80)
        other.until("the leader out of the other's sight", lambda: not being(other, me["name"]), 10)
        answers = other.read("packetsSent()").get("CMSG_PARTY_INVITED", 0)
        invite_pace(session)
        session.js("window.webClient.sendPacket('CMSG_PARTY_INVITE', {'account id': %d})" % them["id"])
        other.until("the ignored player's invitation answered", lambda: other.read("packetsSent()").get("CMSG_PARTY_INVITED", 0) == answers + 1, 6)
        other.wait(0.5)
        if party_of(other)["invitation"] or other.read("windows()")["partyInvitation"]:
            raise Failure("an ignored player's invitation showed because its player was out of sight")
        send_chat(other, "/unignore %s" % quoted(me["name"]))
        close_chat(other)
        invite_pace(session)
        session.js("window.webClient.sendPacket('CMSG_PARTY_INVITE', {'account id': %d})" % them["id"])
        named = other.until("the invitation of a player out of sight", lambda: party_of(other)["invitation"], 6)
        if named["from"] != me["name"]:
            raise Failure("the invitation of a player out of sight names %r" % named["from"])
        other.tap_control("partyDecline")
        walk_next_to(other, {"x": me["x"], "y": me["y"], "name": me["name"]}, reach=2, taps=80)
        result.append("an ignored player's invitation from out of sight declined unseen, and named once not ignored")

        open_party_window(session, "partyList")
        session.tap_control("partyLeave")
        session.until("the leader to be in no party", lambda: party_of(session)["name"] is None, 6)
        told(session, text(session, "party.left", party=mine["name"]), "leaving")
        close_party_window(session)
        result.append("leaving")
        for player in players:
            leftover = player.read("untranslated()")
            if leftover:
                raise Failure("untranslated text: %s" % ", ".join(leftover[:5]))
    finally:
        for player in players:
            try:
                player.js("window.webClient.setChatInput('')")
                close_chat(player)
                leave_trade(player)
                if player.read("playerMenu()")["open"]:
                    player.tap_control("closePlayerMenu")
                no_party(player)
                if player.read("chat()")["ignored"]:
                    for name in player.read("chat()")["ignored"]:
                        send_chat(player, "/unignore %s" % quoted(name))
                    close_chat(player)
                party_waits(player)
            except (Failure, SystemExit, KeyError, TypeError):
                pass
    return "; ".join(result)


def fed_party(session, name, members):
    """Feeds the party as the server tells it (SMSG_PARTY_INFO): members as (account id, name, map, leader,
    online). Each goes in 46 bytes, the leader and the online marks as 0 for yes (clif_party_info)."""
    records = b"".join(struct.pack("<I24s16sBB", account, member.encode(), (place + ".gat").encode(),
                                   0 if leader else 1, 0 if online else 1)
                       for account, member, place, leader, online in members)
    feed(session, "SMSG_PARTY_INFO", {"party name": name}, list(records))


PARTY_PACKETS = ["CMSG_PARTY_CREATE", "CMSG_PARTY_INVITE", "CMSG_PARTY_INVITED", "CMSG_PARTY_SETTINGS",
                 "CMSG_PARTY_LEAVE", "CMSG_PARTY_KICK", "CMSG_PARTY_MESSAGE"]


def step_party_answers(session, args):
    """What the server can answer to starting a party and to an invitation, fed as its packets while the
    client's own party packets are lost on the way (the server hears none of it): a name it does not take is
    tried again with others, 2 s apart, then the player is asked for one; a creation never answered, and one
    refused for want of a skill; once created, the sharing is asked for and the invitation goes out; experience
    sharing refused; each answer to an invitation; a leave never answered; the kick's question gone with the
    window; a being of a member's account under another name; invitations: of an ignored player, known by
    sight or by the name the server gives, of a player in sight (declined and ignored from the card), of one
    the server names nothing of, again right after a decline, left unanswered, and while in a party."""
    clear_windows(session)
    close_chat(session)
    no_party(session)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    me = session.read("player()")
    text = lambda key, **values: session.read("text(%s, %s)" % (json.dumps(key), json.dumps(values)))
    sent = lambda name: session.read("packetsSent()").get(name, 0)
    here = session.read("state()")["map"]
    guest, stranger, unseen = "Guest test", 0x7ffffff9, 0x7ffffff8
    result = []
    x, y = free_tiles(session, me, 1, apart=1)[0]
    try:
        session.js("window.webClient.loseMapPackets(%s, [])" % json.dumps(PARTY_PACKETS))
        add_fake_player(session, x, y, guest)
        session.until("the fake player in view", lambda: being(session, guest), 3)

        # A creation the server never answers; one it refuses for want of a skill.
        party_waits(session, {"create": 700})
        invite_by_menu(session, guest)
        noticed(session, text("party.createNoAnswer"), "a creation without an answer", 6)
        party_waits(session)
        session.wait(INVITE_EVERY)
        creates = sent("CMSG_PARTY_CREATE")
        invite_by_menu(session, guest)
        session.until("the party creation to be asked", lambda: sent("CMSG_PARTY_CREATE") == creates + 1, 6)
        # Another skill's failure meanwhile (an emote's) is said as such, and the creation still waits.
        feed(session, "SMSG_SKILL_FAILED", {"skill id": 1, "btype": 1, "type": 0})
        noticed(session, "%s %s" % (text("skills.failed.emote"), text("skills.failed.why.0")),
                "an emote's failure while a party is being started")
        if not party_of(session)["starting"]:
            raise Failure("an emote's failure ended the party creation under way: %r" % party_of(session))
        # As the server sends it (clif_skill_fail(sd, ONE, 0, 4): type 0, btype 4, the party's).
        feed(session, "SMSG_SKILL_FAILED", {"skill id": 1, "btype": 4, "type": 0})
        noticed(session, text("party.createNoSkill"), "a creation refused for want of a skill")
        if party_of(session)["starting"] or party_of(session)["name"]:
            raise Failure("after a creation refused for want of a skill the client is left with %r" % party_of(session))

        # A name the server does not take: tried again with others, 2 s apart, then the player is asked for one.
        session.wait(INVITE_EVERY)
        creates, invites = sent("CMSG_PARTY_CREATE"), sent("CMSG_PARTY_INVITE")
        invite_by_menu(session, guest)
        names, times = [], []
        for attempt in range(1, 6):
            starting = session.until("the party creation to be asked (attempt %d)" % attempt,
                                     lambda: sent("CMSG_PARTY_CREATE") == creates + attempt and party_of(session)["starting"], 6, step=0.05)
            times.append(time.time())
            if starting["attempt"] != attempt or starting["invite"] != guest or len(starting["name"].encode()) > 23:
                raise Failure("the party creation under way is %r" % starting)
            names.append(starting["name"])
            feed(session, "SMSG_PARTY_CREATE", {"flag": 1})
        gaps = [later - earlier for earlier, later in zip(times, times[1:])]
        if min(gaps) < 1.9:
            raise Failure("party creations went out %.1f s apart: the server drops one within 2 s of another" % min(gaps))
        if len(set(names)) != 5 or names[0] != me["name"] \
                or not all(re.fullmatch(re.escape(me["name"]) + r" \d{4}", name) for name in names[1:]):
            raise Failure("the names tried were %r" % names)
        session.until("the player to be asked for a name", lambda: party_of(session)["naming"]
                      and session.read("controlPoint('noticeButton')"), 6)
        session.wait(1.0)
        if sent("CMSG_PARTY_CREATE") != creates + 5 or sent("CMSG_PARTY_INVITE") != invites or party_of(session)["name"]:
            raise Failure("after five refusals the client went on asking, or invited without a party")
        session.tap_control("noticeButton")
        session.until("the party window asking for a name", lambda: session.read("windows()")["party"]
                      and session.read("controlPoint('partyName')"), 4)
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-party-name.png")
        session.js("window.webClient.setPartyName('Señores')")
        session.tap_control("partyStart")
        noticed(session, text("party.nameInvalid"), "a name the server would not take")
        if sent("CMSG_PARTY_CREATE") != creates + 5:
            raise Failure("a name the server cannot take was sent to it")
        session.wait(INVITE_EVERY)
        session.js("window.webClient.setPartyName('Chosen name')")
        session.tap_control("partyStart")
        session.until("the creation under the name typed", lambda: sent("CMSG_PARTY_CREATE") == creates + 6
                      and (party_of(session)["starting"] or {}).get("name") == "Chosen name", 6)
        result.append("a creation unanswered and one without the skill said; a refused name tried as %s, then asked of the player"
                      % ", ".join(repr(n) for n in names))

        # Created: the sharing is asked for, the invitation goes out, and each answer is said.
        settings = sent("CMSG_PARTY_SETTINGS")
        feed(session, "SMSG_PARTY_CREATE", {"flag": 0})
        fed_party(session, "Chosen name", [(me["id"], me["name"], here, 1, 1)])
        feed(session, "SMSG_PARTY_SETTINGS", {"exp": 0, "item": 0})
        session.until("the sharing asked for and the invitation sent once the party exists",
                      lambda: sent("CMSG_PARTY_SETTINGS") == settings + 1 and sent("CMSG_PARTY_INVITE") == invites + 1, 6)
        if not party_of(session)["isLeader"] or party_of(session)["starting"] or party_of(session)["naming"] \
                or party_of(session)["name"] != "Chosen name":
            raise Failure("after the creation the party is %r" % party_of(session))
        feed(session, "SMSG_PARTY_SETTINGS", {"exp": 2, "item": 0})
        noticed(session, text("party.experienceRefused"), "experience sharing refused")
        if party_of(session)["sharing"] != {"experience": False, "items": False}:
            raise Failure("after a refused experience sharing the party shows %r" % party_of(session)["sharing"])
        if party_of(session)["window"]["sharing"] != {"experience": False, "items": False}:
            raise Failure("the party window's switches show %r" % party_of(session)["window"]["sharing"])
        for flag in (0, 1, 3, 4, 9):
            feed(session, "SMSG_PARTY_INVITE_RESPONSE", {"char name": guest, "flag": flag})
            noticed(session, text("party.response.%d" % flag if flag < 5 else "party.response", name=guest),
                    "the answer %d to an invitation" % flag)
            session.wait(0.3)

        # The kick's question does not outlive the window; a leave the server never answers can be asked again.
        fed_party(session, "Chosen name", [(me["id"], me["name"], here, 1, 1), (FAKE_PLAYER, "Main test", here, 0, 1)])
        session.until("the fed member", lambda: len(party_of(session)["members"]) == 2, 3)
        session.tap_control("partyKick:0")
        session.until("the kick to ask first", lambda: party_of(session)["window"]["kicking"] == "Main test", 3)
        close_party_window(session)
        # The being in sight has the member's account and another name (another character of it): no member.
        session.until("the fake player's name drawn", lambda: (being(session, guest) or {}).get("nameColor"), 4)
        session.wait(0.3)
        if being(session, guest)["nameColor"] != session.read("theme()")["namePlayer"]:
            raise Failure("another character of a party member's account is drawn as a party member")
        tap_being(session, FAKE_PLAYER, lambda: session.read("windows()")["playerMenu"], "the player menu")
        if "Chosen name" in session.read("playerMenu()")["facts"] or not session.read("controlPoint('playerMenuInvite')"):
            raise Failure("the player menu takes another character of a member's account for the member")
        session.tap_control("closePlayerMenu")
        open_party_window(session, "partyList")
        if party_of(session)["window"]["kicking"] is not None:
            raise Failure("the kick's question was still there when the party window opened again")
        party_waits(session, {"leave": 700})
        session.tap_control("partyLeave")
        session.until("the leave under way", lambda: party_of(session)["leaving"], 3, step=0.05)
        session.until("a leave without an answer to be askable again", lambda: not party_of(session)["leaving"], 3)
        party_waits(session)
        close_party_window(session)
        # An invitation while in a party: it can be declined, not accepted.
        party_waits(session, {"quiet": 100})
        feed(session, "SMSG_PARTY_INVITED", {"account id": FAKE_PLAYER, "party name": "Fed party"})
        session.until("an invitation while in a party", lambda: session.read("windows()")["partyInvitation"], 3)
        if session.read("controlPoint('partyAccept')") or not session.read("controlPoint('partyDecline')"):
            raise Failure("an invitation that arrives while in a party can be accepted, or cannot be declined")
        clear_of_hud(session, ("partyDecline", "partyDeclineIgnore"), "a party invitation in a party")
        session.tap_control("partyDecline")
        result.append("created under the name typed: sharing asked, invitation sent; experience sharing refused; the "
                      "answers said; the kick's question gone with the window; another character of a member not "
                      "taken for it; a leave unanswered; no accepting while in a party")
        feed(session, "SMSG_PARTY_LEAVE", {"account id": me["id"], "char name": me["name"], "flag": 0})
        session.until("out of the fed party", lambda: party_of(session)["name"] is None, 3)

        # Invitations. Of an ignored player in sight: declined without a word.
        party_waits(session, {"quiet": 600, "name": 700, "invitation": 1500})
        send_chat(session, "/ignore %s" % quoted(guest))
        session.until("the fake player ignored", lambda: guest in session.read("chat()")["ignored"], 3)
        close_chat(session)
        answers = sent("CMSG_PARTY_INVITED")
        feed(session, "SMSG_PARTY_INVITED", {"account id": FAKE_PLAYER, "party name": "Fed party"})
        session.until("the ignored player's invitation answered", lambda: sent("CMSG_PARTY_INVITED") == answers + 1, 3)
        session.wait(0.5)
        if session.read("windows()")["partyInvitation"] or party_of(session)["invitation"]:
            raise Failure("an invitation from an ignored player shows")
        # Of an account out of sight: the client asks the server its name, and an ignored name is declined too.
        asked = sent("CMSG_NAME_REQUEST")
        feed(session, "SMSG_PARTY_INVITED", {"account id": unseen, "party name": "Fed party"})
        session.until("the name of who invites from out of sight to be asked", lambda: sent("CMSG_NAME_REQUEST") == asked + 1, 3)
        if session.read("windows()")["partyInvitation"]:
            raise Failure("an invitation shows before the client knows who invites")
        feed(session, "SMSG_BEING_NAME_RESPONSE", {"block id": unseen, "char name": guest})
        session.until("the invitation of an ignored player out of sight answered", lambda: sent("CMSG_PARTY_INVITED") == answers + 2, 3)
        session.wait(0.5)
        if session.read("windows()")["partyInvitation"] or party_of(session)["invitation"]:
            raise Failure("an invitation from an ignored player out of sight shows")
        send_chat(session, "/unignore %s" % quoted(guest))
        session.until("the fake player no longer ignored", lambda: guest not in session.read("chat()")["ignored"], 3)
        close_chat(session)
        # Of a player in sight: named, and declined and ignored from its card.
        feed(session, "SMSG_PARTY_INVITED", {"account id": FAKE_PLAYER, "party name": "Fed party"})
        session.until("the invitation of a player in sight", lambda: party_of(session)["invitation"] == {"from": guest, "party": "Fed party"}
                      and session.read("windows()")["partyInvitation"], 3)
        clear_of_hud(session, ("partyAccept", "partyDecline", "partyDeclineIgnore"), "the party invitation")
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-party-invitation-fed.png")
        session.tap_control("partyDeclineIgnore")
        session.until("the invitation declined and its player ignored", lambda: sent("CMSG_PARTY_INVITED") == answers + 3
                      and not session.read("windows()")["partyInvitation"] and guest in session.read("chat()")["ignored"], 3)
        send_chat(session, "/unignore %s" % quoted(guest))
        close_chat(session)
        # Of an account the server names nothing of: shown without a name once the wait for it is over.
        feed(session, "SMSG_PARTY_INVITED", {"account id": stranger, "party name": "Fed party"})
        session.until("the invitation of a player without a name", lambda: party_of(session)["invitation"] == {"from": None, "party": "Fed party"}, 3)
        if "Fed party" not in session.read("controlText('partyInvitationText')") or session.read("controlPoint('partyDeclineIgnore')"):
            raise Failure("an invitation without a name does not name the party, or offers to ignore nobody")
        session.tap_control("partyDecline")
        session.until("that invitation declined", lambda: not session.read("windows()")["partyInvitation"], 3)
        # Again right after a decline: declined without showing, for a while that grows with each one.
        answers = sent("CMSG_PARTY_INVITED")
        feed(session, "SMSG_PARTY_INVITED", {"account id": stranger, "party name": "Fed party"})
        session.until("an invitation right after a decline answered", lambda: sent("CMSG_PARTY_INVITED") == answers + 1, 3)
        if party_of(session)["invitation"] or session.read("windows()")["partyInvitation"]:
            raise Failure("an invitation shows again right after its player's was declined")
        session.wait(0.9)             # past the first quiet while (0.6 s), within the second (1.2 s from the last)
        feed(session, "SMSG_PARTY_INVITED", {"account id": stranger, "party name": "Fed party"})
        session.until("a second invitation after a decline answered", lambda: sent("CMSG_PARTY_INVITED") == answers + 2, 3)
        if party_of(session)["invitation"]:
            raise Failure("the quiet while after a decline did not grow")
        session.wait(2.7)             # past the third (2.4 s)
        feed(session, "SMSG_PARTY_INVITED", {"account id": stranger, "party name": "Fed party"})
        session.until("the invitation to show again after the quiet while", lambda: party_of(session)["invitation"], 3)
        # Left unanswered: declined by itself.
        answers = sent("CMSG_PARTY_INVITED")
        session.until("an invitation left unanswered to be declined", lambda: sent("CMSG_PARTY_INVITED") == answers + 1
                      and not session.read("windows()")["partyInvitation"], 4)
        noticed(session, text("party.invitationExpiredSomeone"), "the invitation left unanswered")
        result.append("invitations: an ignored player's declined unseen, in sight and by the name the server gives; one "
                      "declined and ignored from the card; one without a name; none shown right after a decline; one left "
                      "unanswered declined")
    finally:
        feed(session, "SMSG_PARTY_LEAVE", {"account id": me["id"], "char name": me["name"], "flag": 0})
        remove_fakes(session)
        session.js("window.webClient.loseMapPackets([], [])")
        try:
            party_waits(session)
            close_chat(session)
            if session.read("playerMenu()")["open"]:
                session.tap_control("closePlayerMenu")
            if session.read("windows()")["partyInvitation"]:
                session.tap_control("partyDecline")
            close_party_window(session)
            if guest in session.read("chat()")["ignored"]:
                send_chat(session, "/unignore %s" % quoted(guest))
                close_chat(session)
        except (Failure, SystemExit, KeyError, TypeError):
            pass
    return "; ".join(result)


def step_party_members(session, args):
    """A larger party than two test accounts make, fed as the server's packets: the party list leaves out the
    local player, puts first who is on this map, shows no bar for a member offline or on another map, caps its
    rows and says how many more; the party window says where everyone is, and an HP told does not rebuild
    it; F11 opens it, also cancelled from the chat field; a member's line reaches the chat and an ignored
    member's does not; a member who leaves is told; a lost connection forgets the party, and what the server
    says on coming back is all there is."""
    clear_windows(session)
    close_chat(session)
    no_party(session)
    me = session.read("player()")
    here = session.read("state()")["map"]
    text = lambda key, **values: session.read("text(%s, %s)" % (json.dumps(key), json.dumps(values)))
    base = 0x7fffff00
    others = [(base + 1, "Away test", "elsewhere-1", 0, 1), (base + 2, "Gone test", here, 0, 0),
              (base + 3, "Lead test", here, 1, 1)] + [(base + 4 + n, "Extra test %d" % n, here, 0, 1) for n in range(5)]
    members = [(me["id"], me["name"], here, 0, 1)] + others
    result = []
    lines = len(chat_lines(session))
    try:
        session.js("window.webClient.loseMapPackets(%s, [])" % json.dumps(PARTY_PACKETS))
        fed_party(session, "Fed party", members)
        feed(session, "SMSG_PARTY_SETTINGS", {"exp": 1, "item": 1})
        state = session.until("the fed party", lambda: party_of(session)["name"] == "Fed party" and party_of(session), 3)
        if state["leader"] != "Lead test" or state["isLeader"] or len(state["members"]) != len(members):
            raise Failure("the fed party is led by %r with %d members" % (state["leader"], len(state["members"])))
        if any(l["kind"] == "info" for l in chat_lines(session)[lines:]):
            raise Failure("a party the server tells on its own was said as news: %r" % chat_lines(session)[lines:])
        feed(session, "SMSG_PARTY_UPDATE_HP", {"account id": base + 3, "hp": 30, "max hp": 120})
        feed(session, "SMSG_PARTY_UPDATE_COORDS", {"account id": base + 3, "x": 7, "y": 9})
        shown = session.until("the party list", lambda: party_of(session)["list"]["shown"] and party_of(session)["list"], 3)
        names = [row["name"] for row in shown["rows"]]
        if len(names) != PARTY_ROWS or shown["more"] != len(others) - PARTY_ROWS or me["name"] in names:
            raise Failure("the party list shows %r and %r more, of %d other members" % (names, shown["more"], len(others)))
        if "Away test" in names or "Gone test" in names or names[0] != "Lead test":
            raise Failure("the party list does not put first who is on this map: %r" % names)
        if shown["rows"][0]["hp"] != 25 or any(row["hp"] is not None for row in shown["rows"][1:]):
            raise Failure("the party list's bars are %r" % [row["hp"] for row in shown["rows"]])
        lead = next(m for m in party_of(session)["members"] if m["name"] == "Lead test")
        if (lead["hp"], lead["maxHp"], lead["x"], lead["y"]) != (30, 120, 7, 9):
            raise Failure("the member's HP and place are kept as %r" % lead)
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-party-list-full.png")
        box = session.read("controlBox('partyList')")
        if box["width"] > 150 or box["height"] > 190:
            raise Failure("the party list takes %d x %d px of a phone" % (box["width"], box["height"]))
        clear_of_hud(session, ("partyList",), "the full party list")
        # A trade request with a name that takes two lines, and a notice with a button: clear of the full list.
        feed(session, "SMSG_TRADE_REQUEST", {"char name": "A Long Name Of 23 Bytes"})
        session.until("the fed trade request", lambda: session.read("windows()")["tradeRequest"], 3)
        clear_of_hud(session, ("tradeAccept", "tradeDecline", "tradeRequestText"), "a trade request beside the full party list")
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-party-list-full-trade-request.png")
        session.tap_control("tradeDecline")
        session.until("the fed trade request declined", lambda: trade_of(session) is None, 4)
        # Fewer members here than rows: those elsewhere and offline show too, without a bar.
        fed_party(session, "Fed party", members[:4])
        rows = session.until("the party list of three", lambda: len(party_of(session)["list"]["rows"]) == 3
                             and party_of(session)["list"]["rows"], 3)
        by_name = {row["name"]: row for row in rows}
        if [row["name"] for row in rows] != ["Lead test", "Away test", "Gone test"] or by_name["Lead test"]["hp"] != 25 \
                or by_name["Away test"]["hp"] is not None or by_name["Away test"]["state"] != "elsewhere" \
                or by_name["Gone test"]["state"] != "offline" or party_of(session)["list"]["more"]:
            raise Failure("the party list of three shows %r" % rows)
        result.append("party list: %d rows and +%d, who is here first, no bar offline or elsewhere, clear of a trade request"
                      % (PARTY_ROWS, len(others) - PARTY_ROWS))

        open_party_window(session, "partyList")
        window = party_of(session)["window"]
        states = {row["name"]: (row["state"], row["leader"], row["kick"]) for row in window["members"]}
        if states != {me["name"]: ("online", False, False), "Lead test": ("online", True, False),
                      "Away test": ("elsewhere", False, False), "Gone test": ("offline", False, False)}:
            raise Failure("the party window lists %r" % states)
        if "elsewhere-1" not in session.read("controlText('partyMember:%d')" % [row["name"] for row in window["members"]].index("Away test")):
            raise Failure("the party window does not say which map a member elsewhere is on")
        if window["canShare"] or window["sharing"] != {"experience": True, "items": True}:
            raise Failure("the party window's sharing is %r (it can change: %r)" % (window["sharing"], window["canShare"]))
        # A member's HP told while the window shows: its rows stay the ones that were there.
        session.js("document.querySelector('#party-members li').dataset.smoke = 'kept'")
        feed(session, "SMSG_PARTY_UPDATE_HP", {"account id": base + 3, "hp": 60, "max hp": 120})
        session.until("the party list to follow the HP told", lambda: party_of(session)["members"][3]["hp"] == 60, 3)
        session.wait(0.3)
        if session.js("document.querySelector('#party-members li').dataset.smoke") != "kept":
            raise Failure("a member's HP told by the server rebuilt the party window's rows")
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-party-window-fed.png")
        close_party_window(session)
        # A computer: F11, the Mana client's key of its social window, and Escape. The browser's own action for
        # F11 (full screen) is cancelled also where the key does nothing: from the chat field.
        session.desktop(True)
        try:
            press(session, "F11")
            session.until("F11 to open the party window", lambda: window_open(session, "party"), 4)
            if args.screenshots:
                session.screenshot(args.screenshots / "desktop-party-window.png")
            press(session, "Escape")
            session.until("Escape to close the party window", lambda: not window_open(session, "party"), 4)
            if not any("F11" in row["keys"] for row in session.read("keys()")):
                raise Failure("the keys window does not list F11")
            press(session, "Enter")
            session.until("the focus in the chat field", lambda: session.read("chat()")["typing"], 3)
            if not cancels(session, "F11", "F11", inside_field=True):
                raise Failure("F11 pressed in the chat field is left to the browser")
            if window_open(session, "party"):
                raise Failure("F11 pressed in the chat field opened the party window")
            press(session, "Escape")
        finally:
            session.desktop(False)

        # A member's line; an ignored member's; a line of someone the party does not list.
        said, unheard = "%s fed line" % token(), "%s unheard" % token()
        feed(session, "SMSG_PARTY_MESSAGE", {"account id": base + 3}, said)
        line = session.until("the member's line", lambda: next((l for l in chat_lines(session) if l["text"] == said), None), 3)
        if (line["kind"], line["speaker"]) != ("party", "Lead test"):
            raise Failure("a member's line is in the history as %r" % line)
        send_chat(session, "/ignore %s" % quoted("Lead test"))
        session.until("the member ignored", lambda: "Lead test" in session.read("chat()")["ignored"], 3)
        feed(session, "SMSG_PARTY_MESSAGE", {"account id": base + 3}, unheard)
        session.wait(0.5)
        if any(l["text"] == unheard for l in chat_lines(session)):
            raise Failure("the party line of an ignored player reached the history")
        send_chat(session, "/unignore %s" % quoted("Lead test"))
        close_chat(session)
        feed(session, "SMSG_PARTY_LEAVE", {"account id": base + 1, "char name": "Away test", "flag": 0})
        told(session, text("party.memberLeft", name="Away test"), "a member leaving")
        if "Away test" in member_names(session):
            raise Failure("a member who left is still listed")
        result.append("party window with who is where, kept through an HP told; F11; a member's line, not an ignored one's; a member leaving told")

        # The command without a party member to hear, and a lost connection.
        session.js("window.webClient.dropConnection()")
        session.until("the lost connection to forget the party", lambda: party_of(session)["name"] is None
                      and not party_of(session)["list"]["shown"], 5)
        session.until("the lost connection to take the party dots off the minimap", lambda: not party_dots(session), 3)
        back_in_game(session, "after a lost connection with a fed party")
        session.wait(1.5)
        if party_of(session)["name"] is not None or tab_index(session, "party") is not None:
            raise Failure("back from a lost connection, the client still has the party the server knows nothing of")
        send_chat(session, "/p %s" % token())
        noticed(session, text("party.notInParty"), "/p without a party")
        close_chat(session)
        result.append("a lost connection forgot the party; /p without a party said so")
    finally:
        if session.read("state()")["connected"]:
            feed(session, "SMSG_PARTY_LEAVE", {"account id": me["id"], "char name": me["name"], "flag": 0})
            session.js("window.webClient.loseMapPackets([], [])")
        try:
            close_chat(session)
            leave_trade(session)
            close_party_window(session)
            for name in ("Lead test",):
                if name in session.read("chat()")["ignored"]:
                    send_chat(session, "/unignore %s" % quoted(name))
                    close_chat(session)
        except (Failure, SystemExit, KeyError, TypeError):
            pass
    return "; ".join(result)


# --- party members on the minimap ------------------------------------------------------------------------------
# The server tells where each party member is to the other members on the same map, once a second while it
# moves (party.cpp, party_send_xyhp_timer; clif_party_xy, to PARTY_SAMEMAP_WOS), and tells all of them again
# after any member's map change, log-in or log-out (party_send_xy_clear).

def minimap_of(session):
    return session.read("minimap()")


def party_dots(session):
    return {dot["name"]: dot for dot in minimap_of(session)["dots"] if dot["kind"] == "party"}


def hex_color(text):
    return tuple(int(text[i:i + 2], 16) for i in (1, 3, 5))


def dot_painted(session, dot, color, what):
    """The minimap shows the color of a dot at its place (a few pixels around its centre)."""
    session.until("the notices over the minimap to go", lambda: not session.read("notices()")
                  and not session.read("announcements()"), 14)
    seen = session.pixels(dot["at"]["x"] - 1, dot["at"]["y"] - 1, 3, 3)
    if not any(max(abs(a - b) for a, b in zip(pixel, color)) <= 12 for pixel in seen):
        raise Failure("%s: the minimap shows %r at (%d, %d), not the party dot's %r" % (
            what, seen[4], dot["at"]["x"], dot["at"]["y"], color))


def step_party_minimap(session, args):
    """Party members on the minimap, fed: a party dot of its own color for a member the server told the place
    of, none for one on another map or offline; a member in sight is drawn where its being is, as it walks,
    whatever place was told, and where it was last seen once it leaves the sight; the enlarged minimap shows
    them too; the dot goes when the member leaves the party, the map or the game, and all of them with a map
    change, until the server tells the places again."""
    clear_windows(session)
    close_chat(session)
    no_party(session)
    session.until("the player to stand still", lambda: not session.read("player()")["moving"], 8)
    me = session.read("player()")
    here = session.read("state()")["map"]
    base = 0x7fffff00
    far, near, away, gone = base + 1, base + 2, base + 3, base + 4
    members = [(me["id"], me["name"], here, 1, 1), (far, "Far test", here, 0, 1), (near, "Near test", here, 0, 1),
               (away, "Away test", "elsewhere-1", 0, 1), (gone, "Gone test", here, 0, 0)]
    spot = next(((me["x"] + dx, me["y"] + dy) for dx, dy in ((2, 0), (-2, 0), (0, 2), (0, -2))
                 if all(session.read("walkable(%d, %d)" % (me["x"] + n * dx // 2, me["y"] + n * dy // 2)) for n in (2, 3, 4, 5))), None)
    if not spot:
        raise Failure("no free row of tiles next to (%d, %d) for a fed party member" % (me["x"], me["y"]))
    step = (spot[0] - me["x"]) // 2, (spot[1] - me["y"]) // 2
    end = (spot[0] + 3 * step[0], spot[1] + 3 * step[1])
    told = (me["x"] - 6 * step[0], me["y"] - 6 * step[1])
    result = []
    try:
        session.js("window.webClient.loseMapPackets(%s, [])" % json.dumps(PARTY_PACKETS + ["CMSG_MAP_LOADED", "CMSG_NAME_REQUEST"]))
        fed_party(session, "Fed party", members)
        session.until("the fed party", lambda: party_of(session)["name"] == "Fed party", 3)
        session.wait(0.3)                       # a redraw of the minimap, at least
        if party_dots(session):
            raise Failure("party dots before the server told any place: %r" % party_dots(session))
        for account, (x, y) in ((far, told), (away, (me["x"] + 1, me["y"])), (gone, (me["x"] - 1, me["y"]))):
            feed(session, "SMSG_PARTY_UPDATE_COORDS", {"account id": account, "x": x, "y": y})
        dots = session.until("the party dot of the member told", lambda: party_dots(session), 3)
        theme = session.read("theme()")
        color = theme["minimapParty"]
        if list(dots) != ["Far test"] or (dots["Far test"]["x"], dots["Far test"]["y"]) != told \
                or dots["Far test"]["seen"] or dots["Far test"]["color"] != color:
            raise Failure("the party dots are %r, not one for Far test at %r in %s" % (dots, told, color))
        if color in (theme["minimapSelf"], theme["minimapPlayer"], theme["minimapNpc"], theme["minimapMonster"]):
            raise Failure("the party dot has the color of another kind of dot: %s" % color)
        if not dots["Far test"]["shown"]:
            raise Failure("a party member six tiles away is outside the minimap: %r" % dots["Far test"])
        dot_painted(session, dots["Far test"], hex_color(color), "a member out of sight")
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-minimap-party.png")
        result.append("a party dot in %s where the server told, none for a member elsewhere or offline" % color)

        # A member in sight: drawn where its being is, as it walks, whatever place the server told a while ago.
        look = {"species": 0, "speed": 150, "sex": 1, "hair style": 1, "hair color": 1}
        feed(session, "SMSG_PLAYER_UPDATE_1", dict(look, **{"block id": near, "pos": pos1(*spot), "gm bits": 0}))
        feed(session, "SMSG_BEING_NAME_RESPONSE", {"block id": near, "char name": "Near test"})
        feed(session, "SMSG_PARTY_UPDATE_COORDS", {"account id": near, "x": told[0], "y": told[1] + 1})
        seen = session.until("the party dot of the member in sight", lambda: party_dots(session).get("Near test"), 3)
        if (seen["x"], seen["y"]) != spot or not seen["seen"]:
            raise Failure("the member in sight is drawn at (%r, %r), not where its being stands, %r" % (seen["x"], seen["y"], spot))
        kinds = [dot["kind"] for dot in minimap_of(session)["dots"] if dot["id"] == near]
        if kinds != ["party"]:
            raise Failure("the member in sight has the dots %r on the minimap" % kinds)
        feed(session, "SMSG_PLAYER_MOVE", dict(look, **{"block id": near, "pos2": pos2(spot[0], spot[1], end[0], end[1])}))
        between = session.until("the party dot to follow the walk", lambda: (lambda d: d and (d["x"], d["y"]) not in (spot, end)
                                and d)(party_dots(session).get("Near test")), 3, step=0.05)
        session.until("the party dot at the end of the walk", lambda: (lambda d: (d["x"], d["y"]) == end)(
            party_dots(session)["Near test"]), 4)
        # Out of sight (too far, as the server says it): where it was last seen, until the server tells more.
        feed(session, "SMSG_BEING_REMOVE", {"block id": near, "type": 0})
        left = session.until("the party dot of a member gone out of sight", lambda: (lambda d: d and not d["seen"] and d)(
            party_dots(session).get("Near test")), 3)
        if (left["x"], left["y"]) != end:
            raise Failure("a member gone out of sight is drawn at (%r, %r), not where it was last seen, %r" % (left["x"], left["y"], end))
        feed(session, "SMSG_PARTY_UPDATE_COORDS", {"account id": near, "x": spot[0], "y": spot[1]})
        session.until("the party dot where the server told next", lambda: (lambda d: (d["x"], d["y"]) == spot)(
            party_dots(session)["Near test"]), 3)
        result.append("a member in sight drawn where its being is, through (%.1f, %.1f) as it walked, then where last seen" % (between["x"], between["y"]))

        # The enlarged minimap shows them too.
        session.tap_control("minimap")
        session.until("the enlarged minimap", lambda: minimap_of(session)["large"], 3)
        large = session.until("the party dots on the enlarged minimap", lambda: (lambda d: len(d) == 2 and all(
            dot["shown"] for dot in d.values()) and d)(party_dots(session)), 3)
        session.wait(0.3)
        dot_painted(session, party_dots(session)["Far test"], hex_color(color), "the enlarged minimap")
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-minimap-party-large.png")
        session.tap_control("minimap")
        session.until("the minimap small again", lambda: not minimap_of(session)["large"], 3)

        # Gone: a member who leaves the party, one who goes to another map, one who goes offline.
        feed(session, "SMSG_PARTY_LEAVE", {"account id": far, "char name": "Far test", "flag": 0})
        session.until("the dot of a member who left to go", lambda: "Far test" not in party_dots(session), 3)
        feed(session, "SMSG_PARTY_UPDATE_COORDS", {"account id": far, "x": told[0], "y": told[1]})
        members = [m for m in members if m[0] != far]
        fed_party(session, "Fed party", [m if m[0] != near else (near, "Near test", "elsewhere-1", 0, 1) for m in members])
        session.until("the dot of a member on another map to go", lambda: not party_dots(session), 3)
        fed_party(session, "Fed party", members)
        session.wait(0.4)
        if party_dots(session):
            raise Failure("a member back on this map is drawn where it was before it left: %r" % party_dots(session))
        feed(session, "SMSG_PARTY_UPDATE_COORDS", {"account id": near, "x": spot[0], "y": spot[1]})
        session.until("the dot of the member told again", lambda: "Near test" in party_dots(session), 3)
        fed_party(session, "Fed party", [m if m[0] != near else (near, "Near test", here, 0, 0) for m in members])
        session.until("the dot of a member offline to go", lambda: not party_dots(session), 3)
        fed_party(session, "Fed party", members)
        feed(session, "SMSG_PARTY_UPDATE_COORDS", {"account id": near, "x": spot[0], "y": spot[1]})
        session.until("the dot of the member told again", lambda: "Near test" in party_dots(session), 3)
        # A map change: every place told was of the map left, until the server tells them again.
        session.js(fed_map_change(here, me["x"], me["y"]))
        session.until("the party dots to go with a map change", lambda: not party_dots(session), 3)
        session.wait(0.4)
        if party_dots(session):
            raise Failure("after a map change the minimap shows the places told before it: %r" % party_dots(session))
        feed(session, "SMSG_PARTY_UPDATE_COORDS", {"account id": near, "x": end[0], "y": end[1]})
        session.until("the dot told after the map change", lambda: (lambda d: d and (d["x"], d["y"]) == end)(
            party_dots(session).get("Near test")), 3)
        feed(session, "SMSG_PARTY_LEAVE", {"account id": me["id"], "char name": me["name"], "flag": 0})
        session.until("the party dots to go with the party", lambda: not party_dots(session), 3)
        result.append("also on the enlarged minimap; gone with a member's leaving, map change or log-out, with the local player's map change and with the party")
    finally:
        if session.read("state()")["connected"]:
            feed(session, "SMSG_BEING_REMOVE", {"block id": near, "type": 0})
            if party_of(session)["name"] is not None:
                feed(session, "SMSG_PARTY_LEAVE", {"account id": me["id"], "char name": me["name"], "flag": 0})
            session.js("window.webClient.loseMapPackets([], [])")
        if minimap_of(session)["large"]:
            session.tap_control("minimap")
    # The map change fed took away the beings around, which the server does not know it should announce again:
    # the game entered after loading the page again has them back.
    load_page_again(session)
    login_slot(session)
    log_in(session, args.user, os.environ["SMOKE_PASSWORD"])
    return "; ".join(result)


def step_trade_at_death(session, args):
    """No trading while dead, which is this client's rule (the server would go on): a trade open with an item
    and coins offered is cancelled when the first player dies (a death fed), both bags and coins end as they
    began, it is said once and the other is told the cancel; a request the first player sent is withdrawn, and
    one it was asked is declined. Each death is ended by a resurrection fed."""
    other = second_player(args)
    me, them = session.read("player()"), other.read("player()")
    text = lambda key, **values: session.read("text(%s, %s)" % (json.dumps(key), json.dumps(values)))
    for player in (session, other):
        close_chat(player)
        clear_windows(player)
    if max(abs(them["x"] - me["x"]), abs(them["y"] - me["y"])) > 3:
        walk_next_to(other, {"x": me["x"], "y": me["y"], "name": me["name"]}, reach=2, taps=40)
    other.until("the second player to stop", lambda: not other.read("player()")["moving"], 6)
    goods = sorted((e for e in session.read("inventory()") if not e["equipped"]), key=lambda e: (e["equipment"], -e["amount"]))
    if not goods:
        raise Failure("the first player carries nothing to trade")
    item, coins = goods[0]["item"], 5
    before = holdings(session, item), holdings(other, item)
    sent = lambda name: sent_of(session, (name,))[name]

    def dies():
        feed(session, "SMSG_BEING_REMOVE", {"block id": me["id"], "type": 1})
        session.until("the death card", lambda: death_shown(session), 3)

    def lives():
        feed(session, "SMSG_BEING_RESURRECT", {"block id": me["id"], "type": 0})
        session.until("the death card to go", lambda: not death_shown(session) and session.read("state()")["canAct"], 3)

    result = []
    try:
        # 1. An open trade with an item and coins in the offer.
        open_trade(session, other)
        offer_item(session, item, 1)
        offer_coins(session, coins)
        other.until("the offer as the second player sees it", lambda: trade_of(other)["theirs"]["coins"] == coins
                    and trade_of(other)["theirs"]["items"], 5, step=0.1)
        cancels_sent = sent("CMSG_TRADE_CANCEL_REQUEST")
        dies()
        noticed(session, text("trade.cancelledDead", name=them["name"]), "a trade open at the death")
        session.until("the cancel asked of the server", lambda: sent("CMSG_TRADE_CANCEL_REQUEST") == cancels_sent + 1, 3)
        wait_both(session, other, "the trade cancelled by the death to close", lambda s: trade_of(s) is None)
        session.wait(0.6)
        if text("trade.cancelled") in session.read("notices()"):
            raise Failure("the trade cancelled by the death was said twice: %r" % session.read("notices()"))
        other.until("a notice that the other cancelled", lambda: any(me["name"] in n for n in other.read("notices()")), 3)
        session.until("the first player's bag and coins as before", lambda: holdings(session, item) == before[0], 4)
        other.until("the second player's bag and coins as before", lambda: holdings(other, item) == before[1], 4)
        if session.read("windows()")["trade"] or not death_shown(session):
            raise Failure("after the trade cancelled by the death: trade window %r, death card %r" % (
                session.read("windows()")["trade"], death_shown(session)))
        lives()
        result.append("an open trade with 1 × item %d and %d coins offered was cancelled, said once, all of it back" % (item, coins))

        # 2. A request the first player sent, waiting for its answer.
        request_by_command(session, other)
        session.until("the request to wait", lambda: trade_state(session) == "requested", 6, step=0.1)
        other.until("the request to show", lambda: trade_state(other) == "asked", 6, step=0.1)
        cancels_sent = sent("CMSG_TRADE_CANCEL_REQUEST")
        dies()
        session.until("the request withdrawn at the death", lambda: trade_of(session) is None
                      and sent("CMSG_TRADE_CANCEL_REQUEST") == cancels_sent + 1, 3)
        other.until("the request to go for the second player", lambda: trade_of(other) is None, 6)
        lives()
        # 3. A request the first player was asked, not answered yet.
        request_by_command(other, session)
        session.until("the request to show", lambda: trade_state(session) == "asked", 6, step=0.1)
        answers = sent("CMSG_TRADE_RESPONSE")
        dies()
        session.until("the request declined at the death", lambda: trade_of(session) is None
                      and sent("CMSG_TRADE_RESPONSE") == answers + 1 and not session.read("windows()")["tradeRequest"], 3)
        other.until("the second player told the decline", lambda: trade_of(other) is None, 6)
        # 4. Asked while dead, for real: declined unseen, and the asker is told.
        request_by_command(other, session)
        noticed(session, text("trade.declinedDead", name=them["name"]), "a real trade request while dead")
        other.until("the second player told the decline", lambda: trade_of(other) is None
                    and any(me["name"] in n for n in other.read("notices()")), 6)
        if trade_of(session) is not None:
            raise Failure("a trade request while dead left %r" % trade_of(session))
        lives()
        result.append("a request sent was withdrawn, one received declined, one asked while dead declined unseen")
        if holdings(session, item) != before[0] or holdings(other, item) != before[1]:
            raise Failure("the bags and coins ended as %r and %r, not as %r" % (holdings(session, item), holdings(other, item), before))
    finally:
        if session.read("player()")["dead"]:
            feed(session, "SMSG_BEING_RESURRECT", {"block id": me["id"], "type": 0})
        try:
            for player in (session, other):
                close_chat(player)
                leave_trade(player)
        except (Failure, SystemExit, KeyError, TypeError):
            pass
    return "; ".join(result)


def step_windows_over_cards(session, args):
    """A window the player opened is over the cards, whatever its height: with the death card and a party
    invitation showing (a death fed), and with a trade request and a party invitation (alive), on a phone, on
    a phone held sideways and on a computer, every window made as tall as a game's can be has its close button
    on top and closes at a tap; the chat's field and its send button, and the enlarged minimap, are on top too;
    and the dialog, the shop and the trade window are stacked over the cards."""
    clear_windows(session)
    close_chat(session)
    no_party(session)
    session.until("the player to stand still", lambda: not session.read("player()")["moving"], 8)
    me = session.read("player()")
    here = session.read("state()")["map"]
    inviter = 0x7fffff00 + 8
    windows = (("status", "status", "closeStatus"), ("quests", "quests", "closeQuests"),
               ("settings", "settings", "closeSettings"), ("party", "party", "closeParty"), ("bag", "bag", "closeBag"))
    sideways = dict(PHONE, width=PHONE["height"], height=PHONE["width"])
    on_top = lambda name: session.read("controlOnTop(%s)" % json.dumps(name))
    checked = 0

    def invitation():
        feed(session, "SMSG_PLAYER_UPDATE_1", {"block id": inviter, "species": 0, "speed": 150, "sex": 1, "hair style": 1,
                                               "hair color": 1, "gm bits": 0, "pos": pos1(me["x"] + 1, me["y"])})
        feed(session, "SMSG_BEING_NAME_RESPONSE", {"block id": inviter, "char name": "Card test"})
        if not session.read("windows()")["partyInvitation"]:
            feed(session, "SMSG_PARTY_INVITED", {"account id": inviter, "party name": "Fed party"})
        session.until("the party invitation", lambda: session.read("windows()")["partyInvitation"], 4)

    def check(screen, cards):
        nonlocal checked
        what = "%s, with %s" % (screen, cards)
        session.js("window.webClient.stretchWindows(Math.round(innerHeight * 0.78))")
        try:
            for control, name, close in windows:
                session.until("the control %s (%s)" % (control, what), lambda: session.read("controlPoint(%s)" % json.dumps(control)), 4)
                session.tap_control(control)
                session.until("the %s window (%s)" % (name, what), lambda: window_open(session, name), 4)
                session.frames(2)
                if not on_top(close) or not on_top(name + "Window"):
                    raise Failure("%s: something lies over the %s window (over its close button: %r)" % (what, name, not on_top(close)))
                session.tap_control(close)
                session.until("the %s window to close at a tap (%s)" % (name, what), lambda: not window_open(session, name), 4)
                checked += 1
        finally:
            session.js("window.webClient.stretchWindows(null)")
        open_chat(session)
        session.frames(2)
        for control in ("chatInput", "chatSend", "closeChat", "chatWindow"):
            if not on_top(control):
                raise Failure("%s: something lies over the chat's %s" % (what, control))
        close_chat(session)
        session.tap_control("minimap")
        session.until("the enlarged minimap (%s)" % what, lambda: minimap_of(session)["large"], 3)
        session.frames(2)
        if not on_top("minimap"):
            raise Failure("%s: something lies over the enlarged minimap" % what)
        session.tap_control("minimap")
        session.until("the minimap small again (%s)" % what, lambda: not minimap_of(session)["large"], 3)

    def screens(cards):
        check("a phone", cards)
        if args.screenshots:
            session.js("window.webClient.stretchWindows(Math.round(innerHeight * 0.78))")
            session.tap_control("settings")
            session.until("the settings window", lambda: window_open(session, "settings"), 4)
            session.screenshot(args.screenshots / ("phone-tall-window-%s.png" % cards.split()[0]))
            session.tap_control("closeSettings")
            session.js("window.webClient.stretchWindows(null)")
        session.cdp.call("Emulation.setDeviceMetricsOverride", **sideways)
        try:
            session.until("the screen turned", lambda: session.js("innerWidth") == sideways["width"], 3)
            session.frames(3)
            check("a phone held sideways", cards)
        finally:
            session.cdp.call("Emulation.setDeviceMetricsOverride", **PHONE)
            session.until("the screen turned back", lambda: session.js("innerWidth") == PHONE["width"], 3)
            session.frames(3)
        session.desktop(True)
        try:
            check("a computer", cards)
        finally:
            session.desktop(False)

    failed = True
    try:
        session.js("window.webClient.loseMapPackets(%s, [])" % json.dumps(
            PARTY_PACKETS + ["CMSG_MAP_LOADED", "CMSG_PLAYER_REBOOT", "CMSG_TRADE_RESPONSE", "CMSG_NAME_REQUEST"]))
        party_waits(session, {"invitation": 120000})
        for name in ("dialogWindow", "shopWindow", "tradeWindow", "chatWindow", "bagWindow", "closeSettings"):
            if not session.read("stacksOver(%s, 'cards')" % json.dumps(name)):
                raise Failure("the cards are stacked over the control %s" % name)
        # Alive: a trade request and a party invitation.
        feed(session, "SMSG_TRADE_REQUEST", {"char name": "Card test"})
        session.until("the fed trade request", lambda: session.read("windows()")["tradeRequest"], 3)
        invitation()
        screens("a trade request and a party invitation")
        session.tap_control("tradeDecline")
        session.until("the fed trade request declined", lambda: trade_of(session) is None, 4)
        # Dead: the death card and the party invitation.
        fed_death(session)
        session.wait(1.6)
        invitation()
        screens("the death card and a party invitation")
        session.tap_control("partyDecline")
        session.until("the party invitation declined", lambda: not session.read("windows()")["partyInvitation"], 4)
        failed = False
    finally:
        session.js("window.webClient.stretchWindows(null)")
        party_waits(session)
        try:
            leave_trade(session)
            if session.read("windows()")["partyInvitation"]:
                session.tap_control("partyDecline")
        except (Failure, SystemExit, KeyError, TypeError):
            pass
        session.js("window.webClient.loseMapPackets([], [])")
    # The death fed is ended by entering the game anew, which also brings back the beings around.
    load_page_again(session)
    login_slot(session)
    log_in(session, args.user, os.environ["SMOKE_PASSWORD"])
    return "%d windows as tall as 78 %% of the screen closed at a tap over the cards, the chat field and the enlarged minimap on top, on a phone, sideways and on a computer; the dialog, the shop and the trade window stacked over the cards" % checked


# --- character creation ----------------------------------------------------------------------------------
# The account of this step must have no character when the step starts, on every run, whatever a run before
# left: the test deletes them itself, speaking the few packets it takes straight to the login
# and char servers (tmwa/tools/protocol.py: 0x64 login, 0x65 connect to the char server, 0x68 delete).

def chat_input(session):
    return session.read("chat()")["input"]


def type_in_chat(session, text):
    """Empties the chat field, puts the focus in it and types, as a keyboard would."""
    open_chat(session)
    session.tap_control("chatInput")
    session.js("window.webClient.setChatInput('')")
    session.type(text)
    session.until("the typed text in the chat field", lambda: chat_input(session) == text, 3)


def step_chat_recall(session, args):
    """Up and Down in the chat field go through what was typed before in this session, as in the Mana client;
    past the newest line, Down gives back what was being typed."""
    open_chat(session)
    first, second = "/help", "/" + token()
    send_chat(session, first)
    session.wait(0.3)
    send_chat(session, second)
    session.wait(0.3)
    type_in_chat(session, "half written")
    seen = []
    for key, expected in (("ArrowUp", second), ("ArrowUp", first), ("ArrowDown", second),
                          ("ArrowDown", "half written")):
        press(session, key)
        session.until("%s to give %r in the chat field" % (key, expected), lambda: chat_input(session) == expected, 3)
        seen.append(expected)
    if not session.read("chat()")["open"]:
        raise Failure("the arrows in the chat field closed the chat")
    session.js("window.webClient.setChatInput('')")
    close_chat(session)
    return "Up and Down gave back: %s" % " > ".join(repr(t) for t in seen)


def step_name_completion(session, args):
    """Tab completes the word before the caret: a name of a player in sight or heard in the chat (quoted after
    a command when it has spaces), or a command of the chat; a second Tab goes to the next match."""
    other = second_player(args)
    name = other.read("player()")["name"]
    session.until("the second player in sight", lambda: being(session, name), 10)
    results = []
    expected = "/w %s " % quoted(name)
    type_in_chat(session, "/w " + name[:3])
    press(session, "Tab")
    session.until("Tab to complete %r" % name, lambda: chat_input(session) == expected, 3)
    results.append("%r > %r" % ("/w " + name[:3], expected))
    type_in_chat(session, "hello " + name[:3].lower())
    press(session, "Tab")
    session.until("Tab to complete the name in a line of chat", lambda: chat_input(session) == "hello %s " % name, 3)
    results.append("in a line of chat > %r" % chat_input(session))
    type_in_chat(session, "/wh")
    cycle = []
    for _ in range(3):
        press(session, "Tab")
        session.wait(0.2)
        cycle.append(chat_input(session))
    if cycle != ["/whisper ", "/who ", "/whisper "]:
        raise Failure("Tab after /wh gave %r, not /whisper, /who and /whisper again" % cycle)
    results.append("/wh > %s" % " > ".join(repr(c) for c in cycle))
    if session.read("windows()")["chat"] is False or not session.read("chat()")["typing"]:
        raise Failure("Tab took the focus out of the chat field")
    session.js("window.webClient.setChatInput('')")
    close_chat(session)
    return "; ".join(results)


def step_ignore(session, args):
    """Ignoring a player, as in the Mana client and kept in the browser per account: /ignore NAME hides that
    player's chat, whispers and speech bubbles, /ignore alone lists who is ignored, /unignore NAME undoes it;
    on a phone, tapping a line of that player and the ignore button does the same without typing."""
    other = second_player(args)
    me, them = session.read("player()")["name"], other.read("player()")["name"]
    open_chat(session)
    send_chat(session, "/ignore %s" % quoted(them))
    session.until("%s in the ignored list" % them, lambda: them in session.read("chat()")["ignored"], 3)
    before = len(chat_lines(session))
    said, whispered = "%s no me oyes" % token(), "%s tampoco esto" % token()
    close_chat(other)
    send_chat(other, said)
    other.wait(2.5)
    send_chat(other, "/w %s %s" % (quoted(me), whispered))
    other.until("the second player to hear its own line", lambda: any(l["text"] == said for l in chat_lines(other)), 5)
    session.wait(2.5)
    got = [l for l in chat_lines(session)[before:] if l["text"] in (said, whispered)]
    if got:
        raise Failure("lines of an ignored player reached the history: %r" % got)
    if (being(session, them) or {}).get("speech"):
        raise Failure("an ignored player shows a speech bubble: %r" % being(session, them)["speech"])
    send_chat(session, "/ignore")
    listed = session.until("/ignore to list the ignored players",
                           lambda: [l for l in chat_lines(session)[before:] if l["kind"] == "info" and them in l["text"]], 3)
    send_chat(session, "/unignore %s" % quoted(them))
    session.until("%s out of the ignored list" % them, lambda: them not in session.read("chat()")["ignored"], 3)
    heard = "%s now it shows" % token()
    other.wait(2.5)
    send_chat(other, heard)
    session.until("the line of a player no longer ignored", lambda: any(l["text"] == heard for l in chat_lines(session)), 6)
    # On a phone: tap a line of that player, which opens its tab, then the ignore button; tap it again to undo.
    open_tab(session, "general")
    index = max(i for i, l in enumerate(shown_lines(session)) if l["text"] == heard)
    session.tap_control("chatLine:%d" % index)
    session.until("the tab of the player of the line tapped", lambda: is_open_tab(session, "whisper", them)
                  and session.read("chat()")["recipient"] == them, 4)
    if not session.read("controlPoint('chatIgnore')"):
        raise Failure("on a whisper tab, the chat window shows no ignore button")
    if args.screenshots:
        session.screenshot(args.screenshots / "phone-chat-ignore.png")
    session.tap_control("chatIgnore")
    session.until("the ignore button to ignore %s" % them, lambda: them in session.read("chat()")["ignored"], 3)
    session.tap_control("chatIgnore")
    session.until("the ignore button again to stop ignoring %s" % them,
                  lambda: them not in session.read("chat()")["ignored"], 3)
    close_tab(session, them)
    close_chat(session)
    close_tab(other, me)
    close_chat(other)
    return ("/ignore hid the line and the whisper of %s and its bubble; /ignore listed %r; /unignore let the next "
            "line through; the ignore button of a whisper tab ignored and unignored by touch" % (them, listed[0]["text"]))


def emote_of(session, name=None):
    """The emote over the local player (name None) or over the player of that name, or None."""
    seen = session.read("player()") if name is None else (being(session, name) or {})
    return seen.get("emote")


def step_emotes(session, args):
    """Emotes, as in the Mana client: Alt + 1 shows the first emote over the local player and the other player
    sees it; from a phone, the emote picker of the chat sends one by touch and the first player sees it. The
    client takes Alt + the number keys from the browser, and only those."""
    other = second_player(args)
    me, them = session.read("player()")["name"], other.read("player()")["name"]
    close_chat(session)
    close_chat(other)
    sent_before = sent(session, "CMSG_PLAYER_EMOTE")
    if not cancels(session, "1", "Digit1", altKey=True):
        raise Failure("the client did not take Alt + 1 from the browser")
    for key, code in (("d", "KeyD"), ("F4", "F4")):      # (Alt + an arrow turns: step "turning")
        if cancels(session, key, code, altKey=True):
            raise Failure("the client took Alt + %s from the browser" % key)
    if sent(session, "CMSG_PLAYER_EMOTE") != sent_before + 1:
        raise Failure("Alt + 1 sent %d emotes" % (sent(session, "CMSG_PLAYER_EMOTE") - sent_before))
    mine = session.until("the emote over the local player", lambda: emote_of(session), 3, step=0.1)
    seen = other.until("the other player to see the emote", lambda: emote_of(other, me), 3, step=0.1)
    if mine["id"] != 0 or seen["id"] != 0:
        raise Failure("Alt + 1 showed the emote %r here and %r there, not the first one (0)" % (mine, seen))
    try:
        session.until("the emote's particles on screen", lambda: session.read("state()")["particles"] > 0, 1.2, step=0.1)
    except Failure:
        raise Failure("the emote put nothing on screen")
    session.until("the emote to go away", lambda: not emote_of(session), 4)
    result = ["Alt + 1 showed emote 0 (%s) here and there, gone after a moment; Alt + D and F4 stayed "
              "the browser's" % mine["name"]]
    # A phone: the picker of the chat.
    open_chat(other)
    other.tap_control("chatEmotes")
    other.until("the emote picker", lambda: other.read("emotes()")["open"], 3)
    picker = other.read("emotes()")
    if len(picker["emotes"]) < 12:
        raise Failure("the emote picker offers %d emotes" % len(picker["emotes"]))
    if args.screenshots:
        other.screenshot(args.screenshots / "phone-emote-picker.png")
    other.tap_control("emote:2")
    got = session.until("the first player to see the emote sent by touch", lambda: emote_of(session, them), 4, step=0.1)
    if got["id"] != picker["emotes"][2]["id"]:
        raise Failure("the first player saw the emote %r, not %r" % (got, picker["emotes"][2]))
    if other.read("chat()")["open"] or other.read("emotes()")["open"]:
        raise Failure("the chat or the picker stayed open after sending an emote")
    result.append("the picker (%d emotes) sent %s by touch and the other player saw it" % (len(picker["emotes"]), got["name"]))
    # An ignored player's emote is not shown.
    session.wait(1.5)                   # the server takes one emote a second
    open_chat(session)
    send_chat(session, "/ignore %s" % quoted(them))
    session.until("the other player ignored", lambda: them in session.read("chat()")["ignored"], 3)
    close_chat(session)
    session.until("the earlier emote to go away", lambda: not emote_of(session, them), 4)
    other.key("Alt", True, MODIFIERS["Alt"])
    press(other, "2", MODIFIERS["Alt"])
    other.key("Alt", False)
    other.until("the emote over the second player", lambda: emote_of(other), 3, step=0.1)
    session.wait(0.8)
    if emote_of(session, them):
        raise Failure("the emote of an ignored player shows")
    open_chat(session)
    send_chat(session, "/unignore %s" % quoted(them))
    close_chat(session)
    if args.screenshots:
        session.desktop(True)
        try:
            press(session, "F7")
            session.until("F7 to open the chat", lambda: session.read("chat()")["open"], 3)
            session.click(session.read("controlPoint('chatEmotes')"))
            session.until("the emote picker on a computer", lambda: session.read("emotes()")["open"], 3)
            session.screenshot(args.screenshots / "desktop-emote-picker.png")
            press(session, "F7")
            session.until("F7 to close the chat", lambda: not session.read("chat()")["open"], 3)
        finally:
            session.desktop(False)
    result.append("an ignored player's emote did not show")
    return "; ".join(result)


# --- trade between players ---------------------------------------------------------------------------------

def trade_of(session):
    return session.read("trade()")


def trade_state(session):
    return (trade_of(session) or {}).get("state")


def owned_amount(session, item):
    return sum(e["amount"] for e in session.read("inventory()") if e["item"] == item)


def wait_both(first, second, what, condition, timeout=6):
    first.until("%s (first player)" % what, lambda: condition(first), timeout, step=0.1)
    second.until("%s (second player)" % what, lambda: condition(second), timeout, step=0.1)


def ask_and_accept(asker, asked, how):
    """asker asks asked for a trade (how: 'menu' taps the player on the map and the player menu's Trade,
    'command' types /trade NAME) and asked accepts it; both trade windows end up open."""
    them = asked.read("player()")["name"]
    if how == "menu":
        seen = asker.until("the other player in sight", lambda: being(asker, them), 6)
        tap_being(asker, seen["id"], lambda: asker.read("windows()")["playerMenu"], "the player menu")
        menu = asker.read("playerMenu()")
        if menu["name"] != them:
            raise Failure("the player menu opened for %r, not for %r" % (menu["name"], them))
        pace(asker)
        asker.tap_control("playerMenuTrade")
    else:
        pace(asker)
        send_chat(asker, "/trade %s" % quoted(them))
    asker.until("the request to be waiting for an answer", lambda: trade_state(asker) == "requested", 6, step=0.1)
    me = asker.read("player()")["name"]
    asked.until("the trade request to show", lambda: trade_state(asked) == "asked"
                and asked.read("windows()")["tradeRequest"], 6, step=0.1)
    if trade_of(asked)["partner"] != me:
        raise Failure("the trade request says it comes from %r, not %r" % (trade_of(asked)["partner"], me))
    asked.tap_control("tradeAccept")
    wait_both(asker, asked, "the trade window to open",
              lambda s: trade_state(s) == "open" and s.read("windows()")["trade"])


def offer_item(session, item, amount):
    """Picks the item in the trade window's bag, sets how many and puts them into the offer."""
    bag = trade_of(session)["bag"]
    index = next((i for i, e in enumerate(bag) if e["item"] == item), None)
    if index is None:
        raise Failure("the trade window's bag does not list item %d: %r" % (item, bag))
    session.tap_control("tradeBagItem:%d" % index)
    session.until("the item picked", lambda: trade_of(session)["picked"] == bag[index]["slot"], 3, step=0.1)
    for _ in range(amount - 1):
        session.tap_control("tradeMore")
        session.wait(0.1)
    if trade_of(session)["amount"] != amount:
        raise Failure("the amount to offer is %r, not %d" % (trade_of(session)["amount"], amount))
    session.tap_control("tradeAdd")
    session.until("the item in the offer", lambda: any(e["item"] == item and e["amount"] == amount
                                                       for e in trade_of(session)["mine"]["items"]), 5, step=0.1)


def offer_coins(session, coins):
    session.js("window.webClient.setTradeCoins(%d)" % coins)
    session.tap_control("tradeCoinsSet")
    session.until("the coins in the offer", lambda: trade_of(session)["mine"]["coins"] == coins, 3, step=0.1)


def finish_trade(first, second):
    """Both agree to a trade whose two offers are confirmed; waits for the windows to close."""
    for player in (first, second):
        player.until("the button to agree", lambda: trade_of(player)["canAgree"]
                     and player.read("controlPoint('tradeAgree')"), 5, step=0.1)
        player.tap_control("tradeAgree")
    wait_both(first, second, "the trade to finish", lambda s: trade_of(s) is None)


def step_trade(session, args):
    """A trade between the two players, as in the Mana client against tmwAthena: a request declined; a full
    trade where an item and coins change hands, with the other side's change after a confirmation shown; a
    trade cancelled halfway with everything back where it was; and one more that gives it all back."""
    other = second_player(args)
    me, them = session.read("player()")["name"], other.read("player()")["name"]
    for player in (session, other):
        close_chat(player)
        clear_windows(player)
    there = other.read("player()")
    here = session.read("player()")
    if max(abs(there["x"] - here["x"]), abs(there["y"] - here["y"])) > 3:
        walk_next_to(other, {"x": here["x"], "y": here["y"], "name": me}, reach=2, taps=40)
    other.until("the second player to stop", lambda: not other.read("player()")["moving"], 6)
    # What changes hands: one of something the first player carries and does not wear, and coins.
    goods = [e for e in session.read("inventory()") if not e["equipped"]]
    if not goods:
        raise Failure("the first player carries nothing to trade")
    goods.sort(key=lambda e: (e["equipment"], -e["amount"]))
    item = goods[0]["item"]
    coins = 5
    before = {"mine": (owned_amount(session, item), session.read("player()")["coins"]),
              "theirs": (owned_amount(other, item), other.read("player()")["coins"])}
    if before["mine"][1] < coins + 1:
        raise Failure("the first player has %d coins, fewer than the test gives" % before["mine"][1])
    results = []

    # 1. Declined: asked through the player menu, declined from the request.
    seen = session.until("the other player in sight", lambda: being(session, them), 6)
    tap_being(session, seen["id"], lambda: session.read("windows()")["playerMenu"], "the player menu")
    if args.screenshots:
        session.screenshot(args.screenshots / "phone-player-menu.png")
    pace(session)
    session.tap_control("playerMenuTrade")
    session.until("the request to be waiting", lambda: trade_state(session) == "requested", 6, step=0.1)
    other.until("the request to show", lambda: trade_state(other) == "asked", 6, step=0.1)
    other.tap_control("tradeDecline")
    wait_both(session, other, "the request to end", lambda s: trade_of(s) is None)
    session.until("a notice that the request was declined", lambda: any(them in n for n in session.read("notices()")), 3)
    results.append("a request declined")

    # 2. A full trade, asked with /trade: one item and coins from the first player to the second.
    ask_and_accept(session, other, "command")
    offer_item(session, item, 1)
    other.until("the item in the other's offer as the second player sees it",
                lambda: any(e["item"] == item and e["amount"] == 1 for e in trade_of(other)["theirs"]["items"]), 5, step=0.1)
    if owned_amount(session, item) != before["mine"][0] - 1:
        raise Failure("the item offered still counts in the bag: %d" % owned_amount(session, item))
    offer_coins(session, coins)
    other.until("the coins as the second player sees them", lambda: trade_of(other)["theirs"]["coins"] == coins, 5, step=0.1)
    # The second player confirms its empty offer; then the first changes its coins: the second sees the change.
    other.tap_control("tradeConfirm")
    wait_both(other, session, "the second player's offer confirmed", lambda s: trade_of(s)[
        "mine" if s is other else "theirs"]["confirmed"])
    if trade_of(other)["mine"]["items"] or trade_of(session)["theirs"]["items"]:
        raise Failure("confirming an empty offer put something in it: %r" % trade_of(other)["mine"]["items"])
    offer_coins(session, coins + 1)
    other.until("the change after the confirmation shown", lambda: trade_of(other)["changedAfterConfirm"]
                and trade_of(other)["theirs"]["coins"] == coins + 1, 5, step=0.1)
    if args.screenshots:
        other.screenshot(args.screenshots / "phone-trade.png")
        session.desktop(True)
        try:
            session.screenshot(args.screenshots / "desktop-trade.png")
        finally:
            session.desktop(False)
    if trade_of(other)["canAgree"]:
        raise Failure("the second player can agree before the first confirmed")
    session.tap_control("tradeConfirm")
    finish_trade(session, other)
    after = {"mine": (owned_amount(session, item), session.read("player()")["coins"]),
             "theirs": (owned_amount(other, item), other.read("player()")["coins"])}
    expected = {"mine": (before["mine"][0] - 1, before["mine"][1] - coins - 1),
                "theirs": (before["theirs"][0] + 1, before["theirs"][1] + coins + 1)}
    session.until("the first player's bag and coins after the trade", lambda: (
        owned_amount(session, item), session.read("player()")["coins"]) == expected["mine"], 4)
    other.until("the second player's bag and coins after the trade", lambda: (
        owned_amount(other, item), other.read("player()")["coins"]) == expected["theirs"], 4)
    results.append("1 × item %d and %d coins changed hands (the change after a confirmation was shown)" % (item, coins + 1))

    # 3. Cancelled halfway: the second player asks through the player menu, offers it all back, the first cancels.
    ask_and_accept(other, session, "menu")
    offer_item(other, item, 1)
    offer_coins(other, coins + 1)
    session.until("the second player's offer", lambda: trade_of(session)["theirs"]["coins"] == coins + 1
                  and trade_of(session)["theirs"]["items"], 5, step=0.1)
    session.tap_control("tradeCancel")
    wait_both(session, other, "the cancelled trade to close", lambda s: trade_of(s) is None)
    other.until("the item back in the second player's bag", lambda: (
        owned_amount(other, item), other.read("player()")["coins"]) == expected["theirs"], 4)
    other.until("a notice that the other cancelled", lambda: any(me in n for n in other.read("notices()")), 3)
    results.append("a trade cancelled halfway gave the item back")

    # 4. Everything back, from the second player to the first, both confirming before agreeing.
    ask_and_accept(other, session, "command")
    offer_item(other, item, 1)
    offer_coins(other, coins + 1)
    other.tap_control("tradeConfirm")
    session.until("the second player's offer confirmed", lambda: trade_of(session)["theirs"]["confirmed"], 5, step=0.1)
    session.tap_control("tradeConfirm")
    finish_trade(session, other)
    session.until("the first player's bag and coins as before", lambda: (
        owned_amount(session, item), session.read("player()")["coins"]) == before["mine"], 4)
    other.until("the second player's bag and coins as before", lambda: (
        owned_amount(other, item), other.read("player()")["coins"]) == before["theirs"], 4)
    results.append("all of it given back")
    return "; ".join(results)


# The server takes one trade request every 2 s from a player and drops the rest without a word
# (clif_check_packet_flood, rate 2000 of 0x00e4): the test leaves that much between a player's requests,
# whichever way they are asked (the player menu or /trade).
REQUEST_EVERY = 2.3


def pace(player):
    """Waits until the player may ask for a trade again."""
    last = getattr(player, "last_request", 0)
    if time.time() - last < REQUEST_EVERY:
        player.wait(REQUEST_EVERY - (time.time() - last))
    player.last_request = time.time()


def request_by_command(asker, asked):
    pace(asker)
    send_chat(asker, "/trade %s" % quoted(asked.read("player()")["name"]))


def open_trade(asker, asked):
    """asker asks with /trade, asked accepts; both windows open."""
    request_by_command(asker, asked)
    asker.until("the request to wait", lambda: trade_state(asker) == "requested", 6, step=0.1)
    asked.until("the request to show", lambda: trade_state(asked) == "asked", 6, step=0.1)
    asked.tap_control("tradeAccept")
    wait_both(asker, asked, "the trade window to open", lambda s: trade_state(s) == "open")


def leave_trade(player):
    """Ends whatever trade or request the player has, by its controls (after a failed step)."""
    state = trade_state(player)
    control = {"open": "tradeCancel", "asked": "tradeDecline", "requested": "tradeRequestCancel"}.get(state)
    if control and player.read("controlPoint(%s)" % json.dumps(control)):
        player.tap_control(control)
        player.until("the trade to end", lambda: trade_of(player) is None, 6)


def end_both(first, second):
    for player in (first, second):
        if trade_of(player):
            player.tap_control("tradeCancel" if trade_state(player) == "open" else
                               "tradeDecline" if trade_state(player) == "asked" else "tradeRequestCancel")
    wait_both(first, second, "no trade on either side", lambda s: trade_of(s) is None, 8)


def holdings(player, item):
    return owned_amount(player, item), player.read("player()")["coins"]


def empty_trade(asker, asked):
    """A trade where nobody offers anything, confirmed and agreed by both."""
    open_trade(asker, asked)
    for player in (asker, asked):
        player.tap_control("tradeConfirm")
    finish_trade(asker, asked)


def step_trade_unasked_answer(session, args):
    """An 'accepted' that the asked player did not give must not open that player's window."""
    other = second_player(args)
    for player in (session, other):
        close_chat(player)
    request_by_command(other, session)
    session.until("the request to show", lambda: trade_state(session) == "asked", 6, step=0.1)
    other.js("window.webClient.sendPacket('CMSG_TRADE_RESPONSE', {type: 3})")
    session.wait(1.5)
    if session.read("windows()")["trade"] or trade_state(session) != "asked":
        raise Failure("an answer the asked player did not give opened its trade window (state %r)" % trade_state(session))
    session.tap_control("tradeDecline")
    wait_both(session, other, "both trades to end", lambda s: trade_of(s) is None, 8)
    return "an 'accepted' not given by the asked player left the request waiting; declining ended it on both sides"


def step_trade_request_swap(session, args):
    """A request that arrives while the local player waits for an answer proves the server no longer holds the
    local player's own (it never asks a player that is trading): that request is shown, with its name."""
    other = second_player(args)
    request_by_command(session, other)
    session.until("the request to wait", lambda: trade_state(session) == "requested", 6, step=0.1)
    other.until("the request to show", lambda: trade_state(other) == "asked", 6, step=0.1)
    stranger = "Some Stranger"
    session.js("window.webClient.receivePacket('SMSG_TRADE_REQUEST', {'char name': %s})" % json.dumps(stranger))
    session.until("the stranger's request to show", lambda: trade_state(session) == "asked"
                  and trade_of(session)["partner"] == stranger and session.read("windows()")["tradeRequest"], 3, step=0.1)
    if stranger not in session.read("controlText('tradeRequestText')"):
        raise Failure("the request card does not name %r" % stranger)
    session.tap_control("tradeDecline")
    end_both(session, other)
    return "while waiting for %s, a request of %r replaced it and was shown" % (other.read("player()")["name"], stranger)


def break_trade(victim, breaker, item, coins):
    """victim asks, breaker accepts, victim offers item and coins, and breaker's client sends an answer that does
    not belong to an open trade. Returns what the server did:
    - 'ended': it ended the trade on both sides;
    - 'ignored': the trade stayed open. Then the same answer is fed to both clients as if the server had sent it
      (receivePacket), so what the client does about it is tested either way."""
    open_trade(victim, breaker)
    offer_item(victim, item, 1)
    offer_coins(victim, coins)
    breaker.until("the offer seen", lambda: trade_of(breaker)["theirs"]["coins"] == coins, 5, step=0.1)
    breaker.js("window.webClient.sendPacket('CMSG_TRADE_RESPONSE', {type: 4})")
    try:
        victim.until("the server to end the trade", lambda: trade_of(victim) is None, 2, step=0.1)
        server = "ended"
    except Failure:
        if trade_of(breaker) is None or trade_state(breaker) != "open":
            raise Failure("the trade ended on one side only after a stray answer (breaker %r)" % trade_state(breaker))
        server = "ignored"
        for player in (victim, breaker):
            player.js("window.webClient.receivePacket('SMSG_TRADE_RESPONSE', {type: 4})")
        victim.until("the broken trade to end", lambda: trade_of(victim) is None, 6, step=0.1)
    breaker.until("the broken trade to end on the other side", lambda: trade_of(breaker) is None, 6, step=0.1)
    return server


def step_trade_broken_off(session, args):
    """After a trade that ended on an answer that did not belong to it, the client says the trade ended
    abnormally, keeps its bag as the server has it, and clears its offer before the next trade, asked by the
    other (incoming) or by itself (outgoing): two empty trades afterwards change nothing in either bag."""
    other = second_player(args)
    goods = sorted((e for e in session.read("inventory()") if not e["equipped"]), key=lambda e: (e["equipment"], -e["amount"]))
    item = goods[0]["item"]
    before = holdings(session, item), holdings(other, item)
    results = []
    for way in ("incoming", "outgoing"):
        server = break_trade(session, other, item, 5)
        session.until("the bag as the server has it", lambda: holdings(session, item) == before[0], 4)
        if not (session.read("tradeSafety()") or {}).get("tainted"):
            raise Failure("after a trade broken by the other side the client does not know an offer may be left")
        if way == "incoming":
            # The other asks: the client clears the old offer with that request instead of showing it.
            request_by_command(other, session)
            session.until("the old offer cleared", lambda: not session.read("tradeSafety()")["tainted"], 8, step=0.1)
            wait_both(session, other, "no trade after the clearing", lambda s: trade_of(s) is None, 8)
            empty_trade(other, session)
        else:
            pace(session)
            send_chat(session, "/trade %s" % quoted(other.read("player()")["name"]))
            session.until("the old offer cleared and the real request sent", lambda: not session.read("tradeSafety()")["tainted"]
                          and trade_state(session) == "requested" and not session.read("tradeSafety()")["cleaning"], 10, step=0.1)
            session.last_request = time.time()
            other.until("the real request", lambda: trade_state(other) == "asked", 6, step=0.1)
            other.tap_control("tradeAccept")
            wait_both(session, other, "the window", lambda s: trade_state(s) == "open")
            for player in (session, other):
                player.tap_control("tradeConfirm")
            finish_trade(session, other)
        after = holdings(session, item), holdings(other, item)
        if after != before:
            raise Failure("the next trade (%s) changed a bag: before %r, after %r" % (way, before, after))
        results.append("%s: cleared, both bags unchanged" % way)
    said = {"ignored": "the server ignored the answer; the client was fed it",
            "ended": "the server ended the trade"}[server]
    return "%s; %s" % (said, "; ".join(results))


def step_trade_pacing(session, args):
    """The server drops a second packet of a kind that comes within 100 ms (2 s for a request) without a word: two
    items offered at once both get in, and a second request within 2 s is told, not lost."""
    other = second_player(args)
    open_trade(session, other)
    bag = trade_of(session)["bag"]
    if len(bag) < 2:
        raise Failure("the first player needs two kinds of things to offer, has %r" % bag)
    # Two items, as fast as fingers can't: both clicks in one go.
    session.js("""(() => { const pick = (i) => document.querySelectorAll('#trade-bag button')[i].click();
        pick(0); document.getElementById('trade-add').click();
        pick(0); document.getElementById('trade-add').click(); })()""")
    session.until("both items in the offer", lambda: len(trade_of(session)["mine"]["items"]) == 2
                  and len(trade_of(other)["theirs"]["items"]) == 2, 5, step=0.1)
    session.tap_control("tradeCancel")
    wait_both(session, other, "the trade to end", lambda s: trade_of(s) is None, 6)
    # A request right after another one. The second line waits in the chat field, so that it goes out the moment
    # the first request is cancelled here: typing it then, and waiting for the other player to see the cancel,
    # took more than the 2 s on a loaded machine, and the second request was rightly let through.
    line = "/trade %s" % quoted(other.read("player()")["name"])
    too_soon = session.read("text('trade.tooSoon')")
    for attempt in range(3):
        pace(session)
        send_chat(session, line)
        first = session.last_chat
        session.until("the request to wait", lambda: trade_state(session) == "requested", 6, step=0.1)
        session.tap_control("tradeRequestCancel")
        session.until("the request to end here", lambda: trade_of(session) is None, 3, step=0.05)
        # The chat opened, the line written and sent in one go, as fast as the page takes it.
        session.js("""(() => { if (document.getElementById('chat').hidden) document.getElementById('open-chat').click();
            window.webClient.setChatInput(%s); document.getElementById('chat-send').click(); })()""" % json.dumps(line))
        session.last_chat = time.time()
        if time.time() - first < 1.8:
            break
        # Too slow to tell: whatever went out is ended, and it is tried again.
        session.wait(1.0)
        if trade_of(session):
            session.tap_control("tradeRequestCancel")
        wait_both(session, other, "the request to end", lambda s: trade_of(s) is None, 6)
    else:
        raise Failure("three times the second request could not be sent within 1.8 s of the first")
    session.until("a notice that it is too soon", lambda: trade_of(session) is None
                  and too_soon in session.read("notices()"), 3, step=0.1)
    wait_both(session, other, "the request to end", lambda s: trade_of(s) is None, 6)
    session.last_request = time.time()
    return "two items offered at once both went in; a request 2 s after another was told to wait"


def step_trade_confirming(session, args):
    """From the tap on "Confirm", the local offer is frozen (coins typed after it are not shown as offered), and
    what the other changed in the second before counts as changed. Enter pressed as the window opens (a chat
    line just sent) does not confirm."""
    other = second_player(args)
    request_by_command(session, other)
    other.until("the request to show", lambda: trade_state(other) == "asked", 6, step=0.1)
    confirms = sent(session, "CMSG_TRADE_ADD_COMPLETE")
    other.tap_control("tradeAccept")
    session.until("the window", lambda: session.read("windows()")["trade"], 5, step=0.02)
    press(session, "Enter")
    session.wait(0.8)
    if sent(session, "CMSG_TRADE_ADD_COMPLETE") != confirms or trade_of(session)["mine"]["confirmed"]:
        raise Failure("Enter pressed as the window opened confirmed the offer")
    offer_coins(session, 3)
    other.until("the window on the other side", lambda: trade_state(other) == "open", 5, step=0.1)
    other.until("the first coins", lambda: trade_of(other)["theirs"]["coins"] == 3, 5, step=0.1)
    # The first changes its coins; a moment later the second confirms: that change counts as late for it.
    offer_coins(session, 2)
    other.wait(0.3)
    other.tap_control("tradeConfirm")
    other.until("the confirmation", lambda: trade_of(other)["mine"]["confirmed"], 5, step=0.1)
    other.until("the changed coins", lambda: trade_of(other)["theirs"]["coins"] == 2, 5, step=0.1)
    if not trade_of(other)["changedAfterConfirm"]:
        raise Failure("the other's coins, changed just before the confirmation, are not marked as changed")
    # The first confirms and at once types other coins: they are not offered.
    session.js("""(() => { document.getElementById('trade-confirm').click();
        window.webClient.setTradeCoins(9); document.getElementById('trade-coins-set').click(); })()""")
    session.until("the confirmation", lambda: trade_of(session)["mine"]["confirmed"], 5, step=0.1)
    other.wait(0.5)
    if trade_of(session)["mine"]["coins"] != 2 or trade_of(other)["theirs"]["coins"] != 2:
        raise Failure("coins typed after the tap on Confirm show as offered: %r here, %r there"
                      % (trade_of(session)["mine"]["coins"], trade_of(other)["theirs"]["coins"]))
    session.tap_control("tradeCancel")
    wait_both(session, other, "the trade to end", lambda s: trade_of(s) is None, 6)
    return "Enter as the window opened did nothing; coins typed after Confirm were not offered; the other's change just before it was marked"


def read_exactly(sock, count):
    data = b""
    while len(data) < count:
        chunk = sock.recv(count - len(data))
        if not chunk:
            raise Failure("the game server closed the connection while the test was cleaning its account")
        data += chunk
    return data


def delete_characters(url, user, password, only=None):
    """Deletes the characters of an account whose names are in `only` (every one when only is None). Returns
    the names the account had before, or None if the account does not exist."""
    try:
        return delete_characters_now(url, user, password, only)
    except OSError as error:
        raise Failure("the game server did not answer while the test was cleaning its account: %s" % error)


def list_characters(url, user, password):
    """The names of an account's characters, or None if the account does not exist. Deletes nothing."""
    return delete_characters(url, user, password, only=[])


def delete_characters_now(url, user, password, only=None):
    with urllib.request.urlopen(urllib.parse.urljoin(url, "config.json"), timeout=5) as answer:
        config = json.load(answer)
    for _ in range(5):
        with socket.create_connection((config["gameHost"], config.get("gamePort", 6901)), timeout=10) as login:
            login_made()
            login.sendall(struct.pack("<HI24s24sB", 0x64, 8, user.encode(), password.encode(), 0))
            while True:
                packet, = struct.unpack("<H", read_exactly(login, 2))
                if packet != 0x63:                       # the update host comes first, when there is one
                    break
                length, = struct.unpack("<H", read_exactly(login, 2))
                read_exactly(login, length - 4)
            if packet == 0x6a:                           # refused: code 0 is "no such account"
                code = read_exactly(login, 21)[0]
                if code == 0:
                    return None
                raise Failure("the login server refused the character creation account (code %d)" % code)
            if packet == 0x81:                           # one login every few seconds per address
                read_exactly(login, 1)
                time.sleep(6)
                continue
            if packet != 0x69:
                raise Failure("unexpected answer 0x%04x from the login server" % packet)
            length, = struct.unpack("<H", read_exactly(login, 2))
            body = read_exactly(login, length - 4)
            id1, account, id2 = struct.unpack_from("<III", body, 0)
            sex = body[42]
            ip = socket.inet_ntoa(body[43:47])
            port, = struct.unpack_from("<H", body, 47)
            break
    else:
        raise Failure("the login server stayed busy while the test was cleaning its account")
    with socket.create_connection((ip, port), timeout=10) as char:
        char.sendall(struct.pack("<HIIIHB", 0x65, account, id1, id2, 1, sex))
        read_exactly(char, 4)                            # the account id, loose, before the first packet
        packet, = struct.unpack("<H", read_exactly(char, 2))
        if packet != 0x6b:
            raise Failure("the char server did not list the characters (answer 0x%04x)" % packet)
        length, = struct.unpack("<H", read_exactly(char, 2))
        body = read_exactly(char, length - 4)
        names = []
        for base in range(20, len(body) - 105, 106):     # 106 bytes per character after a 24-byte head
            character, = struct.unpack_from("<I", body, base)
            names.append(body[base + 74:base + 98].split(b"\0")[0].decode("utf-8", errors="replace"))
            if only is not None and names[-1] not in only:
                continue
            char.sendall(struct.pack("<HI40s", 0x68, character, b"a@a.com"))
            packet, = struct.unpack("<H", read_exactly(char, 2))
            if packet != 0x6f:
                raise Failure("the char server did not delete the character %r (answer 0x%04x)" % (names[-1], packet))
        return names


def step_character_creation(session, args):
    """An account without a character gets the character creation screen: the look follows the controls, a
    name that is taken is refused on the screen, and the character enters the game looking as chosen."""
    if not args.creation_user:
        raise Skip("no account without a character given (--creation-user)")
    if "SMOKE_CREATION_PASSWORD" not in os.environ:
        raise Failure("set that account's password in the SMOKE_CREATION_PASSWORD environment variable")
    user, password = args.creation_user, os.environ["SMOKE_CREATION_PASSWORD"]
    name = args.creation_character or user
    if user in (args.user, args.second_user):
        raise Failure("--creation-user needs an account of its own: its characters are deleted")
    existed = delete_characters(args.url, user, password) is not None
    other = Session(args.cdp_port, args.url)
    try:
        result = create_a_character(session, other, args, user, password, name, existed)
    except BaseException:
        if args.screenshots:
            args.screenshots.mkdir(parents=True, exist_ok=True)
            other.screenshot(args.screenshots / "fail-character-creation-screen.png")
        raise
    finally:
        other.close()
        session.wait(3.0)                    # the map server saves the character when its player leaves
        left = delete_characters(args.url, user, password)
    if left != [name]:
        raise Failure("after the step the account held %r instead of the character just created" % (left,))
    return result + "; the account is left without a character"


def create_a_character(session, other, args, user, password, name, existed):
    step_page(other, args)
    login_slot(session)
    main = session.read("player()")
    other.cdp.call("Page.bringToFront")      # a tab left behind does not load the images of the preview
    start = "login" if existed else "createAccount"
    submit_login(other, start, user, password)
    other.until("the character creation screen",
                lambda: at_creation(other) or in_game(other) or login_refused(other), 60)
    if in_game(other):
        raise Failure("an account without a character entered the game as %r without seeing the character "
                      "creation screen" % other.read("player()")["name"])
    if not at_creation(other):
        raise Failure("the login was refused: %r" % other.read("loginStatus()")["text"])
    other.until("the preview to be drawn", lambda: creation(other)["preview"]["ready"], 20)
    leftover = other.read("untranslated()")
    if leftover:
        raise Failure("untranslated text on the character creation screen: %s" % ", ".join(leftover[:5]))
    for control in ("creationName", "creationPreviousStyle", "creationNextStyle", "creationColor:0", "creationCreate"):
        point = other.read("controlPoint(%s)" % json.dumps(control))
        if not point or not (0 < point["x"] < PHONE["width"] and 0 < point["y"] < PHONE["height"]):
            raise Failure("the control %s is not on a phone's screen: %r" % (control, point))
    # The server gives every new character the same body, so the screen offers no gender to choose and the
    # preview shows the body the game will draw.
    offered = [control for control in ("creationFemale", "creationMale")
               if other.read("controlPoint(%s)" % json.dumps(control))]
    if offered or "gender" in creation(other):
        raise Failure("the screen still offers a gender to choose (controls %r, gender %r)"
                      % (offered, creation(other).get("gender")))
    body = creation(other)["preview"].get("gender", "missing")
    # ...which is the neutral one, as the server creates every character.
    neutral = gender_sprites(other, 1, 0)[None]["body"]
    if body is not None or "gender" not in creation(other)["preview"] or (
            neutral and creation(other)["preview"].get("body") != neutral):
        raise Failure("the preview of a new character has the gender %r and the body %r, not the neutral one (%r)"
                      % (body, creation(other)["preview"].get("body"), neutral))

    def change(what, control, key):
        """Taps a control and waits for the value and the drawing of the preview to change."""
        before = creation(other)
        other.tap_control(control)

        def changed():
            now = creation(other)
            return (now[key] != before[key] and now["preview"]["ready"]
                    and now["preview"]["checksum"] != before["preview"]["checksum"] and now)
        return other.until("the preview to change with the %s" % what, changed, 10)

    # The first hair style of the data may have no hair to dye: the color is tried on another one.
    state = change("hair style", "creationNextStyle", "hairStyle")
    if state["hairStyle"] == state["hairStyles"][0]:
        state = change("hair style", "creationNextStyle", "hairStyle")
    if len(state["hairStyles"]) < 2 or len(state["hairColors"]) < 2:
        raise Failure("the screen offers %d hair styles and %d hair colors" % (len(state["hairStyles"]), len(state["hairColors"])))
    index = (state["hairColors"].index(state["hairColor"]) + 1) % len(state["hairColors"])
    state = change("hair color", "creationColor:%d" % index, "hairColor")
    if state["hairColor"] != state["hairColors"][index]:
        raise Failure("tapping the hair color %d of the list chose %r" % (index, state["hairColor"]))
    looks = "hair style and hair color"
    chosen = {key: state[key] for key in ("hairStyle", "hairColor")}

    # A name that is taken: the screen says so and stays, with the look as it was.
    other.tap_control("creationName")
    other.wait(0.2)
    other.type(main["name"])
    other.until("the typed name in its field", lambda: creation(other)["name"] == main["name"], 3)
    other.tap_control("creationCreate")
    other.until("the server's answer to a name that is taken",
                lambda: in_game(other) or creation_refused(other), 60)
    if in_game(other):
        raise Failure("a second character called %r entered the game" % main["name"])
    state = creation(other)
    if not state["open"] or not state["status"]["text"].strip():
        raise Failure("after a name that is taken the screen shows %r" % (state,))
    refusal = state["status"]["text"]
    if {key: state[key] for key in chosen} != chosen:
        raise Failure("the refusal changed the look from %r to %r" % (chosen, state))

    # A free name, without logging in again: straight into the game, looking as chosen.
    other.js("window.webClient.setCreationName(%s)" % json.dumps(name))
    other.tap_control("creationCreate")
    other.until("the new character to enter the game", lambda: in_game(other) or creation_refused(other), 90)
    if not in_game(other):
        raise Failure("the character was not created: %r" % creation(other)["status"]["text"])
    other.wait(2.0)
    if at_creation(other) or not other.read("windows()")["game"]:
        raise Failure("the character creation screen is still showing inside the game")
    created = other.read("player()")
    mine = {key: created.get(key) for key in chosen}
    if created["name"] != name or mine != chosen:
        raise Failure("chose %r for %r and entered as %r with %r" % (chosen, name, created["name"], mine))
    if created["gender"] != body:
        raise Failure("the preview showed the body of gender %r and the game draws the character with %r"
                      % (body, created["gender"]))
    # ...and for the others: the main player sees the hair that was picked.
    if session.read("state()")["map"] == other.read("state()")["map"]:
        walk_next_to(session, {"x": created["x"], "y": created["y"], "name": name}, reach=6)
        seen = session.until("%s to see %s" % (main["name"], name), lambda: being(session, name), 10)
        theirs = {key: seen.get(key) for key in chosen}
        if theirs != chosen:
            raise Failure("%s sees %s with %r, not with %r" % (main["name"], name, theirs, chosen))
        looks += "; %s sees it too" % main["name"]
    return "%s got the screen, the preview followed %s, %r was refused (%s), %r entered with %r" % (
        "the account" if existed else "a new account", looks, main["name"], refusal, name, chosen)


# --- several characters per account ----------------------------------------------------------------------

def selection(session):
    return session.read("characterSelection()")


def at_selection(session):
    return bool((session.read("windows()") or {}).get("characterSelection"))


def selection_names(session):
    return [c["name"] for c in selection(session)["characters"]]


def create_here(session, name):
    """On the character creation screen: writes the name and creates; waits to be in the game with it."""
    session.until("the character creation screen", lambda: at_creation(session), 20)
    session.until("the preview to be drawn", lambda: creation(session)["preview"]["ready"], 20)
    session.js("window.webClient.setCreationName(%s)" % json.dumps(name))
    session.tap_control("creationCreate")
    session.until("%r to enter the game" % name, lambda: (in_game(session) and not at_creation(session)
                                                         and session.read("player()")["name"] == name)
                  or creation_refused(session), 60)
    if not in_game(session) or session.read("player()")["name"] != name:
        raise Failure("%r was not created: %r" % (name, creation(session)["status"]["text"]))
    login_made()


def change_character(session):
    """From the game, through the settings window, to the character selection."""
    session.until("the settings button", lambda: session.read("controlPoint('settings')"), 5)
    session.tap_control("settings")
    session.until("the settings window", lambda: session.read("windows()")["settings"], 3)
    session.tap_control("changeCharacter")
    session.until("the character selection with the characters", lambda: at_selection(session)
                  and not selection(session)["status"]["busy"] and selection(session)["characters"], 30)
    login_made()
    session.until("every preview drawn", lambda: all(c["preview"]["ready"] for c in selection(session)["characters"]), 20)


def enter_with(session, name):
    names = selection_names(session)
    if name not in names:
        raise Failure("the character selection lists %r, without %r" % (names, name))
    session.tap_control("characterCard:%d" % names.index(name))
    session.until("%r selected" % name, lambda: selection(session)["selected"] == names.index(name), 3, step=0.1)
    session.tap_control("selectionEnter")
    session.until("%r in the game" % name, lambda: in_game(session) and not at_selection(session)
                  and session.read("player()")["name"] == name, 60)
    login_made()


def step_characters(session, args):
    """Several characters on one account, as in the Mana client: an account whose only character plays goes
    straight in; the change of character in the settings brings the character selection, which creates a
    second one; a lost connection comes back with the character being played; the selection lists both with
    their looks, enters with each, and deletes one only after its name is typed. Uses the character creation
    account, which must start this step without characters, and deletes only what this step created."""
    if not args.creation_user:
        raise Skip("no account without a character given (--creation-user)")
    if "SMOKE_CREATION_PASSWORD" not in os.environ:
        raise Failure("set that account's password in the SMOKE_CREATION_PASSWORD environment variable")
    user, password = args.creation_user, os.environ["SMOKE_CREATION_PASSWORD"]
    if user in (args.user, args.second_user):
        raise Failure("--creation-user needs an account of its own")
    found = list_characters(args.url, user, password)
    if found is None:
        raise Skip("the account %s does not exist yet: the character creation step creates it" % user)
    if found:
        raise Failure("the account %s should have no characters and has %r: this step deletes only what it "
                      "creates, so it leaves them alone" % (user, found))
    mark = "%04d" % random.randrange(10000)
    first, second = "First %s" % mark, "Second %s" % mark
    created = []
    results = []
    other = Session(args.cdp_port, args.url)
    try:
        step_page(other, args)
        other.cdp.call("Page.bringToFront")
        login_slot(session)
        submit_login(other, "login", user, password)
        created.append(first)
        create_here(other, first)
        # One character: the change of character shows it, alone, with the way to create another.
        change_character(other)
        listed = selection(other)
        if [c["name"] for c in listed["characters"]] != [first] or not other.read("controlPoint('selectionNew')"):
            raise Failure("with one character the selection shows %r" % listed)
        other.tap_control("selectionNew")
        created.append(second)
        create_here(other, second)
        send_chat(other, "/help")            # a typed line of this account, which leaving must forget
        results.append("created %r from the creation screen and %r from the selection" % (first, second))
        # A lost connection comes back with the character being played, without the selection.
        seen_selection = []
        other.js("window.webClient.dropConnection()")
        other.until("the connection to be lost", lambda: other.read("connection()")["status"] != "connected", 10)

        def back():
            seen_selection.append(at_selection(other))
            return other.read("connection()")["status"] == "connected"
        other.until("the reconnection", back, 60, step=0.25)
        login_made()
        if any(seen_selection) or other.read("player()")["name"] != second:
            raise Failure("the reconnection came back as %r (selection shown: %r)" % (
                other.read("player()")["name"], any(seen_selection)))
        results.append("a lost connection came back as %r" % second)
        # Both listed, with their looks; enter with each.
        change_character(other)
        listed = selection(other)
        if sorted(selection_names(other)) != sorted([first, second]):
            raise Failure("the selection lists %r" % selection_names(other))
        if any(c["level"] < 1 or not c["preview"]["checksum"] for c in listed["characters"]):
            raise Failure("a character is listed without level or look: %r" % listed["characters"])
        if args.screenshots:
            other.screenshot(args.screenshots / "phone-character-selection.png")
            other.desktop(True)
            try:
                other.screenshot(args.screenshots / "desktop-character-selection.png")
            finally:
                other.desktop(False)
        enter_with(other, first)
        change_character(other)
        enter_with(other, second)
        change_character(other)
        results.append("both listed with level and look; entered with each")
        # Deleting one: only once its name is typed.
        names = selection_names(other)
        other.tap_control("characterCard:%d" % names.index(second))
        other.tap_control("selectionDelete")
        other.until("the question to type the name", lambda: selection(other)["deleting"] == second, 3)
        other.js("window.webClient.setDeleteName(%s)" % json.dumps(second.lower()))
        if selection(other)["canDelete"]:
            raise Failure("a name typed in other letters lets the character be deleted")
        other.js("window.webClient.setDeleteName(%s)" % json.dumps(second))
        other.until("the delete button to be enabled", lambda: selection(other)["canDelete"], 3)
        other.tap_control("deleteConfirm")
        other.until("%r out of the list" % second, lambda: selection_names(other) == [first], 10)
        created.remove(second)
        results.append("%r deleted after typing its name" % second)
        # Leaving from the selection forgets the account: nothing typed in it can be brought back.
        other.tap_control("selectionBack")
        other.until("the login screen", lambda: other.read("windows()")["login"], 5)
        if other.read("typedLines()"):
            raise Failure("after leaving from the character selection, %d typed lines of the account remain"
                          % other.read("typedLines()"))
        results.append("leaving from the selection forgot the typed lines")
    except BaseException:
        if args.screenshots:
            args.screenshots.mkdir(parents=True, exist_ok=True)
            other.screenshot(args.screenshots / "fail-several-characters-screen.png")
        raise
    finally:
        other.close()
        session.wait(3.0)
        left = delete_characters(args.url, user, password, only=created) if created else list_characters(args.url, user, password)
    if left != created:
        raise Failure("the account held %r at the end, not %r" % (left, created))
    return "; ".join(results) + "; the account is left without characters"


def step_new_password(session, args):
    """A new account needs a password of 8 characters or more, and a shorter one is refused before anything
    is sent; logging in to an existing account still takes the short passwords accounts already have. Played
    in a tab of its own whose game connections are blocked, so no account is ever created or tried."""
    other = Session(args.cdp_port, args.url)
    try:
        step_page(other, args)
        other.js("""window.testSockets = 0;
            window.WebSocket = function () { window.testSockets++; throw new Error('blocked by the test'); };""")
        user = "fresh" + token()
        status = lambda: other.read("loginStatus()")
        sockets = lambda: other.js("window.testSockets")
        other.js("window.webClient.createAccount(%s, 'abcdefg')" % json.dumps(user))
        other.until("the 7-character password of a new account to be refused", lambda: login_refused(other), 6)
        if sockets():
            raise Failure("a new account with a 7-character password went to the server (status %r)" % status()["text"])
        refusal = status()["text"]
        if "8" not in refusal:
            raise Failure("the refusal does not say the 8 characters it takes: %r" % refusal)
        for call, what in (("createAccount(%s, 'abcdefgh')", "a new account with 8 characters"),
                           ("login(%s, 'abcde')", "a login with 5 characters")):
            before = sockets()
            other.js("window.webClient.%s" % (call % json.dumps(user)))
            other.until("%s to go to the server" % what, lambda: sockets() > before, 6)
            other.until("the blocked connection to end", lambda: not status()["busy"], 15)
        # 24 characters typed for a new account: refused with the rules, never cut to 23 without a word.
        other.js("window.webClient.createAccount(%s, '')" % json.dumps(user))     # empty: the form stays
        other.tap_control("loginPassword")
        other.type("abcdefghijklmnopqrstuvwx")
        before = sockets()
        other.tap_control("loginButton")
        other.until("24 characters typed for a new account to be refused", lambda: status()["text"] == refusal
                    and not status()["busy"], 6)
        if sockets() > before:
            raise Failure("a new account with 24 characters typed went to the server: the field cut them")
        # A password manager fills a login with a longer saved password: words, and nothing sent.
        shown = status()["text"]
        other.js("window.webClient.login(%s, %s)" % (json.dumps(user), json.dumps("y" * 30)))
        other.until("a 30-character login password to be refused", lambda: (lambda now: now["text"] != shown
                    and now["error"] and not now["busy"])(status()), 6)
        long_login = status()["text"]
        if sockets() > before or "fit" in long_login or "CMSG" in long_login:
            raise Failure("a 30-character login password was not refused in words before connecting: %r" % long_login)
    finally:
        other.close()
    return "a new account's 7-character password was refused without a connection (%r); 8 characters for a new " \
           "account and 5 for a login went on to connect; 24 typed for a new account were refused, not cut; a " \
           "30-character login password: %r" % (refusal, long_login)


def step_npc(session, args):
    npc = find_being(session, args.npc)
    dialog = tap_being(session, npc["id"], lambda: session.read("dialog()")["open"] and session.read("dialog()"),
                       "the dialog with %s" % npc["name"])
    if not dialog["text"].strip():
        session.wait(1.0)
        dialog = session.read("dialog()")
    if not dialog["text"].strip():
        raise Failure("the dialog opened without any text")
    close_dialog(session)
    if not session.read("state()")["canAct"]:
        raise Failure("the player is still locked after the dialog closed")
    return "talked to %s (%r said: %s…)" % (npc["name"], dialog["speaker"], dialog["text"].strip()[:40])


def step_layered_npc(session, args):
    """An NPC made of several sprites (body, hair, clothes) shows all of them, not only the first."""
    wanted = args.layered_npc_sprites
    color = tuple(int(args.layered_npc_color[i:i + 2], 16) for i in (0, 2, 4))
    npc = find_being(session, args.layered_npc)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    try:
        session.until("its %d sprites" % wanted, lambda: being(session, npc["name"]).get("sprites") == wanted, 8)
    except Failure:
        raise Failure("%s shows %s of its %d sprites" % (npc["name"], being(session, npc["name"]).get("sprites"), wanted))
    point = session.read("beingPoint(%d)" % npc["id"])
    near = lambda p: all(abs(p[i] - color[i]) <= 12 for i in range(3))
    count = sum(1 for p in session.pixels(point["x"] - 24, point["y"] - 40, 48, 64) if near(p))
    if count < 20:
        raise Failure("%s has its %d sprites loaded but only %d pixels near #%s are drawn around it"
                      % (npc["name"], wanted, count, args.layered_npc_color))
    return "%s shows its %d sprites, with %d pixels near #%s" % (npc["name"], wanted, count, args.layered_npc_color)


def step_prompt(session, args):
    npc = find_being(session, args.prompt_npc)
    tap_being(session, npc["id"], lambda: session.read("dialog()")["input"] == "number", "a number prompt")
    session.js("window.webClient.setDialogInput(42)")
    session.tap_control("dialogButton:0")
    session.until("a text prompt", lambda: session.read("dialog()")["input"] == "text", 6)
    if "42" not in session.read("dialog()")["text"]:
        raise Failure("the script did not receive the number: %r" % session.read("dialog()")["text"])
    session.js("window.webClient.setDialogInput('Ñandú')")
    session.tap_control("dialogButton:0")
    session.until("the menu", lambda: len(session.read("dialog()")["buttons"]) >= 3, 6)
    if "Ñandú" not in session.read("dialog()")["text"]:
        raise Failure("the script did not receive the text: %r" % session.read("dialog()")["text"])
    session.tap_control("dialogButton:0")
    shop = session.until("the shop opened from the dialog", lambda: session.read("windows()")["shop"] and session.read("shop()"), 8)
    session.until("the shop's list", lambda: session.read("shop()")["items"], 6)
    session.tap_control("closeShop")
    session.until("the shop to close", lambda: not session.read("windows()")["shop"], 4)
    # A second visit: leave the menu without choosing.
    tap_being(session, npc["id"], lambda: session.read("dialog()")["input"] == "number", "the number prompt again")
    session.tap_control("dialogButton:0")
    session.until("the text prompt again", lambda: session.read("dialog()")["input"] == "text", 6)
    session.tap_control("dialogButton:0")
    buttons = session.until("the menu again", lambda: len(session.read("dialog()")["buttons"]) >= 3 and session.read("dialog()")["buttons"], 6)
    session.tap_control("dialogButton:%d" % (len(buttons) - 1))
    session.until("the dialog to close after leaving the menu", lambda: not session.read("dialog()")["open"], 5)
    if not session.read("state()")["canAct"]:
        raise Failure("the player is still locked after leaving the menu")
    return "number and text prompts answered, shop opened from the dialog (%d items), menu left without choosing" % len(shop["items"] or [])


def step_text_codes(session, args):
    """The text codes of an NPC's lines are painted as the Mana client paints them, and never shown: each run of
    a line in the color of its code's theme variable (the computed color of what is drawn, which follows the
    variable when it changes), bold where ##B says so, every line starting plain again; a line without codes is
    as the script wrote it; an unknown code only ends the color, a lone ## or @@ stays text; a link to an item
    shows its label, or the item's name, in the link color unless its label sets one, as a link to tap; ###key;
    the key's name; --- a separator. What a script or a player writes is never markup: the dialog's text holds
    only the elements the client makes, and a prompt's answer with a code and a tag in it comes back as text,
    painted. The options of a choice show no codes."""
    item = next((i["name"] for i in session.read("inventory()") if i["item"] == args.painter_item), None)
    if not item:
        raise Failure("the character carries no item %d, whose name the painter's link must show" % args.painter_item)
    npc = find_being(session, args.painter)
    dialog = lambda: session.read("dialog()")
    tap_being(session, npc["id"], lambda: dialog()["open"] and "to talk" in dialog()["text"], "the painter's lines")
    shown = dialog()
    if "lines" not in shown:
        raise Failure("the test API's dialog() does not tell the lines as drawn; its text: %r" % shown["text"])
    if shown["speaker"] != npc["name"]:
        raise Failure("the dialog's speaker is %r, not %r" % (shown["speaker"], npc["name"]))
    plain = lambda text: [(text, None, False)]
    wanted = [
        plain("A plain line: 2 # 3, a@b and [brackets]."),
        [("red ", 1, False), ("green ", 2, False), ("blue", 3, False), (" black, ", 0, False), ("bold", 0, True),
         (" plain.", 0, False)],
        [("orange ", 4, False), ("yellow ", 5, False), ("pink ", 6, False), ("purple ", 7, False), ("gray ", 8, False),
         ("brown", 9, False)],
        [("red and bold", 1, True)],
        plain("Plain again after a colored line."),
        plain("An unknown  code, and a broken one at the end ##"),
        # A link's label is in the link color (the Mana client's ##<, browserbox.cpp), unless it sets its own.
        [("Items: [", None, False), (item, None, False), ("] and [", None, False), ("a label", None, False),
         ("], and @@ alone.", None, False)],
        [("red [", 1, False), ("green", 2, False), ("] red again", 1, False)],   # a link ends the color set in its label
        plain("<b>not bold</b> <img src=x onerror=alert(1)> &amp;"),
        None,                                                   # the separator
        plain("Press T to talk, not Nothing."),
    ]

    def check(lines, wanted, colors):
        """The lines as drawn against the runs wanted: (text, code, bold) each; None is a separator."""
        if len(lines) != len(wanted):
            raise Failure("the dialog shows %d lines, not %d: %r" % (len(lines), len(wanted), [l["text"] for l in lines]))
        for line, runs in zip(lines, wanted):
            if runs is None:
                if not line["separator"]:
                    raise Failure("a line of --- is not a separator: %r" % line)
                continue
            got = [(r["text"], r["code"], r["bold"]) for r in line["runs"]]
            if line["separator"] or got != runs:
                raise Failure("a line is drawn as %r, not as %r" % (got, runs))
            for run in line["runs"]:
                color = (link_color if run["link"] else line["color"]) if run["code"] is None else colors[run["code"]]
                if run["color"] != color:
                    raise Failure("%r (code %r) is drawn in %s, not in %s" % (run["text"], run["code"], run["color"], color))

    link_color = session.read("themeColor('--text-link')")

    def no_markup(shown):
        foreign = sorted(set(shown["elements"]) - {"p", "span", "hr", "button"})
        if foreign:
            raise Failure("the dialog's text holds elements the client does not make: %s" % ", ".join(foreign))

    colors = session.read("textCodeColors()")
    if len(colors) != 10 or len(set(colors[1:])) != 9:
        raise Failure("the ten text code colors are not ten, or two of ##1 to ##9 are the same: %r" % colors)
    check(shown["lines"], wanted, colors)
    no_markup(shown)
    links = [run["link"] for line in shown["lines"] for run in line["runs"] if run["link"]]
    if links != [str(args.painter_item)] * 3 or len(links) != len(session.read("dialog()").get("links", [])):
        raise Failure("the dialog's links to tap are %r, not three to item %d" % (links, args.painter_item))
    if shown["lines"][0]["color"] in colors[1:]:
        raise Failure("a plain line is drawn in a text code's color, %s" % shown["lines"][0]["color"])
    if "##" in shown["text"].replace("at the end ##", "") or "@@" in shown["text"].replace("@@ alone", ""):
        raise Failure("the dialog shows a code: %r" % shown["text"])
    # Each line a script sends is added to those drawn: the ones before it are not made again.
    if not shown.get("linesKept"):
        raise Failure("every line of the dialog was drawn again when the last one came")
    # The color is the theme variable's: changed while the dialog shows, the run follows.
    try:
        session.js("window.webClient.setThemeVariable('--text-code-1', '#123456')")
        session.until("the ##1 run to take the variable's new color",
                      lambda: dialog()["lines"][1]["runs"][0]["color"] == "rgb(18, 52, 86)", 3)
        if dialog()["lines"][1]["runs"][1]["color"] != colors[2]:
            raise Failure("changing --text-code-1 changed the ##2 run too")
    finally:
        session.js("window.webClient.setThemeVariable && window.webClient.setThemeVariable('--text-code-1', null)")
    session.until("the ##1 run back in its color", lambda: dialog()["lines"][1]["runs"][0]["color"] == colors[1], 3)
    if args.screenshots:
        session.screenshot(args.screenshots / "phone-dialog-text-codes.png")

    # A prompt's answer with a code, a tag and a code cut short: said back as text, painted.
    session.tap_control("dialogButton:0")
    session.until("the text prompt", lambda: dialog()["input"] == "text", 6)
    session.js("window.webClient.setDialogInput('##2go<i>x</i>##.')")
    session.tap_control("dialogButton:0")
    menu = session.until("the choice", lambda: len(dialog()["buttons"]) >= 3 and "You wrote" in dialog()["text"] and dialog(), 6)
    check(menu["lines"], [[("You wrote ", None, False), ("go<i>x</i>", 2, False), (". Which one?", None, False)]], colors)
    no_markup(menu)
    if menu["buttons"][:2] != ["A green option", "A bold one"]:
        raise Failure("the options of the choice are %r" % menu["buttons"][:2])
    session.tap_control("dialogButton:0")
    close_dialog(session)
    if not session.read("state()")["canAct"]:
        raise Failure("the player is still locked after the dialog closed")
    return ("%d lines drawn run by run in the colors of --text-code-0 to 9 (%s … %s), bold, a separator, the item's name "
            "%r and a key's for their codes; a variable changed repainted its run; a prompt's answer with a code and a "
            "tag said back as text; no element but the client's own" % (len(wanted), colors[0], colors[9], item))


QUEST_VARIABLE = 30000             # a quest variable no game's data uses


def step_text_codes_elsewhere(session, args):
    """Text codes where they are not painted, and in the quests window, where they are. What a script or the
    server says (an NPC's line and its speech bubble, an announcement) is read as the Mana client reads it and
    shown without its codes: any character after ## goes with it, an emoji whole; a link is its label or the
    item's name; a line that starts with --- loses its codes too. What a player types (a line said nearby and
    its bubble, a whisper) keeps everything but a color or bold code and an item link: "##" on its own stays.
    A quest's text is painted as a dialog's line, but the name of a key is not put in, as in the Mana client."""
    clear_windows(session)
    close_chat(session)
    carried = next((i for i in session.read("inventory()") if i["name"]), None)
    if not carried:
        raise Failure("the character carries nothing whose name a link could show")
    item, name = carried["item"], carried["name"]
    npc = find_being(session, args.npc)
    me = session.read("player()")
    lone = lambda text: any(0xD800 <= ord(c) <= 0xDFFF for c in text)
    said_by = lambda kind, start: next((l for l in reversed(chat_lines(session)) if l["kind"] == kind and l["text"].startswith(start)), None)
    result = []
    try:
        # 1. A script's text: an NPC's line and bubble.
        cases = [("Sc1 ##3blue ##Bbold##b [@@%d|@@] [@@%d|a label@@] ##?x ##\U0001F600y" % (item, item),
                  "Sc1 blue bold [%s] [a label] x y" % name),
                 ("---Sc2 ##1red @@%d|@@" % item, "---Sc2 red %s" % name)]
        for sent, wanted in cases:
            feed(session, "SMSG_BEING_CHAT", {"block id": npc["id"]}, "%s : %s" % (npc["name"], sent))
            line = session.until("the NPC's line %r" % wanted[:6], lambda: said_by("npc", wanted[:3]), 3)
            if line["text"] != wanted or lone(line["text"]):
                raise Failure("an NPC's %r is kept as %r, not %r" % (sent, line["text"], wanted))
            bubble = session.until("the NPC's bubble", lambda: (being(session, npc["name"]) or {}).get("speech"), 3)
            if bubble != wanted:
                raise Failure("an NPC's %r is in its bubble as %r, not %r" % (sent, bubble, wanted))
            session.wait(0.4)
        # An announcement of a script.
        feed(session, "SMSG_GM_CHAT", {}, "##1Sc3 ##Btoday @@%d|@@ ##\U0001F600!" % item)
        wanted = "Sc3 today %s !" % name
        line = session.until("the announcement", lambda: said_by("announcement", "Sc3"), 3)
        if line["text"] != wanted or lone(line["text"]):
            raise Failure("an announcement with codes is kept as %r, not %r" % (line["text"], wanted))
        result.append("an NPC's line, its bubble and an announcement without their codes, a link as %r, an emoji after ## "
                      "taken whole, also on a line that starts with ---" % name)
        # 2. What a player types: only color and bold codes and item links go.
        add_fake_player(session, me["x"] + 1, me["y"], "Typist")
        session.until("the fake player", lambda: being(session, "Typist"), 3)
        typed = "Ty1 what does ## mean? ##? ##\U0001F600 ##1red##B! @@%d|a label@@ @@x|y@@ ---##2z" % item
        wanted = "Ty1 what does ## mean? ##? ##\U0001F600 red! a label @@x|y@@ ---z"
        feed(session, "SMSG_BEING_CHAT", {"block id": FAKE_PLAYER}, "Typist : %s" % typed)
        line = session.until("the player's line", lambda: said_by("player", "Ty1"), 3)
        if line["text"] != wanted:
            raise Failure("a player's %r is kept as %r, not %r" % (typed, line["text"], wanted))
        bubble = session.until("the player's bubble", lambda: (being(session, "Typist") or {}).get("speech"), 3)
        if not wanted.startswith(bubble.rstrip("…").rstrip()[:30]) or "##1" in bubble:
            raise Failure("a player's %r is in its bubble as %r" % (typed, bubble))
        feed(session, "SMSG_WHISPER", {"char name": "Typist"}, "Ty2 2 ## 3 and ##9x")
        line = session.until("the whisper", lambda: said_by("whisper", "Ty2"), 3)
        if line["text"] != "Ty2 2 ## 3 and x":
            raise Failure("a whisper is kept as %r" % line["text"])
        result.append("a player's line, bubble and whisper keep \"##\" on its own and lose only color codes and item links")
    finally:
        remove_fakes(session)
    # 3. A quest's text, painted; a key's name is not put in.
    if not session.js("typeof window.webClient.setQuestData === 'function'"):
        raise Failure("the test API cannot give the quest log a quest (setQuestData)")
    colors = session.read("textCodeColors()")
    try:
        session.js("window.webClient.setQuestData(%d, %s)" % (QUEST_VARIABLE, json.dumps({
            "name": "Codes quest", "text": ["##1Bring ##B5##b [@@%d|@@]" % item, "---", "Press ###keyTalk; ##2now"]})))
        feed(session, "SMSG_QUEST_SET_VAR", {"variable": QUEST_VARIABLE, "value": 1})
        session.tap_control("quests")
        session.until("the quests window", lambda: window_open(session, "quests"), 4)
        quest = session.until("the fed quest in the quests window", lambda: next(
            (q for q in session.read("questsWindow()")["quests"] if q["name"] == "Codes quest"), None), 3)
        got = [None if l["separator"] else [(r["text"], r["code"], r["bold"]) for r in l["runs"]] for l in quest["lines"]]
        wanted = [[("Bring ", 1, False), ("5", 1, True), (" [", 1, False), (name, None, False), ("]", 1, False)], None,
                  [("Press keyTalk; ", None, False), ("now", 2, False)]]
        if got != wanted:
            raise Failure("the quest's text is drawn as %r, not %r" % (got, wanted))
        link_color = session.read("themeColor('--text-link')")
        for line in quest["lines"]:
            for run in line["runs"]:
                plain = link_color if run["link"] else line["color"]
                if run["color"] != (plain if run["code"] is None else colors[run["code"]]):
                    raise Failure("in the quest's text %r (code %r) is drawn in %s" % (run["text"], run["code"], run["color"]))
        foreign = sorted(set(quest["elements"]) - {"p", "span", "hr", "button"})
        if foreign:
            raise Failure("the quest's text holds elements the client does not make: %s" % ", ".join(foreign))
        result.append("a quest's text painted run by run, with a separator, and ###keyTalk; left as the Mana client leaves it")
    finally:
        session.js("window.webClient.setQuestData && window.webClient.setQuestData(%d, null)" % QUEST_VARIABLE)
        feed(session, "SMSG_QUEST_SET_VAR", {"variable": QUEST_VARIABLE, "value": 0})
        if window_open(session, "quests"):
            session.tap_control("closeQuests")
    return "; ".join(result)


def dialog_sent(session):
    """How many answers to a dialog the client has sent so far, of any kind."""
    return sum(sent(session, p) for p in ("CMSG_NPC_NEXT_REQUEST", "CMSG_NPC_CLOSE", "CMSG_NPC_LIST_CHOICE",
                                          "CMSG_NPC_INT_RESPONSE", "CMSG_NPC_STR_RESPONSE"))


def step_dialog_keys(session, args):
    """A dialog by keyboard. On a phone the prompt's field does not take the focus (it would raise the
    keyboard uninvited); in a choice the arrows move the highlight and a number key picks its option; in the
    shop the arrows go through the list and Escape closes it. On a computer's screen the prompt's field has the
    focus and Enter sends it, the options show their number, the arrows and Enter pick one, Enter presses
    Close, and no number key reaches the shortcut bar while the dialog is open."""
    npc = find_being(session, args.prompt_npc)
    walk_next_to(session, npc, reach=2)
    dialog = lambda: session.read("dialog()")
    # 1. A phone.
    tap_being(session, npc["id"], lambda: dialog()["input"] == "number", "a number prompt")
    if dialog()["inputFocused"]:
        raise Failure("on a touch screen the prompt's field took the focus (it would raise the keyboard)")
    session.js("window.webClient.setDialogInput(7)")
    session.tap_control("dialogButton:0")
    session.until("a text prompt", lambda: dialog()["input"] == "text", 6)
    session.js("window.webClient.setDialogInput('by keys')")
    session.tap_control("dialogButton:0")
    menu = session.until("the menu", lambda: len(dialog()["buttons"]) >= 3 and dialog(), 6)
    if menu["highlighted"] != 0:
        raise Failure("a choice opened with the highlight on %r, not on its first option" % menu["highlighted"])
    if menu["optionKeys"]:
        raise Failure("the options show their number keys on a phone: %r" % menu["optionKeys"])
    if args.screenshots:
        session.screenshot(args.screenshots / "phone-dialog-choice.png")
    press(session, "ArrowDown")
    session.until("ArrowDown to move the highlight", lambda: dialog()["highlighted"] == 1, 3)
    press(session, "ArrowUp")
    session.until("ArrowUp to move the highlight back", lambda: dialog()["highlighted"] == 0, 3)
    press(session, "1")
    session.until("the key 1 to pick the first option, which opens the shop", lambda: session.read("shop()"), 8)
    items = session.until("the shop's list", lambda: session.read("shop()")["items"], 6)
    press(session, "ArrowRight")
    session.until("ArrowRight to select the first item of the shop", lambda: session.read("shop()")["selected"] == 0, 3)
    if len(items) > 1:
        press(session, "ArrowRight")
        session.until("ArrowRight to select the next item", lambda: session.read("shop()")["selected"] == 1, 3)
        press(session, "ArrowLeft")
        session.until("ArrowLeft to select the item before", lambda: session.read("shop()")["selected"] == 0, 3)
    position_before = position(session)
    press(session, "Escape")
    session.until("Escape to close the shop", lambda: not session.read("windows()")["shop"], 4)
    if position(session) != position_before:
        raise Failure("the arrows in the shop walked the player")
    result = ["phone: the prompt's field left without the focus, the arrows moved the highlight, 1 picked the first "
              "option, the arrows went through the shop (%d items) and Escape closed it" % len(items)]

    # 2. A computer's screen: mouse and keyboard.
    session.desktop(True)
    try:
        uses = sent_by_shortcuts(session)
        for _ in range(3):
            session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
            session.click(session.read("beingPoint(%d)" % npc["id"]))
            try:
                session.until("a number prompt after a click", lambda: dialog()["input"] == "number", 4)
                break
            except Failure:
                clear_windows(session)
        else:
            raise Failure("clicking %s never brought up the number prompt" % npc["name"])
        session.until("the prompt's field to have the focus on a computer", lambda: dialog()["inputFocused"], 3)
        session.type("5")
        answers = dialog_sent(session)
        press(session, "Enter")
        session.until("Enter to send the number", lambda: dialog()["input"] == "text", 6)
        if "5" not in dialog()["text"] or dialog_sent(session) != answers + 1:
            raise Failure("the script did not get the number 5 by Enter: %r" % dialog()["text"])
        session.until("the text prompt's field to have the focus", lambda: dialog()["inputFocused"], 3)
        session.type("Keyboard")
        press(session, "Enter")
        menu = session.until("the menu by keyboard", lambda: len(dialog()["buttons"]) >= 3 and dialog(), 6)
        if "Keyboard" not in menu["text"]:
            raise Failure("the script did not get the text by Enter: %r" % menu["text"])
        options = len(menu["buttons"]) - 1        # the last button leaves the choice
        if menu["optionKeys"] != [str(n + 1) for n in range(min(options, 9))]:
            raise Failure("on a computer's screen the options show the keys %r" % menu["optionKeys"])
        if args.screenshots:
            session.screenshot(args.screenshots / "desktop-dialog-choice.png")
        press(session, "ArrowDown")
        session.until("ArrowDown to highlight the second option", lambda: dialog()["highlighted"] == 1, 3)
        press(session, "Enter")
        # The second option does not open the shop: the script answers with another message.
        session.until("Enter to pick the highlighted option (the second)", lambda: dialog()["open"]
                      and len(dialog()["buttons"]) == 1 and dialog()["text"] != menu["text"], 6)
        for digit in "12345":
            press(session, digit)
        session.wait(0.5)
        if sent_by_shortcuts(session) != uses or not dialog()["open"]:
            raise Failure("a number key acted with the dialog open: shortcuts sent %d, dialog %s"
                          % (sent_by_shortcuts(session) - uses, "open" if dialog()["open"] else "closed"))
        press(session, "Enter")
        session.until("Enter to press Close", lambda: not dialog()["open"], 4)
        if not session.read("state()")["canAct"]:
            raise Failure("the player is still locked after the dialog closed by keyboard")
    finally:
        session.desktop(False)
    result.append("computer: the prompts took the focus and Enter sent them, the options showed 1 to %d, ArrowDown "
                  "and Enter picked the second, the number keys did nothing more and Enter closed" % options)
    return "; ".join(result)


def step_shop(session, args):
    """Buys from the shopkeeper and sells back. A double tap on the button asks once: the second tap comes while
    the purchase (or the sale) is pending, before the server's answer to the first, and the amount goes back to 1
    after it. With the server's answer held back the button says it is waiting, takes no tap and no Enter, and is
    back after a few seconds; an answer that comes after that belongs to its own request, not to the next one,
    nor to a shop opened again. A button clicked with the mouse keeps the focus. The bag ends as it began."""
    keeper = find_being(session, args.shopkeeper)
    open_shop = lambda: tap_being(session, keeper["id"], lambda: session.read("windows()")["shop"], "the shop window")
    open_shop()
    items = session.until("the list of things for sale", lambda: session.read("shop()")["items"], 6)
    coins = session.read("player()")["coins"]
    # Something that stacks, so that two of it can be sold back from one slot: a usable item if there is one.
    usable = [i for i in range(len(items)) if items[i]["usable"]] or list(range(len(items)))
    cheapest = min(usable, key=lambda i: items[i]["price"])
    bought, price = items[cheapest], items[cheapest]["price"]
    if 14 * price > coins:
        session.tap_control("closeShop")
        return "shop opened with %d items; nothing bought (the player has %d coins)" % (len(items), coins)
    start = owned(session, bought["item"])
    expected = start
    shop = lambda: session.read("shop()") or {}
    confirm = lambda: shop().get("confirm") or {}
    item = bought["item"]
    said = []

    def pick(amount, what):
        session.tap_control("shopItem:%d" % cheapest)
        session.until("%s selected, one of it (%s)" % (bought["name"], what), lambda: shop().get("selected") == cheapest
                      and shop().get("amount") == 1, 3)
        for n in range(2, amount + 1):
            session.tap_control("shopMore")
            session.until("an amount of %d (%s)" % (n, what), lambda: shop().get("amount") == n, 3)

    def hold_answers(name):
        session.js("window.webClient.loseMapPackets([], [%s])" % json.dumps(name))

    def answer_late(name, count=1):
        """Lets the answers through again and gives the client the `count` it missed, as if they came late."""
        session.wait(0.3)               # the server's own answer, right behind its changes, is lost by now
        session.js("window.webClient.loseMapPackets()")
        for _ in range(count):
            session.js("window.webClient.receivePacket(%s, {fail: 0})" % json.dumps(name))

    def bag_reaches(amount, what):
        try:
            session.until(what, lambda: owned(session, item) == amount, 6)
        except Failure:
            raise Failure("%s: the bag has %d of %s, not %d" % (what, owned(session, item), bought["name"], amount))

    buying = page_text(session, "shop.buying")
    pick(2, "to buy")

    # A double tap on "Buy 2": one request, two bought, and the amount back to 1.
    buys = sent(session, "CMSG_NPC_BUY_REQUEST")
    session.double_tap("shopConfirm:0")
    expected += 2
    bag_reaches(expected, "two bought by a double tap on Buy 2 (%d requests sent)" % (sent(session, "CMSG_NPC_BUY_REQUEST") - buys))
    session.wait(0.6)
    if (sent(session, "CMSG_NPC_BUY_REQUEST") != buys + 1 or owned(session, item) != expected
            or session.read("player()")["coins"] != coins - 2 * price):
        raise Failure("a double tap on Buy 2 sent %d requests, bought %d and took %d coins" % (
            sent(session, "CMSG_NPC_BUY_REQUEST") - buys, owned(session, item) - start,
            coins - session.read("player()")["coins"]))
    once = page_text(session, "shop.buyCount", {"n": 1, "total": page_text(session, "coin", {"n": price})})
    try:
        session.until("the amount back to 1 and the button on", lambda: shop().get("amount") == 1
                      and not confirm().get("disabled") and confirm().get("text") == once, 3)
    except Failure:
        raise Failure("after the purchase the shop shows the amount %r and the button %r, not 1 and %r" % (
            shop().get("amount"), confirm(), once))
    said.append("a double tap on Buy 2 sent one request and bought 2, the amount back to 1")

    # With the mouse on a computer: the button clicked keeps the focus while it waits and after the answer.
    session.desktop(True)
    try:
        session.frames(3)
        hold_answers("SMSG_NPC_BUY_RESPONSE")
        session.click(session.read("controlPoint('shopConfirm:0')"))
        session.until("the clicked button saying it is buying", lambda: confirm().get("busy"), 2, step=0.03)
        expected += 1
        bag_reaches(expected, "one bought by a click")
        if not confirm().get("focused"):
            raise Failure("the pending purchase's button lost the focus the click gave it: %r" % confirm())
        answer_late("SMSG_NPC_BUY_RESPONSE")
        session.until("the button back after the answer", lambda: not confirm().get("disabled"), 3)
        if not confirm().get("focused"):
            raise Failure("the button lost the focus once the purchase was answered: %r" % confirm())
    finally:
        session.js("window.webClient.loseMapPackets()")
        session.desktop(False)
    said.append("a click on a computer kept the focus on the button while it waited and after")

    # An answer held back: the purchase stays pending, the button says so and asks nothing more, until it gives
    # up. The late answer then belongs to that purchase: a second one asked meanwhile stays pending.
    hold_answers("SMSG_NPC_BUY_RESPONSE")
    try:
        buys = sent(session, "CMSG_NPC_BUY_REQUEST")
        session.tap_control("shopConfirm:0")
        session.until("the button saying it is buying", lambda: confirm().get("text") == buying, 2, step=0.03)
        if not confirm()["disabled"] or not confirm()["busy"]:
            raise Failure("the button of a pending purchase is %r: not disabled and busy" % confirm())
        session.tap_control("shopConfirm:0")
        press(session, "Enter")
        session.wait(0.4)
        if sent(session, "CMSG_NPC_BUY_REQUEST") != buys + 1:
            raise Failure("a tap and Enter on the pending purchase's button sent %d more requests"
                          % (sent(session, "CMSG_NPC_BUY_REQUEST") - buys - 1))
        began = time.time()
        session.until("the button back after the unanswered purchase", lambda: not confirm().get("disabled")
                      and not confirm().get("busy"), 8)
        waited = time.time() - began
        expected += 1
        bag_reaches(expected, "the unanswered purchase")
        session.tap_control("shopConfirm:0")
        session.until("a second purchase pending", lambda: confirm().get("busy"), 2, step=0.03)
        expected += 1
        bag_reaches(expected, "the second purchase")
        answer_late("SMSG_NPC_BUY_RESPONSE")         # the first one's answer, late
        session.wait(0.6)
        if not confirm().get("busy") or not confirm().get("disabled"):
            raise Failure("the late answer of a purchase given up released the next one: %r" % confirm())
        session.js("window.webClient.receivePacket('SMSG_NPC_BUY_RESPONSE', {fail: 0})")   # the second one's
        session.until("the button back after the second answer", lambda: not confirm().get("disabled"), 3)
    finally:
        session.js("window.webClient.loseMapPackets()")
    said.append("with the answer held back, the button said %r, disabled and busy, took a tap and Enter without "
                "sending, came back %.1f s later, and the late answer did not release the next purchase" % (buying, waited))

    # A late answer that comes once the shop was closed and opened again leaves the new shop's amount alone.
    hold_answers("SMSG_NPC_BUY_RESPONSE")
    try:
        session.tap_control("shopConfirm:0")
        session.until("a purchase pending", lambda: confirm().get("busy"), 2, step=0.03)
        expected += 1
        bag_reaches(expected, "the purchase before closing")
        session.tap_control("closeShop")
        session.until("the shop to close", lambda: not session.read("windows()")["shop"], 4)
        open_shop()
        session.until("the list of things for sale again", lambda: shop().get("items"), 6)
        pick(2, "in the shop opened again")
        answer_late("SMSG_NPC_BUY_RESPONSE")
        session.wait(0.6)
        if shop().get("amount") != 2 or confirm().get("disabled"):
            raise Failure("the late answer of the shop before changed the one opened again: amount %r, button %r"
                          % (shop().get("amount"), confirm()))
    finally:
        session.js("window.webClient.loseMapPackets()")
    session.tap_control("shopLess")
    session.until("an amount of 1", lambda: shop().get("amount") == 1, 3)
    said.append("a late answer left the amount of the shop opened again as it was")

    # The pending button on the three screens: whole, on top and inside the shop window. A purchase given up
    # meanwhile is asked again; every answer is held back and given at the end.
    def pending_shown(what):
        if not confirm().get("busy"):
            session.tap_control("shopConfirm:0")
            session.until("the button saying it is buying (%s)" % what, lambda: confirm().get("busy"), 2, step=0.03)
        if confirm()["text"] != buying or not confirm()["disabled"] or not confirm()["fits"]:
            raise Failure("on %s the pending purchase's button is %r" % (what, confirm()))
        box, window = session.read("controlBox('shopConfirm:0')"), session.read("controlBox('shopWindow')")
        if not box or not session.read("controlOnTop('shopConfirm:0')"):
            raise Failure("on %s the pending purchase's button does not show on top: %r" % (what, box))
        if (box["x"] < window["x"] - 0.5 or box["x"] + box["width"] > window["x"] + window["width"] + 0.5
                or box["y"] < window["y"] - 0.5 or box["y"] + box["height"] > window["y"] + window["height"] + 0.5):
            raise Failure("on %s the pending purchase's button sticks out of the shop: %r in %r" % (what, box, window))

    hold_answers("SMSG_NPC_BUY_RESPONSE")
    buys = sent(session, "CMSG_NPC_BUY_REQUEST")
    try:
        session.tap_control("shopConfirm:0")
        session.until("the button saying it is buying", lambda: confirm().get("busy"), 2, step=0.03)
        three_screens(session, args, pending_shown, "shop-buying")
        asked = sent(session, "CMSG_NPC_BUY_REQUEST") - buys
        expected += asked
        bag_reaches(expected, "the purchases on the three screens")
        answer_late("SMSG_NPC_BUY_RESPONSE", asked)
        session.until("the button back after the answers", lambda: not confirm().get("disabled"), 3)
    finally:
        session.js("window.webClient.loseMapPackets()")
    said.append("the pending button whole and on top on a phone, sideways and on a computer")

    # Selling back, first one with the server's answer held back: the button says it is selling.
    session.tap_control("shopSellTab")
    selling = lambda: shop().get("mode") == "sell" and shop().get("items")

    def pick_mine(what):
        offers = session.until(what, selling, 6)
        mine = next((i for i, offer in enumerate(offers) if offer["item"] == item), None)
        if mine is None:
            raise Failure("the sell list does not offer to buy back %s" % bought["name"])
        if shop().get("selected") != mine:
            session.tap_control("shopItem:%d" % mine)
        session.until("%s selected to sell, one of it" % bought["name"],
                      lambda: shop().get("selected") == mine and shop().get("amount") == 1, 3)
        return offers[mine]["price"]

    paid = pick_mine("the sell list")
    sells = sent(session, "CMSG_NPC_SELL_REQUEST")
    hold_answers("SMSG_NPC_SELL_RESPONSE")
    try:
        session.tap_control("shopConfirm:0")
        selling_text = page_text(session, "shop.selling")
        session.until("the button saying it is selling", lambda: confirm().get("text") == selling_text, 2, step=0.03)
        if not confirm()["disabled"] or not confirm()["busy"]:
            raise Failure("the button of a pending sale is %r: not disabled and busy" % confirm())
        session.tap_control("shopConfirm:0")
        expected -= 1
        bag_reaches(expected, "one sold")
        session.wait(0.3)
        if sent(session, "CMSG_NPC_SELL_REQUEST") != sells + 1:
            raise Failure("a pending sale and a tap on its button sent %d requests"
                          % (sent(session, "CMSG_NPC_SELL_REQUEST") - sells))
        answer_late("SMSG_NPC_SELL_RESPONSE")
        session.until("the button back after the sale's answer", lambda: not confirm().get("busy")
                      and not confirm().get("disabled"), 3)
    finally:
        session.js("window.webClient.loseMapPackets()")
    said.append("selling with the answer held back, the button said %r and a tap sent nothing" % selling_text)

    # Then a double tap on "Sell 2": one request, two sold, the amount back to 1 and the button on.
    paid = pick_mine("the sell list again")
    session.tap_control("shopMore")
    session.until("an amount of 2 to sell", lambda: shop().get("amount") == 2, 3)
    coins = session.read("player()")["coins"]
    sells = sent(session, "CMSG_NPC_SELL_REQUEST")
    session.double_tap("shopConfirm:0")
    expected -= 2
    bag_reaches(expected, "two sold by a double tap on Sell 2 (%d requests sent)" % (sent(session, "CMSG_NPC_SELL_REQUEST") - sells))
    session.wait(0.6)
    if (sent(session, "CMSG_NPC_SELL_REQUEST") != sells + 1 or owned(session, item) != expected
            or session.read("player()")["coins"] != coins + 2 * paid):
        raise Failure("a double tap on Sell 2 sent %d requests, sold %d and paid %d coins" % (
            sent(session, "CMSG_NPC_SELL_REQUEST") - sells, expected + 2 - owned(session, item),
            session.read("player()")["coins"] - coins))
    try:
        session.until("the amount back to 1 and the button on after the sale", lambda: shop().get("amount") == 1
                      and not confirm().get("disabled") and not confirm().get("busy"), 3)
    except Failure:
        raise Failure("after the sale the shop shows the amount %r and the button %r" % (shop().get("amount"), confirm()))
    said.append("a double tap on Sell 2 sent one request and sold 2, the amount back to 1")

    # What is left of what the step bought goes back.
    rest = expected - start
    if rest > 0:
        for n in range(2, rest + 1):
            session.tap_control("shopMore")
            session.until("an amount of %d to sell" % n, lambda: shop().get("amount") == n, 3)
        session.tap_control("shopConfirm:0")
        expected = start
        bag_reaches(expected, "the rest sold")
    session.tap_control("closeShop")
    session.until("the shop to close", lambda: not session.read("windows()")["shop"], 4)
    return "%s (%d coins each, %d back): %s" % (bought["name"], price, paid, "; ".join(said))


def item_index(session):
    """The item index the client reads (/index/items.json), by id."""
    return session.js("fetch('index/items.json').then((r) => r.json())")


def check_facts(what, shown, entry):
    """The facts shown for an item (as the test API gives them) against the item index's entry: each attribute
    of the entry, with its value signed where the Mana client signs it, the effect text and the weight."""
    names = [f["name"] for f in shown]
    wanted = [name for name, _ in entry.get("f", [])] + (["effect"] if entry.get("e") else []) + (["weight"] if entry.get("w") else [])
    if names != wanted:
        raise Failure("%s shows the facts %r, not %r" % (what, names, wanted))
    for fact in shown:
        if not fact["text"] or fact["value"].lstrip("+-") not in fact["text"] or fact["text"].startswith("item."):
            raise Failure("%s shows the fact %r badly worded" % (what, fact))
    signed = {name: value for name, value in entry.get("f", [])}
    for fact in shown:
        if fact["name"] in ("attack", "defense", "hp") and not fact["value"].startswith(("+", "-")):
            raise Failure("%s shows %s without its sign: %r (index %r)" % (what, fact["name"], fact, signed.get(fact["name"])))


def step_item_facts(session, args):
    """What an item does, as the Mana client's item popup says it: in the shop and in the bag, the attack,
    defence, stats it adds, what it heals, its effect and its weight, from the client data."""
    if not args.shopkeeper:
        raise Skip("no shopkeeper given (--shopkeeper)")
    index = item_index(session)
    keeper = find_being(session, args.shopkeeper)
    tap_being(session, keeper["id"], lambda: session.read("windows()")["shop"], "the shop window")
    items = session.until("the list of things for sale", lambda: session.read("shop()")["items"], 6)
    checked = []
    for i, offer in enumerate(items):
        entry = index.get(str(offer["item"]), {})
        if not entry.get("f"):
            continue
        session.tap_control("shopItem:%d" % i)
        shown = session.until("the facts of %s in the shop" % offer["name"],
                              lambda: (session.read("shop()") or {}).get("facts"), 3)
        check_facts("the shop's %s" % offer["name"], shown, entry)
        checked.append("%s: %s" % (offer["name"], ", ".join(f["text"] for f in shown)))
    if not checked:
        raise Failure("the shop sells nothing with facts to show: %r" % [o["name"] for o in items])
    if args.screenshots:
        session.screenshot(args.screenshots / "phone-shop-facts.png")
        session.desktop(True)
        try:
            session.wait(0.5)
            session.screenshot(args.screenshots / "desktop-shop-facts.png")
        finally:
            session.desktop(False)
    session.tap_control("closeShop")
    session.until("the shop to close", lambda: not session.read("windows()")["shop"], 4)
    owned_with_facts = [i for i in session.read("inventory()") if index.get(str(i["item"]), {}).get("f")]
    if owned_with_facts:
        item = owned_with_facts[0]
        bag = select_in_bag(session, item["item"])
        check_facts("the bag's %s" % item["name"], bag["selected"]["facts"], index[str(item["item"])])
        checked.append("bag, %s: %s" % (item["name"], ", ".join(f["text"] for f in bag["selected"]["facts"])))
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-bag-facts.png")
            session.desktop(True)
            try:
                session.screenshot(args.screenshots / "desktop-bag-facts.png")
            finally:
                session.desktop(False)
        close_bag(session)
    else:
        checked.append("the bag holds nothing with facts")
    leftover = session.read("untranslated()")
    if leftover:
        raise Failure("untranslated text: %s" % ", ".join(leftover[:5]))
    return "; ".join(checked)


# --- shortcut bar ----------------------------------------------------------------------------------------

def shortcuts(session):
    """The shortcut bar as the test API gives it: one entry per place, None for an empty place."""
    return session.read("shortcuts()")


def shortcut_of(session, item):
    return next((s for s in shortcuts(session) if s and s.get("item") == item), None)


def shortcut_items(session):
    """The item of each place of the shortcut bar, None for an empty place or a spell."""
    return [s and s.get("item") for s in shortcuts(session)]


def sent_by_shortcuts(session):
    """How many requests of the kinds a shortcut sends the client has sent so far."""
    return sum(sent(session, packet) for packet in
               ("CMSG_PLAYER_INVENTORY_USE", "CMSG_PLAYER_EQUIP", "CMSG_PLAYER_UNEQUIP"))


def owned(session, item):
    return sum(i["amount"] for i in session.read("inventory()") if i["item"] == item)


def sent(session, packet):
    return session.read("packetsSent()").get(packet, 0)


def select_in_bag(session, item):
    """Opens the bag if it is closed and taps the item; returns the bag as the test API describes it."""
    if not session.read("windows()")["bag"]:
        session.tap_control("bag")
        session.until("the bag window", lambda: session.read("windows()")["bag"], 4)
        session.wait(0.3)
    index = next((i for i, entry in enumerate(session.read("bag()")["items"]) if entry["item"] == item), None)
    if index is None:
        raise Failure("the bag does not show the item %d" % item)
    session.tap_control("bagItem:%d" % index)
    return session.until("the item to be selected in the bag",
                         lambda: (session.read("bag()")["selected"] or {}).get("item") == item and session.read("bag()"), 4)


def close_bag(session):
    if session.read("windows()")["bag"]:
        session.tap_control("closeBag")
        session.until("the bag window to close", lambda: not session.read("windows()")["bag"], 4)
    session.wait(0.3)


def place_choice(session):
    return session.read("placeChoice()")


def choose_place(session, place=None):
    """Waits for the place choice and taps a place of the shortcut bar: `place`, or the first empty one it shows.
    Returns the place."""
    choice = session.until("the place choice", lambda: (lambda c: c["open"] and c)(place_choice(session)), 3)
    if place is None:
        place = next((n for n, s in enumerate(shortcuts(session)[:choice["places"]]) if s is None), None)
        if place is None:
            raise Failure("the place choice shows %d places and none is empty: %r" % (choice["places"], shortcuts(session)))
    session.tap_control("shortcut:%d" % place)
    session.until("the place choice to end", lambda: not place_choice(session)["open"], 3)
    return place


def toggle_shortcut_in_bag(session, item, expected, place=None):
    """Selects the item in the bag and taps the bag's shortcut button, which must offer `expected` (add, remove).
    Adding, the place choice follows: `place`, or the first empty place it shows."""
    bag = select_in_bag(session, item)
    if bag["shortcut"] != expected:
        raise Failure("for the item %d the bag offers the shortcut button %r, not %r" % (item, bag["shortcut"], expected))
    point = session.read("controlPoint('bagShortcut')")
    if not point or not (0 < point["x"] < PHONE["width"] and 0 < point["y"] < PHONE["height"]):
        raise Failure("the bag's shortcut button is not on a phone's screen: %r" % (point,))
    session.tap_control("bagShortcut")
    if expected == "add":
        choose_place(session, place)
    session.until("the shortcut bar to %s the item" % expected,
                  lambda: (shortcut_of(session, item) is not None) == (expected == "add"), 4)


def trade(session, keeper, mode, item, amount):
    """Buys from (or sells to) a shopkeeper `amount` of an item, and closes the shop."""
    tap_being(session, keeper["id"], lambda: session.read("windows()")["shop"], "the shop window")
    session.until("the list of things for sale", lambda: session.read("shop()")["items"], 6)
    if mode == "sell":
        session.tap_control("shopSellTab")
    offers = session.until("the shop's %s list" % mode,
                           lambda: session.read("shop()")["mode"] == mode and session.read("shop()")["items"], 6)
    index = next((i for i, offer in enumerate(offers) if offer["item"] == item), None)
    if index is None:
        raise Failure("the shop does not offer to %s the item %d" % (mode, item))
    before = owned(session, item)
    session.tap_control("shopItem:%d" % index)
    session.wait(0.4)
    for _ in range(amount - 1):
        session.tap_control("shopMore")
        session.wait(0.2)
    session.tap_control("shopConfirm:0")
    after = before + amount if mode == "buy" else before - amount
    session.until("the shop to %s %d of the item %d" % (mode, amount, item), lambda: owned(session, item) == after, 6)
    session.tap_control("closeShop")
    session.until("the shop to close", lambda: not session.read("windows()")["shop"], 4)
    session.wait(0.3)


def boxes_overlap(a, b):
    return (a["x"] < b["x"] + b["width"] and b["x"] < a["x"] + a["width"]
            and a["y"] < b["y"] + b["height"] and b["y"] < a["y"] + a["height"])


def check_bar_placement(session, places):
    """The shortcuts of these places (0-based) are on a phone's screen, big enough for a finger, and clear of the
    other controls. Returns the rectangle of each one, by place."""
    others = {}
    for name in ("chat", "sit", "bag", "quests", "status", "minimap", "attack", "pickUp"):
        box = session.read("controlBox(%s)" % json.dumps(name))
        if box:
            others[name] = box
    boxes = {}
    for n in places:
        box = boxes[n] = session.read("controlBox('shortcut:%d')" % n)
        if not box:
            raise Failure("the shortcut %d is not on screen" % (n + 1))
        if box["x"] < 0 or box["y"] < 0 or box["x"] + box["width"] > PHONE["width"] or box["y"] + box["height"] > PHONE["height"]:
            raise Failure("the shortcut %d is not inside a phone's screen: %r" % (n + 1, box))
        if box["width"] < 44 or box["height"] < 44:
            raise Failure("the shortcut %d is too small for a finger: %r" % (n + 1, box))
        for name, other in others.items():
            if boxes_overlap(box, other):
                raise Failure("the shortcut %d covers the control %s: %r over %r" % (n + 1, name, box, other))
    return boxes


def press_key(session, key):
    session.key(key, True)
    session.key(key, False)


def step_shortcuts(session, args):
    """The shortcut bar: an item is put on it from the bag and used or equipped from it, by touch and by key; a
    shortcut stays when the item runs out, until the button of the notice removes it; a long touch removes
    nothing; a shortcut keeps its place and its key when the one before it is removed, and the next one added
    takes the first empty place; the bar is still there after the page is loaded again."""
    if not args.shopkeeper:
        raise Skip("no shopkeeper given (--shopkeeper): the step buys back what it uses")
    empty = [None] * 12
    if shortcuts(session) != empty:
        raise Failure("the shortcut bar is not twelve empty places at the start: %r" % shortcuts(session))
    if session.read("controlBox('shortcut:0')"):
        raise Failure("an empty shortcut bar shows on screen")
    stored = session.js("""import('./js/shortcuts.js').then((m) => {
        localStorage.setItem('shortcuts:smoke-test:1', '[701, 702, 701, "x", 703]');
        const places = new m.ShortcutBar('smoke-test', 1).places;
        localStorage.removeItem('shortcuts:smoke-test:1');
        return JSON.stringify(places);
    })""")
    if json.loads(stored) != [701, 702, None, None, 703] + [None] * 7:
        raise Failure("a bar stored as a plain list of items loads as %s" % stored)
    keeper = find_being(session, args.shopkeeper)
    coins = session.read("player()")["coins"]

    # Something to use, which the shopkeeper sells: what the step uses up, it buys back.
    tap_being(session, keeper["id"], lambda: session.read("windows()")["shop"], "the shop window")
    offers = session.until("the list of things for sale", lambda: session.read("shop()")["items"], 6)
    session.tap_control("closeShop")
    session.until("the shop to close", lambda: not session.read("windows()")["shop"], 4)
    usable = sorted((offer for offer in offers if offer["usable"]), key=lambda offer: offer["price"])
    if not usable:
        raise Failure("the shopkeeper sells nothing that can be used")
    food = usable[0]
    carried = owned(session, food["item"])
    if food["price"] * (carried + 1) > coins:
        raise Failure("the player has %d coins: not enough to buy back %s" % (coins, food["name"]))
    if not carried:
        trade(session, keeper, "buy", food["item"], 1)
    start = owned(session, food["item"])
    # A piece of equipment that does not stack (not ammunition): the supplies' shirt when there is one.
    pieces = [i for i in session.read("inventory()") if i["equipment"] and i["amount"] == 1]
    worn = next((i for i in pieces if i["item"] == SHIRT), pieces[0] if pieces else None)
    if not worn:
        raise Failure("the player carries no equipment to put on the shortcut bar")

    # From the bag onto the bar. Something that can be neither used nor equipped is not offered a shortcut.
    plain = next((i for i in session.read("inventory()") if not i["usable"] and not i["equipment"]), None)
    if plain and select_in_bag(session, plain["item"])["shortcut"] is not None:
        raise Failure("the bag offers a shortcut for %s, which can be neither used nor equipped" % plain["name"])
    toggle_shortcut_in_bag(session, food["item"], "add")
    if select_in_bag(session, food["item"])["shortcut"] != "remove":
        raise Failure("for an item that is on the shortcut bar the bag does not offer to remove it")
    toggle_shortcut_in_bag(session, worn["item"], "add")
    expected = [{"item": food["item"], "name": food["name"], "amount": start, "equipped": False, "usable": True},
                {"item": worn["item"], "name": worn["name"], "amount": 1, "equipped": worn["equipped"], "usable": False},
                ] + [None] * 10
    if shortcuts(session) != expected:
        raise Failure("the shortcut bar holds %r, not %r" % (shortcuts(session), expected))
    if session.read("controlBox('shortcut:0')"):
        raise Failure("the shortcut bar shows over the open bag")
    leftover = session.read("untranslated()")
    if leftover:
        raise Failure("untranslated text in the bag: %s" % ", ".join(leftover[:5]))
    close_bag(session)
    full = check_bar_placement(session, (0, 1))
    if session.read("controlBox('shortcut:2')"):
        raise Failure("the bar draws an empty place after its last shortcut")

    # Using from the bar, by touch.
    used = sent(session, "CMSG_PLAYER_INVENTORY_USE")
    session.tap_control("shortcut:0")
    try:
        session.until("the amount on the shortcut to go down",
                      lambda: (shortcut_of(session, food["item"]) or {}).get("amount") == start - 1, 6)
    except Failure as failure:
        raise Failure("%s; the bar holds %r, notices %r" % (failure, shortcuts(session), session.read("notices()")))
    if owned(session, food["item"]) != start - 1 or sent(session, "CMSG_PLAYER_INVENTORY_USE") != used + 1:
        raise Failure("tapping the shortcut did not use exactly one %s" % food["name"])

    def toggle_worn(how):
        """The key 2 or a tap on the second place does what the bag's button would with the equipment there."""
        before = shortcut_of(session, worn["item"])["equipped"]
        if how == "key":
            press_key(session, "2")
        else:
            session.tap_control("shortcut:1")
        session.until("the %s on the second shortcut to %s %s" % (how, "unequip" if before else "equip", worn["name"]),
                      lambda: shortcut_of(session, worn["item"])["equipped"] != before, 6)
        mine = next(i for i in session.read("inventory()") if i["item"] == worn["item"])
        if mine["equipped"] == before:
            raise Failure("the shortcut says %s changed and the inventory does not" % worn["name"])
        session.wait(0.5)

    # Equipment: the key 2 does what the bag's button would (unequip what is worn, equip what is not), and a
    # tap puts it back as it was.
    toggle_worn("key")
    toggle_worn("tap")
    # A key does nothing while a text field has the focus.
    open_chat(session)
    session.tap_control("chatInput")
    session.wait(0.2)
    press_key(session, "2")
    session.wait(1.0)
    close_chat(session)
    if shortcut_of(session, worn["item"])["equipped"] != worn["equipped"]:
        raise Failure("a number key typed in the chat field triggered a shortcut")

    # Out of the item: the shortcut stays, with amount 0.
    left = start - 1
    if left:
        trade(session, keeper, "sell", food["item"], left)
        try:                             # the notices of the sale show once the shop has closed
            session.until("the notices of the sale", lambda: session.read("notices()"), 1, step=0.05)
        except Failure:
            pass
    session.until("the shortcut to show amount 0", lambda: shortcut_of(session, food["item"])
                  and shortcut_of(session, food["item"])["amount"] == 0, 6)
    check_bar_placement(session, (0, 1))
    session.until("the notices of the sale to leave the screen", lambda: not session.read("notices()"), 9)
    requests = sent_by_shortcuts(session)

    # A long touch is no gesture of its own: it removes nothing. Here, on a shortcut with nothing to use.
    session.tap(session.read("controlPoint('shortcut:0')"), hold_ms=900)
    session.wait(0.8)
    if shortcut_items(session) != [food["item"], worn["item"]] + [None] * 10:
        raise Failure("a 900 ms touch on a shortcut changed the bar: %r" % shortcut_items(session))

    # Tapping it gives a notice and sends nothing; the notice carries the button that removes the shortcut.
    if args.screenshots:
        # A picture of the notice first: taking it can last longer than the notice does.
        session.tap_control("shortcut:0")
        session.until("the button of the notice", lambda: session.read("controlBox('noticeButton')"), 3, step=0.1)
        session.wait(0.8)                # it fades in
        args.screenshots.mkdir(parents=True, exist_ok=True)
        session.screenshot(args.screenshots / "shortcut-bar-notice.png")
        session.until("the notice to leave by itself", lambda: not session.read("notices()"), 12)
    session.tap_control("shortcut:0")
    session.until("a notice about the item that ran out",
                  lambda: any(food["name"] in notice for notice in session.read("notices()")), 3, step=0.1)
    session.until("the button of that notice", lambda: session.read("controlBox('noticeButton')"), 2, step=0.1)
    notice = next(n for n in session.read("notices()") if food["name"] in n)
    label = session.read("controlText('noticeButton')")
    if not label or label in notice:
        raise Failure("notices() gives %r for a notice whose button says %r" % (notice, label))
    leftover = session.read("untranslated()")
    if leftover:
        raise Failure("untranslated text in the notice: %s" % ", ".join(leftover[:5]))
    session.wait(1.5)                    # a player reads before tapping: the notice must still be there
    button = session.read("controlBox('noticeButton')")
    # Big enough for a finger: 44 points, less what the browser's rounding takes.
    if not button or button["height"] < 43.9 or button["x"] < 0 or button["x"] + button["width"] > PHONE["width"]:
        raise Failure("1.5 s later the notice's button is not there to be tapped: %r" % (button,))
    for name in ("status", "quests", "minimap", "shortcut:0", "shortcut:1"):
        if boxes_overlap(session.read("controlBox('notice')"), session.read("controlBox(%s)" % json.dumps(name))):
            raise Failure("the notice with a button covers the control %s" % name)
    session.tap_control("noticeButton")
    gap = [None, worn["item"]] + [None] * 10
    session.until("the notice's button to remove the shortcut", lambda: shortcut_items(session) == gap, 4)
    if sent_by_shortcuts(session) != requests:
        raise Failure("a shortcut whose item ran out sent a request when touched or removed")
    session.until("the notice to leave once its button was tapped",
                  lambda: not session.read("controlBox('noticeButton')"), 2, step=0.1)

    # The second shortcut stays second: same place on screen, same key. The empty place before it is drawn,
    # and neither a tap on it nor its key does anything.
    session.wait(0.3)
    after = check_bar_placement(session, (1,))
    if after[1] != full[1]:
        raise Failure("the second shortcut moved when the first was removed: from %r to %r" % (full[1], after[1]))
    if session.read("controlBox('shortcut:0')") != full[0]:
        raise Failure("the empty first place is not drawn where the shortcut was: %r" % session.read("controlBox('shortcut:0')"))
    if args.screenshots:
        session.screenshot(args.screenshots / "shortcut-bar-gap.png")
    session.until("the notice of the removal to leave the screen", lambda: not session.read("notices()"), 9)
    notices = session.read("notices()")
    session.tap_control("shortcut:0")
    press_key(session, "1")
    session.wait(0.8)
    if sent_by_shortcuts(session) != requests or session.read("notices()") != notices or shortcut_items(session) != gap:
        raise Failure("an empty place did something when tapped or when its key was pressed: notices %r, bar %r"
                      % (session.read("notices()"), shortcut_items(session)))
    toggle_worn("key")
    toggle_worn("tap")

    # The bar is kept on the device, gap included: it is there after loading the page and logging in again.
    before = shortcuts(session)
    errors = session.read("errors()")
    if errors:
        raise Failure("JavaScript errors during the session: %s" % "; ".join(errors[:3]))
    session.js("window.smokeBeforeReload = true")      # gone with the page: tells the new one from the old
    session.cdp.call("Page.reload")

    def page_again():
        try:
            return session.js("!window.smokeBeforeReload && typeof window.webClient === 'object' "
                              "&& !window.webClient.ready()")
        except (Failure, SystemExit):      # asked while the old page was going away
            return False
    session.until("the page again", page_again, 15)
    login_slot(session)
    log_in(session, args.user, os.environ["SMOKE_PASSWORD"])
    session.until("the shortcut bar as it was before loading the page again", lambda: shortcuts(session) == before, 10)
    if check_bar_placement(session, (1,))[1] != full[1]:
        raise Failure("after loading the page again the second shortcut is not in its place")

    # The next item added takes the first empty place. The step buys back what it used.
    trade(session, keeper, "buy", food["item"], start)
    toggle_shortcut_in_bag(session, food["item"], "add")
    close_bag(session)
    if shortcut_items(session) != [food["item"], worn["item"]] + [None] * 10:
        raise Failure("an item added with the first place empty went elsewhere: %r" % shortcut_items(session))
    if check_bar_placement(session, (0, 1)) != full:
        raise Failure("the bar is not drawn as before once its first place was filled again")

    # Removing from the bag, for items the character has: the last shortcut first, so no place stays drawn.
    toggle_shortcut_in_bag(session, worn["item"], "remove")
    close_bag(session)
    if shortcut_items(session) != [food["item"]] + [None] * 11 or session.read("controlBox('shortcut:1')"):
        raise Failure("after removing %s the bar holds %r, or still draws its place" % (worn["name"], shortcut_items(session)))
    toggle_shortcut_in_bag(session, food["item"], "remove")
    close_bag(session)
    if shortcuts(session) != empty or session.read("controlBox('shortcut:0')"):
        raise Failure("the shortcut bar still shows after its last shortcut was removed: %r" % shortcuts(session))
    mine = next(i for i in session.read("inventory()") if i["item"] == worn["item"])
    if mine["equipped"] != worn["equipped"] or owned(session, food["item"]) != start:
        raise Failure("the step did not leave the inventory as it found it")
    spent = coins - session.read("player()")["coins"]
    return ("%s and %s put on the bar from the bag; used %s by touch (%d left, bought back for %d coins), %s "
            "unequipped by key and equipped by touch; the shortcut stayed at 0 through a 900 ms touch and the "
            "notice's button removed it; the second shortcut kept its place and its key; the gap survived a "
            "reload and the next item added filled it; both removed from the bag"
            % (food["name"], worn["name"], food["name"], start - 1, spent, worn["name"]))


# --- equipment, outfits, equipment glows ----------------------------------------------------------------------

# The equipment boxes in the order of equipmentBox:N, by the Mana client's names (net/tmwa/inventoryhandler.h).
EQUIPMENT_BOXES = ["head", "necklace", "torso", "gloves", "weapon", "shield", "ring1", "ring2", "legs", "feet",
                   "ammunition"]
SHIRT = 1202                 # the supplies' shirt, the only equipment every character of the test world carries


def outfitter_items(args):
    """The ids --outfitter-items names: twoHanded, oneHanded, ammunition, glow and headGlow."""
    if not args.outfitter or not args.outfitter_items:
        raise Skip("no outfitter given (--outfitter, --outfitter-items)")
    return {key: int(value) for key, value in (pair.split("=") for pair in args.outfitter_items.split(","))}


def outfitter_menu(session, args, option, done, what):
    """Talks to the outfitter and picks an option of its menu (0: lend the equipment, 1: take it back)."""
    clear_windows(session)
    close_item_card(session)
    close_skills(session)
    close_outfits(session)
    close_equipment(session)
    close_bag(session)
    keeper = find_being(session, args.outfitter)
    tap_being(session, keeper["id"], lambda: len(session.read("dialog()")["buttons"]) >= 2, "the outfitter's menu")
    session.tap_control("dialogButton:%d" % option)
    session.until(what, done, 8)
    close_dialog(session)


def carries(session, item):
    return any(e["item"] == item for e in session.read("inventory()"))


def worn_items(session):
    return sorted(e["item"] for e in session.read("inventory()") if e["equipped"])


def dress(session, args, items):
    outfitter_menu(session, args, 0, lambda: all(carries(session, i) for i in items.values()), "the equipment lent")


def undress(session, args, items):
    """Unequips all but the shirt and gives the lent equipment back."""
    for entry in session.read("inventory()"):
        if entry["equipped"] and entry["item"] != SHIRT:
            wear(session, entry["item"], False)
    outfitter_menu(session, args, 1, lambda: not any(carries(session, i) for i in items.values()), "the equipment taken back")
    if not any(e["item"] == SHIRT and e["equipped"] for e in session.read("inventory()")):
        wear(session, SHIRT, True)


def equipment_of(session):
    return session.read("equipment()")


def box(session, slot):
    return equipment_of(session)["boxes"][EQUIPMENT_BOXES.index(slot)]


def open_equipment(session):
    if not session.read("windows()").get("equipment"):
        clear_windows(session)
        session.tap_control("equipment")
        session.until("the equipment window", lambda: session.read("windows()").get("equipment"), 4)
        session.wait(0.3)


def close_equipment(session):
    if session.read("windows()").get("equipment"):
        session.tap_control("closeEquipment")
        session.until("the equipment window to close", lambda: not session.read("windows()").get("equipment"), 4)


def choose_for(session, slot, item=None):
    """Taps the empty box of an equipment slot and, in its equipment choice, the item (the first when None);
    waits for the server to equip it. Returns the choice as the window gave it."""
    if box(session, slot)["item"]:
        raise Failure("the %s box is not empty: %r" % (slot, box(session, slot)))
    session.tap_control("equipmentBox:%d" % EQUIPMENT_BOXES.index(slot))
    choice = session.until("the equipment choice of the %s" % slot, lambda: (lambda c: c["open"] and c["slot"] == slot and c)(
        equipment_of(session)["choice"]), 3)
    if not choice["items"]:
        raise Failure("the equipment choice of the %s lists nothing: %r" % (slot, choice))
    carried = {e["slot"]: e["item"] for e in session.read("inventory()")}
    for listed in choice["items"]:
        if carried.get(listed.get("inventorySlot")) != listed["item"]:
            raise Failure("the choice lists item %r at inventory slot %r, which holds %r" % (
                listed["item"], listed.get("inventorySlot"), carried.get(listed.get("inventorySlot"))))
    index = 0 if item is None else next((i for i, e in enumerate(choice["items"]) if e["item"] == item), None)
    if index is None:
        raise Failure("the equipment choice of the %s does not list item %d: %r" % (slot, item, choice["items"]))
    chosen = choice["items"][index]["item"]
    session.tap_control("equipmentChoice:%d" % index)
    session.until("the %s box to show item %d" % (slot, chosen), lambda: box(session, slot)["item"] == chosen, 5)
    if equipment_of(session)["choice"]["open"]:
        raise Failure("the equipment choice stays open once an item of it was equipped")
    return choice


def unequip_from_box(session, slot):
    """Taps a filled box, checks the item card it opens and its Unequip, and waits for the box to empty."""
    held = box(session, slot)
    unequips = sent(session, "CMSG_PLAYER_UNEQUIP")
    # The card's button takes no tap right after the card opens, as the player menu's: a second tap of the box
    # coming down on it unequips nothing.
    session.js("""(() => { document.querySelectorAll('#equipment-boxes .equipment-box')[%d].click();
        document.querySelector('#item-card-actions button')?.click(); })()""" % EQUIPMENT_BOXES.index(slot))
    card = session.until("the item card of the %s" % slot, lambda: (lambda c: c["open"] and c)(item_card(session)), 3)
    session.wait(0.5)
    if sent(session, "CMSG_PLAYER_UNEQUIP") != unequips or not box(session, slot)["item"]:
        raise Failure("a tap on the item card's Unequip as the card opened unequipped the %s" % slot)
    if card["id"] != held["item"]:
        raise Failure("the %s box holds item %d and its card shows %r" % (slot, held["item"], card["id"]))
    if card["buttons"] != [session.read("text('itemCard.unequip')")]:
        raise Failure("the item card of an equipment box offers %r, not Unequip" % card["buttons"])
    session.tap_control("itemCardAction:0")
    session.until("the %s box to empty" % slot, lambda: not box(session, slot)["item"], 5)
    if item_card(session)["open"]:
        raise Failure("the item card stays open after Unequip")


def equipment_fits(session, what):
    """The equipment window inside the screen, every box on it, big enough for a finger, on top, inside the
    window and over no other box; the preview drawn between them."""
    width, height = session.js("innerWidth"), session.js("innerHeight")
    window = session.read("controlBox('equipmentWindow')")
    if not window or window["x"] < -0.5 or window["y"] < -0.5 or window["x"] + window["width"] > width + 0.5 \
            or window["y"] + window["height"] > height + 0.5:
        raise Failure("%s: the equipment window is not inside the screen: %r in %d x %d" % (what, window, width, height))
    boxes = []
    for n, slot in enumerate(EQUIPMENT_BOXES):
        name = "equipmentBox:%d" % n
        there = session.read("controlBox(%s)" % json.dumps(name))
        if not there or there["width"] < 43.9 or there["height"] < 43.9:
            raise Failure("%s: the %s box is not there or too small for a finger: %r" % (what, slot, there))
        if not session.read("controlOnTop(%s)" % json.dumps(name)):
            raise Failure("%s: something covers the %s box" % (what, slot))
        if there["x"] < window["x"] - 0.5 or there["x"] + there["width"] > window["x"] + window["width"] + 0.5:
            raise Failure("%s: the %s box sticks out of the window: %r in %r" % (what, slot, there, window))
        for other_slot, other in boxes:
            if boxes_overlap(there, other):
                raise Failure("%s: the %s box covers the %s box" % (what, slot, other_slot))
        boxes.append((slot, there))
    preview = session.read("controlBox('equipmentPreview')")
    if not preview or not equipment_of(session)["preview"]["drawn"]:
        raise Failure("%s: the local player is not drawn in the equipment window: %r" % (what, equipment_of(session)["preview"]))
    for slot, there in boxes:
        if boxes_overlap(there, preview):
            raise Failure("%s: the %s box covers the local player's drawing" % (what, slot))
    for control in ("closeEquipment", "equipmentOutfits"):
        if not session.read("controlOnTop(%s)" % json.dumps(control)):
            raise Failure("%s: the equipment window's %s is not on top" % (what, control))
    labels_fit(session, what)


def labels_fit(session, what):
    """Every empty box's name shows whole inside its box."""
    cut = session.js("""JSON.stringify([...document.querySelectorAll('#equipment-boxes .equipment-slot-name')].filter((l) => {
        const a = l.getBoundingClientRect(), b = l.parentElement.getBoundingClientRect();
        return l.scrollWidth > l.clientWidth + 0.5 || l.scrollHeight > l.clientHeight + 0.5
          || a.left < b.left || a.right > b.right || a.top < b.top || a.bottom > b.bottom;
      }).map((l) => l.textContent))""")
    if json.loads(cut):
        raise Failure("%s: the names of empty boxes do not fit them: %s" % (what, cut))


def narrow_phone(session, check, width=320, height=640):
    """Runs check() on a phone narrower than the usual one (320 px), and puts the usual one back."""
    session.cdp.call("Emulation.setDeviceMetricsOverride", **dict(PHONE, width=width, height=height))
    try:
        session.until("the narrow screen", lambda: session.js("innerWidth") == width, 3)
        session.frames(3)
        check()
    finally:
        session.cdp.call("Emulation.setDeviceMetricsOverride", **PHONE)
        session.until("the screen back", lambda: session.js("innerWidth") == PHONE["width"], 3)
        session.frames(3)


def mouse_drag(session, start, end, steps=8):
    """Holds the mouse's main button at `start`, moves it to `end` and lets it go there (a computer's screen)."""
    session.cdp.call("Input.dispatchMouseEvent", type="mouseMoved", x=start["x"], y=start["y"], button="none", buttons=0)
    session.cdp.call("Input.dispatchMouseEvent", type="mousePressed", x=start["x"], y=start["y"], button="left",
                     buttons=1, clickCount=1)
    for k in range(1, steps + 1):
        session.wait(0.03)
        session.cdp.call("Input.dispatchMouseEvent", type="mouseMoved", button="left", buttons=1,
                         x=start["x"] + (end["x"] - start["x"]) * k / steps, y=start["y"] + (end["y"] - start["y"]) * k / steps)
    session.wait(0.05)
    session.cdp.call("Input.dispatchMouseEvent", type="mouseReleased", x=end["x"], y=end["y"], button="left",
                     buttons=0, clickCount=1)


TABLET = {"width": 1024, "height": 768, "deviceScaleFactor": 2, "mobile": True}   # a tablet: touch, room for two windows
HOLD = 0.5            # seconds a finger stays still to lift an item: more than the client's hold


def drag_ghost(session):
    return session.js("!!document.getElementById('drag-ghost')")


def touch_drag(session, start, end, hold=HOLD, steps=8, during=None):
    """A finger put on `start`, kept still for `hold` seconds, moved to `end` and lifted there. `end` may be a
    function, asked once the finger has begun to move (for a place that shows only while an item is dragged);
    during(), if given, is called with the finger at `end`, before it is lifted."""
    def points(point):
        return [{"x": point["x"], "y": point["y"], "id": 1, "radiusX": 8, "radiusY": 8, "force": 1}]
    session.cdp.call("Input.dispatchTouchEvent", type="touchStart", touchPoints=points(start))
    session.wait(hold)
    at = dict(start)
    if callable(end):
        for k in range(1, 4):
            at = {"x": start["x"], "y": start["y"] - 6 * k}
            session.cdp.call("Input.dispatchTouchEvent", type="touchMove", touchPoints=points(at))
            session.wait(0.03)
        end = end()
        if not end:
            session.cdp.call("Input.dispatchTouchEvent", type="touchEnd", touchPoints=[])
            raise Failure("nothing to drag onto: the place is not on screen while an item is dragged")
    for k in range(1, steps + 1):
        session.cdp.call("Input.dispatchTouchEvent", type="touchMove", touchPoints=points(
            {"x": at["x"] + (end["x"] - at["x"]) * k / steps, "y": at["y"] + (end["y"] - at["y"]) * k / steps}))
        session.wait(0.03)
    if during:
        during()
    session.cdp.call("Input.dispatchTouchEvent", type="touchEnd", touchPoints=[])
    session.wait(0.1)


def step_touch_dragging(session, args):
    """Dragging by finger on a tablet, where the bag stays open beside the equipment window (opened by the window's
    own bag button): a hold on an item lifts it, and it is dragged as with a mouse: the shirt out of its box,
    unequipped; from the bag onto the window, equipped; from the bag onto the sixth place of the shortcut bar, which
    shows every place while an item is dragged. A finger that moves at once lifts nothing. A narrow phone has no
    dragging: a hold and a move there lift nothing and show no bar. And with a mouse, an item dragged onto a place
    of the bar goes there."""
    if shortcut_of(session, SHIRT):
        toggle_shortcut_in_bag(session, SHIRT, "remove")
    close_bag(session)
    wear(session, SHIRT, True)
    results = []
    worn = lambda: any(e["item"] == SHIRT and e["equipped"] for e in session.read("inventory()"))
    torso = lambda: session.read("controlPoint('equipmentBox:%d')" % EQUIPMENT_BOXES.index("torso"))
    session.cdp.call("Emulation.setDeviceMetricsOverride", **TABLET)
    try:
        session.until("a tablet's screen", lambda: session.js("innerWidth") == TABLET["width"], 3)
        session.frames(3)
        clear_windows(session)
        session.tap_control("equipment")
        session.until("the equipment window", lambda: session.read("windows()").get("equipment"), 4)
        session.tap_control("equipmentBag")
        session.until("the bag beside the equipment window", lambda: equipment_of(session)["beside"]
                      and session.read("windows()")["bag"], 4)
        session.wait(0.3)
        if args.screenshots:
            session.screenshot(args.screenshots / "tablet-beside.png")
        # A finger that moves at once lifts nothing.
        touch_drag(session, torso(), {"x": TABLET["width"] / 2, "y": 100}, hold=0.05)
        session.wait(0.8)
        if not worn():
            raise Failure("a finger moved at once from the shirt's box unequipped it")
        lifted = []
        touch_drag(session, torso(), {"x": TABLET["width"] / 2, "y": 100}, during=lambda: lifted.append(drag_ghost(session)))
        if lifted != [True]:
            raise Failure("a hold on the shirt's box lifted nothing: no item follows the finger")
        session.until("the shirt dragged out of its box by finger to be unequipped", lambda: not worn(), 5)
        touch_drag(session, bag_point(session, SHIRT), session.read("controlPoint('equipmentPreview')"), hold=0.05)
        session.wait(0.8)
        if worn():
            raise Failure("a finger moved at once from the bag onto the equipment window equipped the shirt")
        touch_drag(session, bag_point(session, SHIRT), session.read("controlPoint('equipmentPreview')"))
        session.until("the shirt dragged onto the window by finger to be equipped", worn, 5)
        # A slow tap (the finger still a little longer than a hold, then lifted where it was) is a tap: on an item of
        # the bag it selects it, on a filled box it opens the item card.
        other = next(e for e in session.read("bag()")["items"] if e["item"] != SHIRT)
        session.tap(bag_point(session, other["item"]), hold_ms=420)
        session.until("a slow tap to select an item of the bag", lambda: (session.read("bag()")["selected"] or {}).get("item")
                      == other["item"], 3)
        session.tap(torso(), hold_ms=420)
        session.until("a slow tap on the shirt's box to open its item card", lambda: item_card(session)["open"], 3)
        if drag_ghost(session):
            raise Failure("a slow tap left an item lifted")
        close_item_card(session)
        results.append("on a tablet the bag opened beside the equipment window from its button; slow taps selected an "
                       "item and opened the shirt's card; after a hold the shirt "
                       "was dragged out of its box, unequipped, and back from the bag, equipped; a finger that moved "
                       "at once did neither")
        shown = []
        touch_drag(session, bag_point(session, SHIRT), lambda: session.read("controlPoint('shortcut:5')"),
                   during=lambda: shown.append(place_choice(session)))
        session.until("the shirt dragged onto the sixth place", lambda: shortcut_items(session)[5] == SHIRT, 3)
        if not shown or not shown[0]["dragging"] or shown[0]["places"] != 12:
            raise Failure("while the shirt was dragged the bar showed %r" % shown)
        if session.read("controlBox('shortcut:0')") or not session.read("windows()")["bag"]:
            raise Failure("after the drag the bar still shows over the windows, or the bag went")
        results.append("dragged by finger onto the sixth place of the bar, which showed its twelve places meanwhile")
        close_bag(session)
        close_equipment(session)
    finally:
        session.cdp.call("Emulation.setDeviceMetricsOverride", **PHONE)
        session.until("the screen of a phone", lambda: session.js("innerWidth") == PHONE["width"], 3)
        session.frames(3)
    toggle_shortcut_in_bag(session, SHIRT, "remove")
    # A narrow phone: a hold and a move lift nothing.
    seen = []
    touch_drag(session, bag_point(session, SHIRT), {"x": PHONE["width"] / 2, "y": 120},
               during=lambda: seen.append((drag_ghost(session), place_choice(session)["open"])))
    session.wait(0.5)
    if seen != [(False, False)] or not worn() or shortcut_of(session, SHIRT):
        raise Failure("on a narrow phone a hold and a move on the bag lifted the item or showed the bar: %r" % seen)
    close_bag(session)
    results.append("a narrow phone lifted nothing after a hold")
    # A mouse: onto the third place.
    session.desktop(True)
    try:
        select_in_bag(session, SHIRT)
        start = bag_point(session, SHIRT)
        session.cdp.call("Input.dispatchMouseEvent", type="mouseMoved", x=start["x"], y=start["y"], button="none", buttons=0)
        session.cdp.call("Input.dispatchMouseEvent", type="mousePressed", x=start["x"], y=start["y"], button="left",
                         buttons=1, clickCount=1)
        for k in range(1, 4):
            session.wait(0.03)
            session.cdp.call("Input.dispatchMouseEvent", type="mouseMoved", button="left", buttons=1,
                             x=start["x"], y=start["y"] - 5 * k)
        place = session.read("controlPoint('shortcut:2')")
        if not place:
            session.cdp.call("Input.dispatchMouseEvent", type="mouseReleased", x=start["x"], y=start["y"], button="left",
                             buttons=0, clickCount=1)
            raise Failure("with a mouse the bar does not show while an item is dragged")
        mouse_drag_on(session, {"x": start["x"], "y": start["y"] - 15}, place)
        session.until("the shirt dragged by mouse onto the third place", lambda: shortcut_items(session)[2] == SHIRT, 3)
    finally:
        session.desktop(False)
    close_bag(session)
    results.append("with a mouse onto the third place")
    toggle_shortcut_in_bag(session, SHIRT, "remove")
    close_bag(session)
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    return "; ".join(results)


def mouse_drag_on(session, at, end, steps=8):
    """Goes on with a mouse drag already begun at `at`: moves to `end` and lets the button go there."""
    for k in range(1, steps + 1):
        session.wait(0.03)
        session.cdp.call("Input.dispatchMouseEvent", type="mouseMoved", button="left", buttons=1,
                         x=at["x"] + (end["x"] - at["x"]) * k / steps, y=at["y"] + (end["y"] - at["y"]) * k / steps)
    session.wait(0.05)
    session.cdp.call("Input.dispatchMouseEvent", type="mouseReleased", x=end["x"], y=end["y"], button="left",
                     buttons=0, clickCount=1)


def bag_point(session, item):
    index = next((i for i, entry in enumerate(session.read("bag()")["items"]) if entry["item"] == item), None)
    if index is None:
        raise Failure("the bag does not show the item %d" % item)
    return session.read("controlPoint('bagItem:%d')" % index)


def step_equipment_window(session, args):
    """The equipment window, as the Mana client's: a box per equipment slot around the local player; an empty box
    lists what fits it and equips it with a tap; a filled one opens the item card with Unequip, also the
    ammunition's; a two-handed weapon shows in the shield's box too; it fits a phone, a phone held sideways and a
    computer, with long names; on a computer F4 opens it, the bag stays open beside it and an item dragged from the
    bag onto it is equipped, and one dragged out of a box is unequipped."""
    items = outfitter_items(args)
    dress(session, args, items)
    for entry in session.read("inventory()"):
        if entry["equipped"] and entry["item"] != SHIRT:
            wear(session, entry["item"], False)
    results = []
    open_equipment(session)
    shown = equipment_of(session)
    if [b["slot"] for b in shown["boxes"]] != EQUIPMENT_BOXES:
        raise Failure("the equipment boxes are %r, not %r" % ([b["slot"] for b in shown["boxes"]], EQUIPMENT_BOXES))
    held = {b["slot"]: b["item"] for b in shown["boxes"] if b["item"]}
    if held != {"torso": SHIRT}:
        raise Failure("with only the shirt worn the boxes hold %r" % held)
    leftover = session.read("untranslated()")
    if leftover:
        raise Failure("untranslated text in the equipment window: %s" % ", ".join(leftover[:5]))
    equipment_fits(session, "a phone")
    try:
        for language in ("es", "en"):
            session.read("useLanguage(%s)" % json.dumps(language))
            session.frames(2)
            labels_fit(session, "a phone in %s" % language)
            narrow_phone(session, lambda: equipment_fits(session, "a phone 320 px wide in %s" % language))
    finally:
        session.read("useLanguage(null)")

    # An empty box: what fits it. A two-handed weapon also fills the shield's box, faded.
    choice = choose_for(session, "weapon", items["twoHanded"])
    listed = sorted(e["item"] for e in choice["items"])
    if listed != sorted([items["twoHanded"], items["oneHanded"]]):
        raise Failure("the weapon's equipment choice lists %r, not the two weapons carried" % listed)
    shield = box(session, "shield")
    if shield["item"] != items["twoHanded"] or not shield["blocked"]:
        raise Failure("with the two-handed weapon equipped the shield box shows %r" % shield)
    results.append("the weapon's choice listed the two weapons carried; the bow filled the shield's box, faded")

    # Ammunition: equipped from its box, with its amount, and unequipped from its card.
    choose_for(session, "ammunition", items["ammunition"])
    ammo = box(session, "ammunition")
    carried_ammo = sum(e["amount"] for e in session.read("inventory()") if e["item"] == items["ammunition"])
    if ammo["amount"] != carried_ammo:
        raise Failure("the ammunition box says %r of %d carried" % (ammo["amount"], carried_ammo))
    unequipped = sent(session, "CMSG_PLAYER_UNEQUIP")
    unequip_from_box(session, "ammunition")
    if sent(session, "CMSG_PLAYER_UNEQUIP") != unequipped + 1:
        raise Failure("unequipping the ammunition did not send one unequip")
    if any(e["item"] == items["ammunition"] and e["equipped"] for e in session.read("inventory()")):
        raise Failure("the inventory still has the ammunition equipped")
    results.append("ammunition equipped from its box (%d) and unequipped from its item card" % carried_ammo)

    # Every other slot the outfitter lends for.
    for slot in ("head", "necklace", "gloves", "ring1", "ring2", "legs", "feet"):
        choose_for(session, slot)
    held = {b["slot"]: b["item"] for b in equipment_of(session)["boxes"] if b["item"]}
    worn = {e["item"] for e in session.read("inventory()") if e["equipped"]}
    if set(held.values()) != worn or len(held) != 10:
        raise Failure("the boxes hold %r and the inventory wears %r" % (held, sorted(worn)))
    results.append("head, necklace, gloves, two rings, legs and feet equipped from their boxes")

    # The two-handed weapon off: both boxes empty; nothing carried fits the shield.
    unequip_from_box(session, "weapon")
    if box(session, "shield")["item"]:
        raise Failure("the shield box still shows %r once the bow was unequipped" % box(session, "shield"))
    session.tap_control("equipmentBox:%d" % EQUIPMENT_BOXES.index("shield"))
    none = session.until("the shield's equipment choice", lambda: (lambda c: c["open"] and c["slot"] == "shield" and c)(
        equipment_of(session)["choice"]), 3)
    if none["items"] or not none["none"]:
        raise Failure("the shield's choice, with no shield carried, gives %r" % none)
    session.tap_control("equipmentBox:%d" % EQUIPMENT_BOXES.index("shield"))
    session.until("a second tap to close the choice", lambda: not equipment_of(session)["choice"]["open"], 2)

    # Long names and a tall window, on the three screens, with the weapon's choice open.
    session.js("window.webClient.setItemText(%d, {name: %s})" % (items["oneHanded"], json.dumps("A " + "very " * 14 + "long dagger")))
    try:
        session.tap_control("equipmentBox:%d" % EQUIPMENT_BOXES.index("weapon"))
        session.until("the weapon's choice", lambda: equipment_of(session)["choice"]["open"], 3)

        def fits(what):
            session.js("window.webClient.stretchWindows(Math.round(innerHeight * 0.78))")
            session.frames(2)
            for n in range(len(equipment_of(session)["choice"]["items"])):
                session.js("document.querySelectorAll('#equipment-choice-items button')[%d].scrollIntoView({block: 'nearest'})" % n)
                session.frames(1)
                if not session.read("controlOnTop('equipmentChoice:%d')" % n):
                    raise Failure("%s: the equipment choice's item %d cannot be tapped" % (what, n))
            session.js("document.getElementById('equipment').scrollTop = 0")
            session.frames(1)
            equipment_fits(session, what)
            if what == "a phone":
                return
            # The bag: beside the window on a computer, in its place on a phone held sideways.
            press(session, "F3")
            session.until("the bag", lambda: session.read("windows()")["bag"], 3)
            beside = equipment_of(session)["beside"]
            if beside != (what == "a computer"):
                raise Failure("%s: the bag %s beside the equipment window" % (what, "shows" if beside else "does not show"))
            if beside:
                equipment_fits(session, what + " with the bag beside")
                choice = session.read("controlBox('equipmentChoice:0')")
                if not choice or choice["width"] < 200:
                    raise Failure("%s with the bag beside: the equipment choice is %r wide" % (what, choice and choice["width"]))
                if boxes_overlap(session.read("controlBox('bagWindow')"), session.read("controlBox('equipmentWindow')")):
                    raise Failure("%s: the bag covers the equipment window" % what)
            elif session.read("windows()").get("equipment"):
                raise Failure("%s: the bag opened beside the equipment window, which has no room" % what)
            press(session, "F3")
            session.until("the bag to close", lambda: not session.read("windows()")["bag"], 3)
            if not beside:
                press(session, "F4")
                session.until("the equipment window again", lambda: session.read("windows()").get("equipment"), 3)
                session.tap_control("equipmentBox:%d" % EQUIPMENT_BOXES.index("weapon"))
                session.until("the weapon's choice again", lambda: equipment_of(session)["choice"]["open"], 3)
        three_screens(session, args, fits, "equipment")
    finally:
        session.read("stretchWindows(null)")
        session.js("window.webClient.setItemText(%d, null)" % items["oneHanded"])
    results.append("fits a phone, sideways and a computer with long names and a tall window")

    # A computer: F4, the bag beside it, dragging.
    close_equipment(session)
    session.desktop(True)
    try:
        press(session, "F4")
        session.until("F4 to open the equipment window", lambda: session.read("windows()").get("equipment"), 3)
        press(session, "F3")
        session.until("F3 to open the bag beside it", lambda: session.read("windows()")["bag"], 3)
        if not session.read("windows()").get("equipment"):
            raise Failure("on a computer the bag took the equipment window's place")
        if boxes_overlap(session.read("controlBox('bagWindow')"), session.read("controlBox('equipmentWindow')")):
            raise Failure("the bag covers the equipment window")
        mouse_drag(session, bag_point(session, items["oneHanded"]), session.read("controlPoint('equipmentPreview')"))
        session.until("the dagger dragged onto the window to be equipped", lambda: box(session, "weapon")["item"] == items["oneHanded"], 5)
        weapon = session.read("controlPoint('equipmentBox:%d')" % EQUIPMENT_BOXES.index("weapon"))
        mouse_drag(session, weapon, {"x": 720, "y": 120})
        session.until("the dagger dragged out of its box to be unequipped", lambda: not box(session, "weapon")["item"], 5)
        # A card the window opened goes with it.
        session.click(session.read("controlPoint('equipmentBox:%d')" % EQUIPMENT_BOXES.index("torso")))
        session.until("the shirt's item card", lambda: item_card(session)["open"], 3)
        press(session, "F4")
        session.until("F4 to close the equipment window", lambda: not session.read("windows()").get("equipment"), 3)
        if item_card(session)["open"]:
            raise Failure("F4 closed the equipment window and left its item card with Unequip")
        if not session.read("windows()")["bag"]:
            raise Failure("closing the equipment window closed the bag beside it")
        # Turned into a phone, the bag beside goes; turned back, nothing is left of it.
        press(session, "F4")
        session.until("the equipment window beside the bag", lambda: equipment_of(session)["beside"], 3)
        session.cdp.call("Emulation.setDeviceMetricsOverride", **PHONE)
        session.until("the screen of a phone", lambda: session.js("innerWidth") == PHONE["width"], 3)
        session.frames(3)
        if session.read("windows()")["bag"] or equipment_of(session)["beside"] or session.js(
                "document.getElementById('game-screen').classList.contains('beside-bag')"):
            raise Failure("on turning to a narrow phone the bag stays beside the equipment window")
        session.cdp.call("Emulation.setDeviceMetricsOverride", **DESKTOP)
        session.until("the computer's screen again", lambda: session.js("innerWidth") == DESKTOP["width"], 3)
        session.frames(3)
        close_equipment(session)
    finally:
        session.desktop(False)
    # Two quick taps on Equip ask once, and the server's refusal names the item.
    select_in_bag(session, items["oneHanded"])
    equips = sent(session, "CMSG_PLAYER_EQUIP")
    session.double_tap("bagButton:0")
    session.until("the dagger equipped", lambda: any(e["item"] == items["oneHanded"] and e["equipped"]
                                                       for e in session.read("inventory()")), 5)
    session.wait(0.8)
    if sent(session, "CMSG_PLAYER_EQUIP") != equips + 1:
        raise Failure("two quick taps on Equip asked %d times" % (sent(session, "CMSG_PLAYER_EQUIP") - equips))
    not_now = session.read("text('notice.notNow')")
    if any(not_now in n for n in session.read("notices()")):
        raise Failure("two quick taps on Equip said %r" % not_now)
    dagger = next(e for e in session.read("inventory()") if e["item"] == items["oneHanded"])
    name = dagger["name"]
    session.read("receivePacket('SMSG_PLAYER_EQUIP', {ioff2: %d, epos: 0, ok: 0})" % dagger["slot"])
    session.until("a refusal that names the item", lambda: any(name in n for n in session.read("notices()")), 3)
    close_bag(session)
    results.append("on a computer F4 opened it beside the bag; a dagger dragged in was equipped and dragged out unequipped")
    close_bag(session)
    close_equipment(session)
    undress(session, args, items)
    return "; ".join(results)


def outfits_of(session):
    return session.read("outfits()")


def open_outfits(session):
    if not session.read("windows()").get("outfits"):
        open_equipment(session)
        session.tap_control("equipmentOutfits")
        session.until("the outfits window", lambda: session.read("windows()").get("outfits"), 4)
        session.wait(0.3)


def outfit_number(session, number):
    """Goes to the outfit with that number in the outfits window, by its ▶."""
    for _ in range(16):
        if outfits_of(session)["number"] == number:
            return
        before = outfits_of(session)["number"]
        session.tap_control("outfitNext")
        session.until("the next outfit", lambda: outfits_of(session)["number"] != before, 2)
    raise Failure("the outfits window never showed outfit %d" % number)


EQUIP_SETTLE = 0.5    # seconds: the client asks nothing more of an inventory slot for 350 ms after the server's
                      # answer (js/world.js EQUIP_SETTLE_MS), so an outfit put on right after another, on the same
                      # slots, sends nothing; a player's next key comes later than a test's


def equipment_settled(session):
    """Waits until the client takes requests for the slots the last outfit changed."""
    session.wait(EQUIP_SETTLE)


def right_ctrl(session, key):
    """Right Ctrl held with a key: what the Mana client puts outfits on with."""
    named = {"Backspace": ("Backspace", 8), "Insert": ("Insert", 45), "Home": ("Home", 36), "-": ("Minus", 189),
             "=": ("Equal", 187)}
    code, number = named[key] if key in named else ("Digit" + key, ord(key))
    call = lambda kind, **k: session.cdp.call("Input.dispatchKeyEvent", type=kind, **k)
    call("rawKeyDown", key="Control", code="ControlRight", windowsVirtualKeyCode=17, location=2, modifiers=2)
    call("rawKeyDown", key=key, code=code, windowsVirtualKeyCode=number, location=0, modifiers=2)
    call("keyUp", key=key, code=code, windowsVirtualKeyCode=number, location=0, modifiers=2)
    call("keyUp", key="Control", code="ControlRight", windowsVirtualKeyCode=17, location=2, modifiers=0)


def step_outfits(session, args):
    """Outfits, as the Mana client's: an outfit made of what is worn and another of items added from the bag; one
    put on by its button, with what is not in it unequipped first, another with Right Ctrl and its number key,
    and one without "Unequip first"; an item taken out by its card; the numbers go round; an outfit with nothing
    carried sends nothing; the outfits are kept for the account and the server, and come back after the page is
    loaded again; the window fits the three screens."""
    items = outfitter_items(args)
    dress(session, args, items)
    session.read("forgetOutfits()")
    for entry in session.read("inventory()"):
        if entry["equipped"] and entry["item"] != SHIRT:
            wear(session, entry["item"], False)
    results = []
    open_equipment(session)
    choose_for(session, "weapon", items["twoHanded"])
    choose_for(session, "ammunition", items["ammunition"])
    choose_for(session, "necklace", items["glow"])
    first = worn_items(session)

    # Outfit 1: what is worn.
    open_outfits(session)
    if outfits_of(session)["number"] != 1 or outfits_of(session)["items"]:
        raise Failure("the outfits window opens on %r, not on an empty outfit 1" % outfits_of(session))
    session.tap_control("outfitTakeWorn")
    session.until("outfit 1 to be what is worn", lambda: sorted(i["item"] for i in outfits_of(session)["items"]) == first, 3)
    if not outfits_of(session)["unequipFirst"]:
        raise Failure("a new outfit does not unequip first")

    # Outfit 2: two items added from the bag.
    outfit_number(session, 2)
    for item in (items["oneHanded"], items["headGlow"]):
        if not outfits_of(session)["adding"]["open"]:
            session.tap_control("outfitAdd")
        adding = session.until("the items that can be added", lambda: (lambda a: a["open"] and a)(outfits_of(session)["adding"]), 3)
        if any(not e["equipment"] for e in adding["items"]):
            raise Failure("the outfit's add list offers what cannot be worn: %r" % adding["items"])
        index = next((i for i, e in enumerate(adding["items"]) if e["item"] == item), None)
        if index is None:
            raise Failure("the add list does not offer item %d: %r" % (item, adding["items"]))
        session.tap_control("outfitAddItem:%d" % index)
        session.until("item %d in outfit 2" % item, lambda: item in [i["item"] for i in outfits_of(session)["items"]], 3)
    second = sorted([items["oneHanded"], items["headGlow"]])

    # Put on by its button: what is not in it comes off first.
    session.tap_control("outfitPutOn")
    session.until("outfit 2 to be worn alone", lambda: worn_items(session) == second, 8)
    equipment_settled(session)
    results.append("outfit 1 made of what was worn, outfit 2 of two items added; Put on left only outfit 2 worn")

    # Right Ctrl + 1 on a computer, the window closed.
    close_outfits(session)
    session.desktop(True)
    try:
        right_ctrl(session, "1")
        session.until("Right Ctrl + 1 to put outfit 1 on", lambda: worn_items(session) == first, 8)
        equipment_settled(session)
        if session.read("windows()").get("outfits"):
            raise Failure("Right Ctrl + 1 opened the outfits window")
        # Without "Unequip first", outfit 2 only replaces what takes its slots.
        press(session, "o")
        session.until("O to open the outfits window", lambda: session.read("windows()").get("outfits"), 3)
        outfit_number(session, 2)
        session.tap_control("outfitUnequipFirst")
        session.until("outfit 2 not to unequip first", lambda: not outfits_of(session)["unequipFirst"], 2)
        press(session, "o")
        session.until("O to close the outfits window", lambda: not session.read("windows()").get("outfits"), 3)
        equips = sent(session, "CMSG_PLAYER_EQUIP")
        right_ctrl(session, "2")
        expected = sorted(set(first) - {items["twoHanded"]} | set(second))
        try:
            session.until("outfit 2 put on over outfit 1", lambda: worn_items(session) == expected, 8)
        except Failure as failure:
            raise Failure("%s: outfit 1 was %r, outfit 2 %r; worn now %r, not %r; carried %r" % (
                failure, first, second, worn_items(session), expected,
                sorted(e["item"] for e in session.read("inventory()"))) + "; %d equips sent, notices %r, kept %r" % (
                sent(session, "CMSG_PLAYER_EQUIP") - equips, session.read("notices()"), outfits_of(session)["kept"]))
        # An outfit of nothing carried (13: Backspace) sends nothing, and says so.
        before = sent_by_shortcuts(session)
        right_ctrl(session, "Backspace")
        nothing = session.read("text('outfits.nothing', {n: 13})")
        session.until("the notice of an empty outfit", lambda: nothing in session.read("notices()"), 3)
        session.wait(0.5)
        if sent_by_shortcuts(session) != before:
            raise Failure("an empty outfit sent a request")
        # Over a dialog the keys put no outfit on, as the shortcut keys do nothing there.
        keeper = find_being(session, args.outfitter)
        tap_being(session, keeper["id"], lambda: len(session.read("dialog()")["buttons"]) >= 2, "the outfitter's menu")
        right_ctrl(session, "1")
        session.wait(1.0)
        if sent_by_shortcuts(session) != before:
            raise Failure("Right Ctrl + 1 put an outfit on over a dialog")
        close_dialog(session)
        # A Right Ctrl whose release never came (the page lost the focus) is let go by the next key without Ctrl.
        call = lambda kind, **k: session.cdp.call("Input.dispatchKeyEvent", type=kind, **k)
        call("rawKeyDown", key="Control", code="ControlRight", windowsVirtualKeyCode=17, location=2, modifiers=2)
        press(session, "h")
        call("rawKeyDown", key="1", code="Digit1", windowsVirtualKeyCode=49, modifiers=2)
        call("keyUp", key="1", code="Digit1", windowsVirtualKeyCode=49, modifiers=2)
        session.wait(1.0)
        if sent_by_shortcuts(session) != before:
            raise Failure("a Right Ctrl let go long ago still put an outfit on")
        # In the chat field Right Ctrl + 1 is no outfit.
        open_chat(session)
        session.tap_control("chatInput")
        right_ctrl(session, "1")
        session.wait(1.0)
        close_chat(session)
        if worn_items(session) != expected:
            raise Failure("Right Ctrl + 1 typed in the chat field put an outfit on")
    finally:
        session.desktop(False)
    results.append("Right Ctrl + 1 put outfit 1 on; outfit 2 without Unequip first kept the arrows and the necklace; "
                   "Right Ctrl + Backspace (13, empty) sent nothing, and nothing in the chat field")

    # The numbers go round; an item taken out by its card.
    open_outfits(session)
    outfit_number(session, 1)
    session.tap_control("outfitPrevious")
    session.until("outfit 15 before outfit 1", lambda: outfits_of(session)["number"] == 15, 2)
    session.tap_control("outfitNext")
    session.until("outfit 1 after outfit 15", lambda: outfits_of(session)["number"] == 1, 2)
    outfit_number(session, 2)
    index = [i["item"] for i in outfits_of(session)["items"]].index(items["headGlow"])
    # A card left open goes when another outfit is shown: what it offered was the outfit before's.
    session.tap_control("outfitItem:%d" % index)
    session.until("the item card of an outfit's item", lambda: item_card(session)["open"], 3)
    session.js("document.getElementById('outfit-next').click()")
    session.until("outfit 3", lambda: outfits_of(session)["number"] == 3, 2)
    if item_card(session)["open"]:
        raise Failure("the item card of outfit 2's item stays open over outfit 3")
    session.js("document.getElementById('outfit-previous').click()")
    session.until("outfit 2 again", lambda: outfits_of(session)["number"] == 2, 2)
    session.tap_control("outfitItem:%d" % index)
    card = session.until("the item card of an outfit's item", lambda: (lambda c: c["open"] and c)(item_card(session)), 3)
    if card["buttons"] != [session.read("text('itemCard.outfitRemove')")]:
        raise Failure("the item card of an outfit's item offers %r" % card["buttons"])
    session.wait(0.4)                    # its button takes no tap right after it opens
    session.tap_control("itemCardAction:0")
    session.until("the item out of outfit 2", lambda: [i["item"] for i in outfits_of(session)["items"]] == [items["oneHanded"]], 3)

    # Fits the three screens.
    def fits(what):
        width, height = session.js("innerWidth"), session.js("innerHeight")
        window = session.read("controlBox('outfitsWindow')")
        if not window or window["x"] < -0.5 or window["y"] < -0.5 or window["x"] + window["width"] > width + 0.5 \
                or window["y"] + window["height"] > height + 0.5:
            raise Failure("%s: the outfits window is not inside the screen: %r" % (what, window))
        for control in ("outfitPrevious", "outfitNext", "outfitPutOn", "outfitAdd", "outfitTakeWorn",
                        "outfitUnequipFirst", "closeOutfits", "outfitItem:0"):
            there = session.read("controlBox(%s)" % json.dumps(control))
            if not there or there["height"] < 43.9 or not session.read("controlOnTop(%s)" % json.dumps(control)):
                raise Failure("%s: the outfits window's %s is not there, on top and a finger high: %r" % (what, control, there))
    three_screens(session, args, fits, "outfits")

    # Kept for this account of this server, and only for it.
    kept = outfits_of(session)["kept"]
    if [o["number"] for o in kept] != [1, 2] or kept[1]["unequipFirst"]:
        raise Failure("the outfits kept are %r" % kept)
    other = session.js("""import('./js/outfits.js').then((m) => JSON.stringify([
        new m.Outfits(%s, 'someone-else').list(), new m.Outfits('elsewhere:1', %s).list()]))""" % (
        json.dumps(session.read("outfits()")["server"]), json.dumps(args.user)))
    if json.loads(other) != [[], []]:
        raise Failure("another account, or another server, sees these outfits: %s" % other)
    session.js("window.smokeBeforeReload = true")
    session.cdp.call("Page.reload")
    session.until("the page again", lambda: session.js("!window.smokeBeforeReload && typeof window.webClient === 'object'"), 15)
    login_slot(session)
    log_in(session, args.user, os.environ["SMOKE_PASSWORD"])
    in_view(session)
    if outfits_of(session)["kept"] != kept:
        raise Failure("after loading the page again the outfits are %r, not %r" % (outfits_of(session)["kept"], kept))
    results.append("the numbers go round; an item taken out by its card; fits the three screens; kept for the "
                   "account and server only, and there after loading the page again")
    # Nothing of an outfit carried: it says so and sends nothing.
    close_outfits(session)
    undress(session, args, items)
    open_outfits(session)
    outfit_number(session, 2)
    before = sent_by_shortcuts(session)
    session.tap_control("outfitPutOn")
    nothing = session.read("text('outfits.nothing', {n: 2})")
    session.until("the notice that nothing of outfit 2 is carried", lambda: nothing in session.read("notices()"), 3)
    session.wait(0.5)
    if sent_by_shortcuts(session) != before:
        raise Failure("an outfit of which nothing is carried sent a request")
    results.append("an outfit of which nothing is carried said %r and sent nothing" % nothing)
    session.read("forgetOutfits()")
    close_outfits(session)
    return "; ".join(results)


def close_outfits(session):
    if session.read("windows()").get("outfits"):
        session.tap_control("closeOutfits")
        session.until("the outfits window to close", lambda: not session.read("windows()").get("outfits"), 4)


def step_twelve_shortcuts(session, args):
    """Twelve places on a wide screen, as the Mana client's; five on a narrow phone, which keeps the other seven
    for a wide screen. On a computer the bar fills the twelve, a thirteenth takes the place chosen in place of what
    it held, the places show in one row with their keys (1 to 0, - and =), and = toggles the shirt in the twelfth;
    held sideways a phone shows the twelve in one row too; upright, only the first five, clear of the other
    controls, and the place choice offers only those five."""
    lines = ["#smoke%d" % n for n in range(1, 12)]
    for line in lines + ["#smoke12", "#smoke13"]:       # what a run that failed half way left
        remove_spell_shortcut(session, line)
    close_skills(session)
    if shortcut_of(session, SHIRT):
        toggle_shortcut_in_bag(session, SHIRT, "remove")
        close_bag(session)
    if shortcuts(session) != [None] * 12:
        raise Failure("the shortcut bar is not twelve empty places at the start: %r" % shortcuts(session))
    results = []

    def placed(what, count):
        """The first `count` places show, in one row, on screen and clear of the other controls; the rest do not."""
        boxes = [session.read("controlBox('shortcut:%d')" % n) for n in range(12)]
        if not all(boxes[:count]) or any(boxes[count:]):
            raise Failure("%s: the places on screen are %r, not the first %d" % (
                what, [n + 1 for n, b in enumerate(boxes) if b], count))
        width, height = session.js("innerWidth"), session.js("innerHeight")
        if len({round(b["y"]) for b in boxes[:count]}) != 1:
            raise Failure("%s: the places are not in one row" % what)
        for n, b in enumerate(boxes[:count]):
            if b["x"] < 0 or b["x"] + b["width"] > width or b["y"] + b["height"] > height or b["width"] < 44:
                raise Failure("%s: place %d is not on screen, a finger wide: %r" % (what, n + 1, b))
            for name in ("chat", "sit", "bag", "quests", "status", "minimap", "equipment", "attack", "pickUp"):
                other = session.read("controlBox(%s)" % json.dumps(name))
                if other and boxes_overlap(b, other):
                    raise Failure("%s: place %d covers %s" % (what, n + 1, name))
            if b["x"] + b["width"] > width - 100:
                raise Failure("%s: place %d reaches where the action buttons go" % (what, n + 1))

    session.desktop(True)
    try:
        for line in lines:
            said = add_written_spell(session, line)
            if said:
                raise Failure("adding the spell shortcut %s said %r" % (line, said))
        close_skills(session)
        select_in_bag(session, SHIRT)
        session.tap_control("bagShortcut")
        choose_place(session)
        session.until("the shirt on the bar", lambda: shortcut_of(session, SHIRT), 4)
        close_bag(session)
        held = [s and (s.get("spell") or s.get("item")) for s in shortcuts(session)]
        if held != lines + [SHIRT]:
            raise Failure("the twelve places hold %r" % held)
        # A thirteenth: the choice offers the twelve, all filled, and the one chosen takes the new shortcut.
        add_written_spell(session, "#smoke12", place=0)
        close_skills(session)
        held = [s and (s.get("spell") or s.get("item")) for s in shortcuts(session)]
        if held != ["#smoke12"] + lines[1:] + [SHIRT]:
            raise Failure("a thirteenth shortcut put in the first place left the bar as %r" % held)
        # And by the keyboard: the first line again, by the key 1.
        open_skills(session)
        session.js("window.webClient.setSpellLine(%s)" % json.dumps(lines[0]))
        session.tap_control("spellAdd")
        session.until("the place choice", lambda: place_choice(session)["open"], 3)
        if place_choice(session)["places"] != 12:
            raise Failure("on a computer the place choice offers %r places, not 12" % place_choice(session)["places"])
        press_key(session, "1")
        session.until("the key 1 to choose the first place", lambda: not place_choice(session)["open"], 3)
        close_skills(session)
        held = [s and (s.get("spell") or s.get("item")) for s in shortcuts(session)]
        if held != lines + [SHIRT]:
            raise Failure("the first line put back by the key 1 left the bar as %r" % held)
        placed("a computer", 12)
        keys = session.js("[...document.querySelectorAll('#shortcut-bar [data-place]')].map((b) => b.dataset.key)")
        if keys != list("1234567890-="):
            raise Failure("the places show the keys %r" % keys)
        worn = shortcut_of(session, SHIRT)["equipped"]
        press_key(session, "=")
        session.until("= to toggle the shirt in place 12", lambda: shortcut_of(session, SHIRT)["equipped"] != worn, 6)
        session.wait(0.5)
        press_key(session, "=")
        session.until("= to toggle it back", lambda: shortcut_of(session, SHIRT)["equipped"] == worn, 6)
        if args.screenshots:
            session.screenshot(args.screenshots / "desktop-twelve-shortcuts.png")
    finally:
        session.desktop(False)
    results.append("on a computer eleven spell shortcuts and the shirt filled the twelve places in one row, a "
                   "thirteenth took the first place chosen by a tap and the key 1 put the first back, and = toggled the shirt")
    sideways = dict(PHONE, width=PHONE["height"], height=PHONE["width"])
    session.cdp.call("Emulation.setDeviceMetricsOverride", **sideways)
    try:
        session.until("the screen turned", lambda: session.js("innerWidth") == sideways["width"], 3)
        session.frames(3)
        placed("a phone held sideways", 12)
        if args.screenshots:
            session.screenshot(args.screenshots / "sideways-twelve-shortcuts.png")
    finally:
        session.cdp.call("Emulation.setDeviceMetricsOverride", **PHONE)
        session.until("the screen turned back", lambda: session.js("innerWidth") == PHONE["width"], 3)
        session.frames(3)
    placed("a phone", 5)
    if args.screenshots:
        session.screenshot(args.screenshots / "phone-twelve-shortcuts.png")
    if [s and (s.get("spell") or s.get("item")) for s in shortcuts(session)] != lines + [SHIRT]:
        raise Failure("a narrow phone lost the places it does not show: %r" % shortcuts(session))
    # Upright, the place choice offers the five places the phone shows, never one of the seven it does not.
    remove_spell_shortcut(session, lines[2])
    close_skills(session)
    remove_spell_shortcut(session, lines[7])
    close_skills(session)
    add_written_spell(session, "#smoke12")
    close_skills(session)
    held = [s and (s.get("spell") or s.get("item")) for s in shortcuts(session)]
    if held[2] != "#smoke12" or held[7] is not None:
        raise Failure("on a phone a new shortcut went to %r, not to the empty third place" % held)
    open_skills(session)
    session.js("window.webClient.setSpellLine('#smoke13')")
    session.tap_control("spellAdd")
    choice = session.until("the place choice", lambda: (lambda c: c["open"] and c)(place_choice(session)), 3)
    if choice["places"] != 5 or not session.read("controlBox('shortcut:4')") or session.read("controlBox('shortcut:5')"):
        raise Failure("on a phone the place choice offers %r places (the fifth on screen: %r, the sixth: %r)" % (
            choice["places"], session.read("controlBox('shortcut:4')"), session.read("controlBox('shortcut:5')")))
    session.tap_control("placeChoiceCancel")
    session.until("Cancel to end the place choice", lambda: not place_choice(session)["open"], 3)
    close_skills(session)
    if "#smoke13" in [s and s.get("spell") for s in shortcuts(session)]:
        raise Failure("a place choice cancelled put the shortcut on the bar: %r" % shortcuts(session))
    placed("a phone, after the changes", 5)
    results.append("held sideways the twelve in one row; upright the first five, the rest kept, and the place choice "
                   "offered only those five")
    # Shortcuts only beyond the fifth place: a narrow phone shows no bar at all, not five empty outlines, and a
    # wide screen shows it again as soon as the screen turns.
    for line in lines[:5] + ["#smoke12"]:
        remove_spell_shortcut(session, line)
    close_skills(session)
    if not any(shortcuts(session)[5:]) or any(shortcuts(session)[:5]):
        raise Failure("the bar should hold shortcuts only beyond the fifth place: %r" % shortcuts(session))
    if session.read("controlBox('shortcut:0')") or session.js("!document.getElementById('shortcut-bar').hidden"):
        raise Failure("a narrow phone draws the bar with no shortcut it shows")
    session.desktop(True)
    try:
        if not session.read("controlBox('shortcut:5')"):
            raise Failure("turned into a wide screen, the bar does not show its sixth place")
    finally:
        session.desktop(False)
    if session.js("!document.getElementById('shortcut-bar').hidden"):
        raise Failure("turned back into a narrow phone, the bar still shows")
    results.append("with shortcuts only beyond the fifth, no bar on a narrow phone and the bar again on turning wide")
    for line in lines:
        remove_spell_shortcut(session, line)
    close_skills(session)
    toggle_shortcut_in_bag(session, SHIRT, "remove")
    close_bag(session)
    if shortcuts(session) != [None] * 12:
        raise Failure("the bar is not empty again: %r" % shortcuts(session))
    return "; ".join(results)


def step_place_choice(session, args):
    """The place choice: the bag's "Add shortcut" puts the bag aside and shows every place of the bar the screen
    shows, the empty ones too, under a line that names the item; a tap on a place puts it there and brings the bag
    back. Cancel, a tap elsewhere (which walks nowhere) and Escape put nothing; a filled place takes the new
    shortcut in place of its own. On a computer the number keys choose, the first place has the keyboard's focus
    and the focus goes back to the bag's button. A spell written in the skills window goes where it is put too."""
    line = "#smokeplace"
    remove_spell_shortcut(session, line)
    close_skills(session)
    if shortcut_of(session, SHIRT):
        toggle_shortcut_in_bag(session, SHIRT, "remove")
    close_bag(session)
    results = []

    def start(what):
        select_in_bag(session, SHIRT)
        session.tap_control("bagShortcut")
        return session.until("the place choice for %s" % what, lambda: (lambda c: c["open"] and c)(place_choice(session)), 3)

    choice = start("the shirt")
    name = next(i["name"] for i in session.read("inventory()") if i["item"] == SHIRT)
    if session.read("windows()")["bag"]:
        raise Failure("the place choice left the bag open over the bar")
    if choice["places"] != 5 or name not in choice["text"]:
        raise Failure("on a phone the place choice is %r: not five places, or not naming %s" % (choice, name))
    boxes = [session.read("controlBox('shortcut:%d')" % n) for n in range(6)]
    if not all(boxes[:5]) or boxes[5]:
        raise Failure("on a phone the place choice shows the places %r" % [n + 1 for n, b in enumerate(boxes) if b])
    for n in range(5):
        if not session.read("controlOnTop('shortcut:%d')" % n):
            raise Failure("place %d is covered during the place choice" % (n + 1))
    for control in ("placeChoice", "placeChoiceCancel"):
        if not session.read("controlOnTop(%s)" % json.dumps(control)):
            raise Failure("the place choice's %s does not show on top" % control)
    if boxes_overlap(session.read("controlBox('placeChoice')"), boxes[0]):
        raise Failure("the place choice's line covers the bar")
    if args.screenshots:
        session.screenshot(args.screenshots / "phone-place-choice.png")
    session.tap_control("shortcut:3")
    session.until("the place choice to end", lambda: not place_choice(session)["open"], 3)
    if shortcut_items(session)[:5] != [None, None, None, SHIRT, None]:
        raise Failure("the shirt went to %r, not to the fourth place tapped" % shortcut_items(session))
    if not session.read("windows()")["bag"] or (session.read("bag()")["selected"] or {}).get("item") != SHIRT:
        raise Failure("the bag did not come back with the shirt selected after the place choice")
    results.append("on a phone the bag stepped aside for the five places and the line naming the shirt; a tap on "
                   "the fourth put it there and brought the bag back")

    # Put nothing: Cancel, a tap on the map (which walks nowhere) and Escape.
    toggle_shortcut_in_bag(session, SHIRT, "remove")
    for how in ("Cancel", "a tap on the map", "Escape"):
        start(how)
        walks = sent(session, "CMSG_PLAYER_CHANGE_DEST")
        if how == "Cancel":
            session.tap_control("placeChoiceCancel")
        elif how == "Escape":
            press(session, "Escape")
        else:
            session.tap({"x": PHONE["width"] / 2, "y": PHONE["height"] * 0.3})
        session.until("%s to end the place choice" % how, lambda: not place_choice(session)["open"], 3)
        session.wait(0.5)
        if shortcut_of(session, SHIRT) or sent(session, "CMSG_PLAYER_CHANGE_DEST") != walks:
            raise Failure("%s put the shirt on the bar, or walked: %r" % (how, shortcut_items(session)))
        if not session.read("windows()")["bag"]:
            raise Failure("%s did not bring the bag back" % how)
    close_bag(session)
    results.append("Cancel, a tap on the map (no walk) and Escape put nothing and brought the bag back")

    # Enter on the place that has the focus, the choice begun by a tap (the focus not shown): it chooses that place,
    # and the chat stays closed.
    start("Enter")
    for kind in ("keyDown", "keyUp"):
        session.cdp.call("Input.dispatchKeyEvent", type=kind, key="Enter", code="Enter", windowsVirtualKeyCode=13,
                         **({"text": "\r"} if kind == "keyDown" else {}))
    session.until("Enter to choose the place with the focus", lambda: not place_choice(session)["open"], 3)
    if shortcut_items(session)[0] != SHIRT or session.read("windows()")["chat"]:
        raise Failure("Enter on the first place put the shirt at %r, the chat open: %r" % (
            shortcut_items(session), session.read("windows()")["chat"]))
    toggle_shortcut_in_bag(session, SHIRT, "remove")
    close_bag(session)
    results.append("Enter on the first place, the choice begun by a tap, put the shirt there and opened no chat")

    # A filled place: the spell written takes the shirt's place, and the shirt leaves the bar. While it is chosen,
    # a screen reader hears that the shirt's place would be replaced.
    toggle_shortcut_in_bag(session, SHIRT, "add", place=1)
    close_bag(session)
    open_skills(session)
    session.js("window.webClient.setSpellLine(%s)" % json.dumps(line))
    session.js("document.getElementById('spell-add').scrollIntoView({block: 'nearest'})")
    session.tap_control("spellAdd")
    session.until("the place choice for the spell", lambda: place_choice(session)["open"], 3)
    heard = session.js("document.querySelector('#shortcut-bar [data-place=\"1\"]').getAttribute('aria-label')")
    wanted = page_text(session, "shortcuts.replace", {"n": 2, "name": name})
    if heard != wanted:
        raise Failure("the shirt's place during the place choice is heard as %r, not %r" % (heard, wanted))
    choose_place(session, 1)
    if not skills_of(session)["open"]:
        raise Failure("the skills window did not come back after the place choice")
    close_skills(session)
    if shortcut_of(session, SHIRT) or (shortcuts(session)[1] or {}).get("spell") != line:
        raise Failure("the spell put in the shirt's place left the bar as %r" % shortcuts(session))
    results.append("a spell written put in the shirt's place took it, and the skills window came back")

    # On a computer: the twelve places, the focus on the first, a number key chooses, the focus back on the button.
    session.desktop(True)
    try:
        select_in_bag(session, SHIRT)
        # Reached as Tab reaches it: after a key, the focus put on it shows (:focus-visible), and Enter presses it.
        press(session, "Shift")
        session.js("document.getElementById('bag-shortcut').focus()")
        for kind in ("keyDown", "keyUp"):      # with the character it types, which is what presses a button
            session.cdp.call("Input.dispatchKeyEvent", type=kind, key="Enter", code="Enter", windowsVirtualKeyCode=13,
                             **({"text": "\r"} if kind == "keyDown" else {}))
        choice = session.until("Enter on the bag's button to start the place choice",
                               lambda: (lambda c: c["open"] and c)(place_choice(session)), 3)
        first = session.js("document.activeElement.closest('#shortcut-bar') ? document.activeElement.dataset.place : null")
        if choice["places"] != 12 or first != "0":
            raise Failure("on a computer the place choice offers %r places with the focus on place %r" % (choice["places"], first))
        if args.screenshots:
            session.screenshot(args.screenshots / "desktop-place-choice.png")
        # The screen turned to a narrow phone meanwhile: five places, and the key 7 chooses none.
        session.cdp.call("Emulation.setDeviceMetricsOverride", **PHONE)
        session.until("the screen of a phone", lambda: session.js("innerWidth") == PHONE["width"], 3)
        session.frames(3)
        if place_choice(session)["places"] != 5 or session.read("controlBox('shortcut:5')") \
                or not session.read("controlBox('shortcut:4')"):
            raise Failure("turned into a narrow phone, the place choice offers %r places" % place_choice(session)["places"])
        press_key(session, "7")
        session.wait(0.3)
        if not place_choice(session)["open"] or shortcut_of(session, SHIRT):
            raise Failure("on a narrow phone the key 7 put the shirt in a place not shown: %r" % shortcut_items(session))
        session.cdp.call("Emulation.setDeviceMetricsOverride", **DESKTOP)
        session.until("the computer's screen again", lambda: session.js("innerWidth") == DESKTOP["width"], 3)
        session.frames(3)
        press_key(session, "7")
        session.until("the key 7 to choose the seventh place", lambda: not place_choice(session)["open"], 3)
        if shortcut_items(session)[6] != SHIRT:
            raise Failure("the key 7 put the shirt at %r" % shortcut_items(session))
        if session.read("focused()") != "bagShortcut":
            raise Failure("after the place choice the focus is on %r, not on the bag's button" % session.read("focused()"))
        close_bag(session)
    finally:
        session.desktop(False)
    results.append("on a computer twelve places, the focus on the first; turned into a phone five, the key 7 choosing "
                   "none; back on the computer the key 7 chose the seventh and the focus went back to the bag's button")
    remove_spell_shortcut(session, line)
    close_skills(session)
    toggle_shortcut_in_bag(session, SHIRT, "remove")
    close_bag(session)
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    return "; ".join(results)


def glows_of(entry):
    return {g["item"]: g["shown"] for g in entry.get("equipmentGlows") or []}


def glow_file(session, item):
    """The particle effect file the client data gives an item (its equipment glow)."""
    return session.js("JSON.stringify(webClientDebug.data.item(%d).particles)" % item) and \
        json.loads(session.js("JSON.stringify(webClientDebug.data.item(%d).particles)" % item))[0]


def step_equipment_glows(session, args):
    """Equipment glows, as the Mana client's sprite particles: a worn item whose data gives it a particle effect
    shows it on the local player and on another player in sight, and it goes when the item is unequipped."""
    other = second_player(args)
    items = outfitter_items(args)
    for player in (session, other):
        dress(player, args, items)
    me = session.read("player()")
    walk_next_to(other, {"x": me["x"], "y": me["y"], "name": me["name"]}, reach=2, taps=80)
    them = other.read("player()")["name"]
    session.until("the second player in sight", lambda: being(session, them), 10)
    wear(other, items["glow"], True)
    session.until("the necklace's glow on the second player", lambda: glows_of(being(session, them)).get(items["glow"]), 6)
    wear(session, items["headGlow"], True)
    session.until("the hat's glow on the local player", lambda: glows_of(session.read("player()")).get(items["headGlow"]), 6)
    other.until("the second player to see the hat's glow too", lambda: glows_of(being(other, me["name"])).get(items["headGlow"]), 6)
    # The necklace's effect never ends by itself: only taking it off ends its particles.
    necklace = glow_file(session, items["glow"])
    if not session.read("effectsAlive(%s)" % json.dumps(necklace)):
        raise Failure("no particle of %s alive while the necklace is worn" % necklace)
    session.wait(3.0)
    if not session.read("effectsAlive(%s)" % json.dumps(necklace)):
        raise Failure("the necklace's glow (%s) ended by itself: it cannot show that unequipping ends it" % necklace)
    wear(other, items["glow"], False)
    session.until("the glow to go with the necklace", lambda: not glows_of(being(session, them)).get(items["glow"]), 6)
    session.until("the necklace's particles to end", lambda: not session.read("effectsAlive(%s)" % json.dumps(necklace)), 4)
    hat = glow_file(session, items["headGlow"])
    wear(session, items["headGlow"], False)
    session.until("the hat's glow to go", lambda: not glows_of(session.read("player()")).get(items["headGlow"]), 6)
    session.until("the hat's particles to end on both", lambda: not session.read("effectsAlive(%s)" % json.dumps(hat))
                  and not other.read("effectsAlive(%s)" % json.dumps(hat)), 4)
    for player in (session, other):
        undress(player, args, items)
    return "a necklace's glow on the second player and a hat's on the local player, each seen by both; both gone when unequipped"


def step_fight(session, args):
    monsters = lambda: [b for b in session.read("beings()") if b["type"] == "monster" and not b["dead"]]
    if args.summoner:
        npc = find_being(session, args.summoner)
        tap_being(session, npc["id"], lambda: session.read("dialog()")["open"], "the dialog with %s" % npc["name"])
        close_dialog(session)
        x, y = position(session)
        session.until("%s to put a monster next to the player" % npc["name"],
                      lambda: any(max(abs(m["x"] - x), abs(m["y"] - y)) <= 3 for m in monsters()), 5)
    if isinstance(args.fight, str):          # "x,y": where monsters live; go there to bring them into view
        x, y = (int(n) for n in args.fight.split(","))
        walk_next_to(session, {"x": x, "y": y}, reach=4)
    for _ in range(20):
        if session.read("controlPoint('attack')"):
            break
        x, y = position(session)
        nearest = min(monsters(), key=lambda m: max(abs(m["x"] - x), abs(m["y"] - y)), default=None)
        if nearest:
            walk_next_to(session, nearest, reach=8)
            session.wait(0.5)                # the client refreshes its action buttons a few times a second
        else:
            session.wait(2.0)
    if not session.read("controlPoint('attack')"):
        raise Failure("no monster came near enough to attack (the Attack button never showed)")
    started = session.read("player()")
    session.tap_control("attack")
    hurt = lambda: any(m["maxHp"] and m["hp"] < m["maxHp"] for m in monsters()) or session.read("floorItems()")
    deadline = time.time() + 45
    while time.time() < deadline and not hurt():
        session.wait(1.0)
        if not any(m["attacked"] for m in monsters()) and session.read("controlPoint('attack')"):
            session.tap_control("attack")
    if not hurt():
        raise Failure("attacked for 45 s without hurting any monster")
    result = "hurt a monster"
    if session.read("controlPoint('pickUp')"):
        before = len(session.read("floorItems()"))
        session.tap_control("pickUp")
        session.until("the loot to be picked up", lambda: len(session.read("floorItems()")) < before, 10)
        result += " and picked up its loot"
    # The kill's experience, as the server gives it: the number rises and the HUD's bar says the same share.
    gained = lambda: (lambda now: (now["level"], now["experience"]) > (started["level"], started["experience"]) and now)(
        session.read("player()"))
    deadline = time.time() + 40
    while time.time() < deadline and not gained():
        session.wait(1.0)
        if not any(m["attacked"] for m in monsters()) and session.read("controlPoint('attack')"):
            session.tap_control("attack")
    now = gained()
    if not now:
        raise Failure("no experience gained in 40 s of fighting: still %d at level %d" % (started["experience"], started["level"]))
    wanted = 100.0 if not now["nextExperience"] else min(100.0, 100.0 * now["experience"] / now["nextExperience"])
    session.until("the experience bar to show the gain", lambda: abs(session.read("bars()")["experience"]["percent"] - wanted) <= 1.0, 3)
    result += "; experience %d to %d of %d, the bar at %.1f %%" % (started["experience"], now["experience"],
                                                                 now["nextExperience"], wanted)
    return result


def feed_for_notice(session, what, packet, fields, tail=None):
    """Feeds the client a packet of the map server and returns the notice it brought (a new one on screen)."""
    before = session.read("notices()")
    session.js("window.webClient.receivePacket(%s, %s%s)" % (json.dumps(packet), json.dumps(fields),
                                                             ", %s" % json.dumps(tail) if tail is not None else ""))
    shown = session.until(what, lambda: (lambda now: now[len(before):] if len(now) > len(before) else None)(
        session.read("notices()")), 3, step=0.1)
    return shown[-1]


def step_pickup_refusals(session, args):
    """Each reason the server gives for not putting a floor item in the bag (SMSG_PLAYER_INVENTORY_ADD's pickup
    fail, tmwa's PickupFail 1 to 6) has its own words, as in the Mana client; a code it does not know, others.
    The server cannot be made to refuse at will, so the answers are fed as its packets."""
    texts = {}
    for code in range(1, 8):          # 7: a code the server does not send today
        texts[code] = feed_for_notice(session, "the notice of pick-up failure %d" % code,
                                      "SMSG_PLAYER_INVENTORY_ADD", {"pickup fail": code})
    if len(set(texts.values())) != len(texts):
        raise Failure("pick-up failures share their words: %s" % texts)
    if session.read("inventory()") is None:
        raise Failure("the inventory is gone after the refusals")
    return "7 different notices: %s" % "; ".join("%d %s" % (c, texts[c]) for c in sorted(texts))


SP_WEIGHT, SP_MAX_WEIGHT = 24, 25    # tmwa's SP numbers of the carried and the maximum weight


def feed_weight(session, sp, value):
    session.js("window.webClient.receivePacket('SMSG_PLAYER_STAT_UPDATE_1', {'sp type': %d, value: %d})" % (sp, value))


def step_silent_refusals(session, args):
    """Two answers of the server that said nothing before: SMSG_PLAYER_ARROW_MESSAGE (0: a bow attacked with no
    arrows equipped; 3: arrows equipped) and the weight crossing half of the maximum, where the server stops the
    natural regeneration (natural_heal_weight_rate 50): told once on crossing, not on every weight update. Fed as
    the server's packets; the real weight is put back at the end."""
    result = []
    arrows = {code: feed_for_notice(session, "the notice of arrow message %d" % code, "SMSG_PLAYER_ARROW_MESSAGE",
                                    {"type": code}) for code in (0, 3)}
    if arrows[0] == arrows[3]:
        raise Failure("arrow messages 0 and 3 say the same: %r" % arrows[0])
    result.append("arrows: %r, %r" % (arrows[0], arrows[3]))
    me = session.read("player()")
    weight, maximum = me.get("weight"), me.get("maxWeight")
    if not maximum:
        raise Failure("player() gives no maximum weight (%r)" % maximum)
    half = (maximum + 1) // 2          # the first weight at which 2 x weight >= maximum
    try:
        feed_weight(session, SP_WEIGHT, half - 1)
        session.wait(0.3)
        heavy = feed_for_notice(session, "the overweight notice on crossing half the maximum", "SMSG_PLAYER_STAT_UPDATE_1",
                                {"sp type": SP_WEIGHT, "value": half})
        before = session.read("notices()")
        feed_weight(session, SP_WEIGHT, half + 3)
        feed_weight(session, SP_WEIGHT, half + 7)
        session.wait(0.5)
        if [n for n in session.read("notices()")[len(before):] if n == heavy]:
            raise Failure("the overweight notice came again on a weight update above half")
        feed_weight(session, SP_WEIGHT, half - 1)
        again = feed_for_notice(session, "the overweight notice on crossing half again", "SMSG_PLAYER_STAT_UPDATE_1",
                                {"sp type": SP_WEIGHT, "value": maximum})
        if again != heavy:
            raise Failure("crossing half again said %r, not %r" % (again, heavy))
    finally:
        feed_weight(session, SP_WEIGHT, weight)
    result.append("overweight at %d of %d: %r, once per crossing" % (half, maximum, heavy))
    # Last, since it may start a real fight that changes the weight. Left Ctrl held with no arrows: the server answers every blow with arrow message 0, which stops the attack;
    # the held key must not start it again by itself (and bring the same notice back) while it stays down.
    me = session.read("player()")
    clear_windows(session)
    close_chat(session)
    feed(session, "SMSG_BEING_VISIBLE", {"block id": FAKE_MONSTER, "species": FAKE_MONSTER_SPECIES, "speed": 150,
                                         "pos": pos1(me["x"] + 1, me["y"]), "hp": 50, "max hp": 50})
    attacking = lambda: any(b["attacked"] for b in session.read("beings()") if b["type"] == "monster")
    try:
        session.until("the fake monster to be in view", lambda: any(b["id"] == FAKE_MONSTER for b in session.read("beings()")), 3)
        session.key("Control", True, MODIFIERS["Control"])
        session.until("Left Ctrl held to attack a monster", attacking, 6)
        feed(session, "SMSG_PLAYER_ARROW_MESSAGE", {"type": 0})
        session.until("arrow message 0 to stop the attack", lambda: not attacking(), 3)
        before = sent(session, "CMSG_PLAYER_CHANGE_ACT")
        session.wait(1.6)
        again = sent(session, "CMSG_PLAYER_CHANGE_ACT") - before
        if again:
            raise Failure("with Left Ctrl held after 'equip arrows first' the attack started again %d times" % again)
        result.append("Left Ctrl held after arrow message 0 did not attack again")
        # The equipment changes with the key still down (another weapon, from the bag or a shortcut): the
        # refusal was about the weapon before, so the held key attacks again. Fed for an inventory slot the
        # character does not have, so the bag does not change.
        feed(session, "SMSG_PLAYER_EQUIP", {"ioff2": 999, "epos": 2, "ok": 1})
        session.until("Left Ctrl, still held, to attack again after the equipment changed", attacking, 4)
        result.append("and attacked again once the equipment changed")
    finally:
        session.key("Control", False)
        press(session, "Shift")
        remove_fakes(session)
    return "; ".join(result)


def step_catalog_includes(session, args):
    """The catalog files of the client data include others, and the client follows them as the Mana client does
    ("file" beside the file that has it, "name" as a path of the data, lists of lists) without reading at the
    start the hundreds of files a monster or an NPC file may include: one per class is read when the class
    shows up. First with the test world's own tiny sets of data (test-world/generate.py, catalog_files), which
    lay it out every way: which of two files with the same class wins, a file that is missing or is not XML,
    one that does not arrive the first time, what is really asked of the server. Then with the game's data,
    whichever way it keeps its monsters: a monster of a class not seen yet shows up, is drawn and named once
    its file is there, and its name is never anything else; a text that links to another such monster shows
    its name."""
    text = lambda key: session.read("text(%s, {})" % json.dumps(key))
    looked_for = [2002, 2005, 2001, 2003, 2030, 2999, 2002, 2010, 2040, 2050, 2060, 2070]
    got = session.js("window.webClient.catalogs('catalogs', %s, [900], {links: ['m2002', 'm2999']})" % json.dumps(looked_for))
    said = []
    if not got:
        said.append("no test catalogs in this data: only the game's own were tried")
    else:
        start, found, files, reads = got["start"], got["found"], got["files"], got["reads"]
        if start["monsters"] != {"2001": "Own first", "2010": "Own second"}:
            raise Failure("monsters known at the start: %r, not the two of the game's own file" % start["monsters"])
        early = [f for f in start["files"] if f.startswith(("monsters/", "npcs/"))]
        if early:
            raise Failure("files a monster or NPC file includes were read at the start: %r" % early)
        if got.get("skillSets") != [] or got.get("skillsRead") is not False:
            raise Failure("a <set> in a monsters file was read as skills: %r (skills read: %r)" % (got.get("skillSets"), got.get("skillsRead")))
        if 9001 not in got["effects"]:
            raise Failure("the effect of a file included by a file included by settings.xml is unknown (files read: %r)" % files)
        # 2003 is in two files of several classes and 2050 in a list's own file and in the next list: the last
        # read wins, as in the Mana client; 2060 in two files named after it: the last written; 2010 is the
        # game's own and stays; 2040's file is missing and 2070's is not XML.
        wanted = {"2002": "Second", "2005": "Deep", "2001": "Own first", "2003": "Third again", "2030": "Shifted",
                  "2999": None, "2010": "Own second", "2040": None, "2050": "Outer", "2060": "Later", "2070": None}
        if found["monsters"] != wanted:
            wrong = {k: v for k, v in found["monsters"].items() if wanted.get(k, "?") != v}
            raise Failure("monsters found in the included files: %r where %r were expected (files read: %r)" % (
                wrong, {k: wanted.get(k) for k in wrong}, files))
        if found["npcs"] != {"900": 1}:
            raise Failure("NPC 900 of an included file has %r sprites, not 1" % found["npcs"])
        unasked = [f for f in ("monsters/monster2001_First.xml", "monsters/monster2060_Earlier.xml", "npcs/npc901.xml")
                   if f in reads]
        if unasked:
            raise Failure("files of classes nobody asked for were asked of the server: %r" % unasked)
        twice = sorted(f for f, count in reads.items() if count > 1)
        if twice:
            raise Failure("files asked of the server more than once: %r" % {f: reads[f] for f in twice})
        outside = sorted(f for f in reads if ".." in f)
        if outside:
            raise Failure("an include written with '..' was asked for as written: %r" % outside)
        for needed in ("monsters/_include.xml", "monsters/several.xml", "monsters/deeper/_include.xml",
                       "monsters/deeper/monster2005_Deep.xml", "monsters/monster2002_Second.xml", "npcs/npc900.xml",
                       "monsters/missing.xml", "monsters/broken.xml", "monsters/monster2040_Gone.xml"):
            if needed not in reads:
                raise Failure("%s was not asked of the server (asked: %r)" % (needed, sorted(reads)))
        unnamed = text("monster.unnamed")
        if got["links"] != {"m2002": unnamed, "m2999": unnamed}:
            raise Failure("links to monsters nobody showed yet read %r, not %r" % (got["links"], unnamed))
        plain = session.js("window.webClient.catalogs('catalogs-plain')")["start"]["monsters"]
        if plain != {"1007": "Plain"}:
            raise Failure("with no <monsters offset> a monster of id 5 is %r, not class 1007 as in the Mana client" % plain)
        # A file that does not arrive (the network failed) is asked for again by a later look, not at once.
        for failing, monsters, npcs, gone, back in (
                (["monsters/_include.xml", "npcs/npc900.xml"], [2002, 2003], [900],
                 {"monsters": {"2002": None, "2003": None}, "npcs": {"900": 0}},
                 {"monsters": {"2002": "Second", "2003": "Third again"}, "npcs": {"900": 1}}),
                (["monsters/monster2002_Second.xml"], [2002, 2005], [],
                 {"monsters": {"2002": None, "2005": "Deep"}, "npcs": {}},
                 {"monsters": {"2002": "Second", "2005": "Deep"}, "npcs": {}})):
            lost = session.js("window.webClient.catalogs('catalogs', %s, %s, {failOnce: %s})" % (
                json.dumps(monsters), json.dumps(npcs), json.dumps(failing)))
            if lost["first"] != gone:
                raise Failure("with %r not arriving, the first look found %r, not %r" % (failing, lost["first"], gone))
            if lost["found"] != back:
                raise Failure("after %r did not arrive once, a later look found %r, not %r (asked: %r)" % (
                    failing, lost["found"], back, lost["reads"]))
            if any(lost["reads"].get(f) != 2 for f in failing):
                raise Failure("a file that did not arrive once was asked for %r times, not twice" % {f: lost["reads"].get(f) for f in failing})
        said.append("test catalogs: %d files asked for 9 classes of 14, none at the start, none twice; the last read of a "
                    "class wins but over the game's own; a missing file and one that is not XML harm nothing; one that "
                    "did not arrive is asked for again later; no offset is 1002; a <set> outside skills.xml is no skill set"
                    % len([f for f in reads if f.startswith(("monsters/", "npcs/"))]))
    clear_windows(session)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    me = session.read("player()")
    seen_as = lambda: next((b for b in session.read("beings()") if b["id"] == FAKE_MONSTER), None)
    before = session.read("catalogFiles()")
    names = set()
    feed(session, "SMSG_BEING_VISIBLE", {"block id": FAKE_MONSTER, "species": UNSEEN_MONSTER_SPECIES, "speed": 150,
                                         "pos": pos1(me["x"] + 1, me["y"]), "hp": 50, "max hp": 50})
    try:
        def drawn():
            seen = seen_as() or {}
            names.add(seen.get("name"))
            return seen.get("sprites", 0) >= 1 and seen.get("name") and seen
        seen = session.until("a monster of class %d to be drawn and named" % UNSEEN_MONSTER_SPECIES, drawn, 8, step=0.02)
    finally:
        remove_fakes(session)
    if names - {"", None, seen["name"]}:
        raise Failure("the monster's name changed on the way: %r" % sorted(n for n in names if n))
    after = session.read("catalogFiles()")
    per_class = [f for f in after if re.search(r"(^|/)monster\d+(_[^/]*)?\.xml$", f)]
    if len(per_class) > 20:
        raise Failure("%d files of one monster class each were read: %r..." % (len(per_class), per_class[:5]))
    if per_class and not any(re.search(r"/monster%d(_|\.)" % UNSEEN_MONSTER_SPECIES, f) for f in per_class):
        raise Failure("class %d was not read from its own file: %r" % (UNSEEN_MONSTER_SPECIES, per_class))
    said.append("a monster of class %d was drawn and named %r, %s" % (
        UNSEEN_MONSTER_SPECIES, seen["name"],
        "from its own file (%d of one class read so far, %d new)" % (len(per_class), len(set(after) - set(before)))
        if per_class else "from a file read at the start"))
    # A text that links to a monster nobody showed yet waits a moment for its name: neither the link as written
    # nor the word for a monster without a name is shown. The line after it comes after it.
    mark = token()
    feed(session, "SMSG_GM_CHAT", {}, "Beware of @@m%d|@@ %s" % (LINKED_MONSTER_SPECIES, mark))
    feed(session, "SMSG_GM_CHAT", {}, "And then %s" % mark)
    lines = session.until("the two announcements", lambda: (lambda found: len(found) == 2 and found)(
        [a["text"] for a in session.read("announcements()") if mark in a["text"]]), 5)
    if not lines[0].startswith("Beware") or "m%d" % LINKED_MONSTER_SPECIES in lines[0] \
            or text("monster.unnamed") in lines[0] or not lines[0][len("Beware of "):-len(mark) - 1].strip():
        raise Failure("a text that links to a monster not seen yet, and the one after it, show as %r" % lines)
    said.append("a text linking to class %d shows %r" % (LINKED_MONSTER_SPECIES, lines[0][:-len(mark) - 1]))
    return "; ".join(said)


FAKE_MONSTER, FAKE_PLAYER, FAKE_NEIGHBOUR = 0x7ffffff0, 0x7ffffff1, 0x7ffffff2    # block ids no being of the server has
# The species of the fake monster: the base data's Maggot (monsters.xml), which every game built on that data
# keeps. Any species of the client data would do: the fake only needs a body to be drawn and hit.
FAKE_MONSTER_SPECIES = 1002
# A monster of the base data that no other step and no test world puts in view: the Scorpion.
UNSEEN_MONSTER_SPECIES = 1003
# Another one, which only a text links to: the Red Scorpion.
LINKED_MONSTER_SPECIES = 1004


def pos1(x, y, direction=0):
    """A tile as the protocol packs it in 3 bytes (net.js, buildPos1)."""
    return [(x >> 2) & 0xff, ((x << 6) | ((y >> 4) & 0x3f)) & 0xff, ((y << 4) | (direction & 0xf)) & 0xff]


def feed(session, packet, fields, tail=None):
    session.js("window.webClient.receivePacket(%s, %s%s)" % (json.dumps(packet), json.dumps(fields),
                                                             ", %s" % json.dumps(tail) if tail is not None else ""))


def add_fake_player(session, x, y, name, gm=0, look=None, direction=0):
    """A player that only this client sees, put in view as the server would announce one (SMSG_PLAYER_UPDATE_1)."""
    fields = {"block id": FAKE_PLAYER, "species": 0, "speed": 150, "pos": pos1(x, y, direction), "sex": 1,
              "hair style": 1, "hair color": 1, "gm bits": gm}
    fields.update(look or {})
    feed(session, "SMSG_PLAYER_UPDATE_1", fields)
    feed(session, "SMSG_BEING_NAME_RESPONSE", {"block id": FAKE_PLAYER, "char name": name})


def remove_fakes(session):
    for being in (FAKE_MONSTER, FAKE_PLAYER, FAKE_NEIGHBOUR):
        feed(session, "SMSG_BEING_REMOVE", {"block id": being, "type": 0})


def pos2(x0, y0, x1, y1):
    """A walk from one tile to another as the protocol packs it in 5 bytes (net.js, pos2)."""
    return [(x0 >> 2) & 0xff, ((x0 << 6) | (y0 >> 4)) & 0xff, ((y0 << 4) | (x1 >> 6)) & 0xff,
            ((x1 << 2) | (y1 >> 8)) & 0xff, y1 & 0xff]


def boxes_touch(a, b):
    return a["x"] < b["x"] + b["width"] and b["x"] < a["x"] + a["width"] and \
        a["y"] < b["y"] + b["height"] and b["y"] < a["y"] + a["height"]


def step_name_overlap(session, args):
    """Names of beings side by side do not overlap: as the Mana client moves a text that would cover another
    (textmanager.cpp, TextManager::place), a name that would cover one already drawn goes below it. Two players
    only this client sees stand one tile apart with long names: each name stays legible, under its own being,
    and still from frame to frame. Then the second walks along the row and back, and down two tiles and back:
    the first's name never moves, the two never overlap, and the walker's name moves one way only on each leg
    (it slides out from under the other's and back, never back and forth)."""
    clear_windows(session)
    close_chat(session)
    me = session.read("player()")
    row = None
    # Near the player: a row of five walkable tiles, and two more below its second tile.
    for dy in (1, 2, -2, -3, 3, -4):
        for dx in (-2, -3, -1, 0, -4, 1):
            x, y = me["x"] + dx, me["y"] + dy
            tiles = [(x + i, y) for i in range(5)] + [(x + 1, y + 1), (x + 1, y + 2)]
            if all(session.read("walkable(%d, %d)" % tile) for tile in tiles):
                row = (x, y)
                break
        if row:
            break
    if not row:
        raise Skip("no walkable place near the player for the fake beings")
    x, y = row
    names = {FAKE_PLAYER: "Neighbour long name", FAKE_NEIGHBOUR: "Another neighbour name"}
    for being, at in ((FAKE_PLAYER, x), (FAKE_NEIGHBOUR, x + 1)):
        feed(session, "SMSG_PLAYER_UPDATE_1", {"block id": being, "species": 0, "speed": 150, "pos": pos1(at, y),
                                               "sex": 1, "hair style": 1, "hair color": 1})
        feed(session, "SMSG_BEING_NAME_RESPONSE", {"block id": being, "char name": names[being]})

    def boxes():
        found = {b["id"]: b for b in session.read("beings()") if b["id"] in names}
        return found if len(found) == 2 and all(b["nameBox"] for b in found.values()) else None
    try:
        session.until("both names to be drawn", boxes, 4)
        session.wait(0.3)
        shown = boxes()
        first, second = shown[FAKE_PLAYER]["nameBox"], shown[FAKE_NEIGHBOUR]["nameBox"]
        if first["width"] < 40 or second["width"] < 40:
            raise Failure("the names are too short to test an overlap: %r, %r" % (first, second))
        width = session.js("innerWidth")
        if min(first["x"], second["x"]) < 0 or max(first["x"] + first["width"], second["x"] + second["width"]) > width:
            raise Failure("the names are not on the screen: %r, %r" % (first, second))
        if boxes_touch(first, second):
            raise Failure("the names of two beings one tile apart overlap: %r and %r" % (first, second))
        for being, box in ((FAKE_PLAYER, first), (FAKE_NEIGHBOUR, second)):
            feet = session.read("beingPoint(%d)" % being)
            centre = box["x"] + box["width"] / 2
            if abs(centre - feet["x"]) > 2 or not 0 <= box["y"] - feet["y"] <= 14 + 3 * box["height"]:
                raise Failure("the name of %r is not under its being: name %r, being at %r" % (names[being], box, feet))
        samples = []
        for _ in range(5):
            session.wait(0.1)
            now = boxes()
            samples.append((now[FAKE_PLAYER]["nameBox"], now[FAKE_NEIGHBOUR]["nameBox"]))
        if any(sample != samples[0] for sample in samples):
            raise Failure("the names of two beings standing still moved from frame to frame: %r" % samples)
        result = ["one tile apart: %r over %r, %.0f px apart" % (names[FAKE_PLAYER], names[FAKE_NEIGHBOUR],
                                                                 second["y"] - first["y"])]
        # The second walks to the end of the row and back, then down two tiles and back; the first stands.
        legs = [((x + 1, y), (x + 4, y)), ((x + 4, y), (x + 1, y)), ((x + 1, y), (x + 1, y + 2)),
                ((x + 1, y + 2), (x + 1, y))]
        still, reversals, samples = first, 0, 0
        for (x0, y0), (x1, y1) in legs:
            feed(session, "SMSG_PLAYER_MOVE", {"block id": FAKE_NEIGHBOUR, "species": 0, "speed": 150,
                                               "pos2": pos2(x0, y0, x1, y1), "sex": 1, "hair style": 1,
                                               "hair color": 1})
            heights, began = [], time.time()
            while time.time() - began < 1.4:
                now = boxes()
                if not now:
                    raise Failure("a name stopped showing while the other walked")
                a, b = now[FAKE_PLAYER]["nameBox"], now[FAKE_NEIGHBOUR]["nameBox"]
                if a != still:
                    raise Failure("the standing being's name moved while the other walked: %r, then %r" % (still, a))
                if boxes_touch(a, b):
                    raise Failure("the names overlapped while one walked: %r and %r" % (a, b))
                heights.append(b["y"])
                session.wait(0.05)
            samples += len(heights)
            steps = [q - p for p, q in zip(heights, heights[1:]) if abs(q - p) > 1]
            reversals += sum(1 for p, q in zip(steps, steps[1:]) if p * q < 0)
        if reversals:
            raise Failure("the walking being's name went back and forth %d times in %d frames" % (reversals, samples))
        if session.read("errors()"):
            raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
        result.append("while one walked along the row and down and back, the other's name stood still and the "
                      "walker's never went back and forth (%d samples)" % samples)
    finally:
        remove_fakes(session)
    return "; ".join(result)


SC_POISON, SC_SPEED, SC_STRENGTH, SC_WEIGHT50, SC_WEIGHT90, SC_INVISIBILITY = 132, 37, 185, 35, 36, 0x1000
OPT2_POISON = 1                     # tmwa's Opt2::_poison, the flag the being packets carry for a poisoned being


def status_of(entry, effect):
    """The status effect `effect` of a being as the test API gives it ({id, particle}), or None."""
    return next((s for s in entry.get("statusEffects") or [] if s["id"] == effect), None)


def set_status(session, being_id, effect, on):
    feed(session, "SMSG_BEING_STATUS_CHANGE", {"sc type": effect, "block id": being_id, "flag": 1 if on else 0})


def new_notices(session, before, wait=0.8):
    session.wait(wait)
    now = session.read("notices()")
    return now[len(before):] if now[:len(before)] == before else [n for n in now if n not in before]


def step_status_effects(session, args):
    """Status effects, as the Mana client shows them (beinghandler.cpp applyStatusEffects, statuseffectdb.cpp,
    ministatuswindow.cpp; the data's status-effects.xml): for the local player an icon by the player card per
    effect, its start and end message and its sound; for any being the effect's particles. They come from
    SMSG_BEING_STATUS_CHANGE (the server's own effects: poison, the two overweight states, potions' sc_start,
    a GM's invisibility) and from the option flags of SMSG_PLAYER_STATUS_CHANGE and of the being packets (poison
    on a monster). An id the data does not know draws nothing. The overweight notice is said once: by the
    client's own words when the data's effect gives no message, by the data's message when it gives one. All
    fed as the server's packets, on the local player and on a fake monster; put back as they were at the end."""
    clear_windows(session)
    close_chat(session)
    me = session.read("player()")
    icons = lambda: {i["id"]: i for i in session.read("statusIcons()")}
    mine = lambda effect: status_of(session.read("player()"), effect)
    result = []
    weight = me["weight"]
    try:
        # Poison: the server sends the effect and the option flag; either is enough, both make one effect.
        before = session.read("notices()")
        set_status(session, me["id"], SC_POISON, True)
        feed(session, "SMSG_PLAYER_STATUS_CHANGE", {"block id": me["id"], "opt2": OPT2_POISON})
        session.until("the poison icon by the player card", lambda: icons().get(SC_POISON, {}).get("drawn"), 4)
        session.until("the poison's particles on the player", lambda: (mine(SC_POISON) or {}).get("particle"), 4)
        if len([s for s in session.read("player()")["statusEffects"] if s["id"] == SC_POISON]) != 1:
            raise Failure("poison told twice (effect and flag) counts twice: %r" % session.read("player()")["statusEffects"])
        if new_notices(session, before, 0.3):
            raise Failure("the poison of the base data, which has no message, brought a notice")
        feed(session, "SMSG_PLAYER_STATUS_CHANGE", {"block id": me["id"], "opt2": 0})
        set_status(session, me["id"], SC_POISON, False)
        session.until("the poison icon to go", lambda: SC_POISON not in icons(), 3)
        if mine(SC_POISON):
            raise Failure("the poison stays on the player after it ended: %r" % mine(SC_POISON))
        result.append("poison: icon and particles, gone at its end")

        # Several at once (potions, overweight): one icon each, the card still clear of the minimap.
        many = (SC_SPEED, SC_STRENGTH, SC_WEIGHT50, SC_WEIGHT90)
        for effect in many:
            set_status(session, me["id"], effect, True)
        session.until("an icon per effect", lambda: all(icons().get(e, {}).get("drawn") for e in many), 4)
        card, minimap = session.read("controlBox('status')"), session.read("controlBox('minimap')")
        if args.screenshots:
            args.screenshots.mkdir(parents=True, exist_ok=True)
            session.screenshot(args.screenshots / "status-icons.png")
        if minimap and boxes_overlap(card, minimap):
            raise Failure("the player card with %d icons covers the minimap: %r, %r" % (len(many), card, minimap))
        for effect in many:
            set_status(session, me["id"], effect, False)
        session.until("the icons to go", lambda: not icons(), 3)
        result.append("%d icons at once, card %dx%d clear of the minimap" % (len(many), card["width"], card["height"]))

        # The data's own start and end messages (invisibility's, in the base data) and sound.
        before = session.read("notices()")
        set_status(session, me["id"], SC_INVISIBILITY, True)
        started = session.until("the start message of invisibility", lambda: new_notices(session, before, 0.2), 3)
        before = session.read("notices()")
        set_status(session, me["id"], SC_INVISIBILITY, False)
        ended = session.until("the end message of invisibility", lambda: new_notices(session, before, 0.2), 3)
        if started == ended or any(n.startswith("status") for n in started + ended):
            raise Failure("invisibility said %r and %r" % (started, ended))
        result.append("invisibility: %r, then %r" % (started[0], ended[0]))
        if not session.read("sound()")["unlocked"]:
            press(session, "Shift")          # a key starts the sound, as a tap does (Left Shift alone stops nothing here)
            session.wait(0.5)
        if session.read("sound()")["unlocked"]:
            sound_file = "fist-swish.ogg"
            session.read("setStatusEffectData(%d, %s)" % (SC_SPEED, json.dumps({"startAudio": sound_file})))
            since = session.js("performance.now()")
            set_status(session, me["id"], SC_SPEED, True)
            session.until("the start sound of an effect", lambda: any(
                p["file"] == sound_file and p["at"] >= since for p in session.read("sound()")["played"]), 3)
            set_status(session, me["id"], SC_SPEED, False)
            result.append("its start sound played")
        else:
            result.append("sound not checked: the browser did not start it")

        # Overweight said once: the data's message when it gives one, else the client's words.
        half = (me["maxWeight"] + 1) // 2
        session.read("setStatusEffectData(%d, %s)" % (SC_WEIGHT50, json.dumps({"startMessage": "Heavy test"})))
        feed_weight(session, SP_WEIGHT, half - 1)
        set_status(session, me["id"], SC_WEIGHT50, False)
        session.wait(0.3)
        before = session.read("notices()")
        feed_weight(session, SP_WEIGHT, half)              # the server sends the weight, then the effect
        set_status(session, me["id"], SC_WEIGHT50, True)
        said = new_notices(session, before)
        if said != ["Heavy test"]:
            raise Failure("overweight with a message in the data said %r, not only the data's message" % said)
        session.read("setStatusEffectData(%d, %s)" % (SC_WEIGHT50, json.dumps({"startMessage": None})))
        feed_weight(session, SP_WEIGHT, half - 1)
        set_status(session, me["id"], SC_WEIGHT50, False)
        session.wait(0.3)
        before = session.read("notices()")
        feed_weight(session, SP_WEIGHT, half)
        set_status(session, me["id"], SC_WEIGHT50, True)
        said = new_notices(session, before)
        own = session.read("text('notice.overweight')")
        if said != [own]:
            raise Failure("overweight without a message in the data said %r, not once the client's %r" % (said, own))
        result.append("overweight said once either way")
        # Down from nine tenths to between half and nine tenths the server starts SC_WEIGHT50 again
        # (pc_checkweighticon), but the player was overweight all along: its message is not said again.
        session.read("setStatusEffectData(%d, %s)" % (SC_WEIGHT50, json.dumps({"startMessage": "Heavy again test"})))
        feed_weight(session, SP_WEIGHT, me["maxWeight"])
        set_status(session, me["id"], SC_WEIGHT50, False)
        set_status(session, me["id"], SC_WEIGHT90, True)
        session.wait(0.3)
        before = session.read("notices()")
        feed_weight(session, SP_WEIGHT, half + 1)
        set_status(session, me["id"], SC_WEIGHT90, False)
        set_status(session, me["id"], SC_WEIGHT50, True)
        said = new_notices(session, before)
        session.read("setStatusEffectData(%d, %s)" % (SC_WEIGHT50, json.dumps({"startMessage": None})))
        if "Heavy again test" in said:
            raise Failure("coming down from nine tenths to over half said the overweight message again: %r" % said)
        result.append("not said again coming down from nine tenths")

        # An id the data does not know: nothing drawn, nothing said, no error.
        before = session.read("notices()")
        set_status(session, me["id"], 999, True)
        session.wait(0.5)
        if 999 in icons() or new_notices(session, before, 0) or session.read("errors()"):
            raise Failure("an unknown status effect showed something: icons %r, errors %r" % (icons(), session.read("errors()")))
        set_status(session, me["id"], 999, False)
        result.append("unknown id: nothing")

        # A monster poisoned (its packet's opt2): the particles over it, gone with the flag.
        x, y = free_tiles(session, me, 1)[0]
        feed(session, "SMSG_BEING_VISIBLE", {"block id": FAKE_MONSTER, "species": FAKE_MONSTER_SPECIES, "speed": 150,
                                             "pos": pos1(x, y), "hp": 50, "max hp": 50, "opt2": OPT2_POISON})
        monster = lambda: next((b for b in session.read("beings()") if b["id"] == FAKE_MONSTER), {})
        session.until("the poisoned monster's particles", lambda: (status_of(monster(), SC_POISON) or {}).get("particle"), 4)
        feed(session, "SMSG_PLAYER_STATUS_CHANGE", {"block id": FAKE_MONSTER, "opt2": 0})
        session.until("the monster's poison to go", lambda: not status_of(monster(), SC_POISON), 3)
        result.append("a poisoned monster: particles, gone with the flag")
    finally:
        session.read("setStatusEffectData(%d, %s)" % (SC_WEIGHT50, json.dumps({"startMessage": None})))
        session.read("setStatusEffectData(%d, %s)" % (SC_SPEED, json.dumps({"startAudio": None})))
        for effect in (SC_POISON, SC_SPEED, SC_STRENGTH, SC_WEIGHT50, SC_WEIGHT90, SC_INVISIBILITY, 999):
            set_status(session, me["id"], effect, False)
        feed(session, "SMSG_PLAYER_STATUS_CHANGE", {"block id": me["id"], "opt2": 0})
        feed_weight(session, SP_WEIGHT, weight)
        remove_fakes(session)
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    return "; ".join(result)


def step_leaving_mid_effect(session, args):
    """A status effect starts on the local player and the player logs out at once, before the effect's particle
    file is read: what comes after that wait finds no game and stops there, with no error. Then the player logs in
    again. The effect (poison, which has particles in the base data) is fed as the server's packet."""
    me = session.read("player()")
    before = len(session.read("errors()"))
    session.js("window.webClient.receivePacket('SMSG_BEING_STATUS_CHANGE', {'sc type': %d, 'block id': %d, flag: 1}); "
               "document.getElementById('log-out').click()" % (SC_POISON, me["id"]))
    session.until("the login screen", lambda: session.read("windows()")["login"], 5)
    session.wait(1.0)
    errors = session.read("errors()")[before:]
    login_slot(session)
    log_in(session, args.user, os.environ["SMOKE_PASSWORD"])
    in_view(session)
    if errors:
        raise Failure("logging out while a status effect's particle loaded threw: %s" % "; ".join(errors[:3]))
    return "logged out while a status effect's particle loaded: no error; logged in again"


def tile_option(text):
    x, _, y = text.partition(",")
    return int(x), int(y)


def go_through_portal(session, tile, what):
    """Walks onto a portal's tile and waits for the map change; returns the name of the map it led to."""
    start = session.read("state()")["map"]
    me = session.read("player()")
    if max(abs(tile[0] - me["x"]), abs(tile[1] - me["y"])) > 5:
        try:
            walk_next_to(session, {"x": tile[0], "y": tile[1]}, reach=4)
        except Failure:
            pass                       # a tap on the portal's tile itself finds the way from where the player is
    for _ in range(4):
        if session.read("state()")["map"] != start:
            break
        clear_windows(session)
        if session.read("playerMenu()")["open"]:
            session.tap_control("closePlayerMenu")     # a tap that landed on a player passing by
        session.until("the player to stop", lambda: not session.read("player()")["moving"], 8)
        session.tap(session.read("tilePoint(%d, %d)" % tile))
        try:
            session.until(what, lambda: session.read("state()")["map"] != start, 6, step=0.05)
        except Failure:
            continue
        break
    else:
        raise Failure("walking onto the portal at (%d, %d) of %s never changed the map" % (tile[0], tile[1], start))
    return session.read("state()")["map"]


def step_map_change(session, args):
    """A real map change through a portal and back (--portal on the map played, --portal-back on the map it leads
    to). What the old map's particles were goes at once: missiles a fake archer keeps shooting at the player while
    it walks to the portal do not keep flying on the new map, whose own effects (its portal markers) start. The
    PvP sign: the local player joins PvP channel 1 with @pvp; the channel lasts the whole session on the server,
    which tells it again on every map entered (clif_spawnpc), so the sign shows again on the other map and back."""
    if not args.portal or not args.portal_back:
        raise Skip("no --portal and --portal-back given")
    clear_windows(session)
    close_chat(session)
    played = session.read("state()")["map"]
    me = session.read("player()")
    result = []
    send_chat(session, "@pvp")
    close_chat(session)
    joined = time.time()
    try:
        session.until("the server to put the local player in PvP channel 1",
                      lambda: session.read("player()")["pvpChannel"] == 1, 6)
        session.until("the PvP sign", lambda: session.read("state()")["pvpSign"], 3)
        feed(session, "SMSG_BEING_VISIBLE", {"block id": FAKE_MONSTER, "species": ARCHER_SPECIES, "speed": 150,
                                             "pos": pos1(me["x"] + 6, me["y"]), "hp": 50, "max hp": 50})
        session.wait(0.5)
        session.js("window.smokeVolley = setInterval(() => window.webClient.receivePacket('SMSG_BEING_ACTION', "
                   "{'src id': %d, 'dst id': %d, damage: 0, 'damage type': 0}), 60)" % (FAKE_MONSTER, me["id"]))
        other = go_through_portal(session, tile_option(args.portal), "the map change through the portal")
        left = session.read("missiles()")["flying"]
        session.js("clearInterval(window.smokeVolley)")
        if left:
            raise Failure("%d missiles shot on %s kept flying on %s" % (len(left), played, other))
        session.wait(1.0)
        effects = session.read("mapEffects()")
        if effects and not any(e["running"] or e["particles"] for e in effects):
            raise Failure("the effects of %s did not start after the map change: %r" % (other, effects[:3]))
        session.until("the PvP sign on %s" % other, lambda: session.read("state()")["pvpSign"], 6)
        result.append("to %s: no missile of %s kept flying, %d effects of %s started, the PvP sign came back"
                      % (other, played, len(effects), other))
        result.append(map_changes_fed(session, played, me))
        back = go_through_portal(session, tile_option(args.portal_back), "the map change back")
        if back != played:
            raise Failure("the portal back led to %s, not %s" % (back, played))
        session.until("the PvP sign back on %s" % played, lambda: session.read("state()")["pvpSign"], 6)
        result.append("back on %s with the PvP sign" % played)
    finally:
        session.js("clearInterval(window.smokeVolley)")
        remove_fakes(session)
        session.js("window.webClient.loseMapPackets()")
        if session.read("state()")["map"] not in (played, None):
            go_through_portal(session, tile_option(args.portal_back), "the way back after a failure")   # never left there
        session.wait(max(0.0, 5.5 - (time.time() - joined)))   # the server refuses @pvp again for 5 s
        send_chat(session, "@pvp")
        close_chat(session)
    session.until("the channel to go back to 0", lambda: session.read("player()")["pvpChannel"] == 0, 6)
    session.until("the PvP sign to go", lambda: not session.read("state()")["pvpSign"], 3)
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    # The way back leaves the player beside the portal, where the steps that follow tap the ground around it (and
    # bring the second player): a tap that walks over the portal changes the map under them. Back to where the
    # step began.
    walk_next_to(session, {"x": me["x"], "y": me["y"], "name": "where the step began"}, reach=2)
    return "; ".join(result)


def map_changes_fed(session, played, me):
    """What the server sends straight after a map change (clif_changemap, after SMSG_PLAYER_WARP: the map's mask
    when it has one, and the death of a player moved while dead) belongs to the new map, as in the Mana client,
    which changes map within the handler of SMSG_PLAYER_WARP: fed in the same tick, it lands on the new map, also
    while that map loads. A map change, also within the same map, starts at mask 1 (the server sends the mask again
    only when the map keeps one). Fed while on the map a real portal led to, without the server hearing
    CMSG_MAP_LOADED; the map changes back put the client where the server has the player (the last one also ends
    the death fed), and the real portal back announces everything again."""
    here = session.read("state()")["map"]
    at = session.read("player()")
    change = lambda name, x, y: ("window.webClient.receivePacket('SMSG_PLAYER_WARP', {'map name': %s, x: %d, y: %d});"
                               % (json.dumps(name + ".gat"), x, y))
    mask = lambda value: "window.webClient.receivePacket('SMSG_MAP_MASK', {mask: %d, unused: 0});" % value
    shown_mask = lambda: session.read("mapDrawing()")["mask"]
    session.js("window.webClient.loseMapPackets(['CMSG_MAP_LOADED'])")
    try:
        session.js(change(played, me["x"], me["y"]) + mask(5))
        session.until("the map change fed to %s" % played, lambda: session.read("state()")["map"] == played, 6)
        session.wait(0.3)
        if shown_mask() != 5:
            raise Failure("the mask fed with a map change to another map was lost: %s shows mask %r, not 5" % (played, shown_mask()))
        session.js(change(played, me["x"], me["y"]))
        session.wait(0.3)
        if shown_mask() != 1:
            raise Failure("a map change within %s kept mask %r instead of starting at 1" % (played, shown_mask()))
        session.js(change(played, me["x"], me["y"]) + mask(4))
        session.wait(0.3)
        if shown_mask() != 4:
            raise Failure("the mask fed with a map change within %s did not win: mask %r" % (played, shown_mask()))
        # A map drawn by viewMap is forgotten by a real map change: viewMap(null) after it changes nothing.
        view_map(session, played, (me["x"] + 2, me["y"]))
        session.js(change(here, at["x"], at["y"]) + "window.webClient.receivePacket('SMSG_BEING_REMOVE', "
                   "{'block id': %d, type: 1});" % me["id"])
        session.until("the map change fed back to %s" % here, lambda: session.read("state()")["map"] == here, 6)
        session.wait(0.3)
        if not death_shown(session) or session.read("state()")["canAct"]:
            raise Failure("the death sent with a map change was lost: death card %r, can act %r" % (
                death_shown(session), session.read("state()")["canAct"]))
    finally:
        session.js(change(here, at["x"], at["y"]))
        session.until("the map change fed back to %s" % here, lambda: session.read("state()")["map"] == here, 6)
        session.js("window.webClient.loseMapPackets()")
    view_map(session, None)
    now = session.read("player()")
    if session.read("state()")["map"] != here or (now["x"], now["y"]) != (at["x"], at["y"]):
        raise Failure("viewMap(null) after a map change brought back %s at (%d, %d)" % (
            session.read("state()")["map"], now["x"], now["y"]))
    try:       # the last map change fed is taken in a moment later
        session.until("the game after the map changes fed", lambda: shown_mask() == 1 and not death_shown(session)
                      and session.read("state()")["canAct"], 3)
    except Failure:
        raise Failure("after the map changes fed, %s shows mask %r, death card %r, can act %r" % (
            here, shown_mask(), death_shown(session), session.read("state()")["canAct"]))
    return ("map changes fed: a mask with one to %s landed on it, one within it started at 1, a mask with it won; "
            "a death with the one back showed; a map viewed before it was forgotten" % played)


ARCHER_SPECIES = 1065               # the base data's Bandit Lord: its attack shoots graphics/particles/arrow.particle.xml


def frame_cost(session, seconds=2.0):
    """The client's own measure of a frame over `seconds`: the work of one (ms, mean) and of its particles."""
    session.wait(seconds)
    state = session.read("state()")
    return state["frameMs"], state["particleMs"]


FLEETING_ROOTS_CAP = 200           # the client's cap of live root particles of missiles and blows' hit effects


def missiles_without_frames(session, me):
    """While frames do not run (a tab in the background: the connection still delivers every blow) missiles and
    hit effects would pile up: none is started once the last frame is a second old, and never more than a cap
    of their root particles live at once. The page's thread is blocked for 1.2 s, then 40 blows arrive before
    any frame; then 300 blows arrive within one frame."""
    blows = lambda n: ("for (let i = 0; i < %d; i++) window.webClient.receivePacket('SMSG_BEING_ACTION', "
                       "{'src id': %d, 'dst id': %d, damage: 1, 'damage type': 0});" % (n, FAKE_MONSTER, me["id"]))
    roots = session.read("state()")["blowRoots"]
    session.js("(() => { const end = performance.now() + 1200; while (performance.now() < end) {} %s })()" % blows(40))
    session.wait(0.2)
    stalled = session.read("missiles()")["flying"]
    added = session.read("state()")["blowRoots"] - roots
    if stalled or added > 0:
        raise Failure("40 blows that came while no frame ran for 1.2 s started %d missiles and %d root particles"
                      % (len(stalled), added))
    session.wait(0.5)
    roots = session.read("state()")["blowRoots"]
    session.js("(() => { %s })()" % blows(300))
    session.wait(0.05)
    added = session.read("state()")["blowRoots"] - roots
    flying = len(session.read("missiles()")["flying"])
    if added > FLEETING_ROOTS_CAP:
        raise Failure("300 blows within one frame added %d root particles (%d missiles), over the cap of %d"
                      % (added, flying, FLEETING_ROOTS_CAP))
    session.until("those missiles to land", lambda: not session.read("missiles()")["flying"], 12)
    return ("after a 1.2 s stall 40 blows started nothing; 300 blows in one frame added %d root particles "
            "(%d missiles)" % (added, flying))


def step_projectiles(session, args):
    """A ranged attack fires its missile from the attacker to the victim, as the Mana client (being.cpp
    fireMissile: a particle that chases a target particle carried by the victim, at 7 pixels a tick, gone 8
    pixels from it or after 9 s); an arrow is a rotation particle, whose picture turns with its flight. The
    archer is a fake monster of the base data's Bandit Lord, whose attack names the arrow; its blows are fed as
    the server's SMSG_BEING_ACTION. A fake player with a weapon that names a missile does the same when the
    file server's item index carries missiles. Then ten missiles kept in flight, and the cost of a frame."""
    clear_windows(session)
    close_chat(session)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    me = session.read("player()")
    flying = lambda: session.read("missiles()")
    result = []
    archer = lambda dx, dy: feed(session, "SMSG_BEING_VISIBLE", {
        "block id": FAKE_MONSTER, "species": ARCHER_SPECIES, "speed": 150, "pos": pos1(me["x"] + dx, me["y"] + dy),
        "hp": 50, "max hp": 50})
    shoot = lambda source, damage=0: feed(session, "SMSG_BEING_ACTION", {
        "src id": source, "dst id": me["id"], "damage": damage, "damage type": 0})
    try:
        archer(5, 0)
        session.until("the archer to be in view", lambda: any(b["id"] == FAKE_MONSTER for b in session.read("beings()")), 3)
        session.wait(0.5)                      # its sprite and the arrow's file load
        before = flying()
        shoot(FAKE_MONSTER)
        shot = session.until("the archer's arrow to fly", lambda: flying()["flying"] and flying(), 3, step=0.05)
        arrow = shot["flying"][0]
        if not arrow["file"].endswith("arrow.particle.xml") or arrow["from"] != FAKE_MONSTER or arrow["to"] != me["id"]:
            raise Failure("the archer fired %r" % arrow)
        session.until("the arrow to reach the player", lambda: not flying()["flying"], 3, step=0.05)
        after = flying()
        if after["arrived"] != before["arrived"] + 1:
            raise Failure("the arrow did not end by reaching the player: %r, then %r" % (before, after))
        result.append("the archer's arrow flew from it to the player and ended there")
        # Its picture follows its flight: shot from the other side, the arrow shows another frame.
        frames = {}
        for side in (5, -5):
            archer(side, 0)
            session.wait(0.3)
            shoot(FAKE_MONSTER)
            frames[side] = session.until("an arrow from %+d tiles" % side,
                                         lambda: flying()["flying"] and flying()["flying"][-1]["frame"], 3, step=0.05)
            session.until("that arrow to land", lambda: not flying()["flying"], 3, step=0.05)
        if frames[5] == frames[-5]:
            raise Failure("arrows from either side show the same picture (frame %r)" % frames[5])
        result.append("its picture turns with its flight (frames %r and %r)" % (frames[5], frames[-5]))

        # A player's weapon with a missile (the item index's "m"), when the file server already has it.
        index = item_index(session)
        bow = next((int(i) for i, e in sorted(index.items(), key=lambda p: int(p[0])) if e.get("m") and e.get("s")), None)
        if bow is None:
            result.append("SKIP a player's missile: the item index has no missiles (the client data has no weapon "
                          "with one, or the file server is an older one)")
        else:
            add_fake_player(session, me["x"] - 4, me["y"], "Archer test", look={"weapon": bow})
            session.until("the fake archer player in view", lambda: any(b["id"] == FAKE_PLAYER for b in session.read("beings()")), 3)
            session.wait(0.3)
            shoot(FAKE_PLAYER)
            arrow = session.until("the player's missile", lambda: flying()["flying"] and flying()["flying"][-1], 3, step=0.05)
            if arrow["from"] != FAKE_PLAYER or arrow["file"] != index[str(bow)]["m"]:
                raise Failure("a player with weapon %d fired %r, not %r" % (bow, arrow, index[str(bow)]["m"]))
            result.append("a player with %s fired %s" % (index[str(bow)]["n"], arrow["file"].split("/")[-1]))

        # Ten missiles in flight: what a frame costs, without them and with them.
        archer(10, 0)
        session.wait(0.5)
        quiet, quiet_particles = frame_cost(session)
        session.js("window.smokeVolley = setInterval(() => window.webClient.receivePacket('SMSG_BEING_ACTION', "
                   "{'src id': %d, 'dst id': %d, damage: 0, 'damage type': 0}), 45)" % (FAKE_MONSTER, me["id"]))
        session.wait(1.0)
        counts = []
        for _ in range(8):
            counts.append(len(flying()["flying"]))
            session.wait(0.25)
        busy, busy_particles = frame_cost(session, 0.5)
        session.js("clearInterval(window.smokeVolley)")
        if max(counts) < 8:
            raise Failure("the volley kept only %r missiles in flight" % counts)
        result.append("%.1f missiles in flight (most %d): a frame took %.2f ms (particles %.2f) against %.2f (%.2f) "
                      "without" % (sum(counts) / len(counts), max(counts), busy, busy_particles, quiet, quiet_particles))
        session.until("the volley to land", lambda: not flying()["flying"], 10)
        result.append(missiles_without_frames(session, me))
    finally:
        session.js("clearInterval(window.smokeVolley)")
        remove_fakes(session)
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    return "; ".join(result)


# Monsters of the base data whose attack 1 the monster attacks step plays (the Mana client's MonsterDB reads
# <attack id action effect-id hit-effect-id critical-hit-effect-id missile-particle>; tmwAthena's blows are always
# attack 1, being.cpp handleAttack). Each with what its data must say for its part of the step to run, as
# regular expressions over its <monster> element; a part whose monster, files or attributes are not in the
# client data says SKIP.
ATTACK_BOW_SPECIES = 1157           # V0id Soldier: drawn with a player's sprites, its attack names attack_bow and the arrow
ATTACK_EFFECT_SPECIES = 1011        # Fire Goblin: its attack names no action and effect 400, a fire breath
ATTACK_EFFECT_NUMBER = 400
ATTACK_EFFECT_FILE = "graphics/particles/monster-goblin-firebreath.particle.xml"
HIT_EFFECTS_SPECIES = 1195          # Brainblow: hit effect 72 and critical hit effect 73
HIT_EFFECTS = ((72, "graphics/particles/rainbow-hit.xml"), (73, "graphics/particles/rainbow-crit.xml"))
UNUSED_ACTION_SPECIES = 1180        # Mister Prickel: its sprite has attack_distance, its attack names attack
MONSTER_ATTACK_NEEDS = {
    ATTACK_BOW_SPECIES: (r'<attack\b[^>]*\bid="1"[^>]*\baction="attack_bow"', r'<attack\b[^>]*missile-particle="[^"]*arrow'),
    UNUSED_ACTION_SPECIES: (r'<attack\b[^>]*\bid="1"[^>]*\baction="attack"',),
    ATTACK_EFFECT_SPECIES: (r'<attack\b[^>]*\bid="1"[^>]*\beffect-id="%d"' % ATTACK_EFFECT_NUMBER,),
    HIT_EFFECTS_SPECIES: (r'<attack\b[^>]*\bhit-effect-id="%d"' % HIT_EFFECTS[0][0],
                          r'<attack\b[^>]*\bcritical-hit-effect-id="%d"' % HIT_EFFECTS[1][0]),
}
# An attack action no sprite of the base data has, given by the test to the fake monster's attack (a game may name
# any action of its own sprites; one a sprite lacks must still be drawn as its attack, and end).
MISSING_ATTACK_ACTION = "throw_far"
# An effect of the base data whose root particle has no lifetime, so it would last for ever: given by the test to
# that attack as its attack effect, it must still end, as everything a blow starts does (FLEETING_LIFETIME_S).
ENDLESS_EFFECT = (50, "graphics/particles/hellblaze.particle.xml")
FLEETING_LIFETIME_S = 5
# Where each direction turns an attack effect, in degrees (being.cpp setAction: down 0, left 90, up 180, right 270).
ATTACK_EFFECT_ROTATION = {"down": 0, "left": 90, "up": 180, "right": 270}


def monster_element(session, species):
    """The text of the <monster> element of that class in the catalog files the client has read so far (the class
    must have been put in view first, so that its file was read), or None."""
    for file in session.read("catalogFiles()"):
        text = session.js("window.webClient.dataFile(%s)" % json.dumps(file)) or ""
        root = re.search(r'<monsters\b[^>]*\boffset="(-?\d+)"', text)
        offset = int(root.group(1)) if root else 0
        for found in re.finditer(r'<monster\b[^>]*\bid="(\d+)"[^>]*>.*?</monster>', text, re.S):
            if int(found.group(1)) + offset == species:
                return found.group(0)
    return None


def effect_file_of(session, number):
    """The particle file effects.xml (or a file it includes, as read) gives that effect number, or None."""
    for file in ["effects.xml"] + [f for f in session.read("catalogFiles()") if "effect" in f]:
        text = session.js("window.webClient.dataFile(%s)" % json.dumps(file)) or ""
        found = re.search(r'<effect\b[^>]*\bid="%d"[^>]*\bparticle="([^"]+)"' % number, text)
        if found:
            return found.group(1)
    return None


def step_monster_attacks(session, args):
    """A monster's blow plays what its attack 1 in the client data names, as the Mana client (monsterdb.cpp reads
    each <attack>; being.cpp handleAttack and setAction play attack 1, the only one a tmwAthena blow can be): the
    attack action of its sprites (attack_bow for the V0id Soldier, drawn with a player's sprites; attack when the
    attack names none, also for a sprite that has attack_distance), back to standing once it ends; its missile;
    its attack effect on the attacker, turned to where it faces, and back to standing (the Fire Goblin's fire
    breath); and its hit and critical hit effects on the one struck (Brainblow's). An attack action the sprite
    lacks, whatever its name (given by the test to a Maggot's attack), is drawn as its attack, ends, and the
    monster stands again and turns when told; an attack effect whose particle has no lifetime (given to the same
    attack) still ends, within the lifetime every effect of a blow is capped at. The monsters are fake ones of the base data put beside the local
    player, and their blows are fed as the server's SMSG_BEING_ACTION. A part whose monster or files the client
    data does not have as needed says SKIP."""
    clear_windows(session)
    close_chat(session)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    me = session.read("player()")
    said = []
    fake = lambda: next((b for b in session.read("beings()") if b["id"] == FAKE_MONSTER), None)
    unnamed = session.read("text('monster.unnamed', {})")

    def put(species, dx, dy):
        """Puts the fake monster of that class beside the player; False if the client data does not know it."""
        feed(session, "SMSG_BEING_REMOVE", {"block id": FAKE_MONSTER, "type": 0})
        session.until("the fake monster to go", lambda: fake() is None, 3)
        feed(session, "SMSG_BEING_VISIBLE", {"block id": FAKE_MONSTER, "species": species, "speed": 150,
                                             "pos": pos1(me["x"] + dx, me["y"] + dy), "hp": 50, "max hp": 50})
        try:
            session.until("monster %d drawn" % species, lambda: (fake() or {}).get("actionShown")
                          and fake()["name"] and unnamed not in fake()["name"] and fake(), 5)
        except Failure:
            return False
        session.wait(0.5)                  # its other sprites and its attack's files load
        return True

    def ready(species, what, files=()):
        """Whether that part can run: the class known, its data saying what the step needs, its files there."""
        if not put(species, 0, 2):
            said.append("SKIP %s: the client data has no monster %d" % (what, species))
            return False
        element = monster_element(session, species) or ""
        missing = [need for need in MONSTER_ATTACK_NEEDS.get(species, ()) if not re.search(need, element)]
        missing += [file for file in files if session.js("window.webClient.dataFile(%s)" % json.dumps(file)) is None]
        if missing:
            said.append("SKIP %s: monster %d's data lacks %s" % (what, species, ", ".join(missing)))
            return False
        return True

    def blow(damage=1, damage_type=0):
        feed(session, "SMSG_BEING_ACTION", {"src id": FAKE_MONSTER, "dst id": me["id"], "damage": damage,
                                            "damage type": damage_type})

    def attack_seen(what):
        return session.until(what, lambda: (fake() or {}).get("action") != "stand" and fake(), 2, step=0.03)

    try:
        # The attack action the attack names, on a monster drawn with a player's sprites.
        if ready(ATTACK_BOW_SPECIES, "attack_bow"):
            put(ATTACK_BOW_SPECIES, 4, 0)
            if fake()["sprites"] < 2:
                raise Failure("the V0id Soldier is drawn with %d sprites" % fake()["sprites"])
            shot = session.read("missiles()")
            ended = shot["arrived"] + shot["lost"]
            blow()
            playing = attack_seen("the V0id Soldier's attack")
            # Its arrow: in flight, or already ended once the last fired is its (a slow screenshot or a busy page
            # may let a 4 tiles' flight end before it is looked for). Not by counting the last fired: those keep
            # 16, and an arrow of another step may read the same.
            def its_arrow():
                now = session.read("missiles()")
                flying = next((m for m in now["flying"] if m["from"] == FAKE_MONSTER), None)
                if flying:
                    return flying
                if now["arrived"] + now["lost"] > ended and now["fired"] and now["fired"][-1]["from"] == FAKE_MONSTER:
                    return now["fired"][-1]
                return None
            arrow = session.until("its arrow", its_arrow, 3, step=0.03)
            if args.screenshots:
                args.screenshots.mkdir(parents=True, exist_ok=True)
                session.screenshot(args.screenshots / "monster-attack-action.png")
            if playing["action"] != "attack_bow" or playing["actionShown"] != "attack_bow":
                raise Failure("the V0id Soldier, whose attack names attack_bow, plays %r (drawn as %r)"
                              % (playing["action"], playing["actionShown"]))
            if playing["dir"] != "left":
                raise Failure("the V0id Soldier 4 tiles right of the player faces %r" % playing["dir"])
            if not arrow["file"].endswith("arrow.particle.xml"):
                raise Failure("the V0id Soldier fired %r" % arrow)
            session.until("the V0id Soldier back to standing", lambda: (fake() or {}).get("action") == "stand", 3)
            said.append("the V0id Soldier (%d sprites) played attack_bow, fired %s and stood again"
                        % (playing["sprites"], arrow["file"].split("/")[-1]))

        # An attack that names attack, by a sprite that also has attack_distance: attack 1 is the only one played.
        if ready(UNUSED_ACTION_SPECIES, "an attack that names attack"):
            blow()
            playing = attack_seen("Mister Prickel's attack")
            if playing["action"] != "attack" or playing["actionShown"] != "attack":
                raise Failure("Mister Prickel, whose attack names attack, plays %r (drawn as %r)"
                              % (playing["action"], playing["actionShown"]))
            session.until("Mister Prickel back to standing", lambda: (fake() or {}).get("action") == "stand", 3)
            said.append("Mister Prickel played attack, not its sprite's attack_distance, and stood again")

        # An attack action the sprite does not have, whatever its name: drawn as its attack, then standing, and
        # turning when told.
        if put(FAKE_MONSTER_SPECIES, 2, 0):
            endless = effect_file_of(session, ENDLESS_EFFECT[0]) == ENDLESS_EFFECT[1]
            if not session.read("setMonsterAttack(%d, {action: %s, effect: %s})" % (
                    FAKE_MONSTER_SPECIES, json.dumps(MISSING_ATTACK_ACTION), ENDLESS_EFFECT[0] if endless else "null")):
                raise Failure("the Maggot seen has no data to change")
            alive = lambda: session.read("effectsAlive(%s)" % json.dumps(ENDLESS_EFFECT[1]))
            try:
                blow(0)
                playing = attack_seen("the Maggot's attack")
                if playing["action"] != MISSING_ATTACK_ACTION or playing["actionShown"] != "attack":
                    raise Failure("a Maggot whose attack names %s, which its sprite lacks, plays %r drawn as %r, not "
                                  "as its attack" % (MISSING_ATTACK_ACTION, playing["action"], playing["actionShown"]))
                session.until("the Maggot back to standing after an attack its sprite lacks",
                              lambda: (fake() or {}).get("action") == "stand", 3)
                feed(session, "SMSG_BEING_CHANGE_DIRECTION", {"block id": FAKE_MONSTER, "client dir": 4})
                session.until("the Maggot to turn up when told", lambda: (fake() or {}).get("drawnDir") == "up", 2)
                if endless:
                    session.until("the attack effect %d (%s) on the Maggot" % ENDLESS_EFFECT, alive, 2, step=0.03)
                    session.until("the endless attack effect to end within %d s" % FLEETING_LIFETIME_S,
                                  lambda: not alive(), FLEETING_LIFETIME_S + 2)
            finally:
                session.read("setMonsterAttack(%d, {action: null, effect: null})" % FAKE_MONSTER_SPECIES)
            said.append("a Maggot whose attack names %s, which its sprite lacks, drew its attack, stood again and "
                        "turned when told%s" % (MISSING_ATTACK_ACTION, "; its attack effect %s, without a lifetime, "
                                                "ended" % ENDLESS_EFFECT[1].split("/")[-1] if endless else
                                                " (SKIP the endless effect: effect %d is not %s)" % ENDLESS_EFFECT))
        else:
            said.append("SKIP an attack action the sprite lacks: the client data has no monster %d" % FAKE_MONSTER_SPECIES)

        # The attack effect: on the attacker at each blow, turned to where it faces.
        # Read by their running number: the list keeps 32, and a full one stays as long when one more starts.
        started = lambda: session.read("effectsStarted()")
        since = lambda n: [e for e in started() if e["n"] >= n]
        count = lambda: (started() or [{"n": -1}])[-1]["n"] + 1
        if ready(ATTACK_EFFECT_SPECIES, "the attack effect", (ATTACK_EFFECT_FILE,)) \
                and effect_file_of(session, ATTACK_EFFECT_NUMBER) == ATTACK_EFFECT_FILE:
            turned = {}
            for dx, dy in ((3, 0), (-3, 0), (0, -2), (0, 2)):
                put(ATTACK_EFFECT_SPECIES, dx, dy)
                before = count()
                blow(0)
                effect = session.until("the Fire Goblin's fire breath from %+d,%+d" % (dx, dy), lambda: next(
                    (e for e in since(before) if e["being"] == FAKE_MONSTER and e["file"] == ATTACK_EFFECT_FILE),
                    None), 3, step=0.03)
                facing = fake()["dir"]
                if effect["rotation"] != ATTACK_EFFECT_ROTATION[facing]:
                    raise Failure("the Fire Goblin facing %s breathes fire turned by %r degrees, not %d"
                                  % (facing, effect["rotation"], ATTACK_EFFECT_ROTATION[facing]))
                turned[facing] = effect["rotation"]
                if fake()["action"] not in ("attack", "stand"):
                    raise Failure("the Fire Goblin, whose attack names no action, plays %r" % fake()["action"])
                if args.screenshots:
                    args.screenshots.mkdir(parents=True, exist_ok=True)
                    session.wait(0.2)              # the breath spreads
                    session.screenshot(args.screenshots / ("monster-attack-effect-%s.png" % facing))
                session.until("the Fire Goblin back to standing", lambda: (fake() or {}).get("action") == "stand", 3)
            if len(turned) != 4:
                raise Failure("the Fire Goblin faced only %s from four sides" % ", ".join(turned))
            said.append("the Fire Goblin's fire breath turned %s, and it stood again after each" % ", ".join(
                "%d facing %s" % (turned[d], d) for d in ("down", "left", "up", "right")))
        elif not said or not said[-1].startswith("SKIP the attack effect"):
            said.append("SKIP the attack effect: effect %d is not %s" % (ATTACK_EFFECT_NUMBER, ATTACK_EFFECT_FILE))

        # The hit effect and the critical hit effect the attack names, on the one struck.
        if ready(HIT_EFFECTS_SPECIES, "the hit effects", [file for _, file in HIT_EFFECTS]) \
                and all(effect_file_of(session, n) == file for n, file in HIT_EFFECTS):
            put(HIT_EFFECTS_SPECIES, 1, 0)
            for damage_type, (_, file) in zip((0, 10), HIT_EFFECTS):
                before = count()
                blow(1, damage_type)
                session.until("%s on the player" % file.split("/")[-1], lambda: any(
                    e["being"] == me["id"] and e["file"] == file for e in since(before)), 3, step=0.03)
            said.append("Brainblow's hit and critical hit effects (%s) on the player"
                        % ", ".join(file.split("/")[-1] for _, file in HIT_EFFECTS))
        elif not said or not said[-1].startswith("SKIP the hit effects"):
            said.append("SKIP the hit effects: effects %s are not %s" % (
                " and ".join(str(n) for n, _ in HIT_EFFECTS), " and ".join(f for _, f in HIT_EFFECTS)))
    finally:
        remove_fakes(session)
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    if all(part.startswith("SKIP") for part in said):
        raise Skip("; ".join(part[len("SKIP "):] for part in said))
    return "; ".join(said)


# --- what a map shows -------------------------------------------------------------------------------------
# The game's own maps may have none of these; the base data's maps do. viewMap draws one of them in place of the
# map played, without telling the server, and viewMap(null) brings the map played back. A deployment that serves
# only the game's own data has no base map: those steps say SKIP.

WATER_MAP, WATER_AT = "023-1", (120, 72)    # a base map with much animated water, and a tile in the middle of it


def view_map(session, name, at=(0, 0)):
    """Draws a base map in place of the one played; returns the name the client says it draws. Skips the step when
    the client data has no such map."""
    if name is not None and not session.js("window.webClient.dataHas(%s)" % json.dumps("maps/%s.tmx" % name)):
        raise Skip("the client data has no map %s (a base data map; this deployment serves only the game's own)" % name)
    return session.js("window.webClient.viewMap(%s, %d, %d)" % (json.dumps(name), at[0], at[1]))


def screen_region(session, x, y, size=80):
    """A digest of the colors on screen in a square of `size` CSS pixels around (x, y)."""
    return hash(tuple(session.pixels(x - size // 2, y - size // 2, size, size)))


def step_animated_tiles(session, args):
    """Animated tiles change frame on their own clock, as the Mana client's Map::update, while the map stays
    drawn in kept chunks that paint again only what animates. On a base map with much water: the water left of
    the player changes over 2 s, and what a frame costs."""
    clear_windows(session)
    close_chat(session)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    played = session.read("state()")["map"]
    result = []
    try:
        if view_map(session, WATER_MAP, WATER_AT) != WATER_MAP:
            raise Failure("the client did not draw %s" % WATER_MAP)
        session.wait(1.0)
        costs = sorted(frame_cost(session, 1.2)[0] for _ in range(3))
        result.append("a frame on %s took %.2f ms (median of %s)" % (WATER_MAP, costs[1], ", ".join("%.2f" % c for c in costs)))
        try:
            drawing = session.read("mapDrawing()")
        except Failure as error:
            raise Failure("%s: %s" % ("; ".join(result), error))
        if not drawing or not drawing.get("animatedTiles"):
            raise Failure("%s: the client knows no animated tile (%s)" % ("; ".join(result), drawing))
        point = session.read("tilePoint(%d, %d)" % (WATER_AT[0] - 3, WATER_AT[1]))
        seen = set()
        for _ in range(8):
            seen.add(screen_region(session, point["x"], point["y"]))
            session.wait(0.25)
        after = session.read("mapDrawing()")
        if len(seen) < 2:
            raise Failure("%s: the water did not change in 2 s (%d animated tiles, stamp %d to %d)" % (
                "; ".join(result), drawing["animatedTiles"], drawing["animationStamp"], after["animationStamp"]))
        result.append("%d animated tiles; the water showed %d pictures in 2 s; %d chunks kept, %d animated "
                      "tiles in them" % (after["animatedTiles"], len(seen), after["chunks"], after["animatedInChunks"]))
        x, y = WATER_AT
        wrong = session.read("chunkMismatch(%d, %d, %d, %d)" % (x - 20, y - 20, x + 20, y + 20))
        if wrong["lower"] or wrong["upper"]:
            raise Failure("%s: after animating, the kept chunks differ from the tiles painted one by one in %r "
                          "pixels" % ("; ".join(result), wrong))
        result.append("the chunks match the tiles painted one by one")
    finally:
        view_map(session, None)
    if session.read("state()")["map"] != played:
        raise Failure("the map played (%s) did not come back" % played)
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    return "; ".join(result)


WIDE_MAP, WIDE_TILE = "099-7", (95, 32)    # a base map with a 64 px wide tile in the last column of a chunk


def step_wide_tiles(session, args):
    """A tile wider than 32 px in the last column of a chunk shows whole: the next chunk paints the part that
    reaches into it, as it paints the tops of tall tiles of the rows below. On a base map with such a tile, the
    kept chunks around it match the tiles painted one by one."""
    clear_windows(session)
    close_chat(session)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    played = session.read("state()")["map"]
    x, y = WIDE_TILE
    try:
        if view_map(session, WIDE_MAP, (x + 1, y)) != WIDE_MAP:
            raise Failure("the client did not draw %s" % WIDE_MAP)
        session.wait(0.5)
        wrong = session.read("chunkMismatch(%d, %d, %d, %d)" % (x - 8, y - 8, x + 8, y + 8))
        if wrong["lower"] or wrong["upper"]:
            raise Failure("around the wide tile (%d, %d) of %s the kept chunks differ from the tiles painted one by "
                          "one in %r pixels" % (x, y, WIDE_MAP, wrong))
    finally:
        view_map(session, None)
    if session.read("state()")["map"] != played:
        raise Failure("the map played (%s) did not come back" % played)
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    return "on %s the chunks around the wide tile (%d, %d) match the tiles painted one by one" % (WIDE_MAP, x, y)


EFFECTS_MAP, EFFECTS_AT = "009-4", (103, 24)   # a base map with many fires, two beside a portal, and that spot


def step_map_effects(session, args):
    """A map's effect objects play at their place and every portal shows the portal marker, as the Mana
    client's Map::initializeParticleEffects (the object's size is the marker's area); those far off screen spawn
    nothing, under the cap of 500 live particles; on a map change they go at once. On a base map with many
    fires, beside a portal; then what a frame costs there."""
    clear_windows(session)
    close_chat(session)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    played = session.read("state()")["map"]
    result = []
    try:
        if view_map(session, EFFECTS_MAP, EFFECTS_AT) != EFFECTS_MAP:
            raise Failure("the client did not draw %s" % EFFECTS_MAP)
        # The map's objects arrive a moment apart: its portals and its other effects are both waited for.
        try:
            effects = session.until("the map's effects", lambda: (lambda found: found if any(
                e["portal"] for e in found) and not all(e["portal"] for e in found) else None)(
                    session.read("mapEffects()")), 5)
        except Failure:
            effects = session.read("mapEffects()")
            raise Failure("%s: %d effects, %d of them portals" % (
                EFFECTS_MAP, len(effects), len([e for e in effects if e["portal"]])))
        portals = [e for e in effects if e["portal"]]
        near = lambda e: abs(e["x"] // 32 - EFFECTS_AT[0]) <= 3 and abs(e["y"] // 32 - EFFECTS_AT[1]) <= 3
        far = lambda e: abs(e["x"] // 32 - EFFECTS_AT[0]) > 30 or abs(e["y"] // 32 - EFFECTS_AT[1]) > 40
        # Every effect near the player spawns (a marker spawns a star now and then: it may take a moment).
        lit = lambda: [e for e in session.read("mapEffects()") if near(e) and e["running"] and e["particles"] > 0]
        expected = len([e for e in effects if near(e)])
        shown = session.until("the effects near the player to spawn", lambda: len(lit()) == expected and lit(), 4, step=0.1)
        if not any(e["portal"] for e in shown):
            raise Failure("no portal marker near the player: %r" % shown)
        result.append("%d effects of which %d portals; the %d near the player spawn (%s)" % (
            len(effects), len(portals), expected, ", ".join(sorted(set(e["file"].split("/")[-1] for e in shown)))))
        session.wait(1.0)
        now = session.read("mapEffects()")
        busy = [e for e in now if far(e) and (e["running"] or e["particles"])]
        if busy:
            raise Failure("effects far off screen still spawn: %r" % busy[:3])
        total = session.read("state()")["particles"]
        if total > 500:
            raise Failure("%d particles alive, past the cap of 500" % total)
        costs = sorted(frame_cost(session, 1.2) for _ in range(3))
        result.append("%d far ones idle; %d particles alive; a frame took %.2f ms (particles %.2f; median of 3)" % (
            len([e for e in now if far(e)]), total, costs[1][0], costs[1][1]))
    finally:
        view_map(session, None)
    if session.read("state()")["map"] != played:
        raise Failure("the map played (%s) did not come back" % played)
    left = session.read("mapEffects()")
    if any(e["x"] == p["x"] and e["y"] == p["y"] and e["file"] == p["file"] for e in left for p in portals):
        raise Failure("the effects of %s stayed after the map change: %r" % (EFFECTS_MAP, left[:3]))
    result.append("back on %s: %d effects of its own, %d particles alive" % (
        played, len(left), session.read("state()")["particles"]))
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    return "; ".join(result)


# A base map with a roof over walkable tiles: where the local player is put (under the roof), a tile under
# the same roof three tiles away, a tile under the open sky, and the tiles of the roof for a crowd. And a tile
# behind a wall of the fringe layer (tall tiles of the row below it), with where the local player is put then.
COVER_MAP, COVER_AT, COVER_UNDER, COVER_CLEAR = "009-1", (78, 26), (81, 26), (75, 25)
COVER_ROOF = [(x, y) for y in (25, 27) for x in range(78, 83)] + [(80, 26), (82, 26)]
COVER_BEHIND, COVER_BEHIND_AT = (69, 54), (66, 52)
COVER_CROWD = 40                   # players under the roof: more than one row of them put together (2048 px)
COVER_FEW = 12                     # of them, those the cost's limit is for
COVER_ALPHA = 0.3                  # the Mana client's (map.cpp, Map::draw)
COVER_MS = 2.0                     # what the covered beings of a frame may cost with COVER_FEW players and the local one


def step_covered_beings(session, args):
    """A being behind something drawn after it (a roof of a layer over the fringe layer, a tall tile of the
    fringe layer from a row below) is drawn again on top at 30 % opacity, as the Mana client's Map::draw does,
    so it is not lost. On a base map, a player that only this client sees stands under the open sky (its pixels
    on screen are its sprite's) and then under a roof: there each of its pixels shows as 30 % of itself over
    70 % of the roof, none is hidden and none is whole; so does a monster of a single sprite, and a player
    behind a wall of the fringe layer; the test API says which beings are covered, the local player under the
    same roof too, and none under the sky, nor under a roof a mask hides. Then what the covered beings of a
    frame cost, with a crowd under the roof that takes more than one row to put together."""
    clear_windows(session)
    close_chat(session)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    played = session.read("state()")["map"]
    seen_as = lambda being: next((b for b in session.read("beings()") if b["id"] == being), None)

    def region(tile):
        """The colors on screen where a being standing on a tile is drawn: a tile wide, a tile and a half tall."""
        point = session.read("tilePoint(%d, %d)" % tile)
        return session.pixels(point["x"] - 16, point["y"] - 32, 32, 48)

    def put_player(tile):
        add_fake_player(session, tile[0], tile[1], "Covered")
        session.until("the fake player's sprites", lambda: (seen_as(FAKE_PLAYER) or {}).get("sprites", 0) >= 2, 5)
        return FAKE_PLAYER

    def put_monster(tile):
        feed(session, "SMSG_BEING_VISIBLE", {"block id": FAKE_MONSTER, "species": FAKE_MONSTER_SPECIES, "speed": 150,
                                             "pos": pos1(tile[0], tile[1]), "hp": 50, "max hp": 50})
        session.until("the fake monster's sprite", lambda: (seen_as(FAKE_MONSTER) or {}).get("sprites", 0) == 1, 5)
        return FAKE_MONSTER

    def with_fake(tile, put):
        """The same place without and with a fake being on it: (without, with, the being as the API tells it)."""
        empty = region(tile)
        being = put(tile)
        session.wait(0.4)
        try:
            return empty, region(tile), seen_as(being)
        finally:
            remove_fakes(session)
            session.until("the fake being to go", lambda: seen_as(being) is None, 3)
            session.wait(0.2)

    close = lambda a, b, by: all(abs(x - y) <= by for x, y in zip(a, b))

    def in_the_open(put, what, least):
        """A being under the open sky: (the indexes of its pixels in the region, the region with it)."""
        sky, standing, seen = with_fake(COVER_CLEAR, put)
        if seen.get("covered") is not False:
            raise Failure("%s under the open sky is told as covered: %r" % (what, seen.get("covered")))
        own = [i for i, (a, b) in enumerate(zip(sky, standing)) if max(abs(x - y) for x, y in zip(a, b)) > 8]
        if len(own) < least:
            raise Failure("only %d pixels of %s show under the open sky at %r" % (len(own), what, COVER_CLEAR))
        return own, standing

    def shows_through(tile, put, own, standing, what, least, most=0.8, faint=0.02):
        """A being behind something: of its pixels that can be told from what covers it, how many show at 30 %
        (at least `most` of them). faint: the share that may look hidden (a monster's translucent shadow at
        30 %, and the pixels it left since it was seen in the open: it moves as it stands)."""
        cover, under, seen = with_fake(tile, put)
        if seen.get("covered") is not True:
            raise Failure("%s is told as covered: %r" % (what, seen.get("covered")))
        through = hidden = whole = told = 0
        for i in own:
            mine, behind, drawn = standing[i], cover[i], under[i]
            if max(abs(x - y) for x, y in zip(mine, behind)) < 40:
                continue                                    # too like what covers it to tell
            told += 1
            mixed = tuple(COVER_ALPHA * o + (1 - COVER_ALPHA) * b for o, b in zip(mine, behind))
            if close(drawn, mixed, 6):
                through += 1
            elif close(drawn, behind, 3):
                hidden += 1
            elif close(drawn, mine, 3):
                whole += 1
        if told < least:
            raise Failure("%s: only %d of its %d pixels differ enough from what covers it to tell" % (what, told, len(own)))
        if through < most * told or hidden > faint * told or whole > 0.02 * told:
            raise Failure("%s: of %d pixels, %d show at %d %% over what covers it, %d are hidden and %d are whole" % (
                what, told, through, COVER_ALPHA * 100, hidden, whole))
        return "%d of %d pixels at %d %%" % (through, told, COVER_ALPHA * 100)

    result = []
    crowd = [0x7fffff00 + i for i in range(COVER_CROWD)]
    try:
        if view_map(session, COVER_MAP, COVER_AT) != COVER_MAP:
            raise Failure("the client did not draw %s" % COVER_MAP)
        # Without the map's ambient layers: its clouds drift over everything, and a cloud that comes or goes
        # between two readings of a place would be taken for a being's pixels.
        session.js("window.webClient.showAmbientLayers(false)")
        session.wait(1.0)
        for tile in (COVER_CLEAR, COVER_UNDER):
            once = region(tile)
            session.wait(0.6)
            moved = sum(1 for a, b in zip(once, region(tile)) if max(abs(x - y) for x, y in zip(a, b)) > 8)
            if moved:
                raise Failure("with no being on it and no ambient layer, %d pixels of the map at %r changed in 0.6 s "
                              "(ambient layers: %r)" % (moved, tile, session.read("mapDrawing()")["ambientLayers"]))
        if "coveredMs" not in session.read("state()"):
            raise Failure("the test API does not tell what the covered beings cost (state().coveredMs)")
        player_pixels, player_standing = in_the_open(put_player, "a player", 200)
        told = [shows_through(COVER_UNDER, put_player, player_pixels, player_standing, "a player under a roof", 150)]
        if not session.read("player()").get("covered"):
            raise Failure("the local player stands under the roof and is not told as covered")
        monster_pixels, monster_standing = in_the_open(put_monster, "a monster of one sprite", 40)
        told.append(shows_through(COVER_UNDER, put_monster, monster_pixels, monster_standing,
                                  "a monster of one sprite under a roof", 30, most=0.6, faint=0.4))
        result.append("on %s under a roof a player shows in %s and a monster of one sprite in %s; under the sky "
                      "neither is drawn again" % (COVER_MAP, told[0], told[1]))
        # A roof a mask hides covers nothing: every layer of this map has mask 1, so mask 2 hides them all.
        feed(session, "SMSG_MAP_MASK", {"mask": 2, "unused": 0})
        session.until("the mask to apply", lambda: session.read("mapDrawing()")["mask"] == 2, 3)
        try:
            put_player(COVER_UNDER)
            session.wait(0.4)
            if seen_as(FAKE_PLAYER).get("covered") is not False or session.read("player()").get("covered") is not False:
                raise Failure("under a roof that a mask hides a being is still told as covered")
        finally:
            remove_fakes(session)
            feed(session, "SMSG_MAP_MASK", {"mask": 1, "unused": 0})
        session.until("mask 1 again", lambda: session.read("mapDrawing()")["mask"] == 1, 3)
        result.append("a roof hidden by a mask covers nothing")
        alone = sorted(session.read("state()")["coveredMs"] for _ in range(3) if session.wait(1.2) is None)[1]

        def cost_with(beings):
            """Puts those players of the crowd under the roof too; the median of three of what a frame then costs."""
            for being in beings:
                x, y = COVER_ROOF[(being - crowd[0]) % len(COVER_ROOF)]
                feed(session, "SMSG_PLAYER_UPDATE_1", {
                    "block id": being, "species": 0, "speed": 150, "pos": pos1(x, y, 0), "sex": 1,
                    "hair style": 1 + being % 3, "hair color": 1 + being % 5, "gm bits": 0})
            covered = lambda: [b for b in session.read("beings()") if b["id"] in crowd and b.get("covered") and b["sprites"] >= 2]
            session.until("the crowd under the roof to be covered", lambda: len(covered()) >= len(beings), 8)
            return sorted((c["coveredMs"], c["frameMs"], c.get("coveredRows"), len(covered()) + 1) for c in (
                session.read("state()") for _ in range(3) if session.wait(1.2) is None))[1]

        few = cost_with(crowd[:COVER_FEW])
        many = cost_with(crowd[COVER_FEW:])
        if many[3] != len(crowd) + 1 or not many[2] or many[2] < 2:
            raise Failure("%d players under the roof were put together in %r rows, not in two or more" % (many[3], many[2]))
        if few[0] > COVER_MS or many[0] > COVER_MS * COVER_CROWD / COVER_FEW:
            raise Failure("the covered beings of a frame cost %.2f ms with %d of them and %.2f ms with %d (limit %.1f for "
                          "the first)" % (few[0], few[3], many[0], many[3], COVER_MS))
        result.append("the covered beings cost %.3f ms a frame with the local player alone, %.3f ms with %d players "
                      "under the roof and %.3f ms with %d, put together in %d rows, of a frame of %.2f ms (medians of 3)" % (
                          alone, few[0], few[3], many[0], many[3], many[2], many[1]))
        for being in crowd:
            feed(session, "SMSG_BEING_REMOVE", {"block id": being, "type": 0})
        # Behind a wall of the fringe layer: tall tiles of the row below, drawn after the being.
        view_map(session, COVER_MAP, COVER_BEHIND_AT)
        session.wait(0.8)
        result.append("behind a wall of the fringe layer a player shows in %s" % shows_through(
            COVER_BEHIND, put_player, player_pixels, player_standing, "a player behind a wall of the fringe layer", 150))
        # The local player under the open sky.
        view_map(session, COVER_MAP, COVER_CLEAR)
        session.wait(0.5)
        if session.read("player()").get("covered") is not False:
            raise Failure("the local player under the open sky is told as covered")
    finally:
        for being in crowd:
            feed(session, "SMSG_BEING_REMOVE", {"block id": being, "type": 0})
        remove_fakes(session)
        session.js("window.webClient.showAmbientLayers(true)")
        view_map(session, None)
    if session.read("state()")["map"] != played:
        raise Failure("the map played (%s) did not come back" % played)
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    return "; ".join(result)


def step_viewed_map(session, args):
    """While viewMap draws a map, it is only a drawing test: the client takes no game action (a tap on the ground
    sends no walk with that map's coordinates, and it says it cannot act); viewMap(null) gives the actions back.
    A connection lost and found again forgets the map viewed: the client acts again where the server puts it.
    Drawn on a copy of the map played, a few tiles from the player."""
    clear_windows(session)
    close_chat(session)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    played = session.read("state()")["map"]
    me = session.read("player()")
    walks = lambda: session.read("packetsSent()").get("CMSG_PLAYER_CHANGE_DEST", 0)
    result = []
    try:
        view_map(session, played, (me["x"] + 4, me["y"]))
        session.wait(0.3)
        before = walks()
        session.tap(session.read("tilePoint(%d, %d)" % (me["x"] + 6, me["y"] + 1)))
        press(session, "ArrowLeft")
        session.wait(0.6)
        if walks() != before or session.read("state()")["canAct"]:
            raise Failure("while a map was only viewed the client sent %d walks (can act: %r)" % (
                walks() - before, session.read("state()")["canAct"]))
        result.append("no walk sent while %s was only viewed" % played)
    finally:
        view_map(session, None)
    if not session.read("state()")["canAct"]:
        raise Failure("after viewMap(null) the client cannot act")
    view_map(session, played, (me["x"] + 4, me["y"]))
    session.js("window.webClient.dropConnection()")
    session.until("the connection to be lost", lambda: connection(session)["status"] != "connected", 5, step=0.05)
    back_in_game(session, "the connection lost while a map was viewed")
    if not session.read("state()")["canAct"]:
        view_map(session, None)
        raise Failure("after coming back from a lost connection the client still takes the map viewed for a test")
    now = session.read("player()")
    view_map(session, None)
    after = session.read("player()")
    if (after["x"], after["y"]) != (now["x"], now["y"]):
        raise Failure("viewMap(null) after a reconnection moved the player from (%d, %d) to (%d, %d)" % (
            now["x"], now["y"], after["x"], after["y"]))
    result.append("a lost connection forgot the map viewed: back at (%d, %d), acting" % (now["x"], now["y"]))
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    return "; ".join(result)


def sweep_map(session, name, rows, step=1):
    """Walks the view over the map `name` (already viewed) by viewMap, one move of `step` tiles a frame, along the
    rows given, left to right and back; returns how many frames it took and how long."""
    width = session.read("mapDrawing()")["width"]
    frames, started = 0, time.time()
    for i, y in enumerate(rows):
        xs = list(range(0, width, step)) + [width - 1]
        if i % 2:
            xs.reverse()
        frames += session.js("(async () => { for (const x of %s) { await window.webClient.viewMap(%s, x, %d); "
                             "await new Promise(requestAnimationFrame); } return %d; })()" % (
                                 json.dumps(xs), json.dumps(name), y, len(xs)))
    return frames, time.time() - started


def step_map_memory(session, args):
    """The chunks a map keeps painted (each a 512 x 512 canvas, 1 MiB) stay within a budget fit for a phone: those
    in and near the view stay, and past the budget the least recently drawn of the others are freed. The view
    walks over the whole map played (a copy of it, by viewMap) one tile a frame, many times a walk's speed, along
    rows a view's height apart: how many chunks it kept and their pixels, the most at once, and the worst frame.
    Then back where it began, the chunks painted again match the tiles painted one by one."""
    clear_windows(session)
    close_chat(session)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    played = session.read("state()")["map"]
    me = session.read("player()")
    view = session.read("view()")
    down = max(1, int(view["height"] / view["zoom"] / 32))
    result = []
    try:
        view_map(session, played, (me["x"], me["y"]))
        session.wait(0.5)
        session.js("window.webClient.resetMapDrawing()")
        height = session.read("mapDrawing()")["height"]
        frames, seconds = sweep_map(session, played, list(range(down // 2, height, down)) + [height - 1])
        d = session.read("mapDrawing()")
        megabytes = d["chunkPixels"] * 4 / 2 ** 20
        result.append("walked all of %s (%dx%d) in %d frames (%.0f s): %d chunks kept (%.0f MiB), %d at most, %d "
                      "painted, %d freed; worst frame %.1f ms" % (played, d["width"], height, frames, seconds,
                                                                  d["chunks"], megabytes, d["chunksMost"],
                                                                  d["chunksPainted"], d["chunksFreed"], d["worstFrameMs"]))
        if d["chunkBudget"] is None:
            raise Failure("%s; the client keeps every chunk painted, with no budget" % "; ".join(result))
        allowed = max(d["chunkBudget"], d["chunksNear"])
        if d["chunksMost"] > allowed:
            raise Failure("%s; more than the budget of %d (%d near the view)" % ("; ".join(result), d["chunkBudget"],
                                                                              d["chunksNear"]))
        view_map(session, played, (me["x"], me["y"]))
        session.wait(0.5)
        x0, y0 = max(0, me["x"] - 12), max(0, me["y"] - 16)
        wrong = session.read("chunkMismatch(%d, %d, %d, %d)" % (x0, y0, min(d["width"] - 1, me["x"] + 12),
                                                               min(height - 1, me["y"] + 16)))
        if wrong["lower"] or wrong["upper"]:
            raise Failure("%s; back at the start the chunks differ from the tiles painted one by one in %r pixels"
                          % ("; ".join(result), wrong))
        result.append("budget %d chunks; back at the start the chunks match the tiles" % d["chunkBudget"])
        # Animated tiles in chunks freed and painted again: on a base map's water, after a walk away that frees them.
        if session.js("window.webClient.dataHas(%s)" % json.dumps("maps/%s.tmx" % WATER_MAP)):
            x, y = WATER_AT
            view_map(session, WATER_MAP, WATER_AT)
            session.wait(0.5)
            freed = session.read("mapDrawing()")["chunksFreed"]
            sweep_map(session, WATER_MAP, [down // 2, down // 2 + down, down // 2 + 2 * down], step=2)
            view_map(session, WATER_MAP, WATER_AT)
            session.wait(1.0)
            again = session.read("mapDrawing()")
            wrong = session.read("chunkMismatch(%d, %d, %d, %d)" % (x - 12, y - 16, x + 12, y + 16))
            if again["chunksFreed"] <= freed or wrong["lower"] or wrong["upper"]:
                raise Failure("%s; on %s, after %d chunks freed, its water's chunks differ from the tiles painted one "
                              "by one in %r pixels" % ("; ".join(result), WATER_MAP, again["chunksFreed"] - freed, wrong))
            result.append("on %s the water's chunks, freed and painted again, match the tiles" % WATER_MAP)
    finally:
        view_map(session, None)
    if session.read("state()")["map"] != played:
        raise Failure("the map played (%s) did not come back" % played)
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    return "; ".join(result)


MASK_MAP, MASK_AT, MASK_TILE, MASK_BIT = "029-2", (31, 22), (31, 27), 4   # a base map's carpet shown by mask 4


def step_layer_masks(session, args):
    """The server turns layers marked with a Mask on and off (SMSG_MAP_MASK, the Mana client's Map::setMask: a
    layer shows when its mask and the map's share a bit; 1 by default). On a base map whose script lays a carpet
    with mask 4, the packet is fed as the server sends it: the carpet shows, and goes with mask 1 again; the
    kept chunks are painted again where they must. A map change starts at mask 1."""
    clear_windows(session)
    close_chat(session)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    played = session.read("state()")["map"]
    result = []
    mask = lambda value: feed(session, "SMSG_MAP_MASK", {"mask": value, "unused": 0})
    try:
        if view_map(session, MASK_MAP, MASK_AT) != MASK_MAP:
            raise Failure("the client did not draw %s" % MASK_MAP)
        session.wait(1.0)
        point = session.read("tilePoint(%d, %d)" % MASK_TILE)
        plain = screen_region(session, point["x"], point["y"])
        drawing = session.read("mapDrawing()")
        if drawing.get("mask") != 1:
            raise Failure("%s starts with mask %r, not 1" % (MASK_MAP, drawing.get("mask")))
        mask(1 | MASK_BIT)
        session.until("the mask to apply", lambda: session.read("mapDrawing()")["mask"] == 1 | MASK_BIT, 3)
        session.wait(0.5)
        carpet = screen_region(session, point["x"], point["y"])
        if carpet == plain:
            raise Failure("with mask %d the carpet did not show" % (1 | MASK_BIT))
        shown = [l["name"] for l in session.read("mapDrawing()")["layers"] if l["shown"]]
        x, y = MASK_AT
        wrong = session.read("chunkMismatch(%d, %d, %d, %d)" % (x - 12, y - 12, x + 12, y + 12))
        if wrong["lower"] or wrong["upper"]:
            raise Failure("with mask %d the kept chunks differ from the tiles painted one by one in %r pixels"
                          % (1 | MASK_BIT, wrong))
        mask(1)
        session.until("mask 1 again", lambda: session.read("mapDrawing()")["mask"] == 1, 3)
        session.wait(0.5)
        if screen_region(session, point["x"], point["y"]) != plain:
            raise Failure("with mask 1 again the carpet did not go")
        result.append("on %s mask %d showed the carpet (layers shown: %s) and mask 1 took it away" % (
            MASK_MAP, 1 | MASK_BIT, ", ".join(shown)))
        mask(1 | MASK_BIT)
        session.until("the mask to apply", lambda: session.read("mapDrawing()")["mask"] == 1 | MASK_BIT, 3)
    finally:
        view_map(session, None)
    if session.read("state()")["map"] != played:
        raise Failure("the map played (%s) did not come back" % played)
    if session.read("mapDrawing()")["mask"] != 1:
        raise Failure("the map played kept mask %r after the change" % session.read("mapDrawing()")["mask"])
    result.append("back on %s with mask 1" % played)
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    return "; ".join(result)


CLOUDS_MAP, CLOUDS_AT = "007-1", (70, 60)       # a base map with clouds sliding over it
SIGNS_MAP, SIGNS_AT = "099-5", (50, 50)          # a base map whose overlays a script shows by mask (2 to 512)


def step_ambient_layers(session, args):
    """Ambient layers, as the Mana client's AmbientLayer: images over or under the map, repeated across the
    screen, that slide on their own (scrollX, scrollY) and with the camera (parallax), each shown while its mask
    shares a bit with the map's. On a base map with clouds: they slide; on one whose overlays a script shows by
    mask, one shows with its mask and what a frame costs without overlays, with one and with three."""
    clear_windows(session)
    close_chat(session)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    played = session.read("state()")["map"]
    result = []
    mask = lambda value: feed(session, "SMSG_MAP_MASK", {"mask": value, "unused": 0})
    ambient = lambda: session.read("mapDrawing()").get("ambientLayers")
    try:
        if view_map(session, CLOUDS_MAP, CLOUDS_AT) != CLOUDS_MAP:
            raise Failure("the client did not draw %s" % CLOUDS_MAP)
        session.wait(0.5)
        layers = ambient()
        if not layers:
            raise Failure("%s: no ambient layer (%r)" % (CLOUDS_MAP, layers))
        clouds = [l for l in layers if l["kind"] == "overlay" and l["shown"]]
        if not clouds:
            raise Failure("%s: no overlay shown: %r" % (CLOUDS_MAP, layers))
        before = clouds[0]
        session.wait(1.0)
        after = [l for l in ambient() if l["image"] == before["image"]][0]
        if (after["x"], after["y"]) == (before["x"], before["y"]):
            raise Failure("the clouds of %s did not slide in 1 s: %r" % (CLOUDS_MAP, after))
        result.append("%s: %s slid from (%.0f, %.0f) to (%.0f, %.0f) in 1 s" % (
            CLOUDS_MAP, after["image"].split("/")[-1], before["x"], before["y"], after["x"], after["y"]))

        if view_map(session, SIGNS_MAP, SIGNS_AT) != SIGNS_MAP:
            raise Failure("the client did not draw %s" % SIGNS_MAP)
        session.wait(1.0)
        if any(l["shown"] for l in ambient()):
            raise Failure("%s shows an overlay with mask 1: %r" % (SIGNS_MAP, ambient()))
        middle = session.read("tilePoint(%d, %d)" % (SIGNS_AT[0] + 2, SIGNS_AT[1] + 4))
        plain = screen_region(session, middle["x"], middle["y"], 120)
        costs = {}
        for value, label in ((1, "none"), (1 | 2, "one"), (1 | 2 | 4 | 8, "three")):
            mask(value)
            session.until("mask %d" % value, lambda: session.read("mapDrawing()")["mask"] == value, 3)
            session.wait(0.5)
            costs[label] = sorted(frame_cost(session, 1.2)[0] for _ in range(3))[1]
            if label == "one":
                shown = [l["image"].split("/")[-1] for l in ambient() if l["shown"]]
                if shown != ["doomsday.png"] or screen_region(session, middle["x"], middle["y"], 120) == plain:
                    raise Failure("mask %d showed %r and the screen %s" % (value, shown, "did not change"))
        result.append("%s: mask 3 showed its first overlay; a frame took %.2f ms without overlays, %.2f with one "
                      "and %.2f with three (medians of 3)" % (SIGNS_MAP, costs["none"], costs["one"], costs["three"]))
    finally:
        view_map(session, None)
    if session.read("state()")["map"] != played:
        raise Failure("the map played (%s) did not come back" % played)
    # What only the maps left used is not kept for the life of the page.
    kept = [path for path in session.read("dataKept()") if path.endswith(("clouds.png", "doomsday.png"))
            or path in ("maps/%s.tmx" % CLOUDS_MAP, "maps/%s.tmx" % SIGNS_MAP)]
    if kept:
        raise Failure("%s; back on %s the client still keeps %s" % ("; ".join(result), played, ", ".join(kept)))
    result.append("back on %s, nothing of theirs kept" % played)
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    return "; ".join(result)


def step_player_fight(session, args):
    """Fighting between players, only where the server allows it (battle.cpp battle_check_target, pc_iskiller):
    on a PvP map (SMSG_PVP_MAP_MODE, sent on entering one) or between two players of the same PvP channel
    (SMSG_PVP_SET; channel 1 also needs a map without "nopvp", which the client cannot know). There the player
    menu offers "Attack" and X attacks a player picked with Q; elsewhere the option does not show and X goes
    for a monster instead. A tap on a player never attacks it. Another player's blow on the local player is
    told by name. The test world needs no PvP map: the map's flag and the channels are fed as the server's packets, to
    a fake player only this client sees, and put back at the end; never tried against a real PvP map."""
    clear_windows(session)
    close_chat(session)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    me = session.read("player()")
    x, y = free_tiles(session, me, 1, apart=1)[0]
    rival = lambda: next((b for b in session.read("beings()") if b["id"] == FAKE_PLAYER), {})
    menu_offers = lambda: (tap_being(session, FAKE_PLAYER, lambda: session.read("playerMenu()")["open"], "the player menu")
                           and session.read("playerMenu()")["attack"])
    close_menu = lambda: session.read("playerMenu()")["open"] and session.tap_control("closePlayerMenu")
    channel = lambda being, n: feed(session, "SMSG_PVP_SET", {"block id": being, "rank": 0, "channel": n})
    result = []
    try:
        add_fake_player(session, x, y, "Rival test")
        session.until("the fake player in view", lambda: rival(), 3)
        if session.read("state()")["pvpMap"]:
            raise Failure("the client takes the played map for a PvP map")
        if menu_offers():
            raise Failure("the player menu offers to attack a player on a map that is not PvP")
        close_menu()
        press(session, "q")
        session.until("Q to pick the fake player as the target", lambda: rival().get("target"), 3)
        press(session, "x")
        session.wait(0.8)
        attacked = rival().get("attacked")
        press(session, "Shift")
        if attacked:
            raise Failure("X attacked a player on a map that is not PvP")
        result.append("not PvP: no Attack in the menu, X left the player alone")
        # X went for a monster instead when one was in view (they wander), and the local player walked
        # towards it, at times far enough to leave the fake player off the screen: the rest is played where
        # that walk ended, with the fake player beside the local player again.
        session.until("the player to stop", lambda: not session.read("player()")["moving"], 8)
        if position(session) != (me["x"], me["y"]):
            me = session.read("player()")
            x, y = free_tiles(session, me, 1, apart=1)[0]
            add_fake_player(session, x, y, "Rival test")
            session.until("the fake player beside the local player again",
                          lambda: (rival().get("x"), rival().get("y")) == (x, y), 3)

        feed(session, "SMSG_PVP_MAP_MODE", {"status": 1})
        session.until("the map to be taken for PvP", lambda: session.read("state()")["pvpMap"], 3)
        if not menu_offers():
            raise Failure("on a PvP map the player menu offers no Attack")
        if rival().get("attacked"):
            raise Failure("tapping a player on a PvP map attacked it")
        before = session.read("packetsSent()").get("CMSG_PLAYER_CHANGE_ACT", 0)
        session.tap_control("playerMenuAttack")
        session.until("Attack in the menu to attack the player", lambda: rival().get("attacked")
                      and session.read("packetsSent()").get("CMSG_PLAYER_CHANGE_ACT", 0) > before, 3)
        press(session, "Shift")
        session.until("Left Shift to stop", lambda: not rival().get("attacked"), 3)
        # The player whose menu was opened is the target, marked, but for spells only: X leaves it alone.
        tap_being(session, FAKE_PLAYER, lambda: session.read("playerMenu()")["open"], "the player menu")
        close_menu()
        session.until("the player of the menu marked as the target", lambda: rival().get("target"), 3)
        press(session, "x")
        session.wait(0.8)
        attacked = rival().get("attacked")
        press(session, "Shift")
        if attacked:
            raise Failure("on a PvP map X attacked the player whose menu was opened, not picked with Q")
        session.until("the player to stop", lambda: not session.read("player()")["moving"], 8)
        if position(session) != (me["x"], me["y"]):
            me = session.read("player()")
            x, y = free_tiles(session, me, 1, apart=1)[0]
            add_fake_player(session, x, y, "Rival test")
            session.until("the fake player beside the local player again",
                          lambda: (rival().get("x"), rival().get("y")) == (x, y), 3)
        press(session, "q")
        press(session, "x")
        session.until("X to attack the player picked with Q on a PvP map", lambda: rival().get("attacked"), 3)
        press(session, "Shift")
        result.append("PvP map: Attack in the menu and Q then X attacked it; a tap only opened the menu, and made it the "
                      "target X leaves alone")

        # An attack on its way to a player (the menu's Attack, with the player some tiles away) ends when PvP
        # stops being allowed before it gets there: no attack is sent on arrival, and a notice says why.
        # Beside the player on its row: a tile above or below may lie under the controls at the screen's edges.
        fx, fy = next(((me["x"] + dx, me["y"] + dy) for dx in (4, -4, 5, -5) for dy in (0, 1, -1)
                       if session.read("walkable(%d, %d)" % (me["x"] + dx, me["y"] + dy))), (None, None))
        if fx is None:
            result.append("SKIP an attack on its way: no walkable tile 4 tiles from the player")
        else:
            add_fake_player(session, fx, fy, "Rival test")
            session.until("the fake player to move away", lambda: (rival().get("x"), rival().get("y")) == (fx, fy), 3)
            tap_being(session, FAKE_PLAYER, lambda: session.read("playerMenu()")["open"], "the player menu")
            before = session.read("packetsSent()").get("CMSG_PLAYER_CHANGE_ACT", 0)
            noticed = session.read("notices()")
            session.tap_control("playerMenuAttack")
            feed(session, "SMSG_PVP_MAP_MODE", {"status": 0})
            try:
                told = session.until("a notice of why the attack stopped", lambda: [
                    n for n in new_notices(session, noticed, 0) if "Rival test" in n], 2, step=0.1)
            except Failure:
                told = None
            session.wait(3.0)                  # the walk ends where the attack would have been sent
            sent_attacks = session.read("packetsSent()").get("CMSG_PLAYER_CHANGE_ACT", 0) - before
            press(session, "Shift")
            if sent_attacks or rival().get("attacked"):
                raise Failure("an attack on its way to a player went on after the map stopped being PvP (%d attack "
                              "orders sent)" % sent_attacks)
            if not told:
                raise Failure("an attack on its way to a player stopped with PvP without saying why")
            add_fake_player(session, x, y, "Rival test")
            result.append("an attack on its way stopped when PvP ended: %r" % told[0])

        feed(session, "SMSG_PVP_MAP_MODE", {"status": 1})
        sign = session.until("the PvP sign on the player card on a PvP map", lambda: session.read("state()")["pvpSign"], 3)
        if sign["label"] != session.read("text('pvp.signMap')") or not sign["text"]:
            raise Failure("on a PvP map the PvP sign says %r" % sign)
        result.append("PvP sign %r (%r)" % (sign["text"], sign["label"]))

        feed(session, "SMSG_PVP_MAP_MODE", {"status": 0})
        session.until("the PvP sign to go once the map is not PvP", lambda: not session.read("state()")["pvpSign"], 3)
        offers, facts, signs = {}, {}, {}
        for mine, theirs in ((2, 2), (2, 3), (0, 2), (1, 1)):
            channel(me["id"], mine)
            channel(FAKE_PLAYER, theirs)
            offers[(mine, theirs)] = menu_offers()
            facts[(mine, theirs)] = session.read("playerMenu()")["facts"]
            signs[(mine, theirs)] = (session.read("state()")["pvpSign"] or {}).get("label")
            close_menu()
        wanted = {(2, 2): True, (2, 3): False, (0, 2): False, (1, 1): True}
        if offers != wanted:
            raise Failure("by PvP channel (local player's, other's) the menu offers Attack %r, not %r" % (offers, wanted))
        result.append("channels: Attack only in the same channel (2 and 2, 1 and 1)")
        for (mine, theirs), label in signs.items():
            expected = session.read("text('pvp.signChannel', {channel: %d})" % mine) if mine else None
            if label != expected:
                raise Failure("in PvP channel %d the PvP sign says %r, not %r" % (mine, label, expected))
            fact = session.read("text('pvp.fact', {channel: %d})" % theirs)
            if fact not in facts[(mine, theirs)]:
                raise Failure("the player menu of a player in PvP channel %d says %r, without %r"
                              % (theirs, facts[(mine, theirs)], fact))
        result.append("the sign by the local player's channel (%r) and the other's channel in the menu (%r)"
                      % (signs[(2, 2)], facts[(2, 2)]))

        before = session.read("notices()")
        feed(session, "SMSG_BEING_ACTION", {"src id": FAKE_PLAYER, "dst id": me["id"], "damage": 4, "damage type": 0})
        text = session.read("floatingTexts()")[-1]
        told = session.until("a notice of who attacks", lambda: [n for n in new_notices(session, before, 0.1) if "Rival test" in n], 3)
        if text["kind"] != "hitOnPlayer":
            raise Failure("another player's blow on the local player shows as %r" % text)
        result.append("a player's blow: %s and %r" % (text["kind"], told[0]))
    finally:
        feed(session, "SMSG_PVP_MAP_MODE", {"status": 0})
        channel(me["id"], 0)
        press(session, "Shift")
        if session.read("playerMenu()")["open"]:
            session.tap_control("closePlayerMenu")
        remove_fakes(session)
    if session.read("state()")["pvpSign"]:
        raise Failure("the PvP sign stays after the channel went back to 0: %r" % session.read("state()")["pvpSign"])
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    return "; ".join(result)


def step_pvp_channel(session, args):
    """Against the real server, without any PvP map: tmwAthena lets every player join PvP channel 1 with @pvp
    (GM level 0; refused again for 5 s after, player_pvp_time), and two players of the same channel may attack
    each other (pc_iskiller) where the map has no "nopvp" flag. Both players type it; the server tells the main
    player the other's channel and its own (SMSG_PVP_SET); its player menu on the other then offers "Attack",
    and the attack reaches the other as real blows, told to it by name. Both leave the channel again."""
    other = second_player(args)
    for player in (session, other):
        clear_windows(player)
        close_chat(player)
    them = other.read("player()")
    found = session.until("the second player in view", lambda: being(session, them["name"]), 6)
    walk_next_to(session, found, reach=2)
    channel = lambda: (being(session, them["name"]) or {}).get("pvpChannel", 0)
    mine = lambda: session.read("player()").get("pvpChannel", 0)
    joined = []
    try:
        for player in (session, other):
            send_chat(player, "@pvp")
            joined.append(player)
            typed = time.time()
            close_chat(player)
        session.until("the server to tell both channels", lambda: channel() == 1 and mine() == 1, 6)
        sign = session.until("the PvP sign on the player card", lambda: session.read("state()")["pvpSign"], 3)
        if sign["label"] != session.read("text('pvp.signChannel', {channel: 1})"):
            raise Failure("in PvP channel 1 the PvP sign says %r" % sign)
        second = being(session, them["name"])
        tap_being(session, second["id"], lambda: session.read("playerMenu()")["open"], "the player menu on the other")
        if not session.read("playerMenu()")["attack"]:
            raise Failure("both in PvP channel 1, the player menu offers no Attack")
        fact = session.read("text('pvp.fact', {channel: 1})")
        if fact not in session.read("playerMenu()")["facts"]:
            raise Failure("the player menu of a player in PvP channel 1 says %r, without %r"
                          % (session.read("playerMenu()")["facts"], fact))
        session.tap_control("playerMenuAttack")
        told = session.read("text('combat.attackedBy', %s)" % json.dumps({"name": session.read("player()")["name"]}))
        other.until("the other player to be told who attacks it", lambda: told in other.read("notices()"), 8)
        press(session, "Shift")
        result = "both typed @pvp; the menu offered Attack; the other was told %r" % told
    finally:
        press(session, "Shift")
        if session.read("playerMenu()")["open"]:
            session.tap_control("closePlayerMenu")
        if joined:
            session.wait(max(0.0, 5.5 - (time.time() - typed)))   # the server refuses @pvp again for 5 s (player_pvp_time)
            for player in joined:
                send_chat(player, "@pvp")
                close_chat(player)
    session.until("both to leave the channel", lambda: channel() == 0 and mine() == 0, 6)
    session.until("the PvP sign to go", lambda: not session.read("state()")["pvpSign"], 3)
    return result + "; the PvP sign showed meanwhile; both left it again"


FAKE_ITEM = 0x7ffffff3              # a floor item's block id that no floor item of the server has


def hover(session, point):
    """Rests the mouse on a point of the screen, as a computer's pointer would (see Session.desktop)."""
    if not point:
        raise Failure("nothing to rest the pointer on: the point is not on screen")
    session.cdp.call("Input.dispatchMouseEvent", type="mouseMoved", x=point["x"], y=point["y"], button="none",
                     buttons=0)


def free_tiles(session, me, count, apart=2):
    """`count` walkable tiles around the player, `apart` tiles from it and from each other, and two or more
    from every being in view: a tap meant for a fake being put beside an NPC could open the NPC's dialog."""
    found = []
    taken = [(b["x"], b["y"]) for b in session.read("beings()")]
    for radius in (apart, apart + 1, apart + 2):
        for dx in range(-radius, radius + 1):
            for dy in (-radius, radius) if abs(dx) != radius else range(-radius, radius + 1):
                tile = (me["x"] + dx, me["y"] + dy)
                if all(max(abs(tile[0] - x), abs(tile[1] - y)) >= apart for x, y in found) \
                        and all(max(abs(tile[0] - x), abs(tile[1] - y)) >= 2 for x, y in taken) \
                        and session.read("walkable(%d, %d)" % tile):
                    found.append(tile)
                    if len(found) == count:
                        return found
    raise Skip("no %d walkable tiles near the player for the fake beings" % count)


def ask_for_floor_item(session, block_id, item, tile):
    """Puts a fake floor item on a tile beside the player and taps it, until the client asks the server for it."""
    feed(session, "SMSG_ITEM_VISIBLE", {"block id": block_id, "name id": item, "x": tile[0], "y": tile[1], "amount": 1})
    before = session.read("packetsSent()").get("CMSG_ITEM_PICKUP", 0)
    session.wait(0.3)
    session.tap(session.read("tilePoint(%d, %d)" % tile))
    session.until("the tap on the floor item to ask for it",
                  lambda: session.read("packetsSent()").get("CMSG_ITEM_PICKUP", 0) > before, 3)


def pick_up_answers(session, me, near, item, entry, index):
    """The server sends the same refusal for what is no pick-up (a script's getitem, a monster's drop given straight
    to the bag, storage), and never says which item. A pick-up it granted (its answer: the local player's pick-up
    action on that floor item) leaves no item to name in a later refusal; with two different items asked for and
    not answered, a refusal names neither."""
    ask_for_floor_item(session, FAKE_ITEM, item, near)
    feed(session, "SMSG_BEING_ACTION", {"src id": me["id"], "dst id": FAKE_ITEM, "damage": 0, "damage type": 1})
    feed(session, "SMSG_ITEM_REMOVE", {"block id": FAKE_ITEM})
    later = feed_for_notice(session, "a refusal after a granted pick-up", "SMSG_PLAYER_INVENTORY_ADD", {"pickup fail": 2})
    if entry["n"] in later:
        raise Failure("a refusal after the pick-up was granted names its item: %r" % later)
    other = next(((int(i), e) for i, e in sorted(index.items(), key=lambda p: int(p[0]))
                  if e.get("n") and e["n"] != entry["n"]), None)
    second = next(((me["x"] + dx, me["y"] + dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1))
                   if (me["x"] + dx, me["y"] + dy) != near and session.read("walkable(%d, %d)" % (me["x"] + dx, me["y"] + dy))), None)
    if not other or not second:
        return "a granted pick-up names nothing later: %r (SKIP two at once: no second item or tile)" % later
    ask_for_floor_item(session, FAKE_ITEM, item, near)
    ask_for_floor_item(session, FAKE_ITEM + 1, other[0], second)
    both = feed_for_notice(session, "a refusal with two pick-ups asked", "SMSG_PLAYER_INVENTORY_ADD", {"pickup fail": 2})
    if entry["n"] in both or other[1]["n"] in both:
        raise Failure("with two different pick-ups unanswered a refusal names one: %r" % both)
    return "a granted pick-up names nothing later (%r); two asked at once, neither named (%r)" % (later, both)


def hover_under_window(session, me, card):
    """A window opened by key over the resting pointer (F1, the keys window): the hover card goes at once and does
    not come back while the window covers the pointer, though the being still stands under it. The fake player
    is moved to a tile the window covers; the pointer rests on it, then F1."""
    press(session, "F1")
    box = session.until("the keys window", lambda: session.read("controlBox('keysWindow')"), 3)
    press(session, "Escape")
    session.until("the keys window to close", lambda: not session.read("windows()")["keys"], 3)
    covered = None
    for dy in range(0, 9):
        for dx in (0, 1, -1, 2, -2, 3, -3):
            tile = (me["x"] + dx, me["y"] + dy)
            point = session.read("tilePoint(%d, %d)" % tile)
            if point and session.read("walkable(%d, %d)" % tile) and tile != (me["x"], me["y"]) and \
                    box["x"] + 20 < point["x"] < box["x"] + box["width"] - 20 and \
                    box["y"] + 40 < point["y"] - 14 < box["y"] + box["height"] - 20:
                covered = tile
                break
        if covered:
            break
    if not covered:
        return "SKIP a window over the pointer: no walkable tile under the keys window"
    add_fake_player(session, covered[0], covered[1], "Hover test", look={"base level": 7})
    session.wait(0.4)
    hover(session, session.read("beingPoint(%d)" % FAKE_PLAYER))
    session.until("the hover card over the player under where the window will open", lambda: card()["open"], 3)
    press(session, "F1")
    try:
        session.until("the keys window", lambda: session.read("windows()")["keys"], 3)
        session.until("the hover card to go once a window covers the pointer", lambda: not card()["open"], 1.5, step=0.1)
        session.wait(0.5)
        if card()["open"]:
            raise Failure("the hover card came back over the keys window from where the pointer rested: %r" % card())
    finally:
        press(session, "Escape")
    return "a window opened by key over the pointer put the card away"


def step_hover_card(session, args):
    """On a computer, resting the pointer on something shows the hover card, as the Mana client's being popup
    (gui/beingpopup.cpp, Viewport::mouseMoved): a player's name, party and level (above 1), a monster's name, a
    floor item's name with its amount; nothing over the bare ground. On a phone no card ever shows: the player
    menu carries the player's level and party under its name, and a pick-up the server refuses names the item.
    The beings, the party (SMSG_PLAYER_GUILD_PARTY_INFO) and the refusal are fed as the server's packets."""
    clear_windows(session)
    close_chat(session)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    me = session.read("player()")
    (px, py), (mx, my), (ix, iy) = free_tiles(session, me, 3)
    index = item_index(session)
    item, entry = next((int(i), e) for i, e in sorted(index.items(), key=lambda p: int(p[0])) if e.get("n"))
    party = "Hover party"
    result = []
    try:
        add_fake_player(session, px, py, "Hover test", look={"base level": 7})
        feed(session, "SMSG_PLAYER_GUILD_PARTY_INFO", {"block id": FAKE_PLAYER, "party name": party})
        feed(session, "SMSG_BEING_VISIBLE", {"block id": FAKE_MONSTER, "species": FAKE_MONSTER_SPECIES, "speed": 150,
                                             "pos": pos1(mx, my), "hp": 50, "max hp": 50})
        feed(session, "SMSG_ITEM_VISIBLE", {"block id": FAKE_ITEM, "name id": item, "x": ix, "y": iy, "amount": 3})
        session.until("the fake beings to be in view", lambda: {FAKE_MONSTER, FAKE_PLAYER} <= {
            b["id"] for b in session.read("beings()")}, 3)
        monster = next(b for b in session.read("beings()") if b["id"] == FAKE_MONSTER)
        card = lambda: session.read("hoverCard()")
        session.desktop(True)
        try:
            session.wait(0.5)
            hover(session, session.read("beingPoint(%d)" % FAKE_PLAYER))
            shown = session.until("the hover card over a player", lambda: card()["open"] and card(), 3)["lines"]
            wanted = ["Hover test", session.read("text('hover.party', %s)" % json.dumps({"party": party})),
                      session.read("text('hover.level', {level: 7})")]
            if shown != wanted:
                raise Failure("the hover card over a player says %r, not %r" % (shown, wanted))
            result.append("player: %s" % " / ".join(shown))
            if args.screenshots:
                args.screenshots.mkdir(parents=True, exist_ok=True)
                session.screenshot(args.screenshots / "hover-card.png")
            hover(session, session.read("beingPoint(%d)" % FAKE_MONSTER))
            shown = session.until("the hover card over a monster",
                                  lambda: card()["open"] and card()["lines"] != wanted and card(), 3)["lines"]
            if shown != [monster["name"]]:
                raise Failure("the hover card over a monster says %r, not its name %r" % (shown, monster["name"]))
            result.append("monster: %s" % shown[0])
            hover(session, session.read("tilePoint(%d, %d)" % (ix, iy)))
            wanted = ["%s x3" % entry["n"]]
            shown = session.until("the hover card over a floor item",
                                  lambda: card()["open"] and card()["lines"] == wanted and card(), 3)["lines"]
            result.append("floor item: %s" % shown[0])
            others = session.read("beings()")
            far = next((me["x"] + dx, me["y"] + dy) for dx, dy in ((0, -4), (0, 4), (-4, 0), (4, 0), (-5, -5), (5, 5), (-5, 5), (5, -5))
                       if session.read("walkable(%d, %d)" % (me["x"] + dx, me["y"] + dy))
                       and not any(abs(b["x"] - me["x"] - dx) <= 1 and -1 <= b["y"] - me["y"] - dy <= 2 for b in others))
            hover(session, session.read("tilePoint(%d, %d)" % far))
            session.until("the hover card to go over the bare ground", lambda: not card()["open"], 3)
            hover(session, session.read("beingPoint(%d)" % FAKE_PLAYER))
            session.until("the hover card over the player again", lambda: card()["open"], 3)
            hover(session, session.read("controlPoint('status')"))
            session.until("the hover card to go once the pointer leaves the map", lambda: not card()["open"], 3)
            result.append(hover_under_window(session, me, card))
            # A touch (a laptop with a touch screen) means the mouse is not being used: the card does not come
            # back from where the mouse's pointer last rested.
            hover(session, session.read("beingPoint(%d)" % FAKE_PLAYER))
            session.until("the hover card over the player before a touch", lambda: card()["open"], 3)
            session.js("document.body.dispatchEvent(new PointerEvent('pointerdown', {pointerType: 'touch', bubbles: true, "
                       "clientX: 2, clientY: 2})); document.body.dispatchEvent(new PointerEvent('pointerup', "
                       "{pointerType: 'touch', bubbles: true, clientX: 2, clientY: 2}))")
            session.wait(0.6)
            if card()["open"]:
                raise Failure("after a touch the hover card came back where the mouse had rested: %r" % card())
            result.append("a touch put the card away until the mouse moves")
        finally:
            session.desktop(False)
        # A phone: a tap opens the player menu, which says the same facts under the name; no hover card.
        tap_being(session, FAKE_PLAYER, lambda: session.read("playerMenu()")["open"], "the player menu")
        menu = session.read("playerMenu()")
        level = session.read("text('hover.level', {level: 7})")
        if level not in (menu.get("facts") or "") or party not in (menu.get("facts") or ""):
            raise Failure("the player menu says %r under the name, not its level and party" % menu.get("facts"))
        if card()["open"]:
            raise Failure("a tap brought up the hover card: %r" % card())
        session.tap_control("closePlayerMenu")
        result.append("phone menu: %s" % menu["facts"])
        # A double tap on a player: the second tap must not land on a button of the menu that the first one opened
        # under the finger. The menu takes no tap for a moment after it opens, as the trade window takes no key.
        session.wait(0.4)
        session.tap(session.read("beingPoint(%d)" % FAKE_PLAYER))
        session.until("the player menu", lambda: session.read("playerMenu()")["open"], 2, step=0.02)
        session.tap_control("playerMenuIgnore")
        hit = session.read("playerMenu()")
        if hit["ignored"]:
            session.wait(PLAYER_MENU_DEAF_S)
            if session.read("playerMenu()")["open"]:
                session.tap_control("playerMenuIgnore")      # the fake name must not stay ignored on this device
        session.wait(PLAYER_MENU_DEAF_S)
        if session.read("playerMenu()")["open"]:
            session.tap_control("closePlayerMenu")
        if hit["ignored"] or not hit["open"]:
            raise Failure("a tap right after the player menu opened pressed its button: %r" % hit)
        result.append("a second tap right after the menu opened pressed nothing")
    finally:
        remove_fakes(session)
        feed(session, "SMSG_ITEM_REMOVE", {"block id": FAKE_ITEM})
    # A floor item next to the player, tapped: the server refuses it (fed), and the notice names it.
    me = session.read("player()")
    near = next(((me["x"] + dx, me["y"] + dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
                 if session.read("walkable(%d, %d)" % (me["x"] + dx, me["y"] + dy))), None)
    if near:
        feed(session, "SMSG_ITEM_VISIBLE", {"block id": FAKE_ITEM, "name id": item, "x": near[0], "y": near[1], "amount": 1})
        try:
            before = session.read("packetsSent()").get("CMSG_ITEM_PICKUP", 0)
            session.wait(0.3)
            session.tap(session.read("tilePoint(%d, %d)" % near))
            session.until("the tap on the floor item to ask for it",
                          lambda: session.read("packetsSent()").get("CMSG_ITEM_PICKUP", 0) > before, 3)
            told = feed_for_notice(session, "the refusal of the pick-up", "SMSG_PLAYER_INVENTORY_ADD", {"pickup fail": 2})
            if entry["n"] not in told:
                raise Failure("the refused pick-up says %r, without the item's name %r" % (told, entry["n"]))
            result.append("refused pick-up: %s" % told)
            result.append(pick_up_answers(session, me, near, item, entry, index))
        finally:
            for floor_item in (FAKE_ITEM, FAKE_ITEM + 1):
                feed(session, "SMSG_ITEM_REMOVE", {"block id": floor_item})
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    return "; ".join(result)


def step_damage_text(session, args):
    """The floating text of a blow tells apart, as the Mana client does (being.cpp, takeDamage; the colors of
    userpalette.cpp): the local player's hit on a monster, another player's, a hit on a player, a critical, the
    local player's miss, another's miss and a dodge. A monster and a player that only this client sees are put
    next to the local player and the blows are fed as the server's SMSG_BEING_ACTION."""
    me = session.read("player()")
    x, y = me["x"], me["y"]
    try:
        feed(session, "SMSG_BEING_VISIBLE", {"block id": FAKE_MONSTER, "species": FAKE_MONSTER_SPECIES, "speed": 150,
                                             "pos": pos1(x + 1, y), "hp": 50, "max hp": 50})
        add_fake_player(session, x - 1, y, "Hitter test")
        session.until("the fake beings to be in view", lambda: {FAKE_MONSTER, FAKE_PLAYER} <= {
            b["id"] for b in session.read("beings()")}, 3)
        blows = [("hitByLocalPlayer", me["id"], FAKE_MONSTER, 5, 0), ("hitByOther", FAKE_PLAYER, FAKE_MONSTER, 6, 0),
                 ("hitOnPlayer", FAKE_MONSTER, me["id"], 7, 0), ("critical", me["id"], FAKE_MONSTER, 9, 10),
                 ("missByLocalPlayer", me["id"], FAKE_MONSTER, 0, 0), ("miss", FAKE_MONSTER, FAKE_PLAYER, 0, 0),
                 ("dodge", FAKE_MONSTER, me["id"], 0, 11)]
        seen = {}
        for kind, source, struck, damage, damage_type in blows:
            feed(session, "SMSG_BEING_ACTION", {"src id": source, "dst id": struck, "damage": damage,
                                                "damage type": damage_type})
            shown = session.read("floatingTexts()")
            if not shown:
                raise Failure("no floating text after a blow of kind %s" % kind)
            last = shown[-1]
            if last["kind"] != kind:
                raise Failure("a blow meant as %s shows as %s (%r)" % (kind, last["kind"], last))
            seen[kind] = last
            session.wait(0.15)
        colors = {kind: seen[kind]["color"] for kind in seen}
        apart = [k for k in ("hitByLocalPlayer", "hitByOther", "hitOnPlayer", "critical", "missByLocalPlayer", "miss")]
        if len({colors[k] for k in apart}) != len(apart):
            raise Failure("two kinds share a color: %s" % colors)
        if seen["dodge"]["text"] == seen["miss"]["text"] or seen["miss"]["text"].isdigit():
            raise Failure("a dodge and a miss read %r and %r" % (seen["dodge"]["text"], seen["miss"]["text"]))
    finally:
        remove_fakes(session)
    return ", ".join("%s %s %s" % (k, seen[k]["text"], colors[k]) for k in seen)


def step_administrator_name(session, args):
    """An administrator's name shows in green: the player packets carry its GM level ("gm bits": tmwAthena sends a
    client of version 8 the public GM level, 0 for a player, and an older client 0x80 for a level of 60 or of 99
    and above). Green follows the server's own rule for old clients: 60, or 99 and above; the lower levels it may
    show (1, and the multiples of 10 below 99 but 60) are players' names. A player that only this client sees is announced with each
    value."""
    me = session.read("player()")
    seen = {}
    levels = (99, 0, 0x80, 60, 1, 10, 20, 30, 40, 50, 70, 80, 90, 100)
    try:
        for gm in levels:
            green = gm == 60 or gm >= 99
            add_fake_player(session, me["x"] - 1, me["y"], "GM level test", gm=gm)
            drawn = lambda: next((b for b in session.read("beings()") if b["id"] == FAKE_PLAYER and b.get("nameColor")
                                  and b.get("gm") == green and b["nameBox"]), None)
            session.until("the name of the player with gm bits %d to be drawn" % gm, drawn, 3)
            session.frames(2)              # the color is the one of the last frame drawn: let one come after
            seen[gm] = drawn()["nameColor"]
    finally:
        remove_fakes(session)
    administrators = {seen[gm] for gm in levels if gm == 60 or gm >= 99}
    players = {seen[gm] for gm in levels if not (gm == 60 or gm >= 99)}
    if len(administrators) != 1 or len(players) != 1 or administrators == players:
        raise Failure("names by gm bits: %s; administrators (60, 99 and above) must share a color apart from the "
                      "others'" % seen)
    return "administrator (60, 99, 100, 0x80) %s; player (0, 1, 10 to 50, 70 to 90) %s" % (administrators.pop(), players.pop())


# --- theme ----------------------------------------------------------------------------------------------

# Roles every theme has (docs/theme.md): the neutral look must declare them in style.css.
THEME_ROLES = ("--page-background", "--surface", "--surface-raised", "--surface-input", "--overlay", "--text",
               "--text-muted", "--text-on-overlay", "--text-on-accent", "--accent", "--accent-strong",
               "--highlight", "--danger", "--success", "--warning", "--border", "--shadow", "--radius",
               "--font-ui", "--font-display", "--map-background", "--name-player")

# Runs in a tab opened with ?theme=none. Reads style.css's :root block (the defaults), the game's theme sheet
# (game.json's "style") and measures the main controls, including those of hidden screens: their computed
# colors exist while hidden.
NEUTRAL_PROBE = r"""(async () => {
  const css = await (await fetch('style.css', { cache: 'no-store' })).text();
  const block = (css.replace(/\/\*[\s\S]*?\*\//g, '').match(/:root\s*\{([\s\S]*?)\n\}/) || [])[1] || '';
  const defaults = {};
  for (const m of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) defaults[m[1]] = m[2].trim();
  const resolve = (value, depth = 0) => depth > 8 ? value
    : value.replace(/var\((--[\w-]+)\)/g, (_, name) => resolve(defaults[name] ?? '', depth + 1));
  const squash = (v) => v.replace(/\s+/g, '').toLowerCase();
  const root = getComputedStyle(document.documentElement);
  const changed = Object.keys(defaults).filter((name) => !name.startsWith('--safe-') && name !== '--cards-top'
    && squash(root.getPropertyValue(name)) !== squash(resolve(defaults[name])))
    .map((name) => `${name}: ${root.getPropertyValue(name).trim()} (default ${defaults[name]})`);
  const sheets = [...document.styleSheets].map((s) => s.href).filter((h) => h && !h.endsWith('/style.css'));
  // The game's colors: every color written in its theme sheet, as r,g,b (white and black are anyone's).
  const game = await (await fetch('game.json', { cache: 'no-store' })).json().catch(() => ({}));
  const gameSheet = game.style ? await (await fetch(`game/${game.style}`, { cache: 'no-store' })).text() : '';
  const probe = document.createElement('canvas').getContext('2d');
  const triplet = (text) => {
    let m = text.match(/^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)/);
    if (m) return [1, 2, 3].map((i) => Math.round(Number(m[i]) * 255)).join(',');
    probe.fillStyle = '#010203'; probe.fillStyle = text;
    const c = probe.fillStyle;
    if (c === '#010203' && !/^#010203$/i.test(text)) return null;
    m = c.match(/^#(..)(..)(..)$/);
    if (m) return [1, 2, 3].map((i) => parseInt(m[i], 16)).join(',');
    m = c.match(/rgba?\((\d+), (\d+), (\d+)/);
    return m ? `${m[1]},${m[2]},${m[3]}` : null;
  };
  const colorsIn = (text) => (text.match(/#[0-9a-f]{3,8}\b|(?:rgba?|hsla?|color)\([^)]*\)/gi) || []).map(triplet).filter(Boolean);
  const gameColors = new Set(colorsIn(gameSheet.replace(/\/\*[\s\S]*?\*\//g, '')).filter((c) => c !== '255,255,255' && c !== '0,0,0'));
  const controls = ['body', '#login-screen', '#login-form', '#login-form h1', '.tagline', '#login-form label', '#user',
    '#login-button', '#selection-form', '#selection-form button.secondary', '#creation-form', '#player-card',
    '#hp-fill', '#coins', '#minimap', '#open-chat', '#open-quests', '#action-attack', '#action-pick-up', '#chat-history',
    '#chat-form input', '#dialog', '#dialog-speaker', '#dialog-buttons', '#bag', '.item-slot', '#status', '#overlay',
    '#trade', '#shop'];
  const found = [];
  for (const selector of controls) {
    const element = document.querySelector(selector);
    if (!element) continue;
    const style = getComputedStyle(element);
    for (const property of ['color', 'background-color', 'background-image', 'border-top-color', 'box-shadow']) {
      for (const c of colorsIn(style.getPropertyValue(property))) {
        if (gameColors.has(c)) found.push(`${selector} ${property} ${c}`);
      }
    }
  }
  // Contrast: text against what is behind it, its translucent layers composited down to the page background.
  const rgba = (text) => {
    let m = text.match(/^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.]+))?\)/);
    if (m) return [Number(m[1]) * 255, Number(m[2]) * 255, Number(m[3]) * 255, m[4] === undefined ? 1 : Number(m[4])];
    m = text.match(/rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)/);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])] : [0, 0, 0, 0];
  };
  const over = (top, below) => [0, 1, 2].map((i) => top[i] * top[3] + below[i] * (1 - top[3])).concat(1);
  const backdrop = (element) => {
    const layers = [];
    for (let e = element; e; e = e.parentElement) {
      const c = rgba(getComputedStyle(e).backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] >= 1) break;
    }
    let color = rgba(getComputedStyle(document.documentElement).backgroundColor);
    if (color[3] < 1) color = [255, 255, 255, 1];
    for (const layer of layers.reverse()) color = over(layer, color);
    return color;
  };
  const luminance = (c) => {
    const [r, g, b] = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const pairs = ['#login-form h1', '.tagline', '#login-form label', '#user', '#login-button', '#login-status.error',
    '#selection-form h1', '#selection-form button.secondary', '#selection-status.error', '#creation-form h1',
    '#player-name', '#coins', '#hp-text', '#open-chat', '#open-quests', '#action-attack', '#action-pick-up',
    '#chat-form input', '#chat-send', '#dialog-speaker', '#dialog-text', '#bag-empty', '#bag-item-description',
    '.window h2', '#status-stat-points', '#overlay-text', '#overlay-button', '#close-bag'];
  const contrast = [];
  for (const selector of pairs) {
    const [base, kind] = selector.split('.error');
    const element = document.querySelector(base);
    if (!element) { contrast.push({ selector, missing: true }); continue; }
    const hadError = element.classList.contains('error');
    if (selector.endsWith('.error')) element.classList.add('error');
    const behind = backdrop(element);
    const text = over(rgba(getComputedStyle(element).color), behind);
    if (selector.endsWith('.error') && !hadError) element.classList.remove('error');
    const [hi, lo] = [luminance(text), luminance(behind)].sort((a, b) => b - a);
    contrast.push({ selector, ratio: Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100 });
  }
  // The ten text code colors, each as a run of a dialog's line is drawn: on the dialog's surface.
  for (let code = 0; code < 10; code++) {
    const run = document.createElement('span');
    run.className = `text-code-${code}`;
    document.querySelector('#dialog-text').append(run);
    const behind = backdrop(run);
    const text = over(rgba(getComputedStyle(run).color), behind);
    run.remove();
    const [hi, lo] = [luminance(text), luminance(behind)].sort((a, b) => b - a);
    contrast.push({ selector: `#dialog-text .text-code-${code}`, ratio: Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100 });
  }
  return { defaults: Object.keys(defaults), changed, sheets, gameColors: [...gameColors], found, contrast,
    hasTheme: typeof window.webClient.theme === 'function' };
})()"""


def step_neutral_look(session, args):
    """Without a game's theme the client keeps a neutral look of its own, and whole. A second tab opens the
    client with ?theme=none (the game's style sheet is not loaded; nothing is logged in): every theme variable
    has the default style.css declares, the roles of the theme contract are all there, no color written in the
    game's theme sheet shows in the main controls of any screen (measured while hidden too), and the text of
    each main control keeps a contrast of at least 4.5:1 with what is behind it (translucent layers over the
    map are measured over the page background), and so does a run of a dialog's line in each of the ten text
    code colors."""
    url = args.url + ("&" if "?" in args.url else "?") + "theme=none"
    other = Session(args.cdp_port, url)
    try:
        step_page(other, args)
        other.until("the game file read", lambda: other.js("!document.body.classList.contains('loading')"), 10)
        probe = other.js(NEUTRAL_PROBE)
    finally:
        other.close()
    problems = []
    if not probe["hasTheme"]:
        problems.append("the test API has no theme()")
    missing = [role for role in THEME_ROLES if role not in probe["defaults"]]
    if missing:
        problems.append("style.css declares no default for %s" % ", ".join(missing))
    if probe["sheets"]:
        problems.append("with ?theme=none other style sheets still load: %s" % probe["sheets"])
    if probe["changed"]:
        problems.append("variables away from their defaults: %s" % "; ".join(probe["changed"][:6]))
    if probe["found"]:
        problems.append("the game's colors show without its theme: %s" % "; ".join(probe["found"][:6]))
    low = [c for c in probe["contrast"] if c.get("missing") or c["ratio"] < 4.5]
    if low:
        problems.append("contrast under 4.5:1 or control missing: %s" % low)
    if problems:
        raise Failure("; ".join(problems))
    worst = min(probe["contrast"], key=lambda c: c["ratio"])
    return ("%d variables at their defaults, none of the theme's %d colors in the main controls, %d text "
            "contrasts from %.2f (%s) up" % (len(probe["defaults"]), len(probe["gameColors"]),
                                             len(probe["contrast"]), worst["ratio"], worst["selector"]))


def step_theme_canvas(session, args):
    """The map's drawing reads the theme: a theme variable changed while playing, as a game's style sheet that
    loads late would change it, changes what the canvas draws. A player that only this client sees stands next
    to the local player; its name is drawn in --name-player, and with that variable set to magenta the name's
    pixels on screen turn magenta. The variable is put back at the end."""
    me = session.read("player()")
    magenta = lambda pixels: sum(1 for r, g, b in pixels if r > 200 and g < 70 and b > 200)
    try:
        add_fake_player(session, me["x"] - 1, me["y"], "Theme test")
        named = lambda: next((b for b in session.read("beings()") if b["id"] == FAKE_PLAYER and b.get("nameBox")), None)
        before = session.until("the fake player's name to be drawn", named, 3)
        session.js("window.webClient.setThemeVariable('--name-player', '#ff00ff')")
        session.until("the theme to read the new name color", lambda: session.read("theme()")["namePlayer"] == "#ff00ff", 3)
        drawn = session.until("the name drawn in the new color", lambda: (named() or {}).get("nameColor") == "#ff00ff" and named(), 3)
        box = drawn["nameBox"]
        seen = magenta(session.pixels(box["x"], box["y"], max(1, box["width"]), max(1, box["height"])))
        if seen < 10:
            raise Failure("the name's color changed to %r in the test API but only %d magenta pixels show where it "
                          "is drawn" % (drawn["nameColor"], seen))
    finally:
        session.js("window.webClient.setThemeVariable && window.webClient.setThemeVariable('--name-player', null)")
    try:
        back = session.until("the name color to come back", lambda: (named() or {}).get("nameColor") == before["nameColor"]
                             and named(), 3)
        box = back["nameBox"]
        left = magenta(session.pixels(box["x"], box["y"], max(1, box["width"]), max(1, box["height"])))
    finally:
        remove_fakes(session)
    if left:
        raise Failure("%d magenta pixels are left after the variable was put back" % left)
    return "a player's name drawn in %s, then %d magenta pixels with --name-player set to #ff00ff, then %s again" % (
        before["nameColor"], seen, back["nameColor"])


REPLACED_DIRECTIONS = {"": "all", "down": "down", "downall": "down", "up": "up", "upall": "up", "left": "left",
                       "right": "right"}
PROTOCOL_DIRECTIONS = {"down": 0, "left": 2, "up": 4, "right": 6}     # tmwa's DIR: S, W, N, E


def hair_shown(replacements, hair_style, facing):
    """The hair a piece's <replace> list leaves a player with (as the item index gives it), facing one way: the
    Mana client's Being::updatePlayerSprites, for the hair only."""
    shown = -hair_style
    for sprite, direction, items in replacements:
        if sprite not in ("hair", "") or REPLACED_DIRECTIONS.get(direction) not in ("all", facing):
            continue
        if not items:
            shown = 0
        for source, target in items:
            if not source or shown == source:
                shown = target
    return shown


def step_replacements(session, args):
    """A worn piece can hide or change another (<replace> in the item's XML; the Mana client's
    updatePlayerSprites): a hat over a hair style that changes it, and differently by the direction faced. A
    player that only this client sees wears a hat of the item index whose replacements change the hair one way
    in every direction and another way in some; what each slot shows is compared with those replacements."""
    index = item_index(session)
    with_hair = {}
    for item, entry in index.items():
        hair = [r for r in entry.get("r", []) if r[0] == "hair"]
        if any(r[1] == "" and any(s for s, _ in r[2]) for r in hair) and any(r[1] for r in hair):
            with_hair[int(item)] = hair
    if not with_hair:
        raise Skip("the item index has no piece that changes the hair by direction (a file server started "
                   "before the index carried replacements: restart the file server)")
    hat = min(with_hair)
    replacements = with_hair[hat]
    # A hair style changed in every direction, and one changed only facing some ways.
    everywhere = next(-s for s, _ in next(r for r in replacements if r[1] == "")[2] if s)
    by_direction = next((-s for r in replacements if r[1] for s, _ in r[2]
                         if s and len({hair_shown(replacements, -s, f) for f in PROTOCOL_DIRECTIONS}) > 1), None)
    me = session.read("player()")
    checked = []
    try:
        for hair_style in [everywhere] + ([by_direction] if by_direction else []):
            for facing, code in PROTOCOL_DIRECTIONS.items():
                add_fake_player(session, me["x"] - 1, me["y"], "Hat test", direction=code,
                                look={"hair style": hair_style, "head top": hat})
                expected = hair_shown(replacements, hair_style, facing)
                entry = session.until("the hat %d over hair style %d facing %s" % (hat, hair_style, facing), lambda: next(
                    (b for b in session.read("beings()") if b["id"] == FAKE_PLAYER and b.get("dir") == facing
                     and b.get("shown", {}).get("hat") == hat), None), 3)
                if entry["shown"].get("head", 0) != expected:
                    raise Failure("hair style %d under hat %d facing %s shows %r, not %r"
                                  % (hair_style, hat, facing, entry["shown"].get("head"), expected))
                checked.append("%d %s->%d" % (hair_style, facing, -expected))
        add_fake_player(session, me["x"] - 1, me["y"], "Hat test", look={"hair style": everywhere})
        bare = session.until("the hair without the hat", lambda: next(
            (b for b in session.read("beings()") if b["id"] == FAKE_PLAYER and "hat" not in b.get("shown", {})), None), 3)
        if bare["shown"].get("head") != -everywhere:
            raise Failure("without the hat, hair style %d shows %r" % (everywhere, bare["shown"].get("head")))
        session.until("the bare player to be drawn with body and head", lambda: next(
            (b for b in session.read("beings()") if b["id"] == FAKE_PLAYER and b["sprites"] >= 2), None), 5)
    finally:
        remove_fakes(session)
    return "hat %d: %s; without it the hair stays" % (hat, ", ".join(checked))


CLIENT_DIRECTIONS = {"down": 1, "left": 2, "up": 4, "right": 8}     # the bits of CMSG_PLAYER_CHANGE_DIR


def step_turning(session, args):
    """Turning without walking: Alt + an arrow faces the local player that way and sends CMSG_PLAYER_CHANGE_DIR
    (the Mana client's Alt + arrow); the client takes that chord from the browser, whose own Alt + Left and Right
    go back and forward in the history. The other player sees the turn (SMSG_BEING_CHANGE_DIRECTION, which the
    server sends the players around); without a second player that packet is fed for a player only this client
    sees."""
    clear_windows(session)
    close_chat(session)
    session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
    other = args.second
    me = session.read("player()")
    start = (me["x"], me["y"])
    if other:
        close_chat(other)
    result = []
    order = ["left", "up", "right", "down"]
    if me.get("dir") in order:      # never first the way it already faces: that turn sends nothing
        at = order.index(me["dir"]) + 1
        order = order[at:] + order[:at]
    for facing in order:
        sent_before = sent(session, "CMSG_PLAYER_CHANGE_DIR")
        key = "Arrow" + facing.capitalize()
        session.key(key, True, MODIFIERS["Alt"])
        session.key(key, False, MODIFIERS["Alt"])
        session.until("Alt + %s to face the player %s" % (key, facing), lambda: session.read("player()")["dir"] == facing, 3)
        if sent(session, "CMSG_PLAYER_CHANGE_DIR") != sent_before + 1:
            raise Failure("Alt + %s sent %d turns" % (key, sent(session, "CMSG_PLAYER_CHANGE_DIR") - sent_before))
        if other:
            other.until("the other player to see the turn %s" % facing, lambda: next(
                (b for b in other.read("beings()") if b["name"] == me["name"] and b.get("dir") == facing), None), 4)
        session.wait(0.4)
    session.wait(0.6)
    if (lambda p: (p["x"], p["y"]) != start or p["moving"])(session.read("player()")):
        raise Failure("Alt + the arrows moved the player from %s to %s" % (start, position(session)))
    if not cancels(session, "ArrowLeft", "ArrowLeft", altKey=True) or not cancels(session, "ArrowRight", "ArrowRight", altKey=True):
        raise Failure("the client left Alt + Left or Right to the browser (history back and forward)")
    if cancels(session, "ArrowLeft", "ArrowLeft", altKey=True, ctrlKey=True):
        raise Failure("the client took Ctrl + Alt + Left from the browser")
    result.append("Alt + each arrow turned the local player without moving it, sent one turn each%s, and the "
                  "browser did not get Alt + Left or Right" % (" and the other player saw each turn" if other else ""))
    if not other:
        add_fake_player(session, me["x"] - 1, me["y"], "Turning test")
        try:
            for facing, bits in CLIENT_DIRECTIONS.items():
                feed(session, "SMSG_BEING_CHANGE_DIRECTION", {"block id": FAKE_PLAYER, "client dir": bits})
                session.until("a player to turn %s" % facing, lambda: next(
                    (b for b in session.read("beings()") if b["id"] == FAKE_PLAYER and b.get("dir") == facing), None), 3)
        finally:
            remove_fakes(session)
        result.append("a player turned by the server's packet faced each way (fed: no second player)")
    return "; ".join(result)


def change_password_now(url, user, current, new):
    """Changes an account's password straight through the char server (CMSG_CHAR_PASSWORD_CHANGE), as the
    client does: only to put a bot account back after a failed step. Returns the server's status (1: done), -1
    when the login server refuses `current`, or -2 when neither the answer came nor the new password logs in."""
    with urllib.request.urlopen(urllib.parse.urljoin(url, "config.json"), timeout=5) as answer:
        config = json.load(answer)
    for _ in range(5):
        with socket.create_connection((config["gameHost"], config.get("gamePort", 6901)), timeout=10) as login:
            login_made()
            login.sendall(struct.pack("<HI24s24sB", 0x64, 8, user.encode(), current.encode(), 0))
            while True:
                packet, = struct.unpack("<H", read_exactly(login, 2))
                if packet != 0x63:
                    break
                length, = struct.unpack("<H", read_exactly(login, 2))
                read_exactly(login, length - 4)
            if packet == 0x6a:
                return -1
            if packet == 0x81:                           # one login every few seconds per address
                read_exactly(login, 1)
                time.sleep(6)
                continue
            if packet != 0x69:
                raise Failure("the login server did not take the account (answer 0x%04x)" % packet)
            length, = struct.unpack("<H", read_exactly(login, 2))
            body = read_exactly(login, length - 4)
            id1, account, id2 = struct.unpack_from("<III", body, 0)
            sex, ip, (port,) = body[42], socket.inet_ntoa(body[43:47]), struct.unpack_from("<H", body, 47)
            break
    else:
        raise Failure("the login server stayed busy while the test put the password back")
    with socket.create_connection((ip, port), timeout=10) as char:
        char.sendall(struct.pack("<HIIIHB", 0x65, account, id1, id2, 1, sex))
        read_exactly(char, 4)
        packet, = struct.unpack("<H", read_exactly(char, 2))
        if packet != 0x6b:
            raise Failure("the char server did not take the account (answer 0x%04x)" % packet)
        length, = struct.unpack("<H", read_exactly(char, 2))
        read_exactly(char, length - 4)
        char.sendall(struct.pack("<H24s24s", 0x61, current.encode(), new.encode()))
        try:
            packet, = struct.unpack("<H", read_exactly(char, 2))
        except socket.timeout:
            packet = None
        if packet is None:
            # The char server sends the answer to the first connection of the account it finds, which may be the
            # browser's: whether it changed is found out by logging in with the new password.
            time.sleep(6)
            try:
                return 1 if list_characters(url, user, new) is not None else -2
            except Failure:
                return -2
        if packet != 0x62:
            raise Failure("the char server answered 0x%04x to the password change" % packet)
        return read_exactly(char, 1)[0]


def password_box(session):
    return session.read("characterSelection()")["password"]


def ask_password_change(session, current, new, repeat, typed=False):
    """Types the three passwords in the character selection's password change and presses its button; returns
    the status line once the change is no longer under way. The passwords reach the page as secrets; with
    typed, the two new ones are typed into their fields as a keyboard would (so a field's own limit applies)."""
    for name, value in (("current", current), ("new", new), ("repeat", repeat)):
        session.hand_secret(name, value)
    if typed:
        session.js("window.webClient.setPasswordFields(%s, '', '')" % secret("current"))
        for control, value in (("passwordNew", new), ("passwordRepeat", repeat)):
            session.tap_control(control)
            session.type(value)
    else:
        session.js("window.webClient.setPasswordFields(%s, %s, %s)" % (secret("current"), secret("new"), secret("repeat")))
    session.tap_control("passwordConfirm")
    session.wait(0.3)

    def answered():
        screen = selection(session)
        box = screen["password"]
        if box["status"]["busy"]:
            return None
        if box["open"]:                # still open: what it says (a refusal)
            return box["status"] if box["status"]["text"] else None
        return screen["status"] if screen["status"]["text"] else None     # done: the screen's status line
    try:
        return session.until("the password change to answer", answered, 45)
    finally:
        login_made()                   # the client logs in by itself to find out what a lost answer left


# For step_cancelled_login: every WebSocket the page opens is listed (window.smokeSockets), and while
# window.smokeCorruptLogin is set, the next login request (CMSG_LOGIN_REGISTER, 0x0064, 55 bytes) goes out with
# one bit of its password flipped, so the server refuses it as a wrong password (when: window.smokeCorruptedAt).
WATCH_LOGINS = """(() => {
  const Real = window.WebSocket;
  window.smokeSockets = [];
  window.WebSocket = function (url, protocols) {
    const socket = protocols === undefined ? new Real(url) : new Real(url, protocols);
    window.smokeSockets.push({ url: String(url), at: performance.now() });
    const send = socket.send.bind(socket);
    socket.send = (data) => {
      const view = data instanceof ArrayBuffer ? new Uint8Array(data) : ArrayBuffer.isView(data)
        ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : null;
      if (window.smokeCorruptLogin && view && view.length === 55 && view[0] === 0x64 && view[1] === 0) {
        const bytes = view.slice();
        bytes[30] ^= 1;
        window.smokeCorruptLogin = false;
        window.smokeCorruptedAt = performance.now();
        return send(bytes);
      }
      return send(data);
    };
    return socket;
  };
  window.WebSocket.prototype = Real.prototype;
  Object.assign(window.WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
})();"""


def step_cancelled_login(session, args):
    """A login of the session waiting before it tries another password (6 s, the server's spacing of logins
    from one address) when the player goes back to the login screen: nothing more is sent, no connection is
    opened afterwards, and the login screen is free at once. The second account plays it in a tab of its own:
    a refused password change (a wrong current password) leaves its new password as an untested password, the game is
    entered, the connection lost, and the reconnection's first login goes out with its password spoiled
    (WATCH_LOGINS), so the client waits to try the untested one; then the test logs out."""
    if not args.second_user:
        raise Skip("no second player given (--second-user)")
    password = os.environ["SMOKE_SECOND_PASSWORD"]
    if not 8 <= len(password) <= 21 or not all(32 <= ord(c) <= 126 for c in password):
        raise Skip("SMOKE_SECOND_PASSWORD is not 8 to 21 printable ASCII characters")
    untested = password[:20] + "#c"               # never the account's: the change that names it is refused
    other = Session(args.cdp_port, args.url, WATCH_LOGINS)
    try:
        step_page(other, args)
        login_slot(session)
        log_in(other, args.second_user, password, args.second_character or args.second_user)
        name = other.read("player()")["name"]
        clear_windows(other)
        change_character(other)
        other.tap_control("selectionPassword")
        other.until("the password change to open", lambda: password_box(other)["open"], 3)
        said = ask_password_change(other, password + "?", untested, untested)
        if not said["error"]:
            raise Failure("a change with a wrong current password was not refused: %r" % said)
        other.tap_control("passwordCancel")
        enter_with(other, name)
        other.until("the map connection", lambda: other.read("state()")["connected"], 15)
        other.js("window.smokeCorruptLogin = true")
        other.js("window.webClient.dropConnection()")
        other.until("the reconnection's login to go out with its password spoiled",
                    lambda: other.js("window.smokeCorruptedAt !== undefined"), 15, step=0.1)
        other.wait(1.5)                  # refused by now: the client waits before it tries the untested one
        opened = other.js("window.smokeSockets.length")
        other.js("document.getElementById('log-out').click()")
        if not other.read("windows()")["login"] or other.read("loginStatus()")["busy"]:
            raise Failure("going back to the login screen did not free it at once: %r" % other.read("loginStatus()"))
        other.wait(8.0)                  # longer than the 6 s the login waited
        login_made()
        later = other.js("window.smokeSockets.length") - opened
        if later:
            raise Failure("after going back to the login screen the cancelled login still opened %d connection(s)"
                          % later)
        if not other.read("windows()")["login"] or other.read("windows()")["game"]:
            raise Failure("the cancelled login took the player away from the login screen: %r" % other.read("windows()"))
        if other.read("errors()"):
            raise Failure("JavaScript errors: %s" % "; ".join(other.read("errors()")[:3]))
        return "a reconnection waiting to try another password was cancelled by going back to the login " \
               "screen: the screen free at once, nothing opened in the next 8 s"
    finally:
        other.close()



# --- held connections ---------------------------------------------------------------------------------------
HOLD = 20.0                  # s a held handshake is kept back: longer than the 12 s a connection has to open
HELD_LOGIN_WITHIN = 10.0     # s a login may take with its char and its map connection held once each
ALL_HELD_FAIL = (11.5, 15.0) # s a login with every char handshake held must fail within (12 s and the login's part)


class HoldingStandIn:
    """For step_held_connections: a stand-in for the way to the file server, on a free local port in front of it. The page is opened
    through it, so every request of the page and every WebSocket it opens (to the file server's pass-through)
    go through it, and it passes each connection on as it is. While armed, it holds back the first WebSocket
    handshake for each destination (the /IP/port its path ends with) that arm() names: that handshake reaches
    the file server only HOLD seconds later, or at once when the browser gives the connection up, which is what
    a phone's held handshakes did at the bridge. What it saw: seen, [(destination, held)] in order."""

    def __init__(self, url):
        address = urllib.parse.urlparse(url)
        self.upstream = (address.hostname, address.port or 80)
        # On the file server's own address when it is one of this machine's: a browser in a container of its own
        # reaches the file server there but not this machine's 127.0.0.1. Else on 127.0.0.1.
        self.listener = socket.socket()
        try:
            self.listener.bind((address.hostname, 0))
        except OSError:
            self.listener.close()
            self.listener = socket.socket()
            self.listener.bind(("127.0.0.1", 0))
        self.listener.listen(64)
        host, port = self.listener.getsockname()[:2]
        self.url = "http://%s:%d%s" % (host, port, address.path or "/")
        self.lock = threading.Lock()
        self.which = None            # while armed: destination -> whether its first handshake is held
        self.held = set()            # the destinations held since armed
        self.every = False           # every handshake held, not only the first for each destination
        self.seen = []
        threading.Thread(target=self._accept, daemon=True).start()

    def arm(self, which, every=False):
        """Holds the first handshake for each destination `which` takes, or with every, all of them."""
        with self.lock:
            self.which, self.held, self.every = which, set(), every

    def disarm(self):
        with self.lock:
            self.which = None

    def close(self):
        self.disarm()
        try:
            self.listener.close()
        except OSError:
            pass

    def _accept(self):
        while True:
            try:
                client, _ = self.listener.accept()
            except OSError:
                return
            threading.Thread(target=self._pass, args=(client,), daemon=True).start()

    def _pass(self, client):
        upstream = None
        try:
            client.settimeout(30)
            head = b""
            while b"\r\n\r\n" not in head and len(head) < 65536:
                chunk = client.recv(65536)
                if not chunk:
                    break
                head += chunk
            if not head:
                return
            first = head.split(b"\r\n", 1)[0].decode("latin-1")
            destination = None
            if b"\r\nupgrade: websocket" in head.lower():
                found = re.search(r"(/[0-9.]+/[0-9]+) HTTP/", first)
                destination = found.group(1) if found else first
            held = False
            with self.lock:
                if destination and self.which and (self.every or destination not in self.held) \
                        and self.which(destination):
                    self.held.add(destination)
                    held = True
                if destination:
                    self.seen.append((destination, held))
            given_up = False
            if held:
                # A browser sends nothing more before the handshake is answered: what can come is its giving up.
                client.settimeout(None)
                if select.select([client], [], [], HOLD)[0]:
                    try:
                        given_up = not client.recv(4096)
                    except OSError:
                        given_up = True
            upstream = socket.create_connection(self.upstream, timeout=10)
            upstream.sendall(head)
            if given_up:
                return
            client.settimeout(None)
            upstream.settimeout(None)
            while True:
                ready, _, _ = select.select([client, upstream], [], [], 600)
                if not ready:
                    return
                for source in ready:
                    data = source.recv(65536)
                    if not data:
                        return
                    (upstream if source is client else client).sendall(data)
        except OSError:
            pass
        finally:
            for each in (client, upstream):
                if each is not None:
                    try:
                        each.close()
                    except OSError:
                        pass


def held_connections(session):
    """The test API's heldConnections(); a client without it fails here, in words."""
    if not session.js("typeof window.webClient.heldConnections === 'function'"):
        raise Failure("the client tells no held connections (the test API has no heldConnections())")
    return session.read("heldConnections()")


def step_held_connections(session, args):
    """Handshakes held on the way, as a phone's were: a connection that stays opening until the client gives it
    up, while the servers answer at once whatever reaches them. The second account, in a tab of its own, plays
    through a stand-in in front of the file server (HoldingStandIn) that holds the first handshake of a login's char
    connection and of its map connection for longer than a connection has to open (12 s): the client must give
    each up and open it again by itself, so the login reaches the game well within those 12 s, without an error
    and saying so in its log. Then the connection is lost and the reconnection's login connection is held: it
    comes back at its first attempt."""
    if not args.second_user:
        raise Skip("no second player given (--second-user)")
    password = os.environ["SMOKE_SECOND_PASSWORD"]
    stand_in = HoldingStandIn(args.url)
    other = None
    result = []
    try:
        other = Session(args.cdp_port, stand_in.url)
        step_page(other, args)
        config = json.loads(other.js("fetch('config.json', {cache: 'no-store'}).then((r) => r.text())"))
        login = "/%s/%d" % (config.get("gameHost") or "127.0.0.1", config.get("gamePort") or 6901)
        # The account and its character are made first if the world does not have them yet, with nothing held.
        login_slot(session)
        log_in(other, args.second_user, password, args.second_character or args.second_user)
        other.js("document.getElementById('log-out').click()")
        other.until("the login screen after logging out", lambda: other.read("windows()")["login"], 10)

        stand_in.arm(lambda destination: destination != login)
        seen = len(stand_in.seen)
        login_slot(session)
        started = time.time()
        submit_login(other, "login", args.second_user, password)
        other.until("the login with its char and map connections held to end",
                    lambda: in_game(other) or login_refused(other) or at_creation(other), 40)
        took = time.time() - started
        stand_in.disarm()
        if not in_game(other):
            raise Failure("with its char and map connections held, the login did not reach the game (%.1f s): %r"
                          % (took, other.read("loginStatus()")["text"]))
        if took > HELD_LOGIN_WITHIN:
            raise Failure("with its char and map connections held, the login took %.1f s (at most %.0f s)"
                          % (took, HELD_LOGIN_WITHIN))
        handshakes = stand_in.seen[seen:]
        opened = [destination for destination, held in handshakes if held]
        if len(opened) != 2 or any([d for d, _ in handshakes].count(d) < 2 for d in opened):
            raise Failure("the stand-in did not hold the char and the map connection once each and see each opened "
                          "again: %r" % handshakes)
        told = held_connections(other)
        if sorted(entry["connection"] for entry in told) != ["char", "map"]:
            raise Failure("the client tells these held connections: %r (one char and one map)" % told)
        other.wait(1.0)
        if not other.read("state()")["connected"] or other.read("errors()"):
            raise Failure("after the held connections the game is not connected, or has errors: %r"
                          % other.read("errors()"))
        result.append("a login whose char and map handshakes were held for %.0f s reached the game in %.1f s, "
                      "each connection opened again after %s ms" % (HOLD, took, "/".join(str(e["after"]) for e in told)))

        # The reconnection takes the same way: its login connection held.
        other.until("the player to stand still", lambda: not other.read("player()")["moving"], 6)
        login_slot(session)
        stand_in.arm(lambda destination: destination == login)
        started = time.time()
        other.js("window.webClient.dropConnection()")
        other.until("the client to notice the lost connection", lambda: connection(other)["status"] != "connected",
                    5, step=0.05)
        attempts = back_in_game(other, "with the reconnection's login connection held")
        took = time.time() - started
        stand_in.disarm()
        if not any(held for destination, held in stand_in.seen if destination == login):
            raise Failure("the stand-in never held the reconnection's login connection: %r" % stand_in.seen[-6:])
        if attempts != 1:
            raise Failure("with its login connection held, the reconnection came back at attempt %d, not the first"
                          % attempts)
        if [e["connection"] for e in held_connections(other)][len(told):] != ["login"]:
            raise Failure("the client tells these held connections after the reconnection: %r"
                          % held_connections(other)[len(told):])
        plays_again(other, "after a reconnection with its login connection held")
        result.append("a reconnection whose login handshake was held came back at its first attempt in %.1f s"
                      % took)

        # Every handshake to the char server held: one connection opened again, and the error in words when the
        # time a connection has to open is up; no endless opening again.
        other.js("document.getElementById('log-out').click()")
        other.until("the login screen after logging out", lambda: other.read("windows()")["login"], 10)
        char = next((destination for destination, held in stand_in.seen[seen:] if held), None)
        before = len(held_connections(other))
        login_slot(session)
        stand_in.arm(lambda destination: destination == char, every=True)
        started = time.time()
        submit_login(other, "login", args.second_user, password)
        other.until("the login with every char handshake held to fail", lambda: login_refused(other) or in_game(other),
                    HOLD + 10)
        took = time.time() - started
        stand_in.disarm()
        if in_game(other):
            raise Failure("with every char handshake held the login reached the game")
        told = [e["connection"] for e in held_connections(other)][before:]
        words = other.read("loginStatus()")["text"]
        if not ALL_HELD_FAIL[0] <= took <= ALL_HELD_FAIL[1]:
            raise Failure("with every char handshake held the login failed after %.1f s (%r), not at about 12 s"
                          % (took, words))
        if told != ["char"]:
            raise Failure("with every char handshake held the client told these held connections: %r (one char)" % told)
        if not words:
            raise Failure("with every char handshake held the login failed without words")
        result.append("with every char handshake held: one opened again, and %r after %.1f s" % (words, took))
        return "; ".join(result)
    finally:
        stand_in.close()
        if other:
            other.close()

def step_password_change(session, args):
    """Changing the password, from the character selection (the Mana client has it there too): the current
    password and the new one twice, with the rules of a new account, refused on the screen when they do not
    hold and told in words when the server says no (a wrong current password), also with a stray answer waiting
    on the connection. The change is made with its answer lost (fed through the test API): the client must find
    out by logging in that it was made, keep the new password and say so; the game is entered and the connection
    lost, and the reconnection must come back with the new password, kept in memory. A change whose request is
    lost must be told as not made; one cut off with no way to log in (connections blocked), as not known. That
    request is then made late (by the test, through the char server): the next login must find the session's
    password refused, log in with the new one, kept as untested, and say "the new one". Then the password is
    changed back with an answer, and a further change is refused (a wrong current password); the test changes
    it behind the client's back to the one before, as if that answer had been another tab's, and the
    reconnection must fall back on the previous password, which the refused change did not drop, and say so.
    Last it is changed back again, so the bot account ends as it began; a failure in between says which
    password the account was left with, after trying to put it back through the char server."""
    user, original = args.user, os.environ["SMOKE_PASSWORD"]
    # The change back must pass the new-password rules, and the probe original + "?" must still fit the
    # 24-byte field with its NUL (a 23-character password would fill it, and the server would read 23 of 24).
    if not 8 <= len(original) <= 22 or not all(32 <= ord(c) <= 126 for c in original):
        raise Skip("SMOKE_PASSWORD is not 8 to 22 printable ASCII characters: changing it and back is not safe")
    temporary = original[:21] + "!x"               # described, never printed: the bot password is a secret
    temporary_words = "the bot password (SMOKE_PASSWORD) cut to 21 characters with '!x' added"
    too_long = (temporary + "z" * 24)[:24]        # a field that cut it silently would send its first 23
    refused_new = original[:20] + "#q"            # the new one of a change refused for a wrong current password
    candidates = [temporary, too_long[:23], refused_new]    # what else the account may have been left with
    left_with = "original"
    result = []

    name = session.read("player()")["name"]

    def to_selection():
        clear_windows(session)
        close_chat(session)
        change_character(session)
        session.tap_control("selectionPassword")
        session.until("the password change to open", lambda: password_box(session)["open"], 3)

    def enter_again():
        enter_with(session, name)
        session.until("the map connection", lambda: session.read("state()")["connected"], 10)

    def refused(current, new, repeat, what, typed=False):
        """A change the client or the server must refuse with the box still open. Until it is seen refused, a
        regressed client may have sent it and the server taken it: the password is not known."""
        nonlocal left_with
        left_with = "unknown"
        said = ask_password_change(session, current, new, repeat, typed)
        if not said["error"] or not password_box(session)["open"]:
            raise Failure("%s was not refused in words with the box still open: %r" % (what, said))
        left_with = "original"
        result.append("%s: %r" % (what, said["text"]))

    def lose(sent=(), received=()):
        session.js("window.webClient.loseCharPackets(%s, %s)" % (json.dumps(list(sent)), json.dumps(list(received))))

    def focus_back(when):
        session.until("the focus back on the button that opens the password change %s" % when,
                      lambda: not password_box(session)["open"] and session.read("focused()") == "selectionPassword", 3)

    try:
        to_selection()
        # Escape cancels also from a button of the box, and the focus goes back to the button that opened it.
        for _ in range(4):
            press(session, "Tab")
        if session.read("focused()") != "passwordCancel":
            raise Failure("four Tabs from the current password reach %r, not the Cancel button" % session.read("focused()"))
        press(session, "Escape")
        focus_back("after Escape on its Cancel button")
        session.tap_control("selectionPassword")
        session.until("the password change to open again", lambda: password_box(session)["open"], 3)
        result.append("Escape on Cancel closed it and gave the focus back")
        # An answer nobody asked for waits on the connection (a late one, or one the char server meant for another
        # connection of the account): the next change must not take it for its own.
        session.js("window.webClient.receiveCharPacket('SMSG_CHAR_PASSWORD_RESPONSE', {status: 1})")
        refused(original + "?", temporary, temporary, "wrong current password, after a stray 'changed'")
        refused(original, temporary, temporary + "y", "two new passwords that differ")
        refused(original, "short1", "short1", "a new password of 6 characters")
        refused(original, too_long, too_long, "a new password of 24 characters typed", typed=True)
        # The server changes it and its answer is lost: the client must find out by logging in, and keep the new one.
        lose(received=["SMSG_CHAR_PASSWORD_RESPONSE"])
        left_with = "unknown"                          # from the tap on, the server may have changed it
        done = ask_password_change(session, original, temporary, temporary)
        if done["error"]:
            raise Failure("the change whose answer was lost was not found out as made: %r" % done["text"])
        left_with = "temporary"
        if password_box(session)["open"]:
            raise Failure("the password change stayed open after the server took it")
        result.append("answer lost, change made: %r" % done["text"])
        enter_again()
        comebacks = connection(session)["comebacks"]
        session.js("window.webClient.dropConnection()")
        session.until("the reconnection with the new password", lambda: connection(session)["status"] == "connected"
                      and connection(session)["comebacks"] > comebacks and in_game(session), 75)
        login_made()
        result.append("lost the connection and came back with the new password")
        to_selection()
        # The request is lost: the client must find out that nothing changed, and say so with the box open.
        lose(sent=["CMSG_CHAR_PASSWORD_CHANGE"])
        left_with = "unknown"
        kept = ask_password_change(session, temporary, original, original)
        if not kept["error"] or not password_box(session)["open"]:
            raise Failure("a change whose request was lost was not told as not made: %r" % kept)
        left_with = "temporary"
        result.append("request lost, nothing changed: %r" % kept["text"])
        # A mistyped current password and the answer lost: the server refused it, and the session's password,
        # which differs from the one typed, still logs in: a definite "not changed", never "not known".
        lose(received=["SMSG_CHAR_PASSWORD_RESPONSE"])
        left_with = "unknown"
        mistyped = ask_password_change(session, temporary[:-1] + "?", original, original)
        if mistyped["text"] != session.read("text('password.checkedUnchanged')") or not password_box(session)["open"]:
            raise Failure("a mistyped current password with the answer lost was told as %r" % mistyped["text"])
        left_with = "temporary"
        result.append("mistyped current password, answer lost: %r" % mistyped["text"])
        # Lost, and the client cannot log in to find out (offline): it must say it does not know.
        lose(sent=["CMSG_CHAR_PASSWORD_CHANGE"])
        session.js("window.realWebSocket = window.WebSocket;"
                   "window.WebSocket = function () { throw new Error('blocked by the test'); };")
        try:
            session.hand_secret("current", temporary)
            session.hand_secret("new", original)
            session.js("window.webClient.setPasswordFields(%s, %s, %s)" % (secret("current"), secret("new"), secret("new")))
            session.tap_control("passwordConfirm")
            session.wait(1.0)
            session.js("window.webClient.dropCharConnection()")
            unknown = session.until("the change cut off offline to answer", lambda: (lambda box: box["status"]
                                    if box["open"] and not box["status"]["busy"] and box["status"]["text"] else None)(
                                    password_box(session)), 30)
        finally:
            session.js("window.WebSocket = window.realWebSocket || window.WebSocket")
        if not unknown["error"] or unknown["text"] != session.read("text('password.unknown')"):
            raise Failure("a change that could not be checked was told as %r" % unknown["text"])
        result.append("offline, not known: %r" % unknown["text"])
        # The lost request arrives late after all (the test changes it through the char server): the session's
        # password no longer works, and the next login must take the new one, kept as untested, and say so.
        left_with = "unknown"
        if change_password_now(args.url, user, temporary, original) != 1:
            raise Failure("the test could not change the password behind the client's back")
        left_with = "original"
        healed = ask_password_change(session, original, temporary, temporary)
        if healed["error"]:
            raise Failure("after a late change, the next change was refused: %r" % healed["text"])
        left_with = "temporary"
        found = session.read("text('password.found.new')")
        if found not in healed["text"]:
            raise Failure("the login that found the new password working did not say so: %r" % healed["text"])
        result.append("late change healed at the next login: %r" % healed["text"])
        session.tap_control("selectionPassword")
        session.until("the password change to open again", lambda: password_box(session)["open"], 3)
        back = ask_password_change(session, temporary, original, original)
        if back["error"]:
            raise Failure("changing the password back was refused: %r" % back["text"])
        left_with = "original"
        focus_back("after the change")
        if back["text"] != session.read("text('password.changed')"):
            raise Failure("a change answered by the server was told as %r" % back["text"])
        result.append("changed back: %r" % back["text"])
        # Then a change refused (a wrong current password): its answer too may be another tab's, so its new
        # password becomes an untested one, but the previous one, still untested after the answered change, must
        # not be dropped for it.
        session.tap_control("selectionPassword")
        session.until("the password change to open again", lambda: password_box(session)["open"], 3)
        refused(original + "?", refused_new, refused_new, "wrong current password after an answered change")
        session.tap_control("passwordCancel")
        focus_back("after Cancel")
        enter_again()
        result.append("entered the game")
        # An answered change keeps the previous password as untested: if the answer was in fact another request's
        # (another tab of the account; docs/deploying.md, "Known limits") and the password is still the earlier one, the
        # next login must fall back on it and say so, even after the refused change above added its own. The test makes it so behind the client's back, and loses the
        # connection: the reconnection must come back with the previous password and tell it in a notice.
        left_with = "unknown"
        if change_password_now(args.url, user, original, temporary) != 1:
            raise Failure("the test could not change the password behind the client's back")
        left_with = "temporary"
        comebacks = connection(session)["comebacks"]
        session.js("window.webClient.dropConnection()")
        previous = session.read("text('password.found.previous')")
        told = []
        def back_and_told():
            told.extend(n for n in session.read("notices()") if n == previous)
            return connection(session)["status"] == "connected" and connection(session)["comebacks"] > comebacks \
                and in_game(session) and told
        session.until("the reconnection to fall back on the previous password and say so", back_and_told, 90)
        login_made()
        result.append("reconnected with the previous password, kept as untested, and told: %r" % previous)
        to_selection()
        restored = ask_password_change(session, temporary, original, original)
        if restored["error"]:
            raise Failure("changing the password back again was refused: %r" % restored["text"])
        left_with = "original"
        enter_again()
        result.append("changed back again and entered")
    except BaseException as error:
        words = {"original": "its original password (SMOKE_PASSWORD)",
                 "temporary": "the TEMPORARY password: %s" % temporary_words,
                 "unknown": "its original password, the temporary one (%s) or the first 23 characters of the "
                            "temporary one with 'z' added up to 24" % temporary_words}[left_with]
        try:
            if left_with != "original":
                try:
                    statuses = []
                    for candidate in dict.fromkeys(candidates):
                        statuses.append(change_password_now(args.url, user, candidate, original))
                        if statuses[-1] == 1:
                            words = "its original password: the test put it back through the char server"
                            break
                    else:
                        if left_with == "unknown" and all(status == -1 for status in statuses):
                            words = "its original password (none of the others logs in)"
                except Exception:          # whatever goes wrong putting it back, the account's state is told
                    pass
        finally:
            if not isinstance(error, Failure):
                say("NOTE  password change: the account %s is left with %s" % (user, words))
        if isinstance(error, Failure):
            raise Failure("%s; the account %s is left with %s" % (error, user, words)) from None
        raise
    return "; ".join(result)


def connection(session):
    return session.read("connection()")


def back_in_game(session, what, timeout=75):
    """Waits for the client to come back by itself after a lost connection, watching that it never shows an
    error meanwhile. Returns the highest attempt number seen."""
    deadline, attempt = time.time() + timeout, 0
    while time.time() < deadline:
        state = connection(session)
        attempt = max(attempt, state["attempt"])
        if state["status"] == "connected":
            login_made()
            return attempt
        if state["error"] or state["status"] in ("given up", "kicked"):
            raise Failure("%s: the client shows %r / %r (%s)" % (what, state["text"], state["detail"], state["status"]))
        if session.read("windows()")["login"]:
            raise Failure("%s: the client went back to the login screen: %r" % (what, session.read("loginStatus()")["text"]))
        session.wait(0.25)
    raise Failure("timed out waiting for the client to come back by itself (%s); it shows %r / %r"
                  % (what, connection(session)["text"], connection(session)["detail"]))


def plays_again(session, what):
    """After coming back: in the game, no overlay, connected, and the player walks when the ground is tapped."""
    windows = session.read("windows()")
    if not windows["game"] or windows["overlay"]:
        raise Failure("%s: back, but the game does not show clear of overlays: %r" % (what, windows))
    if not session.read("state()")["connected"] or not session.read("state()")["canAct"]:
        raise Failure("%s: back, but the client is not connected or does not accept actions" % what)
    start = position(session)
    walked, why = tap_free_ground(session, start, begins=2.0)
    if not walked:
        raise Failure("%s: back, but tapping the ground does not move the player from %s (%s)" % (what, start, why))


def step_connection_lost(session, args):
    """The connection to the map server is lost mid-game. First the socket closes underneath, as the network
    would: the client says so over the game, refuses actions, comes back by itself with the shop it had open
    closed, and the player plays on. Then the connection goes silent (a phone that lost the network) and the
    page comes back from the background: the client notices at once, waits out the earlier session that the
    server still holds, and comes back without showing an error."""
    result = []
    # The PvP channel belongs to the server's session: a new connection starts without one, and the server says
    # so on entering (SMSG_PVP_SET 0), so the PvP sign goes. The local player joins channel 1 with @pvp first.
    send_chat(session, "@pvp")
    close_chat(session)
    session.until("the PvP sign after @pvp", lambda: session.read("state()")["pvpSign"], 6)

    shop = False
    if args.shopkeeper:
        keeper = find_being(session, args.shopkeeper)
        tap_being(session, keeper["id"], lambda: session.read("shop()"), "the shop of %s" % keeper["name"])
        shop = True
    session.until("the player to stand still", lambda: not session.read("player()")["moving"], 6)
    before = session.read("player()")
    motd = lambda: [l for l in chat_lines(session) if l["kind"] == "messageOfTheDay"]
    comebacks = connection(session)["comebacks"]

    # 1. The socket closes underneath, and the network stays down for a moment: every new connection fails
    # until the test lets them through again, so the player has time to try acting while lost.
    session.js("window.smokeWebSocket = window.WebSocket; window.WebSocket = class { constructor() { "
               "setTimeout(() => this.onerror && this.onerror(), 50); } close() {} }")
    session.js("window.webClient.dropConnection()")
    lost = session.until("the notice that the connection was lost",
                         lambda: (lambda c: c if c["status"] != "connected" and c["text"] else None)(connection(session)),
                         3, step=0.1)
    if not session.read("windows()")["overlay"]:
        raise Failure("the connection was lost and no overlay covers the game: %r" % lost)
    if session.read("state()")["canAct"]:
        raise Failure("the connection was lost and the client still accepts actions")
    # A player keeps tapping and pressing keys: nothing happens, and nothing is left queued for later.
    session.tap(session.read("tilePoint(%d, %d)" % (before["x"] + 3, before["y"])))
    press(session, "ArrowLeft")
    press(session, "s")
    session.until("a first attempt to fail while the network is down",
                  lambda: connection(session)["status"] == "waiting" and connection(session)["attempt"] >= 1, 10, step=0.1)
    if connection(session)["error"]:
        raise Failure("an attempt that failed shows as an error before the client gave up: %r" % connection(session))
    session.js("window.WebSocket = window.smokeWebSocket")
    attempts = back_in_game(session, "after the socket closed")
    if connection(session)["comebacks"] != comebacks + 1:
        raise Failure("back in the game, but the client does not count the reconnection: %r" % connection(session))
    session.wait(1.0)
    player = session.read("player()")
    if (player["x"], player["y"]) != (before["x"], before["y"]) or player["moving"] or player["sitting"]:
        raise Failure("back from (%d, %d) at (%d, %d)%s%s: an action taken while lost was carried out" % (
            before["x"], before["y"], player["x"], player["y"], " walking" if player["moving"] else "",
            " sitting" if player["sitting"] else ""))
    if shop and (session.read("shop()") or session.read("windows()")["shop"]):
        raise Failure("the shop that was open when the connection was lost is still open after coming back")
    if session.read("windows()")["dialog"]:
        raise Failure("a dialog shows after coming back")
    session.until("the PvP sign to follow the new session's channel (none)", lambda: not session.read("state()")["pvpSign"]
                  and session.read("player()")["pvpChannel"] == 0, 6)
    plays_again(session, "after the socket closed")
    result.append("socket closed: overlay %r, actions refused, a failed attempt while the network was down, back by itself in %d attempt(s)%s, walks again"
                  % (lost["text"], attempts, ", shop closed" if shop else ""))
    result.append("the PvP sign of @pvp went with the session")

    # 2. Coming back to the page while all is well does nothing.
    session.js("document.dispatchEvent(new Event('visibilitychange'))")
    session.wait(6.0)
    if connection(session)["status"] != "connected":
        raise Failure("coming back to the page with a good connection lost it: %r" % connection(session))

    # 3. The connection goes silent; the page comes back from the background.
    session.until("the player to stand still", lambda: not session.read("player()")["moving"], 6)
    earlier = connection(session)["earlierSessions"]
    session.js("window.webClient.dropConnection(true)")
    session.wait(0.5)
    started = time.time()
    session.js("document.dispatchEvent(new Event('visibilitychange'))")
    session.until("the client to notice the silent connection once the page came back",
                  lambda: connection(session)["status"] != "connected", 8, step=0.1)
    noticed = time.time() - started
    attempts = back_in_game(session, "after the connection went silent")
    # The silent socket is still open underneath: the server holds the earlier session until the account
    # enters again, refuses that entry, and lets go of it a few seconds later.
    if connection(session)["earlierSessions"] <= earlier:
        raise Failure("after a silent connection the client never met the earlier session the server held")
    plays_again(session, "after the connection went silent")
    result.append("silent connection: noticed %.1f s after coming back to the page, back in %d attempt(s) "
                  "waiting out the earlier session without an error, walks again" % (noticed, attempts))
    if len(motd()) > 1:
        raise Failure("the message of the day is %d times in the chat history after coming back" % len(motd()))
    return "; ".join(result)


# --- sound and settings ---------------------------------------------------------------------------------
# A headless browser has no loudspeaker: what the test sees is what the client decoded and started, with the
# volume it gave it (sound()), never what was heard.

def sound(session):
    return session.read("sound()")


def played(session, since=0):
    """The sounds the client started after the moment `since` (the page's clock, ms)."""
    return [p for p in sound(session)["played"] if p["at"] > since]


def page_clock(session):
    return session.js("Math.round(performance.now())")


def step_sound_unlock(session, args):
    """Browsers keep a page silent until it is touched: a page nobody touched has not started its sound; the
    first tap starts it. Played in a tab of its own, on the login screen."""
    other = Session(args.cdp_port, args.url)
    try:
        step_page(other, args)
        state = sound(other)
        if not state["supported"]:
            raise Failure("this browser cannot play the data's sounds (%r): the rest of the sound steps cannot run" % state)
        if state["unlocked"]:
            raise Failure("the sound started before the page was touched: %r" % state)
        other.tap({"x": 20, "y": 20})
        state = other.until("the first tap to start the sound", lambda: (lambda s: s["unlocked"] and s)(sound(other)), 3, step=0.1)
    finally:
        other.close()
    return "silent until the first tap, then started (format %s)" % state["format"]


def step_sound(session, args):
    """Sound effects and music as the Mana client plays them: the sound of an effect, the sounds of a fight
    (the player's blow, the monster's), a monster's sound quieter the farther it is, no pile of copies of one
    sound, nothing while the page is hidden, and music that starts, fades out and stays silent when its file
    is missing."""
    if not sound(session)["unlocked"]:
        session.tap(session.read("tilePoint(%d, %d)" % position(session)))
        session.until("the sound to start after a tap", lambda: sound(session)["unlocked"], 3, step=0.1)
    result = []
    # The sound of an effect (effects.xml "audio"): level up.
    start = page_clock(session)
    session.js("window.webClient.playEffect(0)")
    # Looked for by name: the fight of an earlier step may still be sounding (a critical hit's sound).
    try:
        first = session.until("the level-up effect's sound", lambda: [
            p for p in played(session, start) if p["file"] == "system/levelup.ogg"], 5, step=0.1)[0]
    except Failure:
        raise Failure("the level-up effect did not play system/levelup.ogg; played: %r" % played(session, start))
    if abs(first["volume"] - 120 / 128) > 0.01:
        raise Failure("the level-up effect played %r, not at 120/128" % first)
    # Asked for many times at once, a sound does not pile up.
    start = page_clock(session)
    session.js("for (let i = 0; i < 20; i++) window.webClient.playEffect(0)")
    session.wait(1.0)
    piled = [p for p in played(session, start) if p["file"] == first["file"]]
    if len(piled) > 3:
        raise Failure("20 level-up effects at once played the sound %d times" % len(piled))
    result.append("the level-up effect sounded %s; 20 at once sounded %d time(s)" % (first["file"], len(piled)))

    # A fight: the sounds come from the real hits. The summoner puts a monster next to the player.
    if args.summoner:
        monsters = lambda: [b for b in session.read("beings()") if b["type"] == "monster" and not b["dead"]]
        npc = find_being(session, args.summoner)
        tap_being(session, npc["id"], lambda: session.read("dialog()")["open"], "the dialog with %s" % npc["name"])
        close_dialog(session)
        monster = session.until("a monster next to the player", lambda: min(
            monsters(), key=lambda m: max(abs(m["x"] - position(session)[0]), abs(m["y"] - position(session)[1])),
            default=None), 6)
        start = page_clock(session)
        session.until("the attack button", lambda: session.read("controlPoint('attack')"), 6)
        session.tap_control("attack")
        heard = session.until("the sounds of the fight", lambda: (lambda p: len({x["file"] for x in p}) >= 2 and p)(
            played(session, start)), 30, step=0.25)
        session.key("Shift", True)
        session.key("Shift", False)
        result.append("the fight sounded %s" % ", ".join(sorted({p["file"] for p in heard})))
        # The monster's own sound is quieter the farther it is (one step of 128 less every 4 pixels, as the Mana
        # client's Sound::playSfx): the player walks a few tiles away and a miss of the monster is made by a packet.
        x, y = position(session)
        for dx, dy in ((5, 0), (-5, 0), (0, 5), (0, -5)):
            session.tap(session.read("tilePoint(%d, %d)" % (x + dx, y + dy)))
            session.wait(0.4)
            session.until("the player to stop", lambda: not session.read("player()")["moving"], 6)
            if (lambda m: m and max(abs(m["x"] - position(session)[0]), abs(m["y"] - position(session)[1])) >= 3)(
                    next((m for m in monsters() if m["id"] == monster["id"]), None)):
                break
        me = session.read("player()")
        monster = next((m for m in monsters() if m["id"] == monster["id"]), None)
        if not monster:
            raise Failure("the monster of the fight is gone before its distance could be heard")
        start = page_clock(session)
        session.js("window.webClient.receivePacket('SMSG_BEING_ACTION', {'src id': %d, 'dst id': %d, 'damage': 0, "
                   "'damage type': 0})" % (monster["id"], me["id"]))
        miss = session.until("the monster's miss to sound", lambda: played(session, start), 3, step=0.1)[-1]
        far = max(abs(monster["x"] - me["x"]), abs(monster["y"] - me["y"]))
        expected = (120 - min(120, far * 32 // 4)) / 128
        if far < 2 or abs(miss["volume"] - expected) > 0.07:
            raise Failure("a miss of a monster %d tiles away sounded at %.3f, not about %.3f" % (far, miss["volume"], expected))
        result.append("a miss of the monster %d tiles away sounded %s at %.2f of 1 (at its side: 0.94)"
                      % (far, miss["file"], miss["volume"]))

    # The page hidden: the sound pauses, and nothing new sounds; shown again, it goes on.
    session.js("Object.defineProperty(document, 'visibilityState', {value: 'hidden', configurable: true}); "
               "document.dispatchEvent(new Event('visibilitychange'))")
    try:
        session.until("the sound to pause with the page hidden", lambda: not sound(session)["running"], 3, step=0.1)
        start = page_clock(session)
        session.js("window.webClient.playEffect(0)")
        session.wait(0.8)
        if played(session, start):
            raise Failure("a sound played while the page was hidden: %r" % played(session, start))
    finally:
        session.js("delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange'))")
    session.until("the sound to go on with the page shown", lambda: sound(session)["running"], 3, step=0.1)
    result.append("paused while the page was hidden")

    # Music. The maps name none and the data has none, so a sound file of the data stands in for it.
    session.js("window.webClient.playMusic('../sfx/system/levelup-long.ogg')")
    session.until("the music to play", lambda: sound(session)["musicPlaying"], 8, step=0.2)
    session.js("window.webClient.playMusic(null)")
    session.until("the music to fade out and stop", lambda: not sound(session)["musicPlaying"], 4, step=0.2)
    session.js("window.webClient.playMusic('no-such-music.ogg')")
    session.until("the missing music to be given up", lambda: sound(session)["musicError"], 6, step=0.2)
    session.js("window.webClient.playMusic(%s)" % json.dumps(session.read("state()")["music"]))
    if session.read("errors()"):
        raise Failure("JavaScript errors: %s" % "; ".join(session.read("errors()")[:3]))
    result.append("music played, faded out, and a missing file stayed silent without errors")
    return "; ".join(result)


# What a browser says it can play, made up for step_sound_fallback before the client loads: canPlayType()
# answers as FORMATS says for Ogg ("ogg") and AAC in MP4 ("m4a"), and, with REFUSE_OGG, the decoding of a sound
# whose bytes are Ogg fails (a browser that says it plays Ogg Vorbis but cannot decode it). The browser's real
# answer for AAC is kept in window.smokeRealAac.
FAKE_BROWSER = """(() => {
  const answers = %s, refuseOgg = %s;
  const real = HTMLMediaElement.prototype.canPlayType;
  window.smokeRealAac = real.call(document.createElement('audio'), 'audio/mp4; codecs="mp4a.40.2"');
  HTMLMediaElement.prototype.canPlayType = function (type) {
    const kind = /ogg/i.test(type) ? 'ogg' : /mp4/i.test(type) ? 'm4a' : null;
    return kind && kind in answers ? answers[kind] : real.call(this, type);
  };
  if (refuseOgg) {
    const decode = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = function (bytes, done, failed) {
      if (bytes && bytes.byteLength >= 4 && String.fromCharCode(...new Uint8Array(bytes, 0, 4)) === 'OggS') {
        const error = new DOMException('Ogg refused by the smoke test', 'EncodingError');
        if (failed) setTimeout(() => failed(error));
        const refused = Promise.reject(error);
        refused.catch(() => {});
        return refused;
      }
      return decode.call(this, bytes, done, failed);
    };
  }
})();"""


def fetched(session, ending):
    """The requests of the page whose address ends with `ending`: [{status, type}] (resource timing)."""
    return session.js("performance.getEntriesByType('resource').filter((e) => e.name.endsWith(%s))"
                      ".map((e) => ({status: e.responseStatus, type: e.contentType || ''}))" % json.dumps(ending))


def step_sound_fallback(session, args):
    """Where a browser cannot play Ogg Vorbis, the client asks for the same sounds with the game's soundFallback
    extension, and the settings window's note that the browser plays no sound shows only when it cannot play
    that either. Each case is a tab of its own on the login screen, whose browser answers what FAKE_BROWSER
    makes up: no Ogg but AAC; Ogg said but not decoded (one file, then a second); neither. Skipped if the game
    names no soundFallback.
    The file server must answer that file with an audio type and in parts (Range), which Safari's media
    elements need. A browser without AAC (an open Chromium) cannot decode the .m4a itself: then the decoding
    is left to whatever made the game's converted sounds, and the step says so."""
    game = json.load(urllib.request.urlopen(urllib.parse.urljoin(args.url, "game.json"), timeout=10))
    extension = game.get("soundFallback")
    if not extension:
        raise Skip("the game names no soundFallback")
    sample = "system/levelup.ogg"
    target = "data/sfx/" + sample[: -len("ogg")] + extension
    result = []

    def tab(answers, refuse_ogg=False):
        other = Session(args.cdp_port, args.url, FAKE_BROWSER % (json.dumps(answers), json.dumps(refuse_ogg)))
        step_page(other, args)
        return other

    def note_hidden(other):
        return other.js("document.getElementById('settings-sound-note').hidden")

    # 1. No Ogg Vorbis, but the fallback: asked for with its extension from the first sound.
    other = tab({"ogg": "", "m4a": "probably"})
    try:
        state = sound(other)
        if not state["supported"] or state["format"] != extension:
            raise Failure("a browser without Ogg but with %s: the client chose %r" % (extension, state))
        if not note_hidden(other):
            raise Failure("the settings window says this browser plays no sound, though it plays %s" % extension)
        other.tap({"x": 20, "y": 20})
        other.until("the first tap to start the sound", lambda: sound(other)["unlocked"], 3, step=0.1)
        start = page_clock(other)
        other.js("window.webClient.playSound(%s)" % json.dumps(sample))
        asked = other.until("the client to ask for " + target, lambda: fetched(other, target), 5, step=0.1)
        if asked[0]["status"] != 200 or not asked[0]["type"].startswith("audio/"):
            raise Failure("%s was answered %r, not 200 with an audio type" % (target, asked[0]))
        if fetched(other, "data/sfx/" + sample):
            raise Failure("the client also asked for the .ogg the browser cannot play")
        if other.js("window.smokeRealAac"):
            other.until("the %s sound to be decoded and started" % extension, lambda: played(other, start), 5, step=0.1)
            result.append("no Ogg: asked for %s (200 %s), decoded and started it" % (target, asked[0]["type"]))
        else:
            result.append("no Ogg: asked for %s (200 %s); this browser has no AAC decoder, so the decoding was "
                          "not checked here (check it where the game's sounds are converted)" % (target, asked[0]["type"]))
        if other.read("errors()"):
            raise Failure("JavaScript errors: %s" % "; ".join(other.read("errors()")[:3]))
    finally:
        other.close()

    # The file server: the whole file with its audio type, and a part of it when asked (Range).
    address = urllib.parse.urljoin(args.url, target)
    with urllib.request.urlopen(address, timeout=10) as whole:
        body, kind, ranges = whole.read(), whole.headers.get("Content-Type", ""), whole.headers.get("Accept-Ranges")
    if not kind.startswith("audio/") or ranges != "bytes" or len(body) < 100:
        raise Failure("%s: %s, Accept-Ranges %r, %d bytes" % (target, kind, ranges, len(body)))
    if extension == "m4a" and body[4:8] != b"ftyp":
        raise Failure("%s is not an MP4 file" % target)
    request = urllib.request.Request(address, headers={"Range": "bytes=0-1"})
    with urllib.request.urlopen(request, timeout=10) as part:
        piece, status, span = part.read(), part.status, part.headers.get("Content-Range")
    if status != 206 or piece != body[:2] or span != "bytes 0-1/%d" % len(body):
        raise Failure("a Range request for %s got %d, %r, %d bytes" % (target, status, span, len(piece)))
    result.append("served as %s, in parts too" % kind)

    # 2. A browser that says it plays Ogg Vorbis but cannot decode it. One Ogg that does not decode is no proof
    # (the file may be corrupt): that file is asked for in the fallback, and the session stays on Ogg. A second,
    # different one that fails too switches the session to the fallback: from then on, no .ogg is asked for.
    other = tab({"ogg": "probably", "m4a": "probably"}, refuse_ogg=True)
    try:
        if sound(other)["format"] != "ogg":
            raise Failure("a browser that says it plays Ogg: the client chose %r" % sound(other))
        other.tap({"x": 20, "y": 20})
        other.until("the first tap to start the sound", lambda: sound(other)["unlocked"], 3, step=0.1)
        second, third = "system/crit.ogg", "system/boom.ogg"
        in_fallback = lambda name: "data/sfx/" + name[: -len("ogg")] + extension
        other.js("window.webClient.playSound(%s)" % json.dumps(sample))
        other.until("the client to ask for %s after the Ogg failed to decode" % target,
                    lambda: fetched(other, target), 5, step=0.1)
        other.wait(0.5)
        if sound(other)["format"] != "ogg":
            raise Failure("one Ogg that did not decode switched the whole session to %r" % sound(other)["format"])
        other.js("window.webClient.playSound(%s)" % json.dumps(second))
        other.until("the client to ask for %s after a second Ogg failed to decode" % in_fallback(second),
                    lambda: fetched(other, in_fallback(second)), 5, step=0.1)
        if not fetched(other, "data/sfx/" + second):
            raise Failure("the second sound was asked for in the fallback without trying its Ogg first")
        if sound(other)["format"] != extension:
            raise Failure("after two different Oggs that did not decode, the client uses %r" % sound(other)["format"])
        other.js("window.webClient.playSound(%s)" % json.dumps(third))
        other.until("the client to ask for " + in_fallback(third), lambda: fetched(other, in_fallback(third)), 5, step=0.1)
        if fetched(other, "data/sfx/" + third):
            raise Failure("after the switch, the client still asked for the .ogg of %s" % third)
        if other.read("errors()"):
            raise Failure("JavaScript errors: %s" % "; ".join(other.read("errors()")[:3]))
        result.append("one Ogg that did not decode got its %s and kept Ogg; a second switched it to %s"
                      % (extension, extension))
    finally:
        other.close()

    # 3. Neither: the note shows.
    other = tab({"ogg": "", "m4a": ""})
    try:
        if sound(other)["supported"] or note_hidden(other):
            raise Failure("a browser that plays neither Ogg nor %s: sound %r, note hidden %r"
                          % (extension, sound(other), note_hidden(other)))
        result.append("neither: the settings note shows")
    finally:
        other.close()
    return "; ".join(result)


def settings(session):
    return session.read("settings()")


def step_settings(session, args):
    """The settings window, on a phone and on a computer: its button opens it, its switches change the sound,
    the names and the speech bubbles at once, a volume reaches the sound, and the settings are kept in the
    browser for the next visit."""
    clear_windows(session)
    close_chat(session)
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
        session.screenshot(args.screenshots / "phone-settings-button.png")
    for name in ("quests", "status", "minimap"):
        if boxes_overlap(session.read("controlBox('settings')"), session.read("controlBox(%s)" % json.dumps(name)) or
                         {"x": -99, "y": -99, "width": 0, "height": 0}):
            raise Failure("the settings button covers the control %s" % name)
    session.tap_control("settings")
    session.until("the settings window", lambda: window_open(session, "settings"), 4)
    leftover = session.read("untranslated()")
    if leftover:
        raise Failure("untranslated text in the settings window: %s" % ", ".join(leftover[:5]))
    for control in ("settingSound", "settingMusic", "settingEffects", "settingNames", "settingBubbles", "settingCamera",
                    "closeSettings"):
        box = session.read("controlBox(%s)" % json.dumps(control))
        if not box or box["x"] < 0 or box["x"] + box["width"] > PHONE["width"] or box["y"] + box["height"] > PHONE["height"]:
            raise Failure("the control %s is not on a phone's screen: %r" % (control, box))
        if box["height"] < 43.9:
            raise Failure("the control %s is too small for a finger: %r" % (control, box))
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
        session.screenshot(args.screenshots / "phone-settings.png")
    before = settings(session)
    session.tap_control("settingSound")
    session.until("the sound switch to silence the game", lambda: not sound(session)["volumes"]["on"]
                  and not settings(session)["sound"], 3)
    session.tap_control("settingSound")
    session.until("the sound switch to bring it back", lambda: sound(session)["volumes"]["on"], 3)
    session.js("window.webClient.setSetting('effects', 30)")
    session.until("the effects volume to reach the sound", lambda: sound(session)["volumes"]["effects"] == 30, 3)
    # Names: off, only the target's would show; the NPC in view loses its name.
    session.tap_control("settingNames")
    session.until("the names switch to hide the names", lambda: not settings(session)["names"], 3)
    session.tap_control("closeSettings")
    session.until("the settings window to close", lambda: not window_open(session, "settings"), 3)
    session.wait(0.5)
    named = [b["name"] for b in session.read("beings()") if b["nameBox"] and not b["target"]]
    if named:
        raise Failure("with the names off, names still show over %r" % named)
    session.tap_control("settings")
    session.until("the settings window again", lambda: window_open(session, "settings"), 4)
    session.tap_control("settingNames")
    session.tap_control("settingBubbles")
    session.until("the bubbles switch", lambda: settings(session)["names"] and not settings(session)["bubbles"], 3)
    me = session.read("player()")
    session.js("window.webClient.receivePacket('SMSG_BEING_CHAT', {'block id': %d}, %s)"
               % (me["id"], json.dumps("%s : %s globo" % (me["name"], token()))))
    session.wait(0.5)
    if session.read("player()")["speechBox"]:
        raise Failure("with the speech bubbles off, a bubble shows over the player")
    session.tap_control("settingBubbles")
    # Kept in the browser: a page that loads now reads them.
    kept = session.js("import('./js/settings.js').then((m) => JSON.stringify(new m.Settings().all()))")
    if json.loads(kept)["effects"] != 30:
        raise Failure("the settings kept in the browser are %s" % kept)
    session.js("window.webClient.setSetting('effects', %d)" % before["effects"])
    session.until("the settings as they were", lambda: settings(session) == before, 3)
    session.tap_control("closeSettings")
    session.until("the settings window to close", lambda: not window_open(session, "settings"), 3)
    result = "the button opened it; sound off and on, effects at 30, names and bubbles off hid them; kept in the browser"
    # A computer: F9, as in the Mana client, and Escape.
    session.desktop(True)
    try:
        press(session, "F9")
        session.until("F9 to open the settings", lambda: window_open(session, "settings"), 4)
        if args.screenshots:
            session.wait(0.3)
            session.screenshot(args.screenshots / "desktop-settings.png")
        press(session, "Escape")
        session.until("Escape to close the settings", lambda: not window_open(session, "settings"), 4)
    finally:
        session.desktop(False)
    if not any("F9" in row["keys"] for row in session.read("keys()")):
        raise Failure("the keys window does not list F9")
    return result + "; F9 opened it on a computer and Escape closed it"


LICENSE_CONTROLS = ("closeLicense", "licenseBody")


def fetch(url, path):
    """A file the client's server serves, as bytes (raises on an error status)."""
    with urllib.request.urlopen(urllib.parse.urljoin(url, path), timeout=15) as answer:
        return answer.read()


def client_source(url):
    """Where the client says its own source is published (CLIENT_SOURCE in js/main.js): what the license notice
    links to when the game file names no address."""
    found = re.search(r"^const CLIENT_SOURCE = '([^']+)';", fetch(url, "js/main.js").decode("utf-8"), re.M)
    if not found:
        raise Failure("js/main.js names no CLIENT_SOURCE")
    return found.group(1)


def check_license(session, opener, where, screenshot=None):
    """Opens the license notice from the control `opener` and checks what it says and how it behaves."""
    session.tap_control(opener)
    session.until("the license notice to open from the %s" % where,
                  lambda: session.read("windows()")["license"] and session.read("license()")["ready"], 6)
    if screenshot:
        screenshot.parent.mkdir(parents=True, exist_ok=True)
        session.screenshot(screenshot)
    shown = session.read("license()")
    problems = []
    for key in ("license.program", "license.notice", "license.warranty"):
        if session.read("text(%s)" % json.dumps(key)) not in shown["text"]:
            problems.append("it does not say %s" % key)
    credits = fetch(session.url, "CREDITS.md").decode("utf-8")
    copyright_lines = [line.strip() for line in credits.splitlines() if line.startswith("Copyright")]
    if not copyright_lines or any(line not in shown["copyright"] for line in copyright_lines):
        problems.append("the copyright %r is not the one of CREDITS.md %r" % (shown["copyright"], copyright_lines))
    if not shown["license"] or not fetch(session.url, shown["license"]).lstrip().startswith(b"GNU AFFERO GENERAL PUBLIC LICENSE"):
        problems.append("the link to the full license (%r) does not give the AGPL" % shown["license"])
    derived = re.findall(r"^\| `([^`]+)`", credits, re.M)
    if not derived or any(not any(name in shown_credit for shown_credit in shown["credits"]) for name in derived):
        problems.append("the credits show %r, CREDITS.md lists %r" % (shown["credits"], derived))
    game = json.loads(fetch(session.url, "game.json") or b"{}")
    wanted = [entry if isinstance(entry, str) else entry.get("text") for entry in game.get("credits", [])]
    if [c["text"] for c in shown["gameCredits"]] != wanted:
        problems.append("the game's credits show %r, game.json has %r" % (shown["gameCredits"], wanted))
    source = game.get("sourceUrl") or client_source(session.url)
    if shown["sourceUrl"] != source:
        problems.append("the source address shows as %r, not %r (game.json, or else the client's own)"
                        % (shown["sourceUrl"], source))
    leftover = session.read("untranslated()")
    if leftover:
        problems.append("untranslated texts: %s" % ", ".join(leftover[:5]))
    if session.read("focused()") not in LICENSE_CONTROLS:
        problems.append("the focus is on %r, not in the notice" % session.read("focused()"))
    # On a phone: the close button a finger high and on screen, the notice inside the screen, its text scrolls.
    close = session.read("controlBox('closeLicense')")
    body = session.read("controlBox('licenseBody')")
    if not close or close["height"] < 43.9 or close["width"] < 43.9 or close["x"] + close["width"] > PHONE["width"]:
        problems.append("the close button is not a finger's size on screen: %r" % close)
    if not body or body["y"] + body["height"] > PHONE["height"] + 1 or body["x"] < 0:
        problems.append("the notice does not fit the phone's screen: %r" % body)
    scrolled = session.js("(() => { const e = document.getElementById('license-body'); e.scrollTop = 200; "
                          "const moved = e.scrollTop; e.scrollTop = 0; return moved; })()")
    if not scrolled:
        problems.append("the notice's text does not scroll")
    if problems:
        raise Failure("%s: %s" % (where, "; ".join(problems)))
    # By keyboard: Tab stays inside, Escape closes it and gives the focus back.
    session.desktop(True)
    try:
        for _ in range(6):
            press(session, "Tab")
            if not session.js("!!document.activeElement.closest('#license')"):
                raise Failure("%s: Tab took the focus out of the license notice" % where)
        press(session, "Escape")
        session.until("Escape to close the license notice (%s)" % where, lambda: not session.read("windows()")["license"], 3)
        if session.read("focused()") != opener:
            raise Failure("%s: after Escape the focus is on %r, not on %s" % (where, session.read("focused()"), opener))
    finally:
        session.desktop(False)
    # And by finger: open again, close with the button.
    session.tap_control(opener)
    session.until("the license notice to open again (%s)" % where, lambda: session.read("windows()")["license"], 4)
    session.tap_control("closeLicense")
    session.until("its close button to close it (%s)" % where, lambda: not session.read("windows()")["license"], 3)
    return shown


# For step_license: the game file arrives 4 s late, and the first request for CREDITS.md fails as on a bad
# network; everything else goes through.
SLOW_GAME_FILE = """(() => {
  const real = window.fetch;
  let creditsFailed = false;
  window.fetch = function (input, init) {
    const url = String((input && input.url) || input);
    if (/(^|\\/)game\\.json$/.test(url)) return new Promise((r) => setTimeout(r, 4000)).then(() => real.call(this, input, init));
    if (/(^|\\/)CREDITS\\.md$/.test(url) && !creditsFailed) {
      creditsFailed = true;
      return Promise.reject(new TypeError('failed by the smoke test'));
    }
    return real.call(this, input, init);
  };
})();"""


def check_license_early(args):
    """The license notice opened before the game file arrived, with the credits failing to load the first time:
    it must wait for the game file (the game's credits and source address shown), say the credits could not be
    loaded, and load them when it is opened again."""
    other = Session(args.cdp_port, args.url, SLOW_GAME_FILE)
    try:
        other.until("the page and its test API", lambda: other.js("typeof window.webClient === 'object'"), 15)
        if not other.js("document.body.classList.contains('loading')"):
            raise Failure("the game file was not late: the test could not open the notice before it")
        other.js("document.getElementById('login-license').click()")
        # Read each time: the words are in the game's language once its file has arrived.
        words = lambda: other.read("text('license.unavailable', {detail: '@@'})").split("@@")[0].strip()
        shown = other.until("the license notice opened early to be filled", lambda: (lambda shown: shown if (
            words() in shown["text"] or shown["ready"]) else None)(other.read("license()")), 15)
        unavailable = words()
        game = json.loads(fetch(other.url, "game.json") or b"{}")
        wanted = [entry if isinstance(entry, str) else entry.get("text") for entry in game.get("credits", [])]
        source = game.get("sourceUrl") or client_source(other.url)
        if [c["text"] for c in shown["gameCredits"]] != wanted or shown["sourceUrl"] != source:
            raise Failure("opened before the game file arrived, the notice shows the game's credits %r and source "
                          "%r, not %r and %r" % (shown["gameCredits"], shown["sourceUrl"], wanted, source))
        if unavailable not in shown["text"]:
            raise Failure("the credits failed to load and the notice does not say so")
        other.js("document.getElementById('close-license').click()")
        other.until("the notice to close", lambda: not other.read("windows()")["license"], 3)
        other.js("document.getElementById('login-license').click()")
        again = other.until("the credits to load when the notice is opened again", lambda: (lambda shown: shown if (
            shown["credits"]) else None)(other.read("license()")), 10)
        if unavailable in again["text"]:
            raise Failure("opened again, the notice still says the credits could not be loaded")
        return "opened before the game file: waited for it (%d game credits), said the credits failed, loaded " \
               "them on the next opening" % len(wanted)
    finally:
        other.close()


def step_license(session, args):
    """The license notice: the client is under the GNU AGPL and is served to whoever plays, who must be able to
    read its license and get its source. A link on the login screen and a button in the settings open it. It
    names the program and its copyright (as CREDITS.md has it), says it is under the AGPL version 3 or later
    with no warranty, links to the full license text the server serves, shows the credits (every file
    CREDITS.md lists as derived from another project), the game's own credit lines (game.json) and the address
    of the source: the one the game file names, or else where the client itself is published. By keyboard it takes
    the focus, keeps Tab inside and closes with Escape, giving the focus back; on a phone its close button is a
    finger's size and its text scrolls. In English (a login screen tab with ?lang=en) and in the game's
    language (the settings). And opened before the game file arrives with the credits failing once
    (check_license_early)."""
    result = []
    other = Session(args.cdp_port, args.url + ("&" if "?" in args.url else "?") + "lang=en")
    try:
        step_page(other, args)
        other.until("the game file read", lambda: other.js("!document.body.classList.contains('loading')"), 10)
        if args.screenshots:
            args.screenshots.mkdir(parents=True, exist_ok=True)
            other.screenshot(args.screenshots / "phone-login-license-link.png")
        shown = check_license(other, "loginLicense", "login screen, in English",
                              args.screenshots and args.screenshots / "phone-license-en.png")
        result.append("from the login screen (English): %d credits of the client, %d of the game"
                      % (len(shown["credits"]), len(shown["gameCredits"])))
    finally:
        other.close()
    clear_windows(session)
    close_chat(session)
    session.tap_control("settings")
    session.until("the settings window", lambda: window_open(session, "settings"), 4)
    try:
        check_license(session, "settingsLicense", "settings, in the game's language",
                      args.screenshots and args.screenshots / "phone-license-game.png")
    finally:
        if window_open(session, "settings"):
            session.tap_control("closeSettings")
    result.append("from the settings (game's language); keyboard and finger")
    result.append(check_license_early(args))
    return "; ".join(result)


# For the install card step: the browsers the page is taken for. An iPhone's Safari is every tab's (PHONE_USER_AGENT).
IPAD_USER_AGENT = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) "
                   "Version/18.5 Safari/605.1.15")         # an iPad's Safari says it is a Mac's, with touch
CHROME_IOS_USER_AGENT = ("Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like "
                         "Gecko) CriOS/138.0.7204.156 Mobile/15E148 Safari/604.1")
FIREFOX_IOS_USER_AGENT = ("Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like "
                          "Gecko) FxiOS/141.0 Mobile/15E148 Safari/605.1.15")
ANDROID_CHROME_USER_AGENT = ("Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) "
                             "Chrome/138.0.0.0 Mobile Safari/537.36")
DESKTOP_CHROME_USER_AGENT = ("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
                             "Chrome/138.0.0.0 Safari/537.36")
DESKTOP_FIREFOX_USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64; rv:141.0) Gecko/20100101 Firefox/141.0"
# A Chromium browser's install prompt, offered when the test asks (smokeOfferInstall()): prompt() counts its calls and
# answers with smokeInstall.outcome, as BeforeInstallPromptEvent does (prompt() and userChoice both resolve).
FAKE_INSTALL_PROMPT = """(() => {
  window.smokeInstall = { prompts: 0, outcome: 'accepted', offers: 0, prevented: null };
  window.smokeOfferInstall = () => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    let choose = null;
    const choice = new Promise((resolve) => { choose = resolve; });
    e.platforms = ['web'];
    e.userChoice = choice;
    e.prompt = () => {
      window.smokeInstall.prompts++;
      // 'never': the person still looking at the browser's question.
      if (window.smokeInstall.outcome !== 'never') setTimeout(() => choose({ outcome: window.smokeInstall.outcome, platform: 'web' }), 150);
      return choice;
    };
    window.smokeInstall.offers++;
    window.dispatchEvent(e);
    window.smokeInstall.prevented = e.defaultPrevented;
  };
})();"""
# The page opened as the installed app: the display mode the manifest asks for.
STANDALONE = """(() => {
  const real = window.matchMedia.bind(window);
  window.matchMedia = (query) => {
    const list = real(query);
    if (!/display-mode:\\s*standalone/.test(query)) return list;
    return { matches: true, media: query, onchange: null, addEventListener() {}, removeEventListener() {},
      addListener() {}, removeListener() {}, dispatchEvent() { return true; } };
  };
})();"""
# The page opened from an iPhone's home screen: Safari's own sign of it.
IOS_STANDALONE = "Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true, configurable: true });"
# A browser whose storage throws (blocked cookies, a private mode that refuses it).
NO_STORAGE = """Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked by the smoke test', 'SecurityError'); }, configurable: true });"""
INSTALL_DAYS = 14                   # how long "Not now" puts the install card away (js/install.js, NOT_NOW_DAYS)
INSTALL_FIELDS = ("loginUser", "loginPassword", "newAccount", "loginButton")


def install_card(session):
    """The test API's install(); a client without the install card fails here, in words."""
    if not session.js("typeof window.webClient.install === 'function'"):
        raise Failure("the client has no install card (the test API has no install())")
    return session.read("install()")


def install_tab(args, script=None, user_agent=PHONE_USER_AGENT, platform="iPhone", touch=True, lang="en"):
    """A tab of the login screen as the browser named sees it, loaded and with its game file read."""
    url = args.url + ("&" if "?" in args.url else "?") + "lang=" + lang
    tab = Session(args.cdp_port, url, script, user_agent=user_agent, platform=platform, touch=touch)
    try:
        step_page(tab, args)
        install_card(tab)
    except BaseException:
        tab.close()
        raise
    return tab


def overlaps(a, b):
    return a["x"] < b["x"] + b["width"] and b["x"] < a["x"] + a["width"] and a["y"] < b["y"] + b["height"] \
        and b["y"] < a["y"] + a["height"]


def check_install_layout(tab, what):
    """The install card on the screen as it is now: clear of the login's fields, its buttons a finger's size and
    reachable (the login screen scrolls to it), nothing over them."""
    card = tab.read("controlBox('installCard')")
    if not card:
        raise Failure("%s: the install card does not show" % what)
    for field in INSTALL_FIELDS:
        box = tab.read("controlBox(%s)" % json.dumps(field))
        if box and overlaps(box, card):
            raise Failure("%s: the install card lies over the login's %s: %r over %r" % (what, field, card, box))
    width = tab.js("innerWidth")
    if card["x"] < -0.5 or card["x"] + card["width"] > width + 0.5:
        raise Failure("%s: the install card sticks out of the screen: %r in %d" % (what, card, width))
    for control in ("installButton", "installNotNow"):
        tab.js("document.getElementById(%s).scrollIntoView({block: 'nearest'})"
               % json.dumps({"installButton": "install-button", "installNotNow": "install-not-now"}[control]))
        tab.frames(2)
        box = tab.read("controlBox(%s)" % json.dumps(control))
        if not box or box["height"] < MIN_TOUCH - 0.1 or box["width"] < MIN_TOUCH - 0.1:
            raise Failure("%s: the install card's %s is not a finger's size: %r" % (what, control, box))
        if not tab.read("controlOnTop(%s)" % json.dumps(control)):
            raise Failure("%s: the install card's %s cannot be reached: something lies over it" % (what, control))
    tab.js("document.getElementById('login-screen').scrollTop = 0")
    tab.frames(2)


def check_install_steps(tab, what):
    """The install steps, open: inside the screen, its Done button on top, its steps scrolling when taller."""
    width, height = tab.js("innerWidth"), tab.js("innerHeight")
    box = tab.read("controlBox('installSteps')")
    if not box or box["x"] < -0.5 or box["y"] < -0.5 or box["x"] + box["width"] > width + 0.5 \
            or box["y"] + box["height"] > height + 0.5:
        raise Failure("%s: the install steps are not inside the screen: %r in %d x %d" % (what, box, width, height))
    for control in ("installStepsDone", "installStepsClose"):
        there = tab.read("controlBox(%s)" % json.dumps(control))
        if not there or there["height"] < MIN_TOUCH - 0.1 or not tab.read("controlOnTop(%s)" % json.dumps(control)):
            raise Failure("%s: the install steps' %s is not a finger's size on top: %r" % (what, control, there))


def step_install_card(session, args):
    """The install card of the login screen, which offers to install the game as an app on the device. On an
    iPhone's Safari (every tab's browser) it shows and opens the install steps: Share, "Add to Home Screen", Add,
    each with its picture; a dialog that takes the focus, keeps Tab inside, closes with Escape and gives the
    focus back. Clear of the login's fields, with finger-sized buttons, on a phone, sideways and on a computer,
    also with a game's longer texts, and the steps made taller than the screen. "Not now" puts it away for 14
    days, kept by the browser (shown again once they pass) or for the page where storage is blocked. In Spanish
    nothing untranslated. An iPad's Safari (a Mac's name with touch) says where its Share is; Chrome on an iPhone
    has its own first step; another browser there opens the page in Safari first. Opened as the installed app
    (the display mode, or an iPhone's navigator.standalone) it never shows. A Chromium browser (the install
    prompt fed: beforeinstallprompt) shows it only once the prompt is offered, keeps the browser's own banner
    away, asks the prompt once from the button and hides it when accepted, put away as "Not now" when declined,
    and gone when the app is installed (appinstalled); without the offer nothing shows, as on a Mac's Safari
    and a computer's Firefox."""
    result = []
    forget = "setInstallNotNow(null)"
    tab = install_tab(args)
    try:
        tab.read(forget)
        tab.close()
        tab = install_tab(args)
        shown = install_card(tab)
        if not shown["shown"] or shown["way"] != "steps" or shown["device"] != "iphone" or shown["browser"] != "safari":
            raise Failure("on an iPhone's Safari the install card is %r, not shown with the Safari steps" % shown)
        if tab.read("errors()"):
            raise Failure("JavaScript errors: %s" % "; ".join(tab.read("errors()")[:3]))
        three_screens(tab, args, lambda what: check_install_layout(tab, what), "install-card")
        # A game's longer texts: three times as long, on the three screens.
        tab.js("for (const id of ['install-text', 'install-button']) { const e = document.getElementById(id); "
               "e.textContent = [e.textContent, e.textContent, e.textContent].join(' '); }")
        three_screens(tab, args, lambda what: check_install_layout(tab, what + ", with long texts"), "install-card-long")
        result.append("an iPhone's Safari: shown, clear of the fields on a phone, sideways and on a computer, also "
                      "with long texts")
        # The install steps, by finger.
        tab.tap_control("installButton")
        tab.until("the install steps to open", lambda: install_card(tab)["stepsOpen"], 3)
        steps = install_card(tab)
        wanted = [tab.read("text(%s)" % json.dumps(key)) for key in
                  ("install.shareIphone", "install.addToHomeScreen", "install.add")]
        if [s["text"] for s in steps["steps"]] != wanted:
            raise Failure("the install steps of an iPhone's Safari say %r, not %r" % (steps["steps"], wanted))
        note = tab.read("text('install.already')")
        if not tab.js("document.getElementById('install-steps').innerText.includes(%s)" % json.dumps(note)):
            raise Failure("the install steps do not say to open the app from the Home Screen if it is installed already")
        if [s["icon"] for s in steps["steps"]] != ["share", "addToHomeScreen", None]:
            raise Failure("the install steps' pictures are %r, not Share's and Add to Home Screen's" % steps["steps"])
        if tab.read("focused()") not in ("installStepsClose", "installStepsDone"):
            raise Failure("the install steps opened with the focus on %r" % tab.read("focused()"))
        three_screens(tab, args, lambda what: check_install_steps(tab, what), "install-steps")
        tab.js("for (const e of document.querySelectorAll('#install-step-list .install-step-text')) "
               "e.textContent = Array(8).fill(e.textContent).join(' ');")
        def tall(what):
            check_install_steps(tab, what + ", made taller than the screen")
            moved = tab.js("(() => { const e = document.getElementById('install-step-list'); e.scrollTop = 400; "
                           "const moved = e.scrollTop; e.scrollTop = 0; return moved; })()")
            if not moved:
                raise Failure("%s: the install steps taller than the screen do not scroll" % what)
        three_screens(tab, args, tall, "install-steps-tall")
        tab.tap_control("installStepsDone")
        tab.until("Done to close the install steps", lambda: not install_card(tab)["stepsOpen"], 3)
        if not install_card(tab)["shown"]:
            raise Failure("closing the install steps put the install card away")
        # By keyboard: Enter on the button, Tab inside, Escape closes and the focus comes back.
        tab.desktop(True)
        try:
            tab.js("document.getElementById('install-button').focus()")
            for kind in ("keyDown", "keyUp"):      # Enter as a keyboard gives it, with its character: it presses a button
                tab.cdp.call("Input.dispatchKeyEvent", type=kind, key="Enter", code="Enter", windowsVirtualKeyCode=13,
                             **({"text": "\r"} if kind == "keyDown" else {}))
            tab.until("Enter to open the install steps", lambda: install_card(tab)["stepsOpen"], 3)
            for _ in range(4):
                press(tab, "Tab")
                if not tab.js("!!document.activeElement.closest('#install-steps')"):
                    raise Failure("Tab took the focus out of the install steps")
            press(tab, "Escape")
            tab.until("Escape to close the install steps", lambda: not install_card(tab)["stepsOpen"], 3)
            if tab.read("focused()") != "installButton":
                raise Failure("after Escape the focus is on %r, not on the install card's button" % tab.read("focused()"))
        finally:
            tab.desktop(False)
        result.append("its steps: Share, Add to Home Screen, Add with their pictures, inside the three screens and "
                      "scrolling when tall; by finger and by keys")
        # Not now: away, kept for 14 days.
        before = tab.js("Date.now()")
        tab.tap_control("installNotNow")
        tab.until("Not now to put the install card away", lambda: not install_card(tab)["shown"], 3)
        until = install_card(tab)["notNowUntil"]
        if not until or abs(until - before - INSTALL_DAYS * 86400000) > 60000:
            raise Failure("Not now keeps the card away until %r, not %d days from now" % (until, INSTALL_DAYS))
        tab.close()
        tab = install_tab(args)
        if install_card(tab)["shown"]:
            raise Failure("the install card put away with Not now shows again on loading the page")
        tab.read("setInstallNotNow(Date.now() - 1000)")
        tab.close()
        tab = install_tab(args)
        if not install_card(tab)["shown"]:
            raise Failure("the install card does not come back once its %d days have passed" % INSTALL_DAYS)
        result.append("Not now: away for %d days, back after them" % INSTALL_DAYS)
    finally:
        tab.close()
    # Spanish: nothing untranslated, its own words.
    tab = install_tab(args, lang="es")
    try:
        if not install_card(tab)["shown"] or tab.read("controlText('installButton')") == "Install the game":
            raise Failure("in Spanish the install card is %r, with the button %r"
                          % (install_card(tab), tab.read("controlText('installButton')")))
        tab.tap_control("installButton")
        tab.until("the install steps in Spanish", lambda: install_card(tab)["stepsOpen"], 3)
        leftover = tab.read("untranslated()")
        if leftover:
            raise Failure("untranslated texts in the install steps: %s" % ", ".join(leftover[:5]))
    finally:
        tab.close()
    # The other browsers of an iPhone or an iPad.
    for agent, platform, device, browser, first in (
            (IPAD_USER_AGENT, "MacIntel", "ipad", "safari", "install.shareIpad"),
            (CHROME_IOS_USER_AGENT, "iPhone", "iphone", "chrome", "install.shareChrome"),
            (FIREFOX_IOS_USER_AGENT, "iPhone", "iphone", "other", "install.inSafari")):
        tab = install_tab(args, user_agent=agent, platform=platform)
        try:
            shown = install_card(tab)
            if not shown["shown"] or shown["device"] != device or shown["browser"] != browser:
                raise Failure("as %s on an %s the install card is %r" % (browser, device, shown))
            tab.tap_control("installButton")
            tab.until("the install steps", lambda: install_card(tab)["stepsOpen"], 3)
            said = install_card(tab)["steps"]
            if not said or said[0]["text"] != tab.read("text(%s)" % json.dumps(first)):
                raise Failure("as %s on an %s the install steps begin %r, not with %s" % (browser, device, said, first))
        finally:
            tab.close()
    result.append("an iPad's Safari, Chrome and Firefox on an iPhone: each its own first step")
    # The installed app, both ways of knowing it.
    for script, how in ((STANDALONE, "the display mode"), (IOS_STANDALONE, "navigator.standalone")):
        tab = install_tab(args, script)
        try:
            tab.wait(1)
            shown = install_card(tab)
            if shown["shown"] or not shown["installed"]:
                raise Failure("opened as the installed app (%s) the install card is %r" % (how, shown))
        finally:
            tab.close()
    result.append("none in the installed app")
    # Storage blocked: Not now for the page only, and no error.
    tab = install_tab(args, NO_STORAGE)
    try:
        if not install_card(tab)["shown"]:
            raise Failure("with storage blocked the install card does not show")
        tab.tap_control("installNotNow")
        tab.until("Not now with storage blocked", lambda: not install_card(tab)["shown"], 3)
        if tab.read("errors()"):
            raise Failure("JavaScript errors with storage blocked: %s" % "; ".join(tab.read("errors()")[:3]))
    finally:
        tab.close()
    # No way to install: a Mac's Safari, a computer's Firefox and Chrome before any offer.
    for agent, platform, touch, what in ((IPAD_USER_AGENT, "MacIntel", False, "a Mac's Safari"),
                                         (DESKTOP_FIREFOX_USER_AGENT, "Linux x86_64", False, "a computer's Firefox"),
                                         (ANDROID_CHROME_USER_AGENT, "Linux armv8l", True, "Chrome without an offer")):
        tab = install_tab(args, FAKE_INSTALL_PROMPT, user_agent=agent, platform=platform, touch=touch)
        try:
            tab.wait(1.5)
            if install_card(tab)["shown"]:
                raise Failure("on %s, with no way to install, the install card shows: %r" % (what, install_card(tab)))
        finally:
            tab.close()
    result.append("none on a Mac's Safari, a computer's Firefox or before Chrome's offer")
    # Chrome on Android, the prompt fed: shown once offered, asked once, gone when accepted and when installed.
    tab = install_tab(args, FAKE_INSTALL_PROMPT, user_agent=ANDROID_CHROME_USER_AGENT, platform="Linux armv8l")
    try:
        tab.js("window.smokeOfferInstall()")
        tab.until("the install card once the prompt is offered", lambda: install_card(tab)["shown"], 3)
        shown = install_card(tab)
        if shown["way"] != "prompt" or not tab.js("window.smokeInstall.prevented"):
            raise Failure("offered the install prompt the card is %r, the browser's banner %s" % (
                shown, "kept away" if tab.js("window.smokeInstall.prevented") else "not kept away"))
        check_install_layout(tab, "Chrome on a phone")
        tab.double_tap("installButton")
        tab.until("the prompt's answer", lambda: not install_card(tab)["shown"], 3)
        if tab.js("window.smokeInstall.prompts") != 1:
            raise Failure("two taps on the install card's button asked the prompt %d times" % tab.js("window.smokeInstall.prompts"))
        if install_card(tab)["stepsOpen"]:
            raise Failure("the install card's button opened the install steps where the prompt was offered")
        tab.js("window.smokeOfferInstall()")
        tab.until("the card offered again", lambda: install_card(tab)["shown"], 3)
        tab.js("window.dispatchEvent(new Event('appinstalled'))")
        tab.until("the card gone once the app is installed", lambda: not install_card(tab)["shown"], 3)
        tab.js("window.smokeOfferInstall()")
        tab.until("the card offered once more", lambda: install_card(tab)["shown"], 3)
        tab.js("window.smokeInstall.outcome = 'dismissed'")
        tab.tap_control("installButton")
        tab.until("the prompt declined", lambda: not install_card(tab)["shown"], 3)
        if not install_card(tab)["notNowUntil"]:
            raise Failure("the prompt declined does not put the card away as Not now")
        tab.js("window.smokeOfferInstall()")
        tab.wait(0.5)
        if install_card(tab)["shown"]:
            raise Failure("after the prompt was declined, the next offer shows the card again")
        if tab.read("errors()"):
            raise Failure("JavaScript errors: %s" % "; ".join(tab.read("errors()")[:3]))
        tab.read(forget)
    finally:
        tab.close()
    # A new version while the install prompt is out: the page does not reload over the browser's question.
    tab = install_tab(args, FAKE_INSTALL_PROMPT + FAKE_VERSION, user_agent=ANDROID_CHROME_USER_AGENT,
                      platform="Linux armv8l")
    try:
        tab.js("window.smokeOfferInstall(); window.smokeInstall.outcome = 'never'")
        tab.until("the install card offered", lambda: install_card(tab)["shown"], 3)
        tab.tap_control("installButton")
        tab.until("the install prompt out", lambda: install_card(tab)["asking"], 3)
        tab.js("window.smokeBeforeReload = true; sessionStorage.setItem('smokeVersion', %s)" % json.dumps(NEVER_SERVED))
        tab.read("setVersionCheckEvery(300)")
        tab.wait(2.5)
        if not tab.js("window.smokeBeforeReload === true"):
            raise Failure("the page reloaded by itself for a new version while the browser's install prompt was out")
        if tab.read("version()")["served"] != NEVER_SERVED:
            raise Failure("no version check found the other version: %r" % tab.read("version()"))
        tab.js("sessionStorage.removeItem('smokeVersion')")
    finally:
        tab.close()
    result.append("no reload by itself for a new version while the prompt is out")
    # Chrome on a computer: a click asks the prompt.
    tab = install_tab(args, FAKE_INSTALL_PROMPT, user_agent=DESKTOP_CHROME_USER_AGENT, platform="Linux x86_64",
                      touch=False)
    try:
        tab.desktop(True)
        tab.js("window.smokeOfferInstall()")
        tab.until("the install card on a computer", lambda: install_card(tab)["shown"], 3)
        check_install_layout(tab, "Chrome on a computer")
        tab.click(tab.read("controlPoint('installButton')"))
        tab.until("the prompt asked by a click", lambda: tab.js("window.smokeInstall.prompts") == 1, 3)
    finally:
        tab.read(forget)
        tab.close()
    result.append("Chrome (fed): shown once offered with the banner kept away, one prompt for two taps, gone when "
                  "accepted or installed, put away when declined; a click on a computer")
    return "; ".join(result)


# For the server list and game world steps: every WebSocket the page opens is listed (window.smokeSockets), with
# whether it opened and whether it is closed by now.
WATCH_SOCKETS = """(() => {
  const Real = window.WebSocket;
  window.smokeSockets = [];
  window.WebSocket = function (url, protocols) {
    const socket = protocols === undefined ? new Real(url) : new Real(url, protocols);
    const entry = { url: String(url), at: performance.now(), opened: false, closed: false };
    window.smokeSockets.push(entry);
    socket.addEventListener('open', () => { entry.opened = true; });
    socket.addEventListener('close', () => { entry.closed = true; });
    return socket;
  };
  window.WebSocket.prototype = Real.prototype;
  Object.assign(window.WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
})();"""
# For the server list step: /config.json arrives 3 s late, after the game file has shown the login form.
SLOW_CONFIG = """(() => {
  const real = window.fetch;
  window.fetch = function (input, init) {
    const url = String((input && input.url) || input);
    if (/(^|\\/)config\\.json$/.test(url)) return new Promise((r) => setTimeout(r, 3000)).then(() => real.call(this, input, init));
    return real.call(this, input, init);
  };
})();"""
MIN_TOUCH = 44                     # CSS pixels: the least height of something a finger taps


def sockets(session):
    """The WebSockets a page loaded with WATCH_SOCKETS opened, oldest first: url, opened, closed."""
    return json.loads(session.js("JSON.stringify(window.smokeSockets)"))


def server_choice(session):
    """The test API's servers(); a client without a server list fails here, in words."""
    if not session.js("typeof window.webClient.servers === 'function'"):
        raise Failure("the client has no server list (the test API has no servers())")
    return session.read("servers()")


def game_worlds(session):
    """The test API's gameWorlds(); a client without the game world choice fails here, in words."""
    if not session.js("typeof window.webClient.gameWorlds === 'function'"):
        raise Failure("the client has no game world choice (the test API has no gameWorlds())")
    return session.read("gameWorlds()")


def checks_done(session, timeout=12):
    """Waits until no server check is out and every server has a server state; returns servers()."""
    return session.until("every server check to end", lambda: (lambda shown: shown if all(
        entry["state"] in ("online", "notAnswering") for entry in shown["servers"]) else None)(server_choice(session)),
        timeout)


def socket_of(entry, page):
    """Where a connection to the login server of a server of /config.json's list goes: the address of its
    bridge as the page resolves it, then the game host and port."""
    bridge = entry["bridge"]
    if not re.match(r"wss?://", bridge):
        bridge = re.sub(r"^http", "ws", urllib.parse.urljoin(page, bridge))
    return "%s/%s/%d" % (bridge.rstrip("/"), entry["gameHost"], entry["gamePort"])


def bridge_of(entry, page):
    return socket_of(entry, page).rsplit("/", 2)[0] + "/"


def upgrade_status(url, path):
    """The status the file server answers a WebSocket connection that asks for `path`, or None."""
    address = urllib.parse.urlparse(url)
    request = ("GET %s HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
               "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n"
               % (path, address.netloc, base64.b64encode(os.urandom(16)).decode()))
    try:
        with socket.create_connection((address.hostname, address.port or 80), timeout=10) as s:
            s.sendall(request.encode())
            answer = b""
            while b"\r\n" not in answer:
                chunk = s.recv(4096)
                if not chunk:
                    break
                answer += chunk
    except OSError:
        return None
    parts = answer.split(b"\r\n", 1)[0].split()
    return int(parts[1]) if len(parts) >= 2 and parts[1].isdigit() else None


def step_one_server(session, args):
    """A deployment with one server, which is today's: the login screen shows no server choice, no server check
    goes out (the page opens no connection before a login), and the session played says which server and game
    world it is on without anybody having been asked."""
    config = json.loads(fetch(args.url, "config.json"))
    if len(config.get("servers") or []) > 1:
        raise Skip("%s lists several servers: this step is for a page with one" % args.url)
    other = Session(args.cdp_port, args.url, WATCH_SOCKETS)
    try:
        step_page(other, args)
        shown = server_choice(other)
        if shown["shown"] or len(shown["servers"]) != 1:
            raise Failure("with one server the login screen shows a server choice: %r" % shown)
        for control in ("serverOption:0", "serverCheck"):
            if other.read("controlBox(%s)" % json.dumps(control)):
                raise Failure("with one server the control %s is on screen" % control)
        other.wait(2.5)
        opened = sockets(other)
        shown = server_choice(other)
        if opened or shown["checks"] or shown["servers"][0]["state"]:
            raise Failure("with one server the page checked it: %d connection(s) opened, %d server check(s), "
                          "state %r" % (len(opened), shown["checks"], shown["servers"][0]["state"]))
        if other.read("errors()"):
            raise Failure("JavaScript errors: %s" % "; ".join(other.read("errors()")[:3]))
    finally:
        other.close()
    played = server_choice(session)
    host, port = config.get("gameHost"), config.get("gamePort", 6901)
    on = played["servers"][0]
    if (host and on["gameHost"] != host) or on["gamePort"] != port or played["chosen"] != on["name"]:
        raise Failure("the session does not play on the server of /config.json (%s:%s): %r" % (host, port, played))
    worlds = game_worlds(session)
    if worlds["open"] or not worlds["entered"] or worlds["listed"] != 1:
        raise Failure("the session played, on a server with one game world, reports %r" % worlds)
    return "no server choice, no control of it and no connection opened in 2.5 s on the login screen; the " \
           "session is on %s:%d, game world %r, without a question" % (on["gameHost"], on["gamePort"], worlds["entered"])


def step_server_list(session, args):
    """A deployment that lists two servers (--servers-url): this world's (--server) and one where nothing listens
    (--silent-server), which comes first. The server choice shows both above the user, finger-sized, with the
    description of the chosen one; one server check each finds one online and the other not answering, with
    its connection closed and nothing asked again on a timer; the choice is made by touch and by keyboard and is
    remembered after loading the page again; "check again" asks once more; a login on the server that does not
    answer fails in words; on the live one it enters, and every connection of the session, a reconnection's
    included, goes to that server; the file server passes on nothing that the list does not name. The second
    account plays it, in a tab of its own."""
    if not args.servers_url:
        raise Skip("no page that lists several servers given (--servers-url)")
    if not args.second_user:
        raise Skip("no second player given (--second-user)")
    if not args.server or not args.silent_server:
        raise Failure("--servers-url needs --server NAME and --silent-server NAME")
    password = os.environ["SMOKE_SECOND_PASSWORD"]
    page = args.servers_url
    try:
        config = json.loads(fetch(page, "config.json"))
    except (OSError, ValueError) as error:
        raise Failure("%s serves no /config.json: %s" % (page, error))
    listed = config.get("servers") or []
    names = [entry.get("name") for entry in listed]
    if args.server not in names or args.silent_server not in names:
        raise Failure("/config.json of %s lists the servers %r, not %r and %r" % (
            page, names, args.silent_server, args.server))
    live, silent = names.index(args.server), names.index(args.silent_server)
    if live == 0:
        raise Failure("the live server is the first of the list: the test needs it later, to tell a remembered "
                      "choice from the default")
    result = []
    other = Session(args.cdp_port, page, WATCH_SOCKETS)
    try:
        step_page(other, args)
        server_choice(other)
        other.js("window.webClient.forgetServer()")       # what an earlier run chose
        load_page_again(other)
        other.until("the game file to be read", lambda: other.js("!document.body.classList.contains('loading')"), 15)

        # 0. A form sent before the server choice is there (the list arrives late): the button is off until
        # then, and a form sent all the same waits, so no password leaves for a server that was not shown.
        early = Session(args.cdp_port, page, SLOW_CONFIG + WATCH_SOCKETS)
        try:
            early.until("the login form before the server list", lambda: early.js(
                "typeof window.webClient === 'object' && !document.body.classList.contains('loading')"), 15)
            if server_choice(early)["shown"]:
                raise Failure("the server list was not late: the test could not send the form before it")
            if not early.read("loginStatus()")["busy"]:
                raise Failure("before the server choice is there the login button can be pressed")
            before = last_login[0]
            submit_login(early, "login", args.second_user, password)
            early.wait(1.0)
            if sockets(early) or server_choice(early)["shown"]:
                raise Failure("a form sent before the server choice was there opened %d connection(s)" % len(sockets(early)))
            early.until("the server choice", lambda: server_choice(early)["shown"], 10)
            early.until("the early login to fail on the first server", lambda: login_refused(early), 30)
            last_login[0] = before             # the first server is the silent one: it reached no login server
            # One server check each, and the login: to the first server, the one the choice shows.
            opened = [entry["url"] for entry in sockets(early)]
            elsewhere = [url for url in opened if url != socket_of(listed[0], page)]
            if elsewhere != [socket_of(listed[live], page)] or len(opened) < 3 or server_choice(early)["chosen"] != names[0]:
                raise Failure("the form sent early opened %r, the chosen server being %r" % (
                    opened, server_choice(early)["chosen"]))
            result.append("a form sent before the list arrived waited for the server choice")
        finally:
            early.close()

        # 1. The control: both servers, the first one chosen, its description, above the user, finger-sized.
        shown = server_choice(other)
        if not shown["shown"] or [entry["name"] for entry in shown["servers"]] != names:
            raise Failure("the server choice does not show the servers %r: %r" % (names, shown))
        if shown["chosen"] != names[0] or shown["description"] != listed[0].get("description", ""):
            raise Failure("with nothing remembered the first server is not the chosen one, or its description "
                          "does not show: %r" % shown)
        boxes = [other.read("controlBox('serverOption:%d')" % at) for at in range(len(names))]
        user = other.read("controlBox('loginUser')")
        if not all(boxes) or not user or any(box["height"] < MIN_TOUCH for box in boxes):
            raise Failure("a server of the choice is not on screen or is under %d px high: %r" % (MIN_TOUCH, boxes))
        if max(box["y"] + box["height"] for box in boxes) > user["y"]:
            raise Failure("the server choice is not above the user field: %r, user at %r" % (boxes, user))
        for at, name in enumerate(names):
            if name not in other.read("controlText('serverOption:%d')" % at):
                raise Failure("the option %d of the server choice does not show the name %r" % (at, name))

        # 2. One server check each: online and not answering; their connections closed; none on a timer.
        def states():
            return [entry["state"] for entry in checks_done(other)["servers"]]

        def expect_states(when):
            got = states()
            if got[live] != "online" or got[silent] != "notAnswering":
                raise Failure("%s: the server states are %r, not online for %r and not answering for %r" % (
                    when, dict(zip(names, got)), args.server, args.silent_server))

        def expect_checks(when, since=0):
            """One connection per server since `since`, each to its login server, all closed."""
            opened = other.until("the connections of the server checks to close", lambda: (lambda all_: all_ if all(
                entry["closed"] for entry in all_) else None)(sockets(other)), 5)[since:]
            wanted = sorted(socket_of(entry, page) for entry in listed)
            if sorted(entry["url"] for entry in opened) != wanted:
                raise Failure("%s: the page opened %r, not one connection to each login server (%r)" % (
                    when, [entry["url"] for entry in opened], wanted))
            return since + len(opened)

        expect_states("when the login screen appears")
        count = expect_checks("when the login screen appears")
        if other.read("text('servers.state.online')") not in other.read("controlText('serverOption:%d')" % live):
            raise Failure("the option of %r does not say it is online: %r" % (
                args.server, other.read("controlText('serverOption:%d')" % live)))
        if other.read("text('servers.state.notAnswering')") not in other.read("controlText('serverOption:%d')" % silent):
            raise Failure("the option of %r does not say it is not answering: %r" % (
                args.silent_server, other.read("controlText('serverOption:%d')" % silent)))
        other.wait(4.0)
        if len(sockets(other)) != count:
            raise Failure("server checks went on by themselves: %d connections after 4 s, not %d" % (
                len(sockets(other)), count))
        result.append("both servers shown above the user, %s online and %s not answering after one check each, "
                      "none repeated in 4 s" % (args.server, args.silent_server))

        # 3. The choice: by touch, by keyboard; no server check for choosing; remembered after a reload.
        other.tap_control("serverOption:%d" % live)
        chosen = other.until("the tapped server to be the chosen one", lambda: (lambda shown: shown if (
            shown["chosen"] == args.server) else None)(server_choice(other)), 3)
        if chosen["description"] != listed[live].get("description", ""):
            raise Failure("the description shown is not the chosen server's: %r" % chosen["description"])
        if len(sockets(other)) != count:
            raise Failure("choosing a server opened %d connection(s)" % (len(sockets(other)) - count))
        load_page_again(other)
        other.until("the game file to be read", lambda: other.js("!document.body.classList.contains('loading')"), 15)
        if server_choice(other)["chosen"] != args.server:
            raise Failure("after loading the page again the chosen server is %r, not the one chosen before (%r)" % (
                server_choice(other)["chosen"], args.server))
        expect_states("after loading the page again")
        count = expect_checks("after loading the page again")
        # By keyboard, on the page just loaded: the first Tab reaches the chosen server, the arrows change it.
        press(other, "Tab")
        if server_choice(other)["focused"] != live:
            raise Failure("the first Tab of the page does not reach the chosen server of the server choice: the "
                          "focus is on option %r" % server_choice(other)["focused"])
        press(other, "ArrowUp")
        other.until("the arrow up to choose the server before", lambda: server_choice(other)["chosen"] == names[live - 1], 3)
        press(other, "ArrowDown")
        other.until("the arrow down to choose the server after", lambda: server_choice(other)["chosen"] == args.server, 3)
        if len(sockets(other)) != count:
            raise Failure("choosing a server with the keys opened %d connection(s)" % (len(sockets(other)) - count))
        other.tap_control("serverCheck")
        other.until("the check asked for to go out", lambda: len(sockets(other)) > count, 5, step=0.05)
        expect_states("after asking again")
        count = expect_checks("after asking again", count)
        result.append("chosen by touch and by the arrow keys without a check, remembered after a reload, "
                      "checked again when asked")

        # 4. A login on the server that does not answer: words, and the login screen stays.
        other.tap_control("serverOption:%d" % silent)
        other.until("the silent server chosen", lambda: server_choice(other)["chosen"] == args.silent_server, 3)
        before = last_login[0]
        submit_login(other, "login", args.second_user, password)
        other.until("the login on the server that does not answer to fail", lambda: login_refused(other), 30)
        last_login[0] = before             # it reached no login server
        said = other.read("loginStatus()")["text"]
        where = other.read("text('connection.login')")
        readable = [other.read("text(%s, {where: %s})" % (json.dumps(key), json.dumps(where)))
                    for key in ("error.cannotConnect", "error.noResponse", "error.closed")]
        if said not in readable or not other.read("windows()")["login"]:
            raise Failure("the login on a server that does not answer says %r (wanted one of %r), login screen: %r"
                          % (said, readable, other.read("windows()")["login"]))
        tried = sockets(other)[count:]
        if not tried or any(entry["url"] != socket_of(listed[silent], page) for entry in tried):
            raise Failure("the login on %r opened %r" % (args.silent_server, [entry["url"] for entry in tried]))
        count += len(tried)
        if server_choice(other)["canChange"] is not True:
            raise Failure("after the failed login the server choice cannot be changed")

        # 5. The live one: the login works and everything of the session goes to it.
        other.tap_control("serverOption:%d" % live)
        other.until("the live server chosen", lambda: server_choice(other)["chosen"] == args.server, 3)
        login_slot(session)
        log_in(other, args.second_user, password, args.second_character or args.second_user)
        in_view(other)
        prefix = bridge_of(listed[live], page)

        def expect_on_live(when, since):
            opened = sockets(other)[since:]
            astray = [entry["url"] for entry in opened if not entry["url"].startswith(prefix)]
            if not opened or astray:
                raise Failure("%s: %d connection(s), of which %r do not go through the chosen server's bridge (%s)"
                              % (when, len(opened), astray, prefix))
            return since + len(opened)

        if sockets(other)[count]["url"] != socket_of(listed[live], page):
            raise Failure("the login did not go to the chosen server's login server: %r" % sockets(other)[count]["url"])
        count = expect_on_live("the login", count)
        playing = server_choice(other)
        if playing["chosen"] != args.server or playing["shown"] or playing["canChange"]:
            raise Failure("in the game the server is %r, the choice shown: %r, changeable: %r" % (
                playing["chosen"], playing["shown"], playing["canChange"]))
        folder = listed[live].get("data", "data/")
        asked = json.loads(other.js("JSON.stringify(performance.getEntriesByType('resource').map((e) => e.name))"))
        maps = [name for name in asked if name.endswith(".tmx")]
        if not maps or any(urllib.parse.urljoin(page, folder) not in name for name in maps):
            raise Failure("the maps were not asked for in the chosen server's data folder (%s): %r" % (folder, maps[:3]))
        other.js("window.webClient.dropConnection()")
        other.until("the lost connection to be noticed", lambda: connection(other)["status"] != "connected", 5, step=0.1)
        back_in_game(other, "a reconnection on the chosen server")
        count = expect_on_live("the reconnection", count)
        if server_choice(other)["chosen"] != args.server:
            raise Failure("after the reconnection the server is %r" % server_choice(other)["chosen"])
        result.append("a login on %s fails with %r; on %s it enters, with its data folder (%s) and every "
                      "connection, a reconnection's too, through its bridge" % (args.silent_server, said, args.server, folder))

        # 6. Back on the login screen the choice is there again, with a server check each.
        other.js("document.getElementById('log-out').click()")
        other.until("the login screen", lambda: other.read("windows()")["login"], 5)
        again = server_choice(other)
        if not again["shown"] or again["chosen"] != args.server or not again["canChange"]:
            raise Failure("back on the login screen the server choice is %r" % again)
        expect_states("back on the login screen")
        expect_checks("back on the login screen", count)
        if other.read("errors()"):
            raise Failure("JavaScript errors: %s" % "; ".join(other.read("errors()")[:3]))
    finally:
        other.close()

    # 7. The pass-through: only what the list names.
    entry = listed[live]
    if re.match(r"wss?://", entry["bridge"]):
        result.append("the pass-through was not tried (the page reaches that bridge by itself)")
    else:
        base = "/" + entry["bridge"].strip("/")
        host, port = entry["gameHost"], entry["gamePort"]
        own = urllib.parse.urlparse(page).hostname
        cases = [("%s/%s/%d" % (base, host, port), 101, "the listed login server")]
        for stranger in sorted({"10.255.255.1", "127.0.0.2", own} - {host}):
            cases.append(("%s/%s/%d" % (base, stranger, port), 403, "a game host that is not this server's"))
            cases.append(("/%s/%d" % (stranger, port), 403, "a game host no server has, without a number"))
        cases.append(("/bridge/%d/%s/%d" % (len(listed), host, port), 403, "a server past the end of the list"))
        cases.append(("/bridge/99/%s/%d" % (host, port), 403, "a server that is not listed"))
        for path, wanted, what in cases:
            got = upgrade_status(page, path)
            if got != wanted:
                raise Failure("the file server answers %s to a WebSocket for %s (%s), not %d" % (got, path, what, wanted))
        result.append("the pass-through takes the listed login server and refuses %d others (403)" % (len(cases) - 1))
    return "; ".join(result)


def step_game_worlds(session, args):
    """A login server that lists two game worlds, which the test feeds: from then on the page reads every login
    answer as if it listed a game world nobody can reach, first, and then this world's char server under another
    name. The game world choice shows both names and how many players are on each, finger-sized; the second is
    chosen with the keys and entered; a reconnection and a change of character stay on it without a question;
    the way back leads to the login screen; a tap chooses too. The second account plays it, in a tab of its
    own. That one game world asks nothing is what every other login of the test shows, and the first session
    says so here."""
    if game_worlds(session)["open"] or not game_worlds(session)["entered"]:
        raise Failure("the first session, on one game world, reports %r" % game_worlds(session))
    if not args.second_user:
        raise Skip("no second player given (--second-user)")
    password = os.environ["SMOKE_SECOND_PASSWORD"]
    fed = [{"name": "Smoke closed", "players": 7, "port": 1}, {"name": "Smoke open", "players": 3}]
    other = Session(args.cdp_port, args.url, WATCH_SOCKETS)

    def asked():
        """Logs in and waits for the game world choice."""
        login_slot(session)
        submit_login(other, "login", args.second_user, password)
        other.until("the game world choice", lambda: game_worlds(other)["open"] or in_game(other)
                    or login_refused(other), 40)
        shown = game_worlds(other)
        if not shown["open"] or in_game(other):
            raise Failure("two game worlds listed and no game world choice: %r, login status %r" % (
                shown, other.read("loginStatus()")))
        return shown

    try:
        step_page(other, args)
        game_worlds(other)
        other.js("window.webClient.feedGameWorlds(%s)" % json.dumps(fed))
        shown = asked()
        if [(w["name"], w["players"]) for w in shown["worlds"]] != [(w["name"], w["players"]) for w in fed]:
            raise Failure("the game world choice lists %r, not %r" % (shown["worlds"], fed))
        if not other.read("windows()")["gameWorldChoice"] or other.read("windows()")["login"]:
            raise Failure("windows() does not say the game world choice shows: %r" % other.read("windows()"))
        for at, world in enumerate(fed):
            text, box = other.read("controlText('gameWorld:%d')" % at), other.read("controlBox('gameWorld:%d')" % at)
            if world["name"] not in text or str(world["players"]) not in text:
                raise Failure("the option %d shows %r, without %r and its %d players" % (
                    at, text, world["name"], world["players"]))
            if not box or box["height"] < MIN_TOUCH:
                raise Failure("the option %d is not on screen or under %d px high: %r" % (at, MIN_TOUCH, box))
        if not other.read("controlBox('gameWorldBack')"):
            raise Failure("the game world choice has no way back on screen")
        # By keyboard: the first one has the focus, the arrow goes to the second, Enter enters it.
        other.until("the first game world to have the focus", lambda: game_worlds(other)["focused"] == 0, 3)
        press(other, "ArrowDown")
        other.until("the arrow down to reach the second game world", lambda: game_worlds(other)["focused"] == 1, 3)
        mark = len(sockets(other))
        # Enter as a keyboard types it (with its character): that is what presses a button that has the focus.
        other.cdp.call("Input.dispatchKeyEvent", type="keyDown", key="Enter", code="Enter",
                       windowsVirtualKeyCode=13, text="\r")
        other.cdp.call("Input.dispatchKeyEvent", type="keyUp", key="Enter", code="Enter", windowsVirtualKeyCode=13)
        other.until("the game, after choosing a game world with the keys", lambda: in_game(other)
                    or login_refused(other), 60)
        if not in_game(other):
            raise Failure("the game world chosen was not entered: %r" % other.read("loginStatus()"))
        in_view(other)
        playing = game_worlds(other)
        if playing["entered"] != fed[1]["name"] or playing["open"]:
            raise Failure("in the game, the game world entered is %r" % playing)
        closed = "/%d" % fed[0]["port"]
        if any(entry["url"].endswith(closed) for entry in sockets(other)[mark:]):
            raise Failure("the client went to the game world that was not chosen: %r" % sockets(other)[mark:])

        # A reconnection: the same game world, no question (the first of the list cannot be reached).
        other.js("window.webClient.dropConnection()")
        other.until("the lost connection to be noticed", lambda: connection(other)["status"] != "connected", 5, step=0.1)
        deadline = time.time() + 75
        while connection(other)["status"] != "connected":
            if game_worlds(other)["open"] or time.time() > deadline:
                raise Failure("a reconnection asked for the game world again, or did not come back: %r / %r" % (
                    game_worlds(other), connection(other)))
            back = connection(other)
            if back["error"] or back["status"] in ("given up", "kicked") or other.read("windows()")["login"]:
                raise Failure("the reconnection did not come back to the game world chosen: %r" % back)
            other.wait(0.25)
        login_made()
        if game_worlds(other)["entered"] != fed[1]["name"]:
            raise Failure("after the reconnection the game world is %r" % game_worlds(other)["entered"])

        # A change of character: the character selection of the same game world, no question.
        clear_windows(other)
        change_character(other)
        back = game_worlds(other)
        if back["open"] or back["entered"] != fed[1]["name"]:
            raise Failure("the change of character asked for the game world again, or left it: %r" % back)
        other.tap_control("selectionBack")
        other.until("the login screen", lambda: other.read("windows()")["login"], 5)

        # The way back, and a choice by touch.
        asked()
        other.tap_control("gameWorldBack")
        other.until("the login screen after the way back", lambda: other.read("windows()")["login"], 3)
        status = other.read("loginStatus()")
        if status["error"] or status["busy"] or game_worlds(other)["open"]:
            raise Failure("back from the game world choice the login screen shows %r" % status)
        asked()
        other.tap_control("gameWorld:1")
        other.until("the game, after tapping a game world", lambda: in_game(other) or login_refused(other), 60)
        if not in_game(other) or game_worlds(other)["entered"] != fed[1]["name"]:
            raise Failure("the game world tapped was not entered: %r / %r" % (
                other.read("loginStatus()"), game_worlds(other)))
        other.js("window.webClient.feedGameWorlds(null)")
        other.js("document.getElementById('log-out').click()")
        other.until("the login screen", lambda: other.read("windows()")["login"], 5)
        if other.read("errors()"):
            raise Failure("JavaScript errors: %s" % "; ".join(other.read("errors()")[:3]))
    finally:
        other.close()
    return "two game worlds fed: the choice lists %s; the second entered with the keys, kept through a " \
           "reconnection and a change of character without a question; the way back leads to the login screen; " \
           "a tap enters too; the first session is on %r, its server's only one" % (
               ", ".join("%s (%d)" % (w["name"], w["players"]) for w in fed), game_worlds(session)["entered"])


# --- storage ---------------------------------------------------------------------------------------------
# The storage is the account's and outlives the run: every step that opens the real one first retrieves
# whatever an earlier run left there, and ends with the storage empty and the bag as it found it.

STORAGE_DEAF_S = 0.45              # a little more than the moment the storage window's lists ignore taps after a move
STORAGE_PACKETS = ("CMSG_MOVE_TO_STORAGE", "CMSG_MOVE_FROM_STORAGE", "CMSG_CLOSE_STORAGE")


def storage_of(session):
    return session.read("storage()")


def page_text(session, key, values=None):
    """A text of the client as the page words it now."""
    return session.read("text(%s, %s)" % (json.dumps(key), json.dumps(values or {})))


def carried(session):
    """What the character carries, as {item: amount}."""
    totals = {}
    for entry in session.read("inventory()"):
        totals[entry["item"]] = totals.get(entry["item"], 0) + entry["amount"]
    return totals


def stored_amount(session, item):
    return sum(e["amount"] for e in storage_of(session)["stored"] if e["item"] == item)


def open_storage(session, spec):
    """Walks to the being named (a chest that opens the storage with no dialog), taps it and waits for the
    storage window."""
    chest = find_being(session, spec)
    tap_being(session, chest["id"], lambda: storage_of(session)["open"], "the storage window")
    return chest


def close_storage(session):
    if storage_of(session)["open"]:
        session.tap_control("closeStorage")
        session.until("the storage window to close", lambda: not storage_of(session)["open"], 4)


def storage_left(player, home, what):
    """How a storage step leaves a player: no storage window, no trade or request, no dialog, taking actions,
    and back where the step found it, by walking there: the server takes its steps again, and the steps that
    follow find the players where they were (a player left by the chest is in the way of whoever walks to it)."""
    clear_windows(player)
    close_chat(player)
    leave_trade(player)
    walk_next_to(player, {"x": home[0], "y": home[1], "name": "where the step began (%d, %d)" % home}, reach=1, taps=60)
    player.until("the player to stop", lambda: not player.read("player()")["moving"], 6)
    windows = player.read("windows()")
    if storage_of(player)["open"] or windows["storage"] or windows["dialog"] or trade_of(player) \
            or not player.read("state()")["canAct"]:
        raise Failure("%s: the step leaves the storage open %r, the windows %r, the trade %r, can act %r" % (
            what, storage_of(player)["open"], windows, trade_of(player), player.read("state()")["canAct"]))


def storage_tap(session, side, item):
    """Taps an item of the storage window: side 'stored' or 'bag'. Returns the entry tapped."""
    since = time.time() - getattr(session, "last_storage_move", 0)
    if since < STORAGE_DEAF_S:
        session.wait(STORAGE_DEAF_S - since)
    entries = storage_of(session)[side]
    index = next((i for i, e in enumerate(entries) if e["item"] == item), None)
    if index is None:
        raise Failure("the storage window does not list item %d among what is %s: %r" % (
            item, "stored" if side == "stored" else "carried", entries))
    session.tap_control("%s:%d" % ("storageItem" if side == "stored" else "storageBagItem", index))
    return entries[index]


def storage_move(session, side, item, amount=1, everything=False, typed=False):
    """Moves `amount` of an item to the other list (everything: all of it, with the button that sets that; typed:
    the amount is written in its field): of an item there is one of, by a tap; of several, by picking it, setting
    how many and pressing the button, whose words must say what it does. Waits for both lists to show it."""
    here, there = (stored_amount, lambda s, i: carried(s).get(i, 0)) if side == "stored" else (
        lambda s, i: carried(s).get(i, 0), stored_amount)
    before = here(session, item), there(session, item)
    entry = storage_tap(session, side, item)
    if everything:
        amount = entry["amount"]
    if entry["amount"] > 1:
        picked = session.until("the item picked", lambda: (lambda p: p and p["slot"] == entry["slot"] and p)(
            storage_of(session)["picked"]), 3)
        if picked["from"] != side or picked["amount"] != 1 or picked["most"] != entry["amount"]:
            raise Failure("picking %d × item %d shows %r" % (entry["amount"], item, picked))
        if everything and amount > 1:
            session.tap_control("storageAll")
        elif typed:
            session.tap_control("storageCount")
            session.js("window.webClient.setStorageAmount('')")
            session.type(str(amount))
        else:
            for _ in range(amount - 1):
                session.tap_control("storageMore")
                session.wait(0.1)
        session.until("the amount to move", lambda: storage_of(session)["picked"]["amount"] == amount, 3)
        wanted = page_text(session, "storage.retrieve" if side == "stored" else "storage.store", {"n": amount})
        if session.read("controlText('storageMove')") != wanted:
            raise Failure("the button that moves %d says %r, not %r" % (amount, session.read("controlText('storageMove')"), wanted))
        session.tap_control("storageMove")
    elif amount != 1:
        raise Failure("the test asked to move %d of an item there is one of" % amount)
    session.until("%d × item %d to go %s" % (amount, item, "to the bag" if side == "stored" else "into storage"),
                  lambda: (here(session, item), there(session, item)) == (before[0] - amount, before[1] + amount), 6)
    session.last_storage_move = time.time()      # the lists flowed anew just now: they take no tap for a moment
    if storage_of(session)["picked"]:
        raise Failure("something stays picked after the move: %r" % storage_of(session)["picked"])


def empty_storage(session):
    """Retrieves everything the open storage holds (what an earlier run left). Returns how many items."""
    moved = 0
    for _ in range(40):
        stored = storage_of(session)["stored"]
        if not stored:
            return moved
        storage_move(session, "stored", stored[0]["item"], everything=True)
        moved += 1
    raise Failure("the storage still holds %r after retrieving 40 times" % storage_of(session)["stored"])


def wear(session, item, on):
    """Equips or unequips an item through the bag, and closes the bag."""
    entry = next((e for e in session.read("inventory()") if e["item"] == item), None)
    if entry is None:
        raise Failure("the character does not carry item %d" % item)
    if entry["equipped"] != on:
        select_in_bag(session, item)
        session.tap_control("bagButton:0")
        session.until("item %d %s" % (item, "equipped" if on else "unequipped"), lambda: any(
            e["item"] == item and e["equipped"] == on for e in session.read("inventory()")), 5)
    close_bag(session)


def banker_menu(session, spec, option, opened, what):
    """Talks to the banker and picks an option of its menu (0: storage with the dialog waiting, 1: storage
    after closing the dialog, 2: lend what cannot be stored, 3: take it back, and with it whatever the character
    carries beyond what the world gives it); waits for `opened()`."""
    banker = find_being(session, spec)
    tap_being(session, banker["id"], lambda: len(session.read("dialog()")["buttons"]) >= 4, "the banker's menu")
    session.tap_control("dialogButton:%d" % option)
    return session.until(what, opened, 8)


def moves_nothing(session, what):
    """A tap on the ground and an arrow key send no walk, and the player stays."""
    start, before = position(session), sent(session, "CMSG_PLAYER_CHANGE_DEST")
    session.tap(session.read("tilePoint(%d, %d)" % (start[0], start[1] - 6)))
    press(session, "ArrowLeft")
    session.wait(0.8)
    if sent(session, "CMSG_PLAYER_CHANGE_DEST") != before or position(session) != start:
        raise Failure("%s: a tap on the ground or an arrow key walked (%d walks sent)" % (
            what, sent(session, "CMSG_PLAYER_CHANGE_DEST") - before))


def step_storage(session, args):
    """The storage against the server: opened by a chest (no dialog) and by a banker (with its dialog waiting
    behind, and after closing it), empty and with things; one item, a part of several and all of them stored
    and retrieved; an equipped item stored; the search; what the server refuses to store, in the client's words
    and not asked twice; closed by its button and by Escape; no walking meanwhile. Bag and storage end as they
    began."""
    if not args.storage_chest:
        raise Skip("no chest given (--storage-chest)")
    clear_windows(session)
    close_chat(session)
    results = []
    home = position(session)
    # What a run that failed half way left stored is retrieved before anything else: the bag is whole again.
    open_storage(session, args.storage_chest)
    left = empty_storage(session)
    close_storage(session)
    mine = session.read("inventory()")
    piece = next((e for e in mine if e["equipment"]), None)
    heap = max((e for e in mine if not e["equipment"] and not e["equipped"]), key=lambda e: e["amount"], default=None)
    if not piece or not heap or heap["amount"] < 3:
        raise Failure("the character needs a piece of equipment and 3 or more of another item: %r" % mine)
    # What a run that failed half way left in the bag goes back to the banker: the item it lent, and the spares.
    # (With a piece left stored, the world handed the character another at its next login, since it gives what
    # is missing from the bag; the piece retrieved just now is then one too many for the steps that count it.)
    if args.banker:
        before = carried(session)
        banker_menu(session, args.banker, 3, lambda: args.unstorable_item not in carried(session), "the banker to take back what an earlier run left")
        close_dialog(session)
        mine = session.read("inventory()")
        piece = next(e for e in mine if e["equipment"])
        heap = max((e for e in mine if not e["equipment"] and not e["equipped"]), key=lambda e: e["amount"])
        spares = sum(before.values()) - sum(carried(session).values())
    else:
        spares = 0
    shirt, slime, many = piece["item"], heap["item"], heap["amount"]
    worn_at_start = piece["equipped"]
    wear(session, shirt, True)

    # 1. Opened by the chest, with no dialog.
    open_storage(session, args.storage_chest)
    start = carried(session)
    opened = storage_of(session)
    if opened["used"] != 0 or opened["max"] < 1 or opened["stored"] or opened["dialogBehind"]:
        raise Failure("an empty storage opened by a chest shows %r" % opened)
    if str(opened["max"]) not in opened["usedText"] or "0" not in opened["usedText"]:
        raise Failure("the storage window says %r of its slots, not 0 of %d" % (opened["usedText"], opened["max"]))
    windows = session.read("windows()")
    if not windows["storage"] or windows["dialog"] or windows["bag"]:
        raise Failure("with the storage open the windows are %r" % windows)
    if session.read("state()")["canAct"]:
        raise Failure("the client takes game actions with the storage open")
    moves_nothing(session, "with the storage open")
    if any(session.read("controlPoint(%s)" % json.dumps(c)) for c in ("bag", "chat", "sit", "minimap")):
        raise Failure("the HUD's buttons show under the storage window")
    if args.screenshots:
        session.screenshot(args.screenshots / "phone-storage-empty.png")
    results.append("opened by the chest, empty (0 / %d)%s%s, no walk sent" % (
        opened["max"], ", %d item(s) of an earlier run retrieved" % left if left else "",
        ", %d spare item(s) it left given back" % spares if spares else ""))

    # 2. An equipped item shows as such in the bag's list and is stored by one tap: the server unequips it.
    worn = next(e for e in storage_of(session)["bag"] if e["item"] == shirt)
    if not worn["equipped"]:
        raise Failure("the equipped item does not show as equipped in the storage window: %r" % worn)
    storage_move(session, "bag", shirt)
    if storage_of(session)["used"] != 1:
        raise Failure("one item stored and the storage says %d slots used" % storage_of(session)["used"])
    if shirt in session.read("player()")["shown"].values():
        raise Failure("the item stored is still drawn on the local player")
    storage_move(session, "stored", shirt)
    back = next(e for e in session.read("inventory()") if e["item"] == shirt)
    if back["equipped"]:
        raise Failure("the item retrieved came back equipped")
    results.append("an equipped item stored by one tap and retrieved unequipped")

    # 3. One (again, now unequipped), a part and all; the amounts of the same item add up in one slot.
    storage_move(session, "bag", shirt)
    storage_move(session, "bag", slime, 2)
    storage_move(session, "bag", slime, everything=True)
    now = storage_of(session)
    if now["used"] != 2 or len(now["stored"]) != 2 or stored_amount(session, slime) != many or slime in carried(session):
        raise Failure("after storing %d + %d of item %d the storage shows %r" % (2, many - 2, slime, now))
    if args.screenshots:
        session.screenshot(args.screenshots / "phone-storage.png")
        session.desktop(True)
        try:
            session.screenshot(args.screenshots / "desktop-storage.png")
        finally:
            session.desktop(False)

    # 4. The search narrows both lists by name, whatever the case; nothing found says so.
    name = heap["name"]
    session.js("window.webClient.setStorageSearch(%s)" % json.dumps(name[1:5].upper()))
    found = session.until("the search to narrow the list", lambda: (lambda s: len(s["stored"]) == 1 and s)(storage_of(session)), 3)
    if found["stored"][0]["item"] != slime or found["kept"] != 2 or any(name[1:5].lower() not in e["name"].lower() for e in found["bag"]):
        raise Failure("searching %r lists %r and %r" % (name[1:5].upper(), found["stored"], found["bag"]))
    session.js("window.webClient.setStorageSearch('<b>zz</b>')")
    none = session.until("a search that finds nothing", lambda: (lambda s: not s["stored"] and not s["bag"] and s)(storage_of(session)), 3)
    if none["emptyTexts"] != [page_text(session, "storage.noMatch")] * 2 or [e for e in none["elements"] if e not in ("button", "canvas", "span")]:
        raise Failure("a search that finds nothing shows %r, with the elements %r" % (none["emptyTexts"], none["elements"]))
    session.js("window.webClient.setStorageSearch('')")
    session.until("the lists whole again", lambda: len(storage_of(session)["stored"]) == 2, 3)
    results.append("one, 2 and then the other %d of %d stored (2 slots used); the search narrows both lists" % (many - 2, many))

    # 5. Closed by its button: the server is told and lets the player walk again. Opened again, it has the things.
    closes = sent(session, "CMSG_CLOSE_STORAGE")
    session.tap_control("closeStorage")
    session.until("the storage window to close at its button", lambda: not storage_of(session)["open"], 4)
    if sent(session, "CMSG_CLOSE_STORAGE") != closes + 1 or not session.read("state()")["canAct"]:
        raise Failure("closing the storage sent %d closes and left canAct %r" % (
            sent(session, "CMSG_CLOSE_STORAGE") - closes, session.read("state()")["canAct"]))
    if not session.read("controlPoint('bag')"):
        raise Failure("the HUD's buttons did not come back when the storage closed")
    plays_again(session, "after closing the storage")
    open_storage(session, args.storage_chest)
    again = storage_of(session)
    if again["used"] != 2 or stored_amount(session, slime) != many or stored_amount(session, shirt) != 1 or again["search"]:
        raise Failure("opened again, the storage shows %r" % again)
    storage_move(session, "stored", slime, 2, typed=True)
    storage_move(session, "stored", shirt)
    storage_move(session, "stored", slime, everything=True)
    if storage_of(session)["used"] != 0 or carried(session) != start:
        raise Failure("everything retrieved, the storage says %d used and the bag holds %r, not %r" % (
            storage_of(session)["used"], carried(session), start))
    results.append("closed by its button (the server told, walking again), opened with its things, 2, one and all retrieved")

    # 6. Closed by Escape. Then the banker: the dialog waits behind the storage and goes on when it closes.
    closes = sent(session, "CMSG_CLOSE_STORAGE")
    press(session, "Escape")
    session.until("the storage window to close at Escape", lambda: not storage_of(session)["open"], 4)
    if sent(session, "CMSG_CLOSE_STORAGE") != closes + 1:
        raise Failure("Escape closed the storage window and sent %d closes" % (sent(session, "CMSG_CLOSE_STORAGE") - closes))
    if args.banker:
        banker_menu(session, args.banker, 0, lambda: storage_of(session)["open"], "the storage opened from the banker's dialog")
        behind = storage_of(session)
        if not behind["dialogBehind"] or not session.read("dialog()")["open"] or session.read("controlBox('dialogWindow')"):
            raise Failure("the banker's dialog should wait out of sight behind the storage: %r, dialog box %r" % (
                behind["dialogBehind"], session.read("controlBox('dialogWindow')")))
        storage_move(session, "bag", slime, 1)
        storage_move(session, "stored", slime, 1)
        session.tap_control("closeStorage")
        said = session.until("the banker's dialog to go on after the storage closed", lambda: (lambda d: d["buttons"]
                             and session.read("controlBox('dialogWindow')") and d)(session.read("dialog()")), 6)
        if "closed again" not in said["text"] or storage_of(session)["open"]:
            raise Failure("after the storage closed the banker's dialog says %r" % said["text"])
        close_dialog(session)
        if not session.read("state()")["canAct"]:
            raise Failure("the player is still locked after the banker's dialog closed")
        banker_menu(session, args.banker, 1, lambda: storage_of(session)["open"], "the storage opened after the banker's goodbye")
        if session.read("dialog()")["open"] or storage_of(session)["dialogBehind"]:
            raise Failure("the banker said goodbye and its dialog is still there behind the storage")
        session.tap_control("closeStorage")
        session.until("the storage window to close", lambda: not storage_of(session)["open"], 4)
        session.wait(0.5)
        if session.read("dialog()")["open"] or not session.read("state()")["canAct"]:
            raise Failure("after the storage closed: dialog %r, canAct %r" % (
                session.read("dialog()")["open"], session.read("state()")["canAct"]))
        plays_again(session, "after the banker's storage closed")
        results.append("Escape closes it; the banker's dialog waits behind and goes on (%r); opened after its goodbye, nothing stays locked" % said["text"].strip()[-30:])
    else:
        results.append("Escape closes it")

    # 7. What the server refuses to store: said in the client's words, and not asked of the server again.
    if args.banker and args.unstorable_item:
        banker_menu(session, args.banker, 2, lambda: args.unstorable_item in carried(session), "the item no storage takes")
        close_dialog(session)
        open_storage(session, args.storage_chest)
        entry = next(e for e in storage_of(session)["bag"] if e["item"] == args.unstorable_item)
        asked, lines = sent(session, "CMSG_MOVE_TO_STORAGE"), len(chat_lines(session))
        storage_tap(session, "bag", args.unstorable_item)
        wanted = page_text(session, "storage.cannotStore", {"name": entry["name"]})
        session.until("the refusal in the client's words (%r)" % wanted, lambda: wanted in session.read("notices()"), 4)
        if sent(session, "CMSG_MOVE_TO_STORAGE") != asked + 1 or stored_amount(session, args.unstorable_item):
            raise Failure("the item no storage takes: %d asked, %d stored" % (
                sent(session, "CMSG_MOVE_TO_STORAGE") - asked, stored_amount(session, args.unstorable_item)))
        if len(chat_lines(session)) != lines:
            raise Failure("the server's own line of the refusal went to the chat: %r" % chat_lines(session)[-1])
        if not next(e for e in storage_of(session)["bag"] if e["item"] == args.unstorable_item)["refused"]:
            raise Failure("the item refused is not marked as such in the storage window")
        session.wait(STORAGE_DEAF_S)
        storage_tap(session, "bag", args.unstorable_item)
        session.wait(0.6)
        if sent(session, "CMSG_MOVE_TO_STORAGE") != asked + 1:
            raise Failure("the item the server refused was asked of it again")
        close_storage(session)
        banker_menu(session, args.banker, 3, lambda: args.unstorable_item not in carried(session), "the banker to take its item back")
        close_dialog(session)
        results.append("%r refused in the client's words and not asked again" % wanted)

    # The bag as it began, and the shirt as it was worn.
    wear(session, shirt, worn_at_start)
    if carried(session) != start:
        raise Failure("the bag ends with %r; it began with %r" % (carried(session), start))
    storage_left(session, home, "the storage step")
    return "; ".join(results)


def storage_records(entries, equipment=False):
    """The bytes of SMSG_PLAYER_STORAGE_ITEMS records (18 each) or, with equipment, of SMSG_PLAYER_STORAGE_EQUIP
    (20 each), from (slot, item, amount) entries, as a list for the test API."""
    data = b""
    for slot, item, amount in entries:
        if equipment:
            data += struct.pack("<HHBBHHBB8x", (slot + 1) & 0xffff, item, 5, 1, 0, 0, 0, 0)
        else:
            data += struct.pack("<HHBBHH8x", (slot + 1) & 0xffff, item, 0, 1, amount, 0)
    return list(data)


def feed_storage(session, used, most, items=None, equipment=None):
    """Feeds the client a storage as the server announces one: its lists, when it has any, then its status."""
    if items:
        feed(session, "SMSG_PLAYER_STORAGE_ITEMS", {}, storage_records(items))
    if equipment:
        feed(session, "SMSG_PLAYER_STORAGE_EQUIP", {}, storage_records(equipment, True))
    feed(session, "SMSG_PLAYER_STORAGE_STATUS", {"current slots": used, "max slots": most})


def storage_fits(session, what):
    """The storage window is inside the screen with its controls on top of everything, a full item of each
    list in sight, and no button of the HUD showing beside it."""
    box = session.read("controlBox('storageWindow')")
    width, height = session.js("innerWidth"), session.js("innerHeight")
    if not box or box["x"] < 0 or box["y"] < 0 or box["x"] + box["width"] > width + 0.5 or box["y"] + box["height"] > height + 0.5:
        raise Failure("%s: the storage window is not inside the screen: %r in %d x %d" % (what, box, width, height))
    for control in ("closeStorage", "storageSearch", "storageItem:0", "storageBagItem:0", "storagePick", "storageUsed"):
        there = session.read("controlBox(%s)" % json.dumps(control))
        if not there or not session.read("controlOnTop(%s)" % json.dumps(control)):
            raise Failure("%s: the storage window's %s does not show on top: %r" % (what, control, there))
        if there["y"] < box["y"] - 0.5 or there["y"] + there["height"] > box["y"] + box["height"] + 0.5:
            raise Failure("%s: the storage window's %s is cut off: %r in %r" % (what, control, there, box))
    for control in ("bag", "chat", "sit", "minimap", "quests", "settings", "party", "partyList"):
        if session.read("controlPoint(%s)" % json.dumps(control)):
            raise Failure("%s: the HUD's %s shows with the storage window open" % (what, control))


def step_storage_fed(session, args):
    """What the server cannot be made to do at will, on a storage fed to the client as its packets: lists held
    until the status opens the window, and an empty one opened by the status alone; hostile lists (slots
    repeated and out of range, no item, no amount, amounts beyond any stack); amounts added and removed; a full
    storage and a full stack, not asked of the server; a retrieve refused for the bag or the weight; a trade
    request and a party invitation with the window open; the window on a phone, sideways and on a computer with
    500 slots used and made tall; the server's own close, a map change and a death. Before them, for real: the
    connection lost with the storage open."""
    clear_windows(session)
    close_chat(session)
    no_party(session)
    results = []
    home = position(session)
    if args.storage_chest:
        open_storage(session, args.storage_chest)
        empty_storage(session)
    mine = session.read("inventory()")
    piece = next((e for e in mine if e["equipment"]), None)
    heap = max((e for e in mine if not e["equipment"] and not e["equipped"]), key=lambda e: e["amount"], default=None)
    if not piece or not heap or heap["amount"] < 2:
        raise Failure("the character needs a piece of equipment and 2 or more of another item: %r" % mine)
    shirt, slime = piece["item"], heap["item"]

    # For real: the connection is lost with the storage open. Back in the game the window is gone, and the
    # server lets the storage be opened again (it closed and saved it with the old session).
    if args.storage_chest:
        start = carried(session)
        storage_move(session, "bag", slime, 1)
        session.js("window.webClient.dropConnection()")
        session.until("the lost connection to close the storage window", lambda: not storage_of(session)["open"]
                      and session.read("windows()")["overlay"], 4)
        back_in_game(session, "after the connection was lost with the storage open")
        if storage_of(session)["open"] or session.read("windows()")["storage"]:
            raise Failure("the storage window shows after coming back")
        plays_again(session, "after the connection was lost with the storage open")
        open_storage(session, args.storage_chest)
        if stored_amount(session, slime) != 1:
            raise Failure("the item stored before the connection was lost is not in the storage: %r" % storage_of(session)["stored"])
        storage_move(session, "stored", slime, 1)
        close_storage(session)
        # The login of the reconnection may have handed the character what was missing from its bag just then
        # (the test world gives its supplies so): the banker takes that back.
        if carried(session) != start and args.banker:
            banker_menu(session, args.banker, 3, lambda: carried(session) == start, "the banker to take back what the login gave")
            close_dialog(session)
        # With no banker to take it back, what the login gave stays; nothing may be missing.
        gifts = {item: amount - start.get(item, 0) for item, amount in carried(session).items() if amount != start.get(item, 0)}
        if any(amount < 0 for amount in gifts.values()) or set(start) - set(carried(session)) or (gifts and args.banker):
            raise Failure("the bag ends with %r; it began with %r" % (carried(session), start))
        results.append("connection lost with the storage open (for real): window gone, back in the game, the storage opens again with what was stored")

    session.until("the player to stand still", lambda: not session.read("player()")["moving"], 8)
    me = session.read("player()")
    here = session.read("state()")["map"]
    sideways = dict(PHONE, width=PHONE["height"], height=PHONE["width"])
    dialog_packets = ("CMSG_NPC_LIST_CHOICE", "CMSG_NPC_NEXT_REQUEST", "CMSG_NPC_CLOSE")
    lost = list(STORAGE_PACKETS) + PARTY_PACKETS + list(dialog_packets) + [
        "CMSG_MAP_LOADED", "CMSG_PLAYER_REBOOT", "CMSG_TRADE_RESPONSE", "CMSG_NAME_REQUEST", "CMSG_TRADE_CANCEL_REQUEST"]
    close = lambda: (feed(session, "SMSG_PLAYER_STORAGE_CLOSE", {}),
                     session.until("the fed storage to close", lambda: not storage_of(session)["open"], 3))
    unknown = 64999                    # an item id no client data has
    try:
        session.js("window.webClient.loseMapPackets(%s, [])" % json.dumps(lost))
        party_waits(session, {"invitation": 120000})

        # 1. The lists come first and open nothing; the status opens the window with them. An empty storage
        # opens on the status alone.
        feed(session, "SMSG_PLAYER_STORAGE_ITEMS", {}, storage_records([(0, slime, 7)]))
        feed(session, "SMSG_PLAYER_STORAGE_EQUIP", {}, storage_records([(1, shirt, 1)], True))
        session.wait(0.4)
        if storage_of(session)["open"] or session.read("windows()")["storage"]:
            raise Failure("the storage's lists opened its window before the status came")
        feed(session, "SMSG_PLAYER_STORAGE_STATUS", {"current slots": 2, "max slots": 500})
        first = session.until("the status to open the storage window", lambda: (lambda s: s["open"] and s)(storage_of(session)), 3)
        if [(e["slot"], e["item"], e["amount"]) for e in first["stored"]] != [(0, slime, 7), (1, shirt, 1)] or first["used"] != 2:
            raise Failure("the lists held until the status show as %r" % first["stored"])
        # A list that comes while the storage is open is all there is of its kind: it replaces what was told.
        feed(session, "SMSG_PLAYER_STORAGE_ITEMS", {}, storage_records([(2, slime, 4)]))
        feed(session, "SMSG_PLAYER_STORAGE_STATUS", {"current slots": 2, "max slots": 500})
        session.frames(2)
        told = [(e["slot"], e["item"], e["amount"]) for e in storage_of(session)["stored"]]
        if told != [(1, shirt, 1), (2, slime, 4)]:
            raise Failure("a list told again with the storage open shows as %r" % told)
        close()
        feed_storage(session, 0, 500)
        empty = session.until("an empty storage to open on the status alone", lambda: (lambda s: s["open"] and s)(storage_of(session)), 3)
        if empty["stored"] or empty["emptyTexts"][:1] != [page_text(session, "storage.storedEmpty")]:
            raise Failure("an empty storage shows %r and says %r (the lists of the one before must not come back)" % (empty["stored"], empty["emptyTexts"]))
        # Packets for a storage that is not open do nothing.
        close()
        feed(session, "SMSG_PLAYER_STORAGE_ADD", {"soff1": 3, "amount": 2, "name id": slime})
        feed(session, "SMSG_PLAYER_STORAGE_REMOVE", {"soff1": 3, "amount": 2})
        feed(session, "SMSG_PLAYER_STORAGE_CLOSE", {})
        session.wait(0.3)
        if storage_of(session)["open"]:
            raise Failure("an amount added to a closed storage opened its window")
        results.append("lists held until the status; an empty storage opens on the status alone")

        # 2. Hostile lists: a slot twice (the last told wins), slots out of range (0 and beyond the maximum), no
        # item, no amount, an amount beyond any stack, an item no data has, the equipment list on a slot taken.
        feed(session, "SMSG_PLAYER_STORAGE_ITEMS", {}, storage_records([
            (3, slime, 4), (3, slime, 9), (-1, slime, 5), (500, slime, 5), (65534, slime, 5), (4, 0, 5), (5, slime, 0),
            (6, slime, 65535), (7, unknown, 2)]))
        feed(session, "SMSG_PLAYER_STORAGE_EQUIP", {}, storage_records([(3, shirt, 1), (8, shirt, 1), (9, 0, 1)], True))
        feed(session, "SMSG_PLAYER_STORAGE_STATUS", {"current slots": 4, "max slots": 500})
        hostile = session.until("the hostile lists", lambda: (lambda s: s["open"] and s)(storage_of(session)), 3)
        shown = sorted((e["slot"], e["item"], e["amount"]) for e in hostile["stored"])
        if shown != [(3, shirt, 1), (6, slime, 65535), (7, unknown, 2), (8, shirt, 1)]:
            raise Failure("hostile lists show as %r" % shown)
        if [e for e in hostile["elements"] if e not in ("button", "canvas", "span")]:
            raise Failure("the storage's lists hold other elements than buttons, icons and amounts: %r" % hostile["elements"])
        # Amounts added (the amount added, not the total; a slot never told gets the item, one that held another
        # item holds the new one alone) and removed (more
        # than there is empties the slot; a slot that holds nothing changes nothing), in and out of range.
        feed(session, "SMSG_PLAYER_STORAGE_ADD", {"soff1": 8, "amount": 0xffffffff, "name id": slime})
        feed(session, "SMSG_PLAYER_STORAGE_ADD", {"soff1": 11, "amount": 2, "name id": slime})
        feed(session, "SMSG_PLAYER_STORAGE_ADD", {"soff1": 11, "amount": 3, "name id": slime})
        feed(session, "SMSG_PLAYER_STORAGE_ADD", {"soff1": 0, "amount": 3, "name id": slime})
        feed(session, "SMSG_PLAYER_STORAGE_ADD", {"soff1": 9999, "amount": 3, "name id": slime})
        feed(session, "SMSG_PLAYER_STORAGE_ADD", {"soff1": 13, "amount": 3, "name id": 0})
        feed(session, "SMSG_PLAYER_STORAGE_ADD", {"soff1": 14, "amount": 0, "name id": slime})
        feed(session, "SMSG_PLAYER_STORAGE_REMOVE", {"soff1": 9, "amount": 70000})
        feed(session, "SMSG_PLAYER_STORAGE_REMOVE", {"soff1": 4, "amount": 1})
        feed(session, "SMSG_PLAYER_STORAGE_REMOVE", {"soff1": 20, "amount": 1})
        feed(session, "SMSG_PLAYER_STORAGE_REMOVE", {"soff1": 0, "amount": 1})
        session.frames(3)
        after = sorted((e["slot"], e["item"], e["amount"]) for e in storage_of(session)["stored"])
        if after != [(6, slime, 65535), (7, slime, 0xffffffff), (10, slime, 5)]:     # another item in a slot replaces it
            raise Failure("after hostile amounts added and removed the storage shows %r" % after)
        storage_fits(session, "hostile amounts")
        # A maximum that shrinks takes what no longer fits out of sight; a maximum of 0 shows nothing.
        feed(session, "SMSG_PLAYER_STORAGE_STATUS", {"current slots": 3, "max slots": 8})
        session.until("a smaller maximum to drop the slots beyond it", lambda: sorted(
            e["slot"] for e in storage_of(session)["stored"]) == [6, 7], 3)
        feed(session, "SMSG_PLAYER_STORAGE_STATUS", {"current slots": 65535, "max slots": 0})
        session.until("a maximum of 0 to show nothing", lambda: not storage_of(session)["stored"], 3)
        if session.read("errors()"):
            raise Failure("hostile storage packets raised: %r" % session.read("errors()")[:3])
        close()
        results.append("hostile lists and amounts drawn as what holds of them, nothing raised")

        # 3. What the client does not ask of the server, and says instead: a full storage (but an item that
        # adds to a stored one still goes), a stored amount at the server's limit, a trade request waiting.
        feed_storage(session, 500, 500, [(0, slime, 29999)])
        session.until("the full storage", lambda: storage_of(session)["open"], 3)
        asked = sent(session, "CMSG_MOVE_TO_STORAGE")
        storage_tap(session, "bag", shirt)
        session.until("the notice that the storage is full", lambda: page_text(session, "storage.full") in session.read("notices()"), 3)
        storage_tap(session, "bag", slime)
        limited = session.until("the item that still fits picked", lambda: storage_of(session)["picked"], 3)
        if limited["most"] != 1 or sent(session, "CMSG_MOVE_TO_STORAGE") != asked:
            raise Failure("with 29999 stored the bag's %d can be stored up to %r; %d asked of the server" % (
                heap["amount"], limited["most"], sent(session, "CMSG_MOVE_TO_STORAGE") - asked))
        session.tap_control("storageMove")
        session.until("the one that fits asked of the server", lambda: sent(session, "CMSG_MOVE_TO_STORAGE") == asked + 1, 3)
        feed(session, "SMSG_PLAYER_STORAGE_ADD", {"soff1": 1, "amount": 1, "name id": slime})
        session.wait(STORAGE_DEAF_S)
        storage_tap(session, "bag", slime)
        wanted = page_text(session, "storage.stackFull", {"name": heap["name"]})
        session.until("the notice %r" % wanted, lambda: wanted in session.read("notices()"), 3)
        if sent(session, "CMSG_MOVE_TO_STORAGE") != asked + 1 or storage_of(session)["picked"]:
            raise Failure("a stored amount at its limit: %d more asked, picked %r" % (
                sent(session, "CMSG_MOVE_TO_STORAGE") - asked - 1, storage_of(session)["picked"]))
        close()
        results.append("a full storage and a full stack said and not asked; with 29999 stored only 1 more offered")

        # 4. One tap moves one item, and a second tap that follows at once moves nothing more (the lists move
        # under the finger). A retrieve the server refuses for the bag or the weight says why and for what.
        feed_storage(session, 2, 500, [(0, slime, 3)], [(1, shirt, 1)])
        session.until("the fed storage", lambda: storage_of(session)["open"], 3)
        asked = sent(session, "CMSG_MOVE_FROM_STORAGE")
        point = session.read("controlPoint('storageItem:1')")
        session.tap(point, hold_ms=30)
        session.tap(point, hold_ms=30)
        session.wait(0.5)
        if sent(session, "CMSG_MOVE_FROM_STORAGE") != asked + 1:
            raise Failure("two quick taps on an item sent %d retrieves" % (sent(session, "CMSG_MOVE_FROM_STORAGE") - asked))
        for code in (4, 2):
            wanted = page_text(session, "notice.pickUpWhat", {"reason": page_text(session, "notice.pickUp.%d" % code),
                                                              "item": piece["name"]})
            if code == 2:
                session.wait(STORAGE_DEAF_S)
                storage_tap(session, "stored", shirt)
            feed(session, "SMSG_PLAYER_INVENTORY_ADD", {"pickup fail": code})
            session.until("the notice %r" % wanted, lambda: wanted in session.read("notices()"), 3)
        if stored_amount(session, shirt) != 1:
            raise Failure("a refused retrieve took the item out of the storage's list")
        results.append("a second quick tap moves nothing; a retrieve refused says why and names the item")

        # 4a. Answers still on their way when the player closes: the status of a move just asked must not open
        # the window again. The server's close ends the wait; a storage opened after it shows. Without that
        # close (the server held no storage open), a status that came meanwhile opens the window in the end.
        feed_storage(session, 1, 500, [(0, slime, 3)])
        session.until("the fed storage", lambda: storage_of(session)["open"], 3)
        session.tap_control("closeStorage")
        session.until("the storage window closed by its button", lambda: not storage_of(session)["open"], 3)
        feed(session, "SMSG_PLAYER_STORAGE_ADD", {"soff1": 2, "amount": 1, "name id": slime})
        feed(session, "SMSG_PLAYER_STORAGE_STATUS", {"current slots": 2, "max slots": 500})
        session.wait(0.6)
        if storage_of(session)["open"] or session.read("windows()")["storage"] or not session.read("state()")["canAct"]:
            raise Failure("a status that was on its way opened the storage window again after the player closed it")
        feed(session, "SMSG_PLAYER_STORAGE_CLOSE", {})
        feed_storage(session, 1, 500, [(0, slime, 3)])
        session.until("a storage opened after the server's close", lambda: storage_of(session)["open"], 3)
        session.tap_control("closeStorage")
        session.until("the storage window closed again", lambda: not storage_of(session)["open"], 3)
        feed_storage(session, 1, 500, [(4, slime, 2)])
        session.wait(1.0)
        if storage_of(session)["open"]:
            raise Failure("a status right after the player's close opened the window before the server's close could come")
        late = session.until("the storage whose status came with no close from the server", lambda: (
            lambda s: s["open"] and s)(storage_of(session)), 5)
        if [(e["slot"], e["amount"]) for e in late["stored"]] != [(4, 2)]:
            raise Failure("the storage opened late shows %r" % late["stored"])
        close()

        # 4b. Answers that take long: a second tap on the same item asks nothing more while the first waits, and
        # once the answer makes the list flow anew, a tap that follows at once moves nothing.
        feed_storage(session, 3, 500, [(2, slime, 3)], [(0, shirt, 1), (1, shirt, 1)])
        session.until("the fed storage", lambda: storage_of(session)["open"], 3)
        asked = sent(session, "CMSG_MOVE_FROM_STORAGE")
        session.tap_control("storageItem:0")
        session.wait(0.7)
        session.tap_control("storageItem:0")
        session.wait(0.3)
        if sent(session, "CMSG_MOVE_FROM_STORAGE") != asked + 1:
            raise Failure("a second tap while the first retrieve waits sent %d retrieves" % (sent(session, "CMSG_MOVE_FROM_STORAGE") - asked))
        feed(session, "SMSG_PLAYER_STORAGE_REMOVE", {"soff1": 1, "amount": 1})
        session.until("the list without the item retrieved", lambda: len(storage_of(session)["stored"]) == 2, 3)
        session.tap_control("storageItem:0")
        session.wait(0.2)
        if sent(session, "CMSG_MOVE_FROM_STORAGE") != asked + 1:
            raise Failure("a tap right after the list flowed anew moved what came under the finger")
        session.wait(STORAGE_DEAF_S)
        session.tap_control("storageItem:0")
        session.until("a tap after the moment moves the next item", lambda: sent(session, "CMSG_MOVE_FROM_STORAGE") == asked + 2, 3)
        asked = sent(session, "CMSG_MOVE_TO_STORAGE")
        session.wait(STORAGE_DEAF_S)
        storage_tap(session, "bag", shirt)
        session.wait(0.7)
        storage_tap(session, "bag", shirt)
        session.wait(0.3)
        if sent(session, "CMSG_MOVE_TO_STORAGE") != asked + 1:
            raise Failure("a second tap while the first store waits sent %d stores" % (sent(session, "CMSG_MOVE_TO_STORAGE") - asked))
        # A line of the server that answers a store, in words the client does not know (a server that words its
        # refusal otherwise): shown over the window as it is, and in the chat; the item is not marked.
        lines = len(chat_lines(session))
        feed(session, "SMSG_PLAYER_CHAT", {}, "Ese objeto no se guarda.\0")
        session.until("the server's line as a notice over the storage window", lambda: "Ese objeto no se guarda." in session.read("notices()"), 3)
        if len(chat_lines(session)) != lines + 1 or next(e for e in storage_of(session)["bag"] if e["item"] == shirt)["refused"]:
            raise Failure("a server line in other words: %d chat lines more, refused %r" % (
                len(chat_lines(session)) - lines, [e for e in storage_of(session)["bag"] if e["refused"]]))
        close()
        results.append("a status on its way does not open the closed window again; a second tap while an answer waits asks nothing, nor one right after the list flowed; a server's line in other words shown as it is")

        # 4c. The amount is also written: within what can be moved, whatever is typed.
        feed_storage(session, 1, 500, [(0, slime, 50)])
        session.until("the fed storage", lambda: storage_of(session)["open"], 3)
        storage_tap(session, "stored", slime)
        session.until("the stored item picked", lambda: storage_of(session)["picked"], 3)
        for typed, amount in (("20", 20), ("999999", 50), ("0", 1), ("-5", 1), ("", 1), ("7", 7)):
            session.js("window.webClient.setStorageAmount(%s)" % json.dumps(typed))
            session.frames(2)
            now, words = storage_of(session)["picked"]["amount"], session.read("controlText('storageMove')")
            if now != amount or words != page_text(session, "storage.retrieve", {"n": amount}):
                raise Failure("%r written as the amount gives %r and the button %r" % (typed, now, words))
        if session.read("controlBox('storageCount')")["height"] < 40:
            raise Failure("the amount's field is %r" % session.read("controlBox('storageCount')"))

        # 4d. A dialog that waits behind takes no key: a choice fed there is not answered by a number, Space,
        # Enter or an arrow. It shows again when the storage closes.
        feed(session, "SMSG_NPC_MESSAGE", {"block id": 0x7fffff00 + 10}, "A line behind the storage.\0")
        feed(session, "SMSG_NPC_CHOICE", {"block id": 0x7fffff00 + 10}, "One:Two:\0")
        behind = session.until("the fed choice behind the storage window", lambda: (lambda d: len(d["buttons"]) >= 3 and d)(session.read("dialog()")), 3)
        if not storage_of(session)["dialogBehind"] or session.read("controlBox('dialogWindow')"):
            raise Failure("a dialog that came with the storage open shows over it")
        answered = sent_of(session, dialog_packets)
        for key in ("1", "2", " ", "Enter", "ArrowDown"):
            press(session, key)
        session.wait(0.4)
        if sent_of(session, dialog_packets) != answered or session.read("dialog()")["highlighted"] != behind["highlighted"] \
                or not storage_of(session)["open"]:
            raise Failure("keys pressed with the storage open reached the dialog behind it: %r, highlighted %r" % (
                sent_of(session, dialog_packets), session.read("dialog()")["highlighted"]))
        if storage_of(session)["picked"]:
            raise Failure("Enter, with an amount chosen, did not press the button that moves it")
        close()
        session.until("the dialog in sight once the storage closed", lambda: session.read("controlBox('dialogWindow')"), 3)
        session.tap_control("dialogButton:%d" % (len(behind["buttons"]) - 1))
        session.until("the fed dialog left", lambda: not session.read("dialog()")["open"], 3)
        results.append("the amount written and kept within what can be moved; a dialog behind the window takes no key")

        # 5. A trade request and a party invitation come while the window is open (a storage opened by an
        # administrator's command lets them through): the cards wait behind it, and nothing is stored or
        # retrieved while the request waits (the server would drop it).
        feed_storage(session, 2, 500, [(0, slime, 3)], [(1, shirt, 1)])
        session.until("the fed storage", lambda: storage_of(session)["open"], 3)
        inviter = 0x7fffff00 + 9
        feed(session, "SMSG_PLAYER_UPDATE_1", {"block id": inviter, "species": 0, "speed": 150, "sex": 1, "hair style": 1,
                                               "hair color": 1, "gm bits": 0, "pos": pos1(me["x"] + 1, me["y"])})
        feed(session, "SMSG_BEING_NAME_RESPONSE", {"block id": inviter, "char name": "Card test"})
        feed(session, "SMSG_TRADE_REQUEST", {"char name": "Card test"})
        feed(session, "SMSG_PARTY_INVITED", {"account id": inviter, "party name": "Fed party"})
        session.until("the two cards with the storage open", lambda: (lambda w: w["tradeRequest"] and w["partyInvitation"]
                                                                     and w["storage"])(session.read("windows()")), 4)
        if not session.read("stacksOver('storageWindow', 'cards')"):
            raise Failure("the cards are stacked over the storage window")
        asked = sent_of(session, STORAGE_PACKETS)
        session.wait(STORAGE_DEAF_S)
        storage_tap(session, "stored", shirt)
        session.until("the notice that the trade request comes first", lambda: page_text(
            session, "storage.tradeFirst") in session.read("notices()"), 3)
        if sent_of(session, STORAGE_PACKETS) != asked:
            raise Failure("with a trade request waiting the storage window sent %r" % sent_of(session, STORAGE_PACKETS))

        # 6. On every screen, with 500 slots used and the window made as tall as a game's can be.
        feed(session, "SMSG_PLAYER_STORAGE_ITEMS", {}, storage_records([(n, slime if n % 2 else unknown, n + 2) for n in range(500)]))
        feed(session, "SMSG_PLAYER_STORAGE_STATUS", {"current slots": 500, "max slots": 500})
        session.until("500 slots listed", lambda: len(storage_of(session)["stored"]) == 500, 5)

        # What 500 slots cost: drawn once on opening; then a change of the HUD draws nothing again, and a slot
        # that changes makes that slot alone anew, with the list scrolled where the player left it.
        opened = storage_of(session)
        if opened["drawMs"] > 150:
            raise Failure("drawing 500 slots took %.0f ms" % opened["drawMs"])
        session.js("window.webClient.scrollStorageTo(400)")
        session.frames(2)
        scrolled = storage_of(session)["scrolled"]
        feed(session, "SMSG_PLAYER_STAT_UPDATE_1", {"sp type": 5, "value": me["hp"] - 1})
        feed(session, "SMSG_PLAYER_STAT_UPDATE_1", {"sp type": 5, "value": me["hp"]})
        session.frames(2)
        idle = storage_of(session)
        if idle["draws"] != opened["draws"] or idle["made"] != opened["made"]:
            raise Failure("a change of HP drew the storage window again: %d draws, %d slots made" % (
                idle["draws"] - opened["draws"], idle["made"] - opened["made"]))
        feed(session, "SMSG_PLAYER_STORAGE_ADD", {"soff1": 452, "amount": 1, "name id": slime})
        session.until("the amount added far down the list", lambda: storage_of(session)["stored"][451]["amount"] == 454, 3)
        session.frames(2)
        changed = storage_of(session)
        if scrolled < 200 or changed["scrolled"] != scrolled or not session.read("controlOnTop('storageItem:400')"):
            raise Failure("the storage's list was scrolled to %r and is at %r after an item changed" % (scrolled, changed["scrolled"]))
        if changed["made"] != idle["made"] + 1 or changed["drawMs"] > 30:
            raise Failure("one slot of 500 changed: %d slots made anew, in %.0f ms" % (changed["made"] - idle["made"], changed["drawMs"]))
        costs = "500 slots drawn in %.0f ms, one changed in %.1f ms" % (opened["drawMs"], changed["drawMs"])
        session.js("window.webClient.scrollStorageTo(0)")

        def screen(what):
            session.frames(3)
            storage_fits(session, what)
            session.wait(STORAGE_DEAF_S)
            session.tap_control("storageItem:0")
            session.until("an item picked (%s)" % what, lambda: storage_of(session)["picked"], 3)
            session.frames(2)
            storage_fits(session, what + ", an item picked")
            for control in ("storageLess", "storageCount", "storageMore", "storageAll", "storageMove"):
                if not session.read("controlOnTop(%s)" % json.dumps(control)):
                    raise Failure("%s: the storage window's %s is not on top" % (what, control))
            session.js("window.webClient.stretchWindows(Math.round(innerHeight * 0.78))")
            try:
                session.frames(3)
                storage_fits(session, what + ", made tall")
            finally:
                session.js("window.webClient.stretchWindows(null)")
            session.js("window.webClient.setStorageSearch('zzzz')")
            session.until("nothing picked once the search hides it (%s)" % what, lambda: not storage_of(session)["picked"], 3)
            session.js("window.webClient.setStorageSearch('')")

        screen("a phone")
        if args.screenshots:
            session.screenshot(args.screenshots / "phone-storage-full.png")
        session.cdp.call("Emulation.setDeviceMetricsOverride", **sideways)
        try:
            session.until("the screen turned", lambda: session.js("innerWidth") == sideways["width"], 3)
            screen("a phone held sideways")
            if args.screenshots:
                session.screenshot(args.screenshots / "sideways-storage-full.png")
        finally:
            session.cdp.call("Emulation.setDeviceMetricsOverride", **PHONE)
            session.until("the screen turned back", lambda: session.js("innerWidth") == PHONE["width"], 3)
            session.frames(3)
        session.desktop(True)
        try:
            screen("a computer")
            if args.screenshots:
                session.screenshot(args.screenshots / "desktop-storage-full.png")
        finally:
            session.desktop(False)
        results.append("a trade request and a party invitation wait behind the window, and nothing is moved meanwhile; "
                       "500 slots on a phone, sideways and on a computer, also made tall (%s)" % costs)

        # 7. The server closes the storage itself: the window goes, and the client sends no close of its own.
        closes = sent(session, "CMSG_CLOSE_STORAGE")
        close()
        if session.read("windows()")["storage"] or sent(session, "CMSG_CLOSE_STORAGE") != closes:
            raise Failure("the server's close left the window or was answered with %d closes" % (sent(session, "CMSG_CLOSE_STORAGE") - closes))
        session.until("the cards in view again", lambda: session.read("controlPoint('tradeDecline')")
                      and session.read("controlPoint('partyDecline')"), 3)
        session.tap_control("tradeDecline")
        session.until("the fed trade request declined", lambda: trade_of(session) is None, 4)
        session.tap_control("partyDecline")
        session.until("the party invitation declined", lambda: not session.read("windows()")["partyInvitation"], 4)

        # 8. A map change closes it on the server without a word: so does the client, without one.
        feed_storage(session, 1, 500, [(0, slime, 3)])
        session.until("the fed storage", lambda: storage_of(session)["open"], 3)
        feed(session, "SMSG_PLAYER_WARP", {"map name": here, "x": me["x"], "y": me["y"]})
        session.until("the map change to close the storage window", lambda: not storage_of(session)["open"]
                      and not session.read("windows()")["storage"], 4)
        session.until("the game after the map change", lambda: session.read("state()")["canAct"], 6)
        if sent(session, "CMSG_CLOSE_STORAGE") != closes:
            raise Failure("a map change made the client send %d storage closes" % (sent(session, "CMSG_CLOSE_STORAGE") - closes))
        results.append("the server's close and a map change close the window without a word to the server")

        # 9. A death closes it, and the server is told (a death closes nothing there: a banker's script goes on
        # from the close), with a notice that says why. Dead, a storage the server opens is closed at once and
        # never shows, without another notice. The respawn's map change then sends nothing.
        feed_storage(session, 1, 500, [(0, slime, 3)])
        session.until("the fed storage", lambda: storage_of(session)["open"], 3)
        moves = sent_of(session, ("CMSG_MOVE_FROM_STORAGE", "CMSG_MOVE_TO_STORAGE"))
        fed_death(session)
        session.until("the death to close the storage window", lambda: not storage_of(session)["open"]
                      and not session.read("windows()")["storage"], 3, step=0.05)
        session.until("the server told of the storage closed by the death",
                      lambda: sent(session, "CMSG_CLOSE_STORAGE") == closes + 1, 3, step=0.05)
        noticed(session, page_text(session, "storage.closedDead"), "a death with the storage open")
        if not session.read("windows()")["deathCard"]:
            raise Failure("dead after the storage closed, and no death card: %r" % session.read("windows()"))
        feed(session, "SMSG_PLAYER_STORAGE_CLOSE", {})          # the server's answer to that close
        session.until("the notice of the storage closed to go", lambda: page_text(session, "storage.closedDead") not in session.read("notices()"), 8)
        feed_storage(session, 1, 500, [(0, slime, 3)])
        shown = 0
        for _ in range(12):
            shown += bool(storage_of(session)["open"] or session.read("windows()")["storage"])
            session.wait(0.05)
        if shown:
            raise Failure("dead, a storage the server opened showed (seen open %d times of 12)" % shown)
        session.until("the server told to close the storage it opened for a dead player",
                      lambda: sent(session, "CMSG_CLOSE_STORAGE") == closes + 2, 3, step=0.05)
        if page_text(session, "storage.closedDead") in session.read("notices()"):
            raise Failure("a storage closed before it showed was said closed: %r" % session.read("notices()"))
        feed(session, "SMSG_PLAYER_STORAGE_CLOSE", {})
        feed(session, "SMSG_PLAYER_WARP", {"map name": here, "x": me["x"], "y": me["y"]})
        session.until("the respawn's map change", lambda: not session.read("windows()")["deathCard"]
                      and session.read("state()")["canAct"], 6)
        if sent(session, "CMSG_CLOSE_STORAGE") != closes + 2 or sent_of(session, ("CMSG_MOVE_FROM_STORAGE", "CMSG_MOVE_TO_STORAGE")) != moves:
            raise Failure("dead and respawned: %d storage closes sent instead of 2, moves %r then %r" % (
                sent(session, "CMSG_CLOSE_STORAGE") - closes, moves, sent_of(session, ("CMSG_MOVE_FROM_STORAGE", "CMSG_MOVE_TO_STORAGE"))))
        # Alive again, the storage opens as always.
        feed_storage(session, 1, 500, [(0, slime, 3)])
        session.until("the fed storage after the respawn", lambda: storage_of(session)["open"] and session.read("windows()")["storage"], 3)
        feed(session, "SMSG_PLAYER_STORAGE_CLOSE", {})
        session.until("the fed storage to close", lambda: not storage_of(session)["open"], 3)
        results.append("a death closes the window, tells the server and says so; dead, a storage the server opens is closed unseen; open again after the respawn")

        # 10. The closes the client tells keep the server's pace (one every 100 ms, the rest dropped): three
        # storages opened for a dead player one right after another, each closed by the server before the next,
        # are answered by three closes apart. A close of the client's own that the server never answers, with
        # no status since, is told once more, and only once.
        fed_death(session)
        closes = sent(session, "CMSG_CLOSE_STORAGE")
        for last in (False, False, True):
            feed_storage(session, 1, 500, [(0, slime, 3)])
            if not last:
                feed(session, "SMSG_PLAYER_STORAGE_CLOSE", {})
        session.until("the three closes of the storages opened for a dead player",
                      lambda: sent(session, "CMSG_CLOSE_STORAGE") >= closes + 3, 3, step=0.05)
        times = session.read("packetTimes('CMSG_CLOSE_STORAGE')")[-3:]
        gaps = [round(b - a) for a, b in zip(times, times[1:])]
        if len(times) < 3 or min(gaps) < 100:
            raise Failure("three closes told one after another went out %r ms apart: the server drops what comes within 100 ms" % gaps)
        feed(session, "SMSG_PLAYER_STORAGE_CLOSE", {})
        feed(session, "SMSG_PLAYER_WARP", {"map name": here, "x": me["x"], "y": me["y"]})
        session.until("the respawn's map change", lambda: not session.read("windows()")["deathCard"]
                      and session.read("state()")["canAct"], 6)
        feed_storage(session, 1, 500, [(0, slime, 3)])
        session.until("the fed storage", lambda: storage_of(session)["open"] and session.read("windows()")["storage"], 3)
        closes = sent(session, "CMSG_CLOSE_STORAGE")
        session.wait(STORAGE_DEAF_S)
        session.tap_control("closeStorage")
        session.until("the storage closed by the player", lambda: not storage_of(session)["open"]
                      and sent(session, "CMSG_CLOSE_STORAGE") == closes + 1, 3, step=0.05)
        session.wait(2.0)
        if sent(session, "CMSG_CLOSE_STORAGE") != closes + 1:
            raise Failure("a close was told again before the server had its time to answer")
        session.until("the unanswered close told once more", lambda: sent(session, "CMSG_CLOSE_STORAGE") == closes + 2, 2.5, step=0.05)
        session.wait(3.6)
        if sent(session, "CMSG_CLOSE_STORAGE") != closes + 2 or storage_of(session)["open"]:
            raise Failure("an unanswered close was told %d times, or the storage shows: %r" % (
                sent(session, "CMSG_CLOSE_STORAGE") - closes, storage_of(session)["open"]))
        # One the server answers is not told again.
        feed_storage(session, 1, 500, [(0, slime, 3)])
        session.until("the fed storage", lambda: storage_of(session)["open"] and session.read("windows()")["storage"], 3)
        session.wait(STORAGE_DEAF_S)
        session.tap_control("closeStorage")
        session.until("the storage closed by the player", lambda: sent(session, "CMSG_CLOSE_STORAGE") == closes + 3, 3, step=0.05)
        feed(session, "SMSG_PLAYER_STORAGE_CLOSE", {})
        session.wait(3.4)
        if sent(session, "CMSG_CLOSE_STORAGE") != closes + 3:
            raise Failure("a close the server answered was told again")
        results.append("closes told one after another go out %r ms apart; an unanswered close is told once more, an answered one is not" % gaps)

        # 11. The buttons of a dialog that comes without the player's doing take no tap for a moment; after the
        # player's own answer the next ones answer at once. A dialog the server shows in the place of the
        # storage window it closed is as deaf.
        npc = 0x7fffff00 + 10
        answers = lambda: sent_of(session, dialog_packets)
        feed(session, "SMSG_NPC_MESSAGE", {"block id": npc}, "A line nobody asked for.\0")
        feed(session, "SMSG_NPC_NEXT", {"block id": npc})
        session.until("the fed dialog", lambda: session.read("dialog()")["buttons"], 3, step=0.02)
        before = answers()
        if not session.read("dialog()")["deaf"]:
            raise Failure("a dialog that came unasked is not deaf: %r" % session.read("dialog()"))
        session.tap_control("dialogButton:0", settled=False)
        session.wait(0.15)
        if answers() != before:
            raise Failure("a tap right after a dialog came unasked answered it: %r" % answers())
        session.until("the dialog to take taps", lambda: not session.read("dialog()")["deaf"], 2, step=0.05)
        session.tap_control("dialogButton:0")
        session.until("Next sent", lambda: sent(session, "CMSG_NPC_NEXT_REQUEST") == before["CMSG_NPC_NEXT_REQUEST"] + 1, 3, step=0.02)
        feed(session, "SMSG_NPC_MESSAGE", {"block id": npc}, "The line after the player's answer.\0")
        feed(session, "SMSG_NPC_NEXT", {"block id": npc})
        session.until("the next fed line", lambda: session.read("dialog()")["buttons"], 3, step=0.02)
        if session.read("dialog()")["deaf"]:
            raise Failure("the dialog is deaf after the player's own answer")
        session.tap_control("dialogButton:0", settled=False)
        session.until("the second Next sent at once", lambda: sent(session, "CMSG_NPC_NEXT_REQUEST") == before["CMSG_NPC_NEXT_REQUEST"] + 2, 2, step=0.02)
        feed_storage(session, 1, 500, [(0, slime, 3)])
        session.until("the fed storage", lambda: storage_of(session)["open"] and session.read("windows()")["storage"], 3)
        feed(session, "SMSG_NPC_MESSAGE", {"block id": npc}, "A line behind the storage.\0")
        feed(session, "SMSG_NPC_CHOICE", {"block id": npc}, "One:Two:\0")
        session.until("the fed choice behind the storage window", lambda: len(session.read("dialog()")["buttons"]) >= 3, 3)
        session.wait(0.5)
        before = answers()
        feed(session, "SMSG_PLAYER_STORAGE_CLOSE", {})
        session.until("the dialog in sight once the server closed the storage", lambda: session.read("controlBox('dialogWindow')"), 3, step=0.02)
        session.tap_control("dialogButton:0", settled=False)
        session.wait(0.15)
        if answers() != before or not session.read("dialog()")["open"]:
            raise Failure("a tap right after the server closed the storage chose an option of the dialog behind it: %r" % answers())
        results.append("a dialog that comes unasked, or in the place of a storage the server closed, takes no tap for a moment; after the player's answer it takes one at once")

        # 12. A death covers the dialog and ends nothing: the server holds the NPC until the respawn. Dead, no
        # key and no tap reaches it and the chat can be opened; resurrected where it fell, the player finds the
        # dialog again, deaf for a moment, and answers it. A respawn's map change ends it.
        fed_death(session)
        covered = session.read("dialog()")
        if covered["open"] or not covered["covered"] or session.read("controlBox('dialogWindow')"):
            raise Failure("dead, the dialog shows or is gone: %r" % covered)
        if not session.read("controlPoint('chat')"):
            raise Failure("dead with a dialog covered, the chat cannot be opened")
        for key in ("1", "2", " ", "Enter", "Escape"):
            press(session, key)
        session.wait(0.3)
        if answers() != before:
            raise Failure("keys pressed while dead reached the covered dialog: %r" % answers())
        feed(session, "SMSG_BEING_RESURRECT", {"block id": session.read("player()")["id"]})
        session.until("the dialog back after the resurrection", lambda: session.read("dialog()")["open"]
                      and session.read("controlBox('dialogWindow')") and not death_shown(session), 3, step=0.02)
        if not session.read("dialog()")["deaf"] or len(session.read("dialog()")["buttons"]) < 3:
            raise Failure("the dialog back after a resurrection is not deaf or lost its options: %r" % session.read("dialog()"))
        session.tap_control("dialogButton:1")
        session.until("the option chosen after the resurrection",
                      lambda: sent(session, "CMSG_NPC_LIST_CHOICE") == before["CMSG_NPC_LIST_CHOICE"] + 1, 3, step=0.02)
        feed(session, "SMSG_NPC_MESSAGE", {"block id": npc}, "A line that waits.\0")
        feed(session, "SMSG_NPC_NEXT", {"block id": npc})
        session.until("the fed line", lambda: session.read("dialog()")["buttons"], 3)
        fed_death(session)
        feed(session, "SMSG_PLAYER_WARP", {"map name": here, "x": me["x"], "y": me["y"]})
        session.until("the respawn's map change", lambda: not session.read("windows()")["deathCard"]
                      and session.read("state()")["canAct"], 6)
        after = session.read("dialog()")
        if after["open"] or after["covered"] or after["buttons"]:
            raise Failure("a respawn left the dialog: %r" % after)
        results.append("a death covers the dialog, which a resurrection shows again and a respawn ends")
        if session.read("errors()"):
            raise Failure("the fed storage raised: %r" % session.read("errors()")[:3])
    finally:
        session.js("window.webClient.stretchWindows(null)")
        party_waits(session)
        try:
            feed(session, "SMSG_PLAYER_STORAGE_CLOSE", {})
            leave_trade(session)
            if session.read("windows()")["partyInvitation"]:
                session.tap_control("partyDecline")
        except (Failure, SystemExit, KeyError, TypeError):
            pass
        session.js("window.webClient.loseMapPackets([], [])")
    # The map changes fed took away the beings around: entering the game anew brings them back.
    load_page_again(session)
    login_slot(session)
    log_in(session, args.user, os.environ["SMOKE_PASSWORD"])
    in_view(session)
    storage_left(session, home, "the fed storage step")
    return "; ".join(results)


def step_storage_trade(session, args):
    """While a script holds the first player's storage open, the second player's trade request is answered
    "busy" by the server: the second is told so, the first sees no request and keeps its window. With the
    storage closed the request arrives. Both players end free and where the step found them."""
    if not args.storage_chest:
        raise Skip("no chest given (--storage-chest)")
    other = second_player(args)
    me, them = session.read("player()")["name"], other.read("player()")["name"]
    for player in (session, other):
        close_chat(player)
        clear_windows(player)
    homes = position(session), position(other)
    open_storage(session, args.storage_chest)
    try:
        here = session.read("player()")
        walk_next_to(other, {"x": here["x"], "y": here["y"], "name": me}, reach=2, taps=40)
        other.until("the second player to stop", lambda: not other.read("player()")["moving"], 6)
        other.until("the first player in sight", lambda: being(other, me), 6)
        request_by_command(other, session)
        wanted = other.read("text('trade.refused.2', %s)" % json.dumps({"name": me}))
        other.until("the second player told that the first is busy (%r)" % wanted, lambda: wanted in other.read("notices()"), 8)
        session.wait(0.5)
        if trade_of(session) or session.read("windows()")["tradeRequest"] or not storage_of(session)["open"]:
            raise Failure("the first player, its storage open, has the trade %r and the storage open %r" % (
                trade_of(session), storage_of(session)["open"]))
        other.until("the second player's request over", lambda: trade_of(other) is None, 4)
    finally:
        close_storage(session)
    # The storage closed, the server lets a request through again.
    request_by_command(other, session)
    session.until("the request to show once the storage closed", lambda: trade_state(session) == "asked", 8, step=0.1)
    session.tap_control("tradeDecline")
    wait_both(session, other, "the request to end", lambda s: trade_of(s) is None)
    storage_left(session, homes[0], "the first player after the storage and the trade request")
    storage_left(other, homes[1], "the second player after the storage and the trade request")
    other.until("the first player in sight again", lambda: being(other, me), 8)
    return ("storage open: %r for who asks, no request shown; storage closed: the request arrives; both walked "
            "back to where they were" % wanted)


def answer(url, path):
    """What the file server answers for a path: (status, headers with lowercase names, body), errors included."""
    try:
        with urllib.request.urlopen(urllib.parse.urljoin(url, path), timeout=15) as reply:
            return reply.status, {k.lower(): v for k, v in reply.headers.items()}, reply.read()
    except urllib.error.HTTPError as error:
        return error.code, {k.lower(): v for k, v in error.headers.items()}, error.read()


CLIENT_VERSION_META = re.compile(r'<meta name="client-version" content="([0-9a-f]{6,40})">')
# The HUD's controls, which the new version card must leave free.
HUD_CONTROLS = ("status", "minimap", "chat", "bag", "sit", "quests", "equipment", "settings", "party")


def served_version(url):
    """The client version the page at url is served with, which its page and its /version must agree on; with
    the page's text and headers."""
    status, headers, body = answer(url, "")
    page = body.decode("utf-8", "replace")
    found = CLIENT_VERSION_META.search(page)
    if status != 200 or not found:
        raise Failure("the page at %s carries no client version (status %d)" % (url, status))
    status, kept, said = answer(url, "version")
    said = said.decode("utf-8", "replace").strip()
    if status != 200 or said != found.group(1):
        raise Failure("%sversion answers %d %r, the page carries %r" % (url, status, said, found.group(1)))
    if "no-store" not in kept.get("cache-control", ""):
        raise Failure("%sversion may be kept by the browser: Cache-Control %r" % (url, kept.get("cache-control")))
    return found.group(1), page, headers


def check_versioned_page(url, version, page, headers):
    """The page points at the client's code, style sheet and languages by versioned addresses, which may be
    kept for good, and is itself asked again every time."""
    for reference in ("v/%s/js/main.js" % version, "v/%s/style.css" % version):
        if '"%s"' % reference not in page:
            raise Failure("the page does not point at %s" % reference)
    if re.search(r'''["'](?:\./)?(?:js/main\.js|style\.css)["']''', page):
        raise Failure("the page still points at an unversioned address of the client")
    if "no-cache" not in headers.get("cache-control", "") or "immutable" in headers.get("cache-control", ""):
        raise Failure("the page is not asked again every time: Cache-Control %r" % headers.get("cache-control"))
    for path in ("js/main.js", "js/texts.js", "languages/en.js", "style.css"):
        status, kept, _ = answer(url, "v/%s/%s" % (version, path))
        if status != 200 or "immutable" not in kept.get("cache-control", ""):
            raise Failure("v/%s/%s answers %d with Cache-Control %r" % (version, path, status, kept.get("cache-control")))
    for path in ("tools/smoke_test.py", "README.md", "index.html"):
        status = answer(url, "v/%s/%s" % (version, path))[0]
        if status != 404:
            raise Failure("v/%s/%s answers %d: only the client's code, style sheet and languages go under a "
                          "version" % (version, path, status))


def touch_client(folder, version, url):
    """Gives a file of the served client a new time of change, as an update does (its text stays), and returns
    the client version the file server then serves."""
    target = folder / "js" / "main.js"
    stat = target.stat()
    os.utime(target, ns=(stat.st_atime_ns, max(time.time_ns(), stat.st_mtime_ns + 1_000_000_000)))
    deadline = time.time() + 6
    while time.time() < deadline:
        newer = served_version(url)[0]
        if newer != version:
            return newer
        time.sleep(0.25)
    raise Failure("the client version stayed %s after %s changed: is that the folder served at %s "
                  "(--client-folder)?" % (version, target, url))


# The page's version check answered by the test instead of the file server while the tab's sessionStorage holds
# smokeVersion: a version the file server never serves, to see a reload by itself that brings the same page back.
FAKE_VERSION = """(() => {
  const real = window.fetch.bind(window);
  window.fetch = (input, init) => {
    let fake = null;
    try { fake = sessionStorage.getItem('smokeVersion'); } catch { /* storage blocked */ }
    if (fake && String(input) === 'version') return Promise.resolve(new Response(fake, { status: 200 }));
    return real(input, init);
  };
})();"""
NEVER_SERVED = "0123456789ab"


def page_reloaded(tab):
    """True once the tab marked with window.smokeBeforeReload loaded anew, with the test API ready."""
    try:
        return tab.js("!window.smokeBeforeReload && typeof window.webClient === 'object' && !!window.webClient.version()")
    except (Failure, SystemExit):
        return False


def stays(tab, seconds, what):
    """Shows the tab again (a visibilitychange, as a phone brought back) and fails if it reloads within seconds."""
    tab.js("window.smokeBeforeReload = true; document.dispatchEvent(new Event('visibilitychange'))")
    tab.wait(seconds)
    if not tab.js("window.smokeBeforeReload === true"):
        raise Failure("the page reloaded by itself %s" % what)


def reloads(tab, what):
    """Shows the tab again and waits for it to reload by itself; returns the version it then runs."""
    tab.js("window.smokeBeforeReload = true; document.dispatchEvent(new Event('visibilitychange'))")
    tab.until("the page to reload by itself %s" % what, lambda: page_reloaded(tab), 15)
    step_page(tab, args_for_page[0])
    return tab.read("version()")["own"]


args_for_page = [None]


def step_new_version(session, args):
    """The client version. Changes the time of change of js/main.js in the folder served, so it runs only when that
    folder is named (--client-folder; test-world/smoke.sh names the repository's own). The page points at the
    client's code, style sheet and languages by versioned addresses (kept for good) and a fresh page loads every
    module through them and none by a plain address; a change of a file changes the version and the addresses.
    On the login screen, untouched, a page shown again reloads itself into another version, once: a reload that
    brings back a page of the same version (a version check answered by the test) is not tried again. A field
    that differs from what the page filled it with, or another screen (the character creation or selection of
    --creation-user's account), keeps it from reloading. In the game the new version card shows, clear of the HUD
    on a phone, sideways and on a computer, deaf to a tap right after it shows, gone when the file server serves the
    page's own version again, put away by "Later" until another version comes, and never a reload by itself. Found
    as the connection is lost (a page back from the background, the network down), the card shows over the
    overlay and takes a tap, on the three screens, without covering the overlay's lines and buttons (also with a
    longer text), whose text, made taller than the screen, can be scrolled to; "Later" leaves the reconnection
    going on behind it, which brings the player back. Coming while the overlay already shows, it leaves the
    overlay's buttons deaf for a moment. Over another overlay (a map that fails to load) with a trade request's
    card shown, it shows alone, clear of the overlay's lines; "Reload", tapped there, loads the page anew in the
    version served, and the session logs in again."""
    if not args.client_folder:
        raise Skip("no --client-folder given: the step changes a file's time of change in the folder served, which "
                   "must be named on purpose (test-world/smoke.sh names its own repository)")
    args_for_page[0] = args
    folder = args.client_folder
    main_js = folder / "js" / "main.js"
    first_change = main_js.stat()
    version, page, headers = served_version(args.url)
    check_versioned_page(args.url, version, page, headers)
    own = session.read("version()")
    if not own or own.get("own") != version:
        raise Failure("the page played says it runs %r, the file server serves %s" % (own, version))
    result = []

    waiting = Session(args.cdp_port, args.url, FAKE_VERSION)
    try:
        step_page(waiting, args)
        loaded = waiting.js("performance.getEntriesByType('resource').map((e) => e.name)"
                            ".filter((n) => n.startsWith(location.origin) && n.endsWith('.js'))")
        unversioned = [name for name in loaded if "/v/%s/" % version not in name]
        if unversioned or not any(name.endswith("/languages/es.js") for name in loaded):
            raise Failure("a fresh page loaded modules by a plain address: %s (of %d)" % (unversioned[:4], len(loaded)))
        result.append("a fresh page and its %d modules on v/%s/, kept for good, the page asked again" % (len(loaded), version))

        # Once per version: the check answers a version never served; the page reloads, comes back the same, and
        # must not reload again for it.
        waiting.js("sessionStorage.setItem('smokeVersion', %s)" % json.dumps(NEVER_SERVED))
        if reloads(waiting, "for a version the check answered") != version:
            raise Failure("the page reloaded into %r" % waiting.read("version()"))
        waiting.until("its first version check", lambda: waiting.read("version()")["served"] == NEVER_SERVED, 5)
        stays(waiting, 2.5, "a second time for the version it already reloaded for")
        waiting.js("sessionStorage.removeItem('smokeVersion')")
        result.append("a reload for a version that brought the same page back not tried again")

        # A field that differs from what the page filled it with, without the focus, keeps the page.
        newer = touch_client(folder, version, args.url)
        newer_page, newer_headers = served_version(args.url)[1:]
        check_versioned_page(args.url, newer, newer_page, newer_headers)
        status, kept, _ = answer(args.url, "v/%s/js/main.js" % version)
        if status != 200 or "immutable" in kept.get("cache-control", ""):
            raise Failure("an address of the version before answers %d with Cache-Control %r: a page loading as "
                          "the update lands must get the files, and keep none of them" % (status, kept.get("cache-control")))
        waiting.tap_control("loginPassword")
        waiting.type("x")
        waiting.js("document.activeElement.blur()")
        stays(waiting, 2.5, "with a password typed in the login screen")
        waiting.tap_control("loginPassword")
        for kind in ("rawKeyDown", "keyUp"):
            waiting.cdp.call("Input.dispatchKeyEvent", type=kind, key="Backspace", code="Backspace", windowsVirtualKeyCode=8)
        waiting.js("document.activeElement.blur()")
        if reloads(waiting, "on the login screen as it was filled") != newer:
            raise Failure("the login screen reloaded into %r, not %s" % (waiting.read("version()"), newer))
        result.append("a file touched: version %s, its addresses served and the old ones no longer kept; the login "
                      "screen kept while a password was typed, then reloaded itself into it" % newer)

        # Another screen than the login screen keeps the page too.
        if args.creation_user and "SMOKE_CREATION_PASSWORD" in os.environ:
            login_slot(session)
            submit_login(waiting, "login", args.creation_user, os.environ["SMOKE_CREATION_PASSWORD"])
            elsewhere = lambda: (lambda w: w.get("characterCreation") or w.get("characterSelection"))(waiting.read("windows()"))
            waiting.until("the account's characters", lambda: elsewhere() or login_refused(waiting) or in_game(waiting), 60)
            if not elsewhere():
                raise Failure("--creation-user's login did not end on its characters: %r" % waiting.read("loginStatus()"))
            newer = touch_client(folder, newer, args.url)
            stays(waiting, 2.5, "on the account's characters")
            if waiting.read("version()")["served"] != newer:
                raise Failure("no version check while the account's characters showed: %r" % waiting.read("version()"))
            back = "creationBack" if waiting.read("windows()").get("characterCreation") else "selectionBack"
            waiting.tap_control(back)
            waiting.until("the login screen", lambda: waiting.read("windows()")["login"], 5)
            if reloads(waiting, "back on the login screen") != newer:
                raise Failure("the login screen reloaded into %r, not %s" % (waiting.read("version()"), newer))
            result.append("kept on the account's characters, reloaded back on the login screen")
        else:
            result.append("the account's characters not tried (no --creation-user)")
    finally:
        waiting.close()

    # The session played: a version check every half second, for the test.
    started = session.js("performance.timeOrigin")
    session.js("window.webClient.setVersionCheckEvery(500)")
    session.until("the new version card", lambda: session.read("windows()").get("newVersion"), 6, step=0.02)
    session.tap_control("newVersionReload")
    session.wait(1.0)
    if session.js("performance.timeOrigin") != started or not session.read("windows()").get("newVersion"):
        raise Failure("a tap on Reload right after the card showed was taken")
    if session.read("version()").get("served") != newer:
        raise Failure("the card shows for version %r, the file server serves %s" % (session.read("version()"), newer))

    def card_clear(screen):
        session.frames(2)
        for control in ("newVersionReload", "newVersionLater"):
            if not session.read("controlOnTop(%s)" % json.dumps(control)):
                raise Failure("%s: something lies over the new version card's %s" % (screen, control))
        card = session.read("controlBox('newVersion')")
        width, height = session.js("[innerWidth, innerHeight]")
        if card["x"] < 0 or card["y"] < 0 or card["x"] + card["width"] > width or card["y"] + card["height"] > height:
            raise Failure("%s: the new version card leaves the screen: %r" % (screen, card))
        for control in HUD_CONTROLS:
            box = session.read("controlBox(%s)" % json.dumps(control))
            if box and boxes_overlap(box, card):
                raise Failure("%s: the new version card covers the HUD's %s" % (screen, control))
    three_screens(session, args, card_clear, "new-version")
    # The file server back to the page's own version: the card goes.
    os.utime(main_js, ns=(first_change.st_atime_ns, first_change.st_mtime_ns))
    session.until("the card to go with the page's own version served again",
                  lambda: not session.read("windows()").get("newVersion"), 6)
    if session.read("version()").get("served") != version:
        raise Failure("the page's own version was not served again: %r" % session.read("version()"))
    newer = touch_client(folder, version, args.url)
    session.until("the card for another version", lambda: session.read("windows()").get("newVersion"), 6)
    session.wait(0.7)
    session.tap_control("newVersionLater")
    session.until("the card to go at Later", lambda: not session.read("windows()").get("newVersion"), 3)
    session.wait(1.5)
    if session.read("windows()").get("newVersion"):
        raise Failure("the card came back for the same version after Later")
    if session.js("performance.timeOrigin") != started or not in_game(session):
        raise Failure("the page played reloaded by itself during the game")
    result.append("in game the card, deaf to a tap as it showed, clear of the HUD on the three screens, gone with the "
                  "page's own version served again, put away by Later; no reload by itself")

    # A page back from the background finds at once another version and the connection lost: the card shows over
    # the overlay, usable, and the overlay's button beside it. The network stays down meanwhile (every new
    # connection fails), so the overlay stays.
    def network(down):
        if down:
            session.js("window.smokeWebSocket = window.smokeWebSocket || window.WebSocket; window.WebSocket = class { "
                       "constructor() { setTimeout(() => this.onerror && this.onerror(), 50); } close() {} }")
        else:
            session.js("if (window.smokeWebSocket) window.WebSocket = window.smokeWebSocket")

    def lost_with_card(what):
        session.until("the overlay and the new version card %s" % what,
                      lambda: (lambda w: w["overlay"] and w.get("newVersion"))(session.read("windows()"))
                      and connection(session)["status"] != "connected", 8, step=0.1)
        session.wait(0.7)

    def card_over_overlay(screen, lost=True):
        session.frames(2)
        if not session.read("windows()")["overlay"] or lost and connection(session)["status"] == "connected":
            raise Failure("%s: the overlay went: %r" % (screen, connection(session)))
        for control in ("newVersionReload", "newVersionLater"):
            if not session.read("controlOnTop(%s)" % json.dumps(control)):
                raise Failure("%s: the overlay lies over the new version card's %s" % (screen, control))
        for control in ("overlayButton", "overlaySecondButton"):
            if session.read("controlOnTop(%s)" % json.dumps(control)) is False:
                raise Failure("%s: the new version card lies over the overlay's %s" % (screen, control))
        # A game's longer text (three lines here), with another card shown too, leaves the overlay's
        # lines and buttons in view; and an overlay's text taller than the screen can be scrolled to, from its
        # first line to its buttons. All in one go: the overlay's text is written anew every second.
        text = session.js("document.getElementById('new-version-text').textContent")
        try:
            session.js("document.getElementById('new-version-text').textContent = %s" % json.dumps(" ".join([text] * 3)))
            session.frames(2)
            covered = session.js("""(() => {
              const card = document.getElementById('new-version').getBoundingClientRect();
              return ['overlay-text', 'overlay-detail', 'overlay-button', 'overlay-second-button']
                .map((id) => document.getElementById(id))
                .filter((e) => !e.hidden && e.getClientRects().length && (() => { const b = e.getBoundingClientRect();
                  return b.left < card.right && card.left < b.right && b.top < card.bottom && card.top < b.bottom; })())
                .map((e) => e.id);
            })()""")
            if covered:
                raise Failure("%s: the new version card, with a longer text, covers the overlay's %s" % (screen, covered))
            unreachable = session.js("""(() => {
              const overlay = document.getElementById('overlay'), line = document.getElementById('overlay-text');
              const kept = line.textContent;
              line.textContent = Array(60).fill(kept).join(' ');
              const reached = (element, where) => {
                element.scrollIntoView({ block: where, inline: 'nearest' });
                const b = element.getBoundingClientRect();
                const y = where === 'start' ? b.top + 6 : b.bottom - 6, x = b.left + b.width / 2;
                const top = y >= 0 && y < innerHeight ? document.elementFromPoint(x, y) : null;
                return !!top && (top === element || element.contains(top));
              };
              const missed = [['overlay-text', 'start'], ['overlay-button', 'end']]
                .filter(([id, where]) => !document.getElementById(id).hidden && !reached(document.getElementById(id), where))
                .map(([id]) => id);
              line.textContent = kept;
              overlay.scrollTop = 0;
              return missed;
            })()""")
            if unreachable:
                raise Failure("%s: with an overlay's text taller than the screen, the overlay's %s cannot be "
                              "brought into view" % (screen, unreachable))
        finally:
            session.js("document.getElementById('new-version-text').textContent = %s" % json.dumps(text))
    network(True)
    try:
        newer = touch_client(folder, newer, args.url)
        session.js("window.webClient.dropConnection()")
        session.js("document.dispatchEvent(new Event('visibilitychange'))")
        lost_with_card("as the page came back")
        three_screens(session, args, card_over_overlay, "new-version-lost")
        session.tap_control("newVersionLater")
        session.until("the card to go at Later, over the overlay",
                      lambda: not session.read("windows()").get("newVersion"), 3)
        if not session.read("windows()")["overlay"] or connection(session)["status"] == "connected":
            raise Failure("Later took the overlay of the lost connection away: %r" % connection(session))
    finally:
        network(False)
    back_in_game(session, "after Later on the new version card")
    if session.js("performance.timeOrigin") != started:
        raise Failure("the page reloaded by itself at Later, with the connection lost")
    result.append("the card found with the connection lost, over the overlay and "
                  "usable on the three screens, the overlay's lines and buttons clear of it and reachable with a "
                  "text taller than the screen; Later leaving the reconnection to bring the player back")

    # The card comes while the overlay already shows: the overlay's lines and buttons move, so for a moment they
    # take no tap either ("Try now" tapped then starts no attempt), and then they do.
    network(True)
    try:
        session.js("window.webClient.dropConnection()")
        session.until("the second attempt's wait, with the network down",
                      lambda: (lambda c: c["status"] == "waiting" and c["attempt"] == 2)(connection(session)), 15, step=0.1)
        newer = touch_client(folder, newer, args.url)
        session.until("the new version card over the overlay", lambda: session.read("windows()").get("newVersion"),
                      6, step=0.02)
        before = connection(session)
        session.tap_control("overlayButton")
        session.wait(0.3)
        after = connection(session)
        if after["attempt"] != before["attempt"] or after["status"] != "waiting":
            raise Failure("a tap on the overlay's %r right as the card moved it was taken: %r, then %r"
                          % (before["text"], before, after))
        session.wait(0.5)
        session.tap_control("overlayButton")
        session.until("the tap on Try now once the overlay settled",
                      lambda: connection(session)["attempt"] > before["attempt"], 3, step=0.05)
        # The keyboard's focus on the card's Later stays there as the card goes back among the cards.
        session.js("document.getElementById('new-version-later').focus()")
    finally:
        network(False)
    back_in_game(session, "after Try now under the new version card")
    focused = session.js("document.activeElement && document.activeElement.id")
    if focused != "new-version-later":
        raise Failure("the focus on the card's Later was lost as the card left the overlay: now on %r" % (focused or "the page"))
    result.append("the overlay's buttons deaf for a moment as the card came over them, then taken; the focus on "
                  "Later kept as the card left the overlay")

    # Another overlay than the connection's (a map that fails to load: its button reloads too) with another card
    # shown, a trade request: the card shows alone over the overlay, not pushed down onto its lines by the other
    # card; and "Reload" from there.
    newest = touch_client(folder, newer, args.url)
    feed(session, "SMSG_TRADE_REQUEST", {"char name": "A Rather Long Name Here"})
    session.until("the trade request's card", lambda: session.read("windows()")["tradeRequest"], 3)
    feed(session, "SMSG_PLAYER_WARP", {"map name": "no-such-map.gat", "x": 1, "y": 1})
    session.until("the overlay of a map that failed to load, and the new version card",
                  lambda: (lambda w: w["overlay"] and w.get("newVersion"))(session.read("windows()")), 8, step=0.1)
    session.wait(0.7)
    three_screens(session, args, lambda screen: card_over_overlay(screen, lost=False), "new-version-map-error")
    session.js("window.smokeBeforeReload = true")
    session.tap_control("newVersionReload")
    session.until("the page to load again at Reload", lambda: page_reloaded(session), 15)
    if session.read("version()")["own"] != newest:
        raise Failure("Reload loaded version %r, not %s" % (session.read("version()"), newest))
    step_page(session, args)
    loaded = session.js("performance.getEntriesByType('resource').map((e) => e.name)"
                        ".filter((n) => n.startsWith(location.origin) && n.endsWith('.js'))")
    if any("/v/%s/" % newest not in name for name in loaded):
        raise Failure("the page reloaded loaded modules outside v/%s/: %s" % (newest, loaded[:4]))
    login_slot(session)
    log_in(session, args.user, os.environ["SMOKE_PASSWORD"], args.character)
    in_view(session)
    result.append("over a map's failed load with a trade request's card, the card alone over the overlay on the "
                  "three screens; Reload loaded the page and its modules in version %s; "
                  "logged in again" % newest)
    return "; ".join(result)


def step_health(session, args):
    state = session.read("state()")
    if not state["connected"]:
        raise Failure("the map connection closed during the test")
    errors = session.read("errors()")
    if errors:
        raise Failure("JavaScript errors during the session: %s" % "; ".join(errors[:3]))
    return "still connected, no JavaScript errors"


# --- the steps, their groups and what each one needs ----------------------------------------------------------

# What a page asks for as news.txt answered by the test instead of the file server (window.smokeNews.mode):
# another text, a file that is not there, one that never ends, one that never comes, another kind of file.
# Without a mode the request goes to the server as always. It also notes what window.open is asked for.
FAKE_NEWS = """(() => {
  if (window.smokeNews) return;
  const real = window.fetch.bind(window);
  const state = window.smokeNews = { mode: null, calls: 0, given: 0 };
  window.smokeOpened = [];
  window.open = (...asked) => { window.smokeOpened.push(asked.map(String)); return null; };
  window.fetch = (input, init = {}) => {
    const mode = state.mode;
    if (!mode || !/news\\.txt$/.test(String(input))) return real(input, init);
    state.calls++;
    const answer = (body, status, type) => Promise.resolve(new Response(body, { status, headers: { 'Content-Type': type || 'text/plain; charset=utf-8' } }));
    if (mode.kind === 'text') return answer(mode.text, 200, mode.type);
    if (mode.kind === 'absent') return answer('', 404);
    if (mode.kind === 'endless') {
      const chunk = new TextEncoder().encode('x'.repeat(16383) + '\\n');
      return answer(new ReadableStream({ pull(controller) { controller.enqueue(chunk); } }), 200);
    }
    if (mode.kind === 'stalled') {                  // its headers come, and nothing after them
      return answer(new ReadableStream({ start(controller) {
        init.signal.addEventListener('abort', () => { state.given++; controller.error(new DOMException('given up', 'AbortError')); });
      } }), 200);
    }
    return new Promise((resolve, reject) => {       // 'slow': it never comes
      init.signal.addEventListener('abort', () => { state.given++; reject(new DOMException('given up', 'AbortError')); });
    });
  };
})()"""

NEWS_DEAF_S = 0.6                  # a little more than the moment the news notice's buttons take no tap
NEWS_ELEMENTS = {"p", "span", "hr", "button"}


def news_of(session):
    return session.read("news()")


def fake_news(session, mode):
    session.js("window.smokeNews.mode = %s" % json.dumps(mode))


def news_fits(session, what, question=False):
    """The news notice is inside the screen, its text scrolls inside it, and its button (or the two of the link
    question) is whole on screen, under the text."""
    width, height = session.js("innerWidth"), session.js("innerHeight")
    notice, body = session.read("controlBox('newsNotice')"), session.read("controlBox('newsBody')")
    if not notice or not body:
        raise Failure("%s: the news notice or its text does not show: %r, %r" % (what, notice, body))
    if notice["x"] < 0 or notice["y"] < 0 or notice["x"] + notice["width"] > width + 0.5 or notice["y"] + notice["height"] > height + 0.5:
        raise Failure("%s: the news notice (%r) leaves the screen of %d x %d" % (what, notice, width, height))
    if body["height"] < 40:
        raise Failure("%s: the text of the news is %d px tall" % (what, body["height"]))
    for name in (("newsOpen", "newsCancel") if question else ("newsContinue",)):
        box = session.read("controlBox(%s)" % json.dumps(name))
        if not box or not session.read("controlPoint(%s)" % json.dumps(name)):
            raise Failure("%s: the button %s of the news notice does not show or is covered" % (what, name))
        if box["y"] < body["y"] + body["height"] - 0.5 or box["y"] + box["height"] > notice["y"] + notice["height"] + 0.5 \
                or box["height"] < 40:
            raise Failure("%s: the button %s (%r) is not under the text (%r) inside the notice (%r), a finger tall" % (
                what, name, box, body, notice))
    return notice


def news_screens(session, what, question=False):
    """news_fits on a phone, on a phone held sideways and on a computer; returns the notice's size on each."""
    sizes = []
    box = news_fits(session, what + " on a phone", question)
    sizes.append("%d x %d" % (box["width"], box["height"]))
    landscape = dict(PHONE, width=PHONE["height"], height=PHONE["width"])
    session.cdp.call("Emulation.setDeviceMetricsOverride", **landscape)
    try:
        session.until("the screen turned", lambda: session.js("innerWidth") == landscape["width"], 3)
        session.frames(3)
        box = news_fits(session, what + " on a phone held sideways", question)
        sizes.append("%d x %d" % (box["width"], box["height"]))
    finally:
        session.cdp.call("Emulation.setDeviceMetricsOverride", **PHONE)
        session.until("the screen turned back", lambda: session.js("innerWidth") == PHONE["width"], 3)
        session.frames(3)
    session.desktop(True)
    try:
        box = news_fits(session, what + " on a computer", question)
        sizes.append("%d x %d" % (box["width"], box["height"]))
    finally:
        session.desktop(False)
    return ", ".join(sizes)


def step_news(session, args):
    """The news. The second account plays it in a tab of its own, from the login screen each time. The game's
    news file, new to the browser: the news notice shows before the game is entered, with "Continue" focused,
    its text painted by its text codes (bold, colors, an empty row, a separator, a long paragraph that scrolls),
    an item's link as the item's name, links that cannot be opened as their labels, and nothing of the file as
    an element; on a phone, sideways and on a computer. The link question shows the address the link leads to,
    not its label, takes no tap at once, is taken back by Escape, and "Open" asks the browser for a new tab that
    knows nothing of the page. Enter goes on. The next login shows no notice; the "News" link of the settings
    shows it again, and whatever the file is by then (not there, without end, another kind of file, text with
    markup in it) breaks nothing; a reconnection reads no news; a changed text shows again at the next login,
    and Escape goes on; a file that never comes shows the notice loading, gives up by itself, and also at the
    press of "Continue". With no news file named by the game: news.txt at the server's update host, read from
    another origin (the second file server), and an update host that is no http address, which is never asked.
    The step reads the test world's own news file line by line, so it is played only where the game's news is
    that file (--test-news); a game with news of its own is logged in to by every other step, past its notice."""
    if not args.second_user:
        raise Skip("no second player given (--second-user)")
    if not args.test_news:
        raise Skip("the game's news is not the test world's (--test-news)")
    password = os.environ["SMOKE_SECOND_PASSWORD"]
    results = []
    other = Session(args.cdp_port, args.url)
    try:
        step_page(other, args)
        other.until("the server known", lambda: server_choice(other)["servers"], 5)
        other.js(FAKE_NEWS)
        other.js("window.webClient.forgetNews()")
        text = lambda key: page_text(other, key)

        def log_in_to_news(what, timeout=30):
            """Logs in as a player does; returns once the news notice shows or the game is entered."""
            login_slot(session)
            submit_login(other, "login", args.second_user, password, news=True)
            other.until("the news notice or the game (%s)" % what,
                        lambda: news_of(other)["open"] or in_game(other) or login_refused(other), timeout, step=0.05)
            if login_refused(other):
                raise Failure("%s: the login was refused: %r" % (what, other.read("loginStatus()")["text"]))

        def entered(what, timeout=40):
            other.until("the game (%s)" % what, lambda: in_game(other), timeout)
            in_view(other)
            login_made()

        def log_out():
            other.js("document.getElementById('log-out').click()")
            other.until("the login screen", lambda: other.read("windows()")["login"], 10)

        def read_again(what):
            """Opens the news notice from the settings; returns once the file asked for then has answered."""
            reads = news_of(other)["reads"]
            if not other.read("windows()")["settings"]:
                other.until("the settings button", lambda: other.read("controlPoint('settings')"), 5)
                other.tap_control("settings")
                other.until("the settings window", lambda: other.read("windows()")["settings"], 3)
            if not other.read("controlPoint('settingsNews')"):
                raise Failure("%s: the settings show no \"News\" link" % what)
            other.tap_control("settingsNews")
            other.until("the news notice (%s)" % what, lambda: news_of(other)["open"], 3)
            other.until("the news file asked for again (%s)" % what, lambda: news_of(other)["reads"] == reads + 1, 3)
            other.wait(0.5)
            return news_of(other)

        def close_settings():
            if other.read("windows()")["settings"]:
                other.tap_control("closeSettings")
                other.until("the settings window to close", lambda: not other.read("windows()")["settings"], 3)

        def close_notice():
            other.wait(NEWS_DEAF_S)
            other.tap_control("newsContinue")
            other.until("the news notice to close", lambda: not news_of(other)["open"], 3)

        # The second account, made here when no step made it before (a run of this step alone on a new world):
        # a login of the test API, which goes on from the news without the notice.
        login_slot(session)
        log_in(other, args.second_user, password, args.second_character or args.second_user)
        in_view(other)
        if news_of(other)["open"] or not news_of(other)["known"] or news_of(other)["mark"]:
            raise Failure("a login of the test API met the news notice, has no news or marked it read: %r" % {
                k: news_of(other)[k] for k in ("open", "known", "mark")})
        log_out()

        # 1. The game's news file, new to this browser: the notice, before the game.
        log_in_to_news("the first login")
        shown = other.until("the text of the news", lambda: (lambda n: n["text"].strip() and n)(news_of(other)), 15)
        if in_game(other) or shown["mode"] != "new" or other.read("windows()")["game"]:
            raise Failure("new news: the game was entered, or the notice is not a login's: %r" % shown["mode"])
        if shown["button"] != text("news.continue") or shown["focused"] != "news-continue":
            raise Failure("the notice's button says %r and the focus is on %r" % (shown["button"], shown["focused"]))
        if shown["source"]["kind"] != "game" or not shown["source"]["url"].endswith("/game/news.txt"):
            raise Failure("the news was read from %r" % shown["source"])
        lines = shown["lines"]
        colored = {run["text"]: run["code"] for line in lines for run in line["runs"] if run["code"] is not None}
        if not (lines[0]["text"] == "News of the test world" and lines[0]["runs"][0]["bold"] and lines[1]["text"] == ""
                and colored.get("red") == 1 and colored.get("green") == 2 and colored.get("blue") == 3
                and any(line["separator"] for line in lines)):
            raise Failure("the news is not painted by its text codes: %r" % lines[:5])
        named = re.search(r"an item, (.+?)\.", shown["text"])
        if "@@" in shown["text"] or "##" in shown["text"] or not named or named.group(1) in ("505", ""):
            raise Failure("the news shows its codes, or the item's link without the item's name: %r" % shown["text"][:300])
        if shown["links"] != ["https://example.org/the-label"]:
            raise Failure("the links that can be tapped are %r" % shown["links"])
        if not all(label in shown["text"] for label in ("a script", "a file", "some data")) or "javascript:" in shown["text"]:
            raise Failure("the links that cannot be opened do not show as their labels: %r" % shown["text"][:400])
        if set(shown["elements"]) - NEWS_ELEMENTS:
            raise Failure("the text of the news holds the elements %r" % shown["elements"])
        scroll = other.js("(() => { const b = document.getElementById('news-body'); return [b.scrollHeight, b.clientHeight]; })()")
        if scroll[0] <= scroll[1]:
            raise Failure("the long news does not scroll on a phone: %r" % scroll)
        sizes = news_screens(other, "the news notice")
        if args.screenshots:
            other.screenshot(args.screenshots / "phone-news.png")
        results.append("new news shown before the game, painted by its text codes, an item's link as %r, 1 link "
                       "to tap, no element of the file's; notice of %s" % (named.group(1), sizes))

        # 2. The link question: the address the link leads to, not what its label says.
        target = "http://example.com:8080/a/path?x=1#part"
        other.wait(NEWS_DEAF_S)
        other.tap_control("newsLink:0")
        asking = other.until("the link question", lambda: news_of(other)["asking"], 3)
        if asking["href"] != target or asking["address"] != target or asking["site"] != "example.com" \
                or "example.com" not in asking["siteLine"] or "example.org" in asking["address"] + asking["siteLine"]:
            raise Failure("the link question shows %r" % asking)
        if other.read("controlBox('newsContinue')"):
            raise Failure("\"Continue\" shows beside the link question")
        other.tap_control("newsOpen")              # at once: it takes no tap yet
        other.wait(0.15)
        if other.js("window.smokeOpened.length") or not news_of(other)["asking"]:
            raise Failure("a tap right after the link question showed opened the address")
        question_sizes = news_screens(other, "the link question", question=True)
        press(other, "Escape")
        other.until("Escape to take the link question back", lambda: not news_of(other)["asking"], 2)
        if not news_of(other)["open"] or in_game(other):
            raise Failure("Escape on the link question closed the news notice")
        other.wait(NEWS_DEAF_S)
        other.tap_control("newsLink:0")
        other.until("the link question again", lambda: news_of(other)["asking"], 3)
        other.tap_control("newsCancel")
        other.until("\"Cancel\" to take the question back", lambda: not news_of(other)["asking"], 2)
        other.wait(NEWS_DEAF_S)
        other.tap_control("newsLink:0")
        other.until("the link question a third time", lambda: news_of(other)["asking"], 3)
        other.wait(NEWS_DEAF_S)
        other.tap_control("newsOpen")
        other.until("the address asked of the browser", lambda: other.js("window.smokeOpened.length"), 3)
        opened = other.js("window.smokeOpened")
        if opened != [[target, "_blank", "noopener,noreferrer"]] or news_of(other)["asking"]:
            raise Failure("\"Open\" asked the browser for %r" % opened)
        results.append("the link question shows %s (site example.com) for a label that says another, takes no "
                       "tap at once, goes with Escape and Cancel, and opens a new tab with noopener (%s)" % (target, question_sizes))

        # 3. Enter goes on: the game, and the news remembered.
        told_host = news_of(other)["updateHost"]
        if args.update_host and (told_host or "").rstrip("/") != args.update_host.rstrip("/"):
            raise Failure("the login server announces the update host %r (--update-host) and the client read %r" % (
                args.update_host, told_host))
        press(other, "Enter")
        other.until("Enter to close the news notice", lambda: not news_of(other)["open"], 3)
        entered("after the news")
        first = news_of(other)
        if not first["mark"] or not first["known"]:
            raise Failure("after \"Continue\" the browser remembers %r, the session knows news: %r" % (first["mark"], first["known"]))

        # 4. The same news at the next login: no notice. The settings' link shows it again.
        log_out()
        log_in_to_news("the second login")
        if news_of(other)["open"]:
            raise Failure("news already read showed again at the next login")
        entered("the second login")
        if news_of(other)["reads"] != first["reads"] + 1:
            raise Failure("the second login asked for the news file %d times" % (news_of(other)["reads"] - first["reads"]))
        again = read_again("the same news")
        if again["mode"] != "again" or again["button"] != text("news.close") or "News of the test world" not in again["text"] \
                or again["focused"] != "news-continue":
            raise Failure("the news read again shows %r" % {k: again[k] for k in ("mode", "button", "focused")})
        close_notice()
        # What the file is by then breaks nothing: the notice keeps the session's news.
        kept = []
        for kind, mode in (("not there", {"kind": "absent"}), ("without end", {"kind": "endless"}),
                           ("a page in its place", {"kind": "text", "text": "<html><body>Not found</body></html>", "type": "text/html"})):
            fake_news(other, mode)
            now = read_again("a news file " + kind)
            if now["lastRead"] != "none" or "News of the test world" not in now["text"]:
                raise Failure("a news file %s gave %r and the notice shows %r" % (kind, now["lastRead"], now["text"][:80]))
            close_notice()
            kept.append(kind)
        markup = '<b>bold</b> <script>window.smokeNewsRan = 1</script> <img src=x onerror="window.smokeNewsRan = 2"> ' \
                 '@@https://example.net/|<i>label</i>@@ @@javascript:window.smokeNewsRan=3|run@@'
        fake_news(other, {"kind": "text", "text": markup + "\n"})
        now = read_again("a news file with markup")
        if now["lastRead"] != "text" or "<b>bold</b>" not in now["text"] or "<script>" not in now["text"] \
                or set(now["elements"]) - NEWS_ELEMENTS or now["links"] != ["<i>label</i>"] or other.js("window.smokeNewsRan"):
            raise Failure("markup in the news: shown %r, elements %r, links %r, ran %r" % (
                now["text"][:120], now["elements"], now["links"], other.js("window.smokeNewsRan")))
        close_notice()
        # Links that mislead or run long: one with a user before its site is no link; a name written in another
        # script shows as the browser will ask for it; a very long address leaves the question's buttons in sight.
        long_site = ".".join(["a" * 60] * 4) + ".example"
        long_address = "https://%s/%s?%s" % (long_site, "/".join(["path"] * 60), "&".join("k%d=v" % n for n in range(60)))
        fake_news(other, {"kind": "text", "text": "@@https://accounts.example.com@other.example/|a user@@ \n"
                                                  "@@https://b\u00fccher.example/x|a name@@ \n@@%s|a long one@@\n" % long_address})
        now = read_again("news with misleading links")
        if now["links"] != ["a name", "a long one"] or "a user" not in now["text"]:
            raise Failure("links with a user, a name in another script and a long address: tappable %r" % now["links"])
        other.wait(NEWS_DEAF_S)
        other.tap_control("newsLink:0")
        asking = other.until("the link question of the name", lambda: news_of(other)["asking"], 3)
        if asking["site"] != "xn--bcher-kva.example" or "xn--bcher-kva.example" not in asking["address"]:
            raise Failure("a name in another script is asked about as %r" % asking)
        other.tap_control("newsCancel")
        other.wait(NEWS_DEAF_S)
        other.tap_control("newsLink:1")
        asking = other.until("the link question of the long address", lambda: news_of(other)["asking"], 3)
        if asking["address"] != long_address or asking["site"] != long_site:
            raise Failure("the long address is asked about as %r" % asking["address"][:80])
        long_sizes = news_screens(other, "the link question of a very long address", question=True)
        other.tap_control("newsCancel")
        # A browser's storage that takes nothing more: the page remembers what its player went on from.
        before = news_of(other)["mark"]
        other.js("window.smokeSetItem = Storage.prototype.setItem; "
                 "Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }")
        try:
            close_notice()
            kept_mark = news_of(other)["mark"]
            stored = other.js("JSON.parse(localStorage.getItem('news') || '{}')")
        finally:
            other.js("Storage.prototype.setItem = window.smokeSetItem")
        if kept_mark == before or kept_mark in stored.values():
            raise Failure("with the browser's storage full the page remembers %r (before %r, stored %r)" % (kept_mark, before, stored))
        results.append("a link with a user before its site is no link, a name in another script asked about as "
                       "xn--bcher-kva.example, a 2,000-character address with its buttons in sight (%s); a full "
                       "storage leaves the mark with the page" % long_sizes)
        # The character selection has the link too.
        name = other.read("player()")["name"]
        close_settings()
        change_character(other)
        if not other.read("controlPoint('selectionNews')"):
            raise Failure("the character selection shows no \"News\" link")
        other.tap_control("selectionNews")
        other.until("the news notice over the character selection", lambda: news_of(other)["open"]
                    and news_of(other)["mode"] == "again" and news_of(other)["text"].strip(), 3)
        news_fits(other, "the news notice over the character selection")
        close_notice()
        login_slot(session)
        enter_with(other, name)
        in_view(other)
        results.append("the same news not shown again; read again from the settings and from the character selection; "
                       "a file %s keeps the session's news; markup shown as text" % ", ".join(kept))

        # 5. A reconnection reads no news and shows none.
        fake_news(other, {"kind": "text", "text": "News a reconnection must not show.\n"})
        close_settings()
        reads = news_of(other)["reads"]
        other.js("window.webClient.dropConnection()")
        other.until("the lost connection", lambda: connection(other)["status"] != "connected", 6, step=0.05)
        seen = 0
        deadline = time.time() + 75
        while time.time() < deadline and connection(other)["status"] != "connected":
            seen += bool(news_of(other)["open"])
            other.wait(0.1)
        back_in_game(other, "the reconnection of the news step")
        if seen or news_of(other)["open"] or news_of(other)["reads"] != reads:
            raise Failure("a reconnection showed the news notice (%d times) or asked for the news file (%d times)" % (
                seen, news_of(other)["reads"] - reads))
        results.append("a reconnection asked for no news")

        # 6. A changed text shows at the next login; Escape goes on.
        log_out()
        fake_news(other, {"kind": "text", "text": "##BChanged news##b\n \nA second text.\n"})
        log_in_to_news("the login after the news changed")
        changed = other.until("the changed news", lambda: (lambda n: n["text"].strip() and n)(news_of(other)), 10)
        if "Changed news" not in changed["text"] or changed["mode"] != "new":
            raise Failure("the changed news shows %r" % changed["text"][:120])
        # The Enter that sent the login, pressed again as the notice comes, goes on from nothing.
        early = news_of(other)["deaf"]
        press(other, "Enter")
        press(other, "Escape")
        other.wait(0.15)
        if early and not news_of(other)["open"]:
            raise Failure("Enter or Escape right as the news notice came closed it")
        if not early:
            results.append("(the notice was past its first moment when the keys could be pressed: not checked)")
        other.wait(NEWS_DEAF_S)
        press(other, "Escape")
        other.until("Escape to go on", lambda: not news_of(other)["open"], 3)
        entered("after the changed news")

        # 7. A file that never comes: the notice says so and gives up by itself; the game is entered.
        log_out()
        fake_news(other, {"kind": "stalled"})
        other.js("window.webClient.forgetNews()")
        given = other.js("window.smokeNews.given")
        log_in_to_news("the login with a news file that never comes")
        waiting = news_of(other)
        started = time.time()
        if not waiting["open"] or not waiting["loading"] or waiting["status"] != text("news.loading") or waiting["focused"] != "news-continue":
            raise Failure("a news file that never comes: the notice shows %r" % {k: waiting[k] for k in ("open", "loading", "status", "focused")})
        other.until("the read given up by itself", lambda: not news_of(other)["open"], 6, step=0.05)
        took = time.time() - started
        entered("after a news file that never came")
        if other.js("window.smokeNews.given") != given + 1 or news_of(other)["known"] or other.read("controlBox('settingsNews')"):
            raise Failure("a news file that never came: given up %d times, news known %r" % (
                other.js("window.smokeNews.given") - given, news_of(other)["known"]))
        # And "Continue" gives it up at once.
        log_out()
        fake_news(other, {"kind": "slow"})
        log_in_to_news("the login with a news file that never comes, given up by the player")
        if not news_of(other)["loading"]:
            raise Failure("the notice does not show the news loading")
        other.wait(NEWS_DEAF_S)
        other.tap_control("newsContinue")
        other.until("\"Continue\" to give the read up", lambda: not news_of(other)["open"]
                    and other.js("window.smokeNews.given") == given + 2, 1.5, step=0.05)
        entered("after giving the news up")
        results.append("a news file that stalls after its headers: the notice loading, given up by itself after %.1f s; one that never comes, at once by \"Continue\"" % took)

        # 8. No news file named by the game: news.txt at the server's update host, from another origin.
        log_out()
        fake_news(other, None)
        other.js("window.webClient.setNewsFile(null)")
        other.js("window.webClient.forgetNews()")
        if told_host:
            how = "announced by the login server"
        elif args.servers_url:
            other.js("window.webClient.feedUpdateHost(%s)" % json.dumps(urllib.parse.urljoin(args.servers_url, "game/updates/")))
            how = "fed: the login server announces none"
        else:
            how = None
        if how:
            log_in_to_news("the login with the update host's news")
            hosted = other.until("the update host's news", lambda: (lambda n: n["text"].strip() and n)(news_of(other)), 10)
            if "News from the update host" not in hosted["text"] or hosted["source"]["kind"] != "updateHost" \
                    or urllib.parse.urlparse(hosted["source"]["url"]).netloc == urllib.parse.urlparse(args.url).netloc:
                raise Failure("the update host's news: %r from %r" % (hosted["text"][:80], hosted["source"]))
            close_notice()
            entered("after the update host's news")
            results.append("the update host's news.txt read from another origin (%s, %s)" % (hosted["source"]["url"], how))
            log_out()
        # Which update hosts are asked at all: only a plain http or https address of the public web, unless the
        # page itself is served from a private one; https for a page served so.
        public, secure, home = ({"protocol": "http:", "hostname": "play.example"}, {"protocol": "https:", "hostname": "play.example"},
                                {"protocol": "http:", "hostname": "192.168.1.20"})
        table = [
            ("http://updates.example/", public, "http://updates.example/news.txt"),
            ("https://updates.example/a/b//", secure, "https://updates.example/a/b/news.txt"),
            ("https://updates.example/a/../b", secure, "https://updates.example/b/news.txt"),
            ("http://updates.example/", secure, None),
            ("http://192.168.1.1/cgi?reboot=1&x=", home, None), ("http://updates.example/path#", public, None),
            ("http://user:word@updates.example/", public, None), ("http://user@updates.example/", public, None),
            ("javascript:window.smokeNewsRan=4//", public, None), ("ftp://updates.example/", public, None),
            ("//updates.example/", public, None), ("updates.example", public, None), ("http://updates.example/a b", public, None),
            ("http://localhost:8080/", public, None), ("http://127.0.0.1/", public, None), ("http://2130706433/", public, None),
            ("http://0x7f.1/", public, None), ("http://10.0.0.5/", public, None), ("http://172.20.1.1/", public, None),
            ("http://192.168.1.1/", public, None), ("http://169.254.169.254/latest", public, None), ("http://100.64.0.1/", public, None),
            ("http://[::1]/", public, None), ("http://[fe80::1]/", public, None), ("http://[fd00::1]/", public, None),
            ("http://[::ffff:192.168.1.1]/", public, None), ("http://router/", public, None), ("http://printer.local/", public, None),
            ("http://nas.lan/", public, None), ("http://0.0.0.0/", public, None),
            ("http://192.168.1.1/", home, "http://192.168.1.1/news.txt"), ("http://localhost:8080/up", home, "http://localhost:8080/up/news.txt"),
            ("http://[2001:db8::1]/", public, "http://[2001:db8::1]/news.txt"),
        ]
        for host, page, wanted in table:
            got = other.read("newsFileAt(%s, %s)" % (json.dumps(host), json.dumps(page)))
            if got != wanted:
                raise Failure("the update host %r, for a page at %s//%s, is asked as %r instead of %r" % (
                    host, page["protocol"], page["hostname"], got, wanted))
        somewhere = "http://127.0.0.1:9/updates"
        if not other.read("newsSourceFor(%s)" % json.dumps(somewhere)) or other.read("newsSourceFor('javascript:1//')"):
            raise Failure("the source of the news with an update host: %r" % other.read("newsSourceFor(%s)" % json.dumps(somewhere)))
        other.js("window.webClient.setUpdateHostNews(false)")
        off = other.read("newsSourceFor(%s)" % json.dumps(somewhere))
        other.js("window.webClient.setUpdateHostNews(true)")
        if off:
            raise Failure("with the update host's news turned off the news would be read from %r" % off)
        results.append("%d update hosts checked: asked only when a plain http(s) address that is public, or as "
                       "private as the page; never with the game's switch off" % len(table))
        # An update host that gives no news holds the login the same time whatever it does (nothing answers; it
        # never answers), and the logins after that not at all.
        waits = []
        for what, mode in (("where nothing answers", None), ("that never answers", {"kind": "slow"})):
            other.js("window.webClient.forgetNews()")
            other.js("window.webClient.feedUpdateHost(%s)" % json.dumps(somewhere))
            fake_news(other, mode)
            log_in_to_news("the login with an update host " + what)
            if news_of(other)["open"]:
                raise Failure("an update host %s showed the news notice: %r" % (what, news_of(other)["status"]))
            entered("with an update host " + what)
            silent = news_of(other)
            if silent["known"] or silent["source"]["kind"] != "updateHost" or other.js("window.smokeNewsRan"):
                raise Failure("an update host %s: %r" % (what, {k: silent[k] for k in ("lastRead", "known", "source")}))
            waits.append(silent["waited"])
            log_out()
        if min(waits) < 1450 or max(waits) > 1750:
            raise Failure("logins with an update host that gives no news waited %r ms: not the same, or not the 1.5 s" % waits)
        fake_news(other, None)
        reads = news_of(other)["reads"]
        log_in_to_news("the login after an update host gave no news")
        entered("after an update host gave no news")
        after = news_of(other)
        if after["waited"] > 50 or after["reads"] != reads + 1 or after["open"]:
            raise Failure("the login after an update host gave no news waited %r ms and asked %d times" % (after["waited"], after["reads"] - reads))
        results.append("an update host that gives no news holds the login %d and %d ms (nothing answers; never answers), "
                       "the next login not at all" % (waits[0], waits[1]))
        if other.read("errors()"):
            raise Failure("JavaScript errors: %s" % "; ".join(other.read("errors()")[:3]))
        log_out()
    finally:
        other.close()
    return "; ".join(results)


class Step:
    """One step of the test.
    name    what the PASS, FAIL and SKIP lines call it, and --only and --skip
    play    the function that plays it
    groups  the groups it belongs to (--group)
    needs   the steps that must have run before it in the same run: choosing the step chooses them too
    option  the option without which the step is left out of the run (its name in `args`)
    wants   the options without which the step says SKIP, or checks less (as --list shows them)
    apart   it plays the second account in a tab of its own, so the second player's session must be closed"""

    def __init__(self, name, play, groups, needs=(), option=None, wants=(), apart=False):
        self.name, self.play, self.groups, self.needs = name, play, tuple(groups.split()), tuple(needs)
        self.option, self.wants, self.apart = option, tuple(wants), apart


GROUPS = {
    "core": "the page, the login and the last look at the session: always run, whatever is chosen",
    "walking": "walking by touch and by key, sitting, turning, a stall while walking, the smooth camera",
    "keys": "everything played with the keys of a computer",
    "windows": "the windows and the screen: bag, status, quests, settings, license notice, install card, hover card, screen changes, the death card, the HUD's bars",
    "notices": "what the client tells the player: notices of refusals, announcements, the message of the day",
    "effects": "particles: effects, status effects, floating text, missiles",
    "map": "what a map shows and keeps: tiles, chunks, masks, covered beings, map effects, ambient layers, a map change, the camera",
    "beings": "how beings are drawn: names, sprites, replacements, covered beings, the hover card",
    "gender": "the three genders: players in view of each, the local player's own followed from the server",
    "attacking": "attacking monsters and players: the fight, PvP, missiles, floating text",
    "players": "the second player: seeing each other, sitting, turning, PvP between the two",
    "chat": "chat, whispers, the online list, commands, typed lines, completion, ignored players, emotes",
    "trade": "trades between the two players",
    "party": "parties: inviting, the invitation, the party list and window, party chat, sharing, kicking, leaving, the minimap",
    "characters": "character creation and several characters on an account",
    "account": "logging in and out, a new account's password, the password change, the install card",
    "dialog": "dialogs with NPCs: lines, text codes, prompts, choices, by touch and by key",
    "items": "shops, item facts, the shortcut bar, refused pick-ups, the storage",
    "equipment": "the equipment window, ammunition, dragging from the bag, outfits, equipment glows",
    "skills": "skills and magic: the skills window, raising a skill, focus skills, job level, spells typed and on the shortcut bar, an attack spell, skill failures",
    "storage": "the storage: opened by a chest and by a banker, storing and retrieving, the search, refusals, what closes it, hostile lists, the three screens",
    "sound": "sound effects, music, the unlock, the sound fallback and the settings' switches",
    "connection": "lost connections and reconnections, held connections",
    "theme": "the neutral look, the theme reaching the canvas, changes of the screen",
    "news": "the news: the news notice at a login, the link question, reading it again, files that fail, the update host, a reconnection, the three screens",
    "servers": "the server list: one server, several, server checks, the pass-through, the game world choice",
    "version": "the client version: versioned addresses, the version check, the login screen reloading itself, the new version card",
}

SECOND = ("second player",)        # for the steps the second player takes part in
ALWAYS = ("page", "login", "health")

STEPS = [
    Step("page", step_page, "core"),
    Step("login", step_login, "core"),
    Step("walk by touch", step_touch_walk, "walking"),
    Step("walk by keyboard", step_keyboard_walk, "walking keys"),
    Step("windows", step_windows, "windows"),
    Step("sit", step_sit, "walking"),
    Step("particles", step_effect, "effects"),
    Step("server notices", step_server_notices, "notices chat", wants=("announcer",)),
    Step("pick-up refusals", step_pickup_refusals, "notices items"),
    Step("silent refusals", step_silent_refusals, "notices attacking"),
    Step("status effects", step_status_effects, "effects"),
    Step("leaving mid-effect", step_leaving_mid_effect, "effects account"),
    Step("damage text", step_damage_text, "effects attacking"),
    Step("projectiles", step_projectiles, "effects attacking"),
    Step("monster attacks", step_monster_attacks, "effects attacking beings"),
    Step("animated tiles", step_animated_tiles, "map"),
    Step("wide tiles", step_wide_tiles, "map"),
    Step("map effects", step_map_effects, "map effects"),
    Step("layer masks", step_layer_masks, "map"),
    Step("covered beings", step_covered_beings, "map beings"),
    Step("viewed map", step_viewed_map, "map connection"),
    Step("map memory", step_map_memory, "map"),
    Step("ambient layers", step_ambient_layers, "map"),
    Step("fighting between players", step_player_fight, "attacking"),
    Step("map change", step_map_change, "map", wants=("portal", "portal_back")),
    Step("catalog includes", step_catalog_includes, "beings map"),
    Step("administrator name", step_administrator_name, "beings"),
    Step("name overlap", step_name_overlap, "beings"),
    Step("hover card", step_hover_card, "beings windows items"),
    Step("neutral look", step_neutral_look, "theme"),
    Step("theme on canvas", step_theme_canvas, "theme beings"),
    Step("replacements", step_replacements, "beings"),
    Step("genders in view", step_genders_in_view, "gender beings"),
    Step("own updates", step_own_updates, "gender beings"),
    Step("stall", step_stall, "walking"),
    Step("smooth camera", step_smooth_camera, "walking map windows"),
    Step("camera shake", step_camera_shake, "map effects"),
    Step("death", step_death, "windows chat party items connection"),
    Step("hud bars", step_hud_bars, "windows party connection"),
    Step("windows over cards", step_windows_over_cards, "windows party trade"),
    Step("screen changes", step_screen_changes, "windows theme"),
    Step("second player", step_second_player, "players", wants=("second_user",)),
    Step("players meet", step_players_meet, "players", needs=SECOND),
    Step("chat", step_chat, "chat", needs=SECOND),
    Step("whisper", step_whisper, "chat", needs=SECOND),
    Step("chat tabs", step_chat_tabs, "chat", needs=SECOND, wants=("second_user",)),
    Step("who is online", step_who, "chat", needs=SECOND),
    Step("chat commands", step_commands, "chat", needs=SECOND),
    Step("chat recall", step_chat_recall, "chat keys"),
    Step("name completion", step_name_completion, "chat keys", needs=SECOND),
    Step("ignore", step_ignore, "chat", needs=SECOND),
    Step("emotes", step_emotes, "chat keys", needs=SECOND),
    Step("item links", step_item_links, "chat items dialog", needs=SECOND),
    Step("turning", step_turning, "walking keys players", needs=SECOND),
    Step("pvp channel", step_pvp_channel, "attacking players", needs=SECOND),
    Step("trade", step_trade, "trade", needs=SECOND),
    Step("trade unasked answer", step_trade_unasked_answer, "trade", needs=SECOND),
    Step("trade request swap", step_trade_request_swap, "trade", needs=SECOND),
    Step("trade broken off", step_trade_broken_off, "trade", needs=SECOND),
    Step("trade pacing", step_trade_pacing, "trade", needs=SECOND),
    Step("trade confirming", step_trade_confirming, "trade keys", needs=SECOND),
    Step("trade at death", step_trade_at_death, "trade", needs=SECOND),
    Step("storage and a trade request", step_storage_trade, "storage trade", needs=SECOND, wants=("storage_chest",)),
    Step("party", step_party, "party chat", needs=SECOND),
    Step("dead player", step_dead_player, "players beings party", needs=SECOND),
    Step("equipment glows", step_equipment_glows, "equipment effects players", needs=SECOND, option="outfitter"),
    Step("gender", step_gender, "gender players connection", needs=SECOND, option="gender_npc"),
    Step("party answers", step_party_answers, "party"),
    Step("party members", step_party_members, "party chat connection"),
    Step("party on the minimap", step_party_minimap, "party map"),
    Step("character creation", step_character_creation, "characters", wants=("creation_user",)),
    Step("several characters", step_characters, "characters connection", wants=("creation_user",)),
    Step("new account password", step_new_password, "account"),
    Step("desktop keys", step_desktop_keys, "keys windows"),
    Step("npc dialog", step_npc, "dialog", option="npc"),
    Step("keys talk", step_keys_talk, "dialog keys", option="npc"),
    Step("text codes", step_text_codes, "dialog theme", option="painter"),
    Step("text codes elsewhere", step_text_codes_elsewhere, "dialog chat notices windows", option="npc"),
    Step("layered npc", step_layered_npc, "beings", option="layered_npc"),
    Step("prompts and dialog shop", step_prompt, "dialog items", option="prompt_npc"),
    Step("dialog keys", step_dialog_keys, "dialog keys", option="prompt_npc"),
    Step("shop", step_shop, "items", option="shopkeeper"),
    Step("item facts", step_item_facts, "items", option="shopkeeper"),
    Step("shortcut bar", step_shortcuts, "items keys", wants=("shopkeeper",)),
    Step("twelve shortcuts", step_twelve_shortcuts, "items keys skills"),
    Step("place choice", step_place_choice, "items keys skills"),
    Step("equipment window", step_equipment_window, "equipment items windows keys", option="outfitter"),
    Step("outfits", step_outfits, "equipment items keys", option="outfitter"),
    Step("touch dragging", step_touch_dragging, "equipment items windows"),
    Step("storage", step_storage, "storage items dialog", wants=("storage_chest", "banker", "unstorable_item")),
    Step("storage fed", step_storage_fed, "storage windows connection", wants=("storage_chest",)),
    Step("skills window", step_skills_window, "skills windows", option="teacher"),
    Step("spells", step_spells, "skills attacking chat items", option="teacher", wants=("summoner",)),
    Step("spell on a player", step_spell_on_player, "skills players", needs=SECOND, option="teacher"),
    Step("skill failures", step_skill_failures, "skills notices"),
    Step("skill damage", step_skill_damage, "skills attacking effects"),
    Step("keys fight", step_keys_fight, "attacking keys", option="summoner"),
    Step("fight", step_fight, "attacking", option="fight", wants=("summoner",)),
    Step("sound unlock", step_sound_unlock, "sound"),
    Step("sound", step_sound, "sound", wants=("summoner",)),
    Step("sound fallback", step_sound_fallback, "sound"),
    Step("settings", step_settings, "windows sound"),
    Step("license notice", step_license, "windows"),
    Step("install card", step_install_card, "account windows"),
    Step("connection lost", step_connection_lost, "connection", wants=("shopkeeper",)),
    Step("cancelled login", step_cancelled_login, "connection account", wants=("second_user",), apart=True),
    Step("held connections", step_held_connections, "connection account", wants=("second_user",), apart=True),
    Step("news", step_news, "news account connection", wants=("second_user", "servers_url", "update_host"), apart=True),
    Step("one server", step_one_server, "servers account"),
    Step("server list", step_server_list, "servers account connection", wants=("servers_url", "second_user"),
         apart=True),
    Step("game worlds", step_game_worlds, "servers account connection", wants=("second_user",), apart=True),
    Step("password change", step_password_change, "account connection"),
    Step("new version", step_new_version, "version account", wants=("client_folder", "creation_user")),
    Step("health", step_health, "core"),
]


def as_option(name):
    return "--" + name.replace("_", "-")


def check_steps():
    """The table above must hold together: known groups and needs, every need before the step that has it, and
    no step that needs the second player after one that plays its account apart."""
    names = [step.name for step in STEPS]
    apart = False
    for at, step in enumerate(STEPS):
        assert names.count(step.name) == 1, step.name
        assert step.groups and all(group in GROUPS for group in step.groups), step.name
        assert all(need in names[:at] for need in step.needs), step.name
        assert not (apart and SECOND[0] in step.needs), step.name
        apart = apart or step.apart


class Refused(Exception):
    """The steps asked for cannot be run as asked."""


def choose_steps(steps, only, groups, skip):
    """The steps to run, in their order, out of `steps` (the ones this run's options allow): those named by
    --only and those of the groups of --group (every one when neither is given), the steps of the group core,
    and every step one of them needs; less those of --skip. Returns them with what there is to tell: the steps
    that were added because another needs them."""
    known = {step.name for step in STEPS}
    here = {step.name: step for step in steps}
    for name in only + skip:
        if name not in known:
            raise Refused("no step called %r; --list shows the steps" % name)
    for name in only:
        if name not in here:
            option = next(step.option for step in STEPS if step.name == name)
            raise Refused("the step %r is left out of this run: it takes %s" % (name, as_option(option)))
    for group in groups:
        if group not in GROUPS:
            raise Refused("no group called %r; the groups are: %s" % (group, ", ".join(GROUPS)))
    for name in skip:
        if name in ("page", "login"):
            raise Refused("the step %r cannot be skipped: nothing runs without it" % name)
    if only or groups:
        chosen = {step.name for step in steps if step.name in only or set(step.groups) & set(groups)}
    else:
        chosen = set(here)
    chosen = (chosen | set(ALWAYS) & set(here)) - set(skip)
    added = {}
    for step in reversed(steps):           # a need comes before what needs it: one pass from the end finds all
        if step.name in chosen:
            for need in step.needs:
                if need not in chosen:
                    added[need] = []
                    chosen.add(need)
                if need in added:
                    added[need].insert(0, step.name)
    for name, by in added.items():
        if name in skip:
            raise Refused("the step %r cannot be skipped: %s need%s it (skip %s too)" % (
                name, ", ".join(by), "s" if len(by) == 1 else "", "it" if len(by) == 1 else "them"))
    notes = ["%s runs too: %s need%s it" % (name, ", ".join(by), "s" if len(by) == 1 else "")
             for name, by in reversed(list(added.items()))]
    return [step for step in steps if step.name in chosen], notes


def list_steps(args, given):
    """What --list prints: every step in the order they run, with its groups, the steps it needs and the options
    it takes; then the groups. With the options of a run given, it says which steps that run leaves out."""
    lines = ["%-26s %-24s %s" % ("STEP", "GROUPS", "NEEDS")]
    for step in STEPS:
        needs = []
        if step.needs:
            needs.append("after " + ", ".join(step.needs))
        if step.option:
            left_out = given and not getattr(args, step.option)
            needs.append("only with %s%s" % (as_option(step.option), " (not given: left out)" if left_out else ""))
        if step.wants:
            needs.append("wants " + ", ".join(as_option(option) for option in step.wants))
        if step.apart:
            needs.append("closes the second player's tab")
        lines.append("%-26s %-24s %s" % (step.name, " ".join(step.groups), "; ".join(needs) or "-"))
    lines.append("")
    lines.append("after STEP: that step runs first, chosen or not. only with OPTION: left out of a run without it.")
    lines.append("wants OPTION: without it the step says SKIP, or checks less.")
    lines.append("")
    lines.append("%-26s %s" % ("GROUP", "WHAT IT COVERS"))
    for group, what in GROUPS.items():
        lines.append("%-26s %s (%d steps)" % (group, what, len([s for s in STEPS if group in s.groups])))
    return lines


# --- one run at a time, and what a run says --------------------------------------------------------------

def hold_locks(args):
    """Two runs must not overlap on one browser (each would press keys in the other's tabs and take its
    pictures) nor on one world (they share the test accounts, and the login server's pace). Each run locks a file
    for the browser's port and one for the world's login server, in the system's temporary folder, for as long
    as its process lives: the system lets go of the lock when the process ends, however it ends, so a run that
    died never blocks the next one. Returns the open files, which the caller keeps until the run is over; raises
    Refused when another run holds one."""
    try:
        import fcntl
    except ImportError:            # a system without these locks (Windows): the run is not guarded
        return []
    address = urllib.parse.urlparse(args.url)
    world = "served-at-%s-%s" % (address.hostname, address.port or 80)    # until the file server names the world
    try:
        with urllib.request.urlopen(urllib.parse.urljoin(args.url, "config.json"), timeout=5) as answer:
            config = json.load(answer)
        world = "%s-%s" % (config.get("gameHost") or address.hostname, config.get("gamePort", 6901))
    except (OSError, ValueError):
        pass
    held = []
    for what, key in (("browser", "browser-%d" % args.cdp_port), ("world", "world-%s" % world)):
        path = Path(tempfile.gettempdir()) / ("manantial-smoke-%s.lock" % re.sub(r"[^A-Za-z0-9.-]", "_", key))
        try:
            file = open(path, "a+", encoding="utf-8")
        except PermissionError:    # another account's file: it can still be locked, not written
            file = open(path, "r", encoding="utf-8")
        try:
            fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            file.seek(0)
            holder = file.read().strip()
            file.close()
            raise Refused("another smoke test is running against this %s (%s; lock %s): wait for it to end, or "
                          "stop it" % (what, holder or "its process is not known", path))
        if file.writable():
            file.seek(0)
            file.truncate()
            file.write("process %d, started %s" % (os.getpid(), time.strftime("%Y-%m-%d %H:%M:%S")))
            file.flush()
        held.append(file)
    return held


class Report:
    """What a run says: on standard output and, with --log, in a file too, which also gets when the run started,
    its options and when it ended. The passwords are never options (they come in environment variables); a word
    that held one all the same is written as ***."""

    def __init__(self):
        self.file = None

    def open(self, args):
        if not args.log:
            return
        args.log.absolute().parent.mkdir(parents=True, exist_ok=True)
        self.file = open(args.log, "w", encoding="utf-8")
        secrets = [os.environ[name] for name in ("SMOKE_PASSWORD", "SMOKE_SECOND_PASSWORD", "SMOKE_CREATION_PASSWORD")
                   if os.environ.get(name)]
        options = ["***" if any(value in word for value in secrets) else word for word in sys.argv[1:]]
        self.write("smoke test of %s" % args.url)
        self.write("started: %s" % time.strftime("%Y-%m-%d %H:%M:%S %z"))
        self.write("options: %s" % shlex.join(options))

    def write(self, line):
        """A line for the file alone."""
        if self.file:
            self.file.write(line + "\n")
            self.file.flush()

    def say(self, line):
        print(line, flush=True)
        self.write(line)

    def close(self):
        if self.file:
            self.write("ended: %s" % time.strftime("%Y-%m-%d %H:%M:%S %z"))
            self.file.close()
            self.file = None


report = Report()


def say(line):
    report.say(line)


def main():
    parser = argparse.ArgumentParser(description="Smoke test for the web client.")
    parser.add_argument("--url", help="where the client is served (required to run)")
    parser.add_argument("--user", help="the main test account (required to run)")
    parser.add_argument("--character", help="the name of --user's character: with it, an account the server "
                        "does not know yet is created, and so is its character (a world just installed)")
    parser.add_argument("--account-prefix",
                        help="every account given must start with this: the test account names, never a "
                        "person's (required to run)")
    parser.add_argument("--cdp-port", type=int, default=9333)
    parser.add_argument("--npc")
    parser.add_argument("--layered-npc")
    parser.add_argument("--layered-npc-sprites", type=int)
    parser.add_argument("--layered-npc-color")
    parser.add_argument("--prompt-npc")
    parser.add_argument("--shopkeeper")
    parser.add_argument("--summoner")
    parser.add_argument("--announcer")
    parser.add_argument("--painter")
    parser.add_argument("--painter-item", type=int)
    parser.add_argument("--test-news", action="store_true",
                        help="the game's news file is the test world's (test-world/game/news.txt): play the news step")
    parser.add_argument("--update-host", metavar="URL",
                        help="the update host the login server announces: the news step fails unless the client "
                             "reads it, and reads the server's news from it; without it the step feeds one")
    parser.add_argument("--banker")
    parser.add_argument("--storage-chest")
    parser.add_argument("--teacher")
    parser.add_argument("--teacher-texts", type=Path)
    parser.add_argument("--outfitter")
    parser.add_argument("--outfitter-items", metavar="KEY=ID,...")
    parser.add_argument("--gender-npc")
    parser.add_argument("--gendered-item", type=int, default=1202)
    parser.add_argument("--unstorable-item", type=int)
    parser.add_argument("--fight", nargs="?", const=True, default=False, metavar="X,Y")
    parser.add_argument("--portal", metavar="X,Y", help="a portal of the map played, for the map change step")
    parser.add_argument("--portal-back", metavar="X,Y", help="the portal back, on the map --portal leads to")
    parser.add_argument("--second-user")
    parser.add_argument("--second-character")
    parser.add_argument("--creation-user")
    parser.add_argument("--creation-character")
    parser.add_argument("--servers-url", metavar="URL",
                        help="where a second file server serves the client with a list of several servers")
    parser.add_argument("--server", metavar="NAME", help="in that list, the name of this world's server")
    parser.add_argument("--silent-server", metavar="NAME",
                        help="in that list, the name of a server where nothing listens (listed first)")
    parser.add_argument("--screenshots", type=Path)
    parser.add_argument("--client-folder", type=Path,
                        help="the client folder the page at --url is served from, whose js/main.js the new version "
                        "step gives a new time of change; without it that step says SKIP")
    parser.add_argument("--only", action="append", default=[], metavar="STEP",
                        help="run this step, the steps it needs and those of the group core; may be repeated")
    parser.add_argument("--group", action="append", default=[], metavar="NAME",
                        help="run the steps of this group, the steps they need and those of the group core; may "
                        "be repeated, and added to --only")
    parser.add_argument("--skip", action="append", default=[], metavar="STEP",
                        help="leave this step out; may be repeated")
    parser.add_argument("--list", action="store_true",
                        help="print the steps with their groups and what each needs, and the groups; runs nothing")
    parser.add_argument("--log", type=Path, metavar="FILE",
                        help="also write the run to this file: when it started, its options, every line, the result")
    args = parser.parse_args()
    if args.teacher_texts:
        texts = json.loads(args.teacher_texts.read_text(encoding="utf-8"))
        TEACHER_TEXTS["tabs"].update(texts.pop("tabs", {}))
        TEACHER_TEXTS.update(texts)
    check_steps()
    if args.list:
        print("\n".join(list_steps(args, given=bool(args.url))))
        return 0
    missing = [option for option in ("--url", "--user", "--account-prefix")
               if getattr(args, option[2:].replace("-", "_")) is None]
    if missing:
        parser.error("the following arguments are required: %s" % ", ".join(missing))
    if args.layered_npc and (not args.layered_npc_sprites or not args.layered_npc_color):
        parser.error("--layered-npc needs --layered-npc-sprites and --layered-npc-color")
    if args.painter and not args.painter_item:
        parser.error("--painter needs --painter-item")
    # Only test accounts: the test logs in with these, creates characters on them and deletes some. Anything
    # else (a person's account) is refused before anything is done.
    for option, account in (("--user", args.user), ("--second-user", args.second_user),
                            ("--creation-user", args.creation_user)):
        if account is not None and not account.startswith(args.account_prefix):
            print("FAIL: %s %s: the smoke test only uses accounts whose name starts with %r (--account-prefix)"
                  % (option, account, args.account_prefix))
            return 1
    args.second = None             # the second player's session, once it is in the game
    args.second_session = None
    if "SMOKE_PASSWORD" not in os.environ:
        print("FAIL: set the account password in the SMOKE_PASSWORD environment variable")
        return 1
    try:
        steps, notes = choose_steps([step for step in STEPS if not step.option or getattr(args, step.option)],
                                    args.only, args.group, args.skip)
    except Refused as refusal:
        print("FAIL: %s" % refusal)
        return 2
    # The second player's tab closes after the last step chosen that it takes part in: the rest is for one player.
    shared = [step.name for step in steps if step.name == SECOND[0] or SECOND[0] in step.needs]
    last_shared = shared[-1] if shared else None

    try:
        held = hold_locks(args)          # kept until the run is over
        report.open(args)
    except (Refused, OSError) as refusal:
        print("FAIL: %s" % refusal)
        return 2
    try:
        return run(args, steps, notes, last_shared)
    finally:
        report.close()
        del held


def run(args, steps, notes, last_shared):
    """Plays the steps chosen, says how each went and the result; returns the exit status."""
    for note in notes:
        say("NOTE  %s" % note)
    if len(steps) < len(STEPS):
        report.write("steps: %s" % ", ".join(step.name for step in steps))
    run_started = time.time()
    failed = skipped = played = 0
    session = None
    try:
        try:
            session = Session(args.cdp_port, args.url)
        except (Failure, SystemExit, OSError) as error:
            say("RESULT: FAIL (no step was played: the browser on port %d could not be driven: %s)"
                % (args.cdp_port, error))
            return 1
        for step in steps:
            name = step.name
            started = time.time()
            took = lambda: "%5.1fs" % (time.time() - started)
            if step.apart and args.second_session:
                args.second_session.close()      # its account is about to play in a tab of its own
                args.second = args.second_session = None
            played += 1
            try:
                result = step.play(session, args)
                say("PASS  %-24s %s  %s" % (name, took(), result))
            except Skip as reason:
                skipped += 1
                say("SKIP  %-24s %s  %s" % (name, took(), reason))
            except (Failure, SystemExit, KeyError, TypeError, OSError) as error:
                failed += 1
                if isinstance(error, (KeyError, TypeError, OSError)):
                    # A mistake of the test itself, or an answer it did not get or expect: say where.
                    import traceback
                    here = [f for f in traceback.extract_tb(error.__traceback__) if f.filename == __file__]
                    error = "%s (%s)" % (error, " > ".join("%s:%d" % (f.name, f.lineno) for f in here[-4:]))
                say("FAIL  %-24s %s  %s" % (name, took(), error))
                if args.screenshots:
                    args.screenshots.mkdir(parents=True, exist_ok=True)
                    file = "fail-%s" % name.replace(" ", "-")
                    session.screenshot(args.screenshots / (file + ".png"))
                    if args.second_session:
                        args.second_session.screenshot(args.screenshots / (file + "-second.png"))
                if name in ("page", "login"):
                    break            # nothing else can run without a session in the game
                for player in (session, args.second):    # a chat or a trade left open would hide the other controls
                    try:
                        if player:
                            close_chat(player)
                            leave_trade(player)
                    except (Failure, SystemExit, KeyError, TypeError):
                        pass
            if name == last_shared and args.second_session:
                args.second_session.close()      # the rest is for one player
                args.second = args.second_session = None
    except KeyboardInterrupt:
        say("RESULT: INTERRUPTED after %d of %d steps (%d failed) in %.0f s" % (
            played, len(steps), failed, time.time() - run_started))
        return 130
    finally:
        for tab in (args.second_session, session):
            try:
                if tab:
                    tab.close()
            except (SystemExit, OSError):
                pass
    say("RESULT: %s (%d of %d steps failed%s) in %.0f s" % ("FAIL" if failed else "PASS", failed, len(steps),
                                                           ", %d skipped" % skipped if skipped else "",
                                                           time.time() - run_started))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
