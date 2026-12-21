#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright © 2026 Daniel Pérez and contributors
"""Validates the web client:

  1. every JavaScript module passes `node --check` (syntax);
  2. js/packets.js matches what tools/packets.py generates from the server's protocol.py
     (variable TMWA_PROTOCOL_PY);
  3. the language files carry the same keys and the code asks for no text that does not exist;
  4. with --forbid WORD (a literal word) or --forbid-file FILE (a regular expression per line; empty lines and
     lines that start with # are skipped), none of them appears in any text file of this repository, the test
     world included: the name of the game that uses the client, its places, characters and paths;
  5. the theme (docs/theme.md): style.css writes colors only in its variables block (the :root rule at its
     top), the JavaScript writes none outside js/theme.js, every var(--...) of style.css and every variable
     js/theme.js reads is declared in that block, and with --theme FILE a game's theme sheet only redefines
     variables of that block, in one :root rule and nothing else (no at-rule), with url() only in the picture
     variables, each to a path inside the game's folder (no scheme, no leading /, no ..), and in the others only
     colors, lengths, keywords and the functions of PLAIN_FUNCTIONS, no backslash; a table of bad sheets
     (BAD_THEMES) checks that check itself. Allowed anywhere: transparent, currentColor, inherit and the other CSS-wide
     keywords, and color-mix() whose colors are variables or transparent;
  6. every code file of the client (js/, languages/, tools/*.py, the pages, style.css and the test world's
     scripts and theme) says its license in
     its first lines (SPDX-License-Identifier, with AGPL-3.0-or-later) and carries the copyright line of
     CREDITS.md, and each file CREDITS.md lists as derived from another project points to CREDITS.md there;
  7. the file server, tools/serve.py: byte_range against a table of Range headers; a server started on a free
     local port answers a table of request targets (what is served, what is not however it is written, what is
     refused), crafted Range and Content-Length headers, always and without raising; its connections time out;
  8. the file server's companion service (--companion): what is handed on and how (the path and query, the
     player's address, no cookie or credential), what never is (a path that climbs out of the companion prefix,
     other methods, a body too large), what is handed back (no cookie, always sandboxed) and its bounds; and the
     companion prefixes of the test world's game file and of each --game FILE;
  9. the jobs the smoke test is split into (JOBS in tools/smoke_test.py, to run side by side)
     name only groups that exist and leave no step out.

Whatever the machine lacks is warned about and skipped: Node for step 1, the server's protocol.py for step 2.
Usage: tools/validate.py [--forbid WORD ...] [--forbid-file FILE ...] [--theme FILE ...]. Uses only the standard library.
"""
import contextlib
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import types
import urllib.error
import urllib.request
from pathlib import Path

CLIENT = Path(__file__).resolve().parent.parent
PROTOCOL = Path(os.environ.get("TMWA_PROTOCOL_PY", "tmwa/tools/protocol.py"))


def validate_ci_jobs():
    """Every step of the smoke test is in one of its jobs, and test-world/ci.sh tells them."""
    script = CLIENT / "test-world" / "ci.sh"
    if not script.exists() or not shutil.which("bash"):
        print("validate: WARNING: test-world/ci.sh or bash is missing; its jobs were not checked")
        return 0
    done = subprocess.run(["bash", str(script), "steps"], capture_output=True, text=True)
    if done.returncode:
        print((done.stderr or done.stdout).strip() or "FAIL: test-world/ci.sh steps failed")
        return 1
    return 0


def validate_texts():
    """The languages carry the same keys, and every key the code or the page asks for exists."""
    failures = 0
    folder = CLIENT
    tables = {f.stem: set(re.findall(r"^\s*'([^']+)':", f.read_text(encoding="utf-8"), re.M))
              for f in sorted((folder / "languages").glob("*.js"))}
    base = tables.get("en", set())
    for language, keys in tables.items():
        for key in sorted(base - keys):
            failures += 1
            print("FAIL: languages/%s.js: key '%s' is missing" % (language, key))
        for key in sorted(keys - base):
            failures += 1
            print("FAIL: languages/%s.js: key '%s' is extra (it is not in en.js)" % (language, key))
    known = {k.split("#")[0] for k in base}
    used = {}
    for file in sorted((folder / "js").glob("*.js")):
        for key in re.findall(r"\bt\('([a-zA-Z0-9.]+)'", file.read_text(encoding="utf-8")):
            used.setdefault(key, file)
    page = folder / "index.html"
    for key in re.findall(r'data-t(?:-aria|-placeholder)?="([^"]+)"', page.read_text(encoding="utf-8")):
        used.setdefault(key, page)
    for key, file in sorted(used.items()):
        if key not in known:
            failures += 1
            print("FAIL: %s: asks for the text '%s', which is not in languages/en.js" % (file.relative_to(CLIENT), key))
    return failures


def repository_files():
    """Every regular file of this repository, sorted: not what starts with a dot (.git, an editor's swap file)
    nor Python's caches."""
    files = []
    for folder, subfolders, names in os.walk(CLIENT):
        subfolders[:] = sorted(d for d in subfolders if not d.startswith(".") and d != "__pycache__")
        files += [Path(folder) / n for n in sorted(names) if not n.startswith(".")]
    return [f for f in files if f.is_file() and not f.is_symlink()]


def validate_no_game():
    """The client is an engine: nothing of a concrete game inside it. What gives away the game that uses it is
    passed from outside, as literal words (--forbid WORD) or as a file of regular expressions (--forbid-file
    FILE), and looked for, ignoring case, in every text file of this repository."""
    words = [re.escape(sys.argv[i + 1]) for i, a in enumerate(sys.argv[:-1]) if a == "--forbid"]
    for name in [sys.argv[i + 1] for i, a in enumerate(sys.argv[:-1]) if a == "--forbid-file"]:
        try:
            lines = Path(name).read_text(encoding="utf-8").splitlines()
        except (OSError, UnicodeDecodeError) as error:
            print("FAIL: --forbid-file %s: %s" % (name, error))
            return 1
        for n, line in enumerate(lines, 1):
            if not line.strip() or line.startswith("#"):
                continue
            try:
                re.compile(line.strip())
            except re.error as error:
                print("FAIL: %s:%d: not a regular expression (%s)" % (name, n, error))
                return 1
            words.append("(?:%s)" % line.strip())
    if not words:
        return 0
    pattern = re.compile("|".join(words), re.I)
    failures = 0
    for file in repository_files():
        try:
            text = file.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue                    # not text (an image)
        for n, line in enumerate(text.splitlines(), 1):
            found = pattern.search(line)
            if found:
                failures += 1
                print("FAIL: %s:%d: names the game (%r); the game's own things go in its folder, outside the client"
                      % (file.relative_to(CLIENT), n, found.group(0)))
    return failures


# CSS's named colors (CSS Color 4). transparent and currentColor are not among them: they are allowed.
NAMED_COLORS = set("""aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet
brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan
darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred
darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue
dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray
green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen
lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink
lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen
linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue
mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy
oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip
peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown
seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal
thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen""".split())
COLOR_FUNCTION = re.compile(r"(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^)]*\)?", re.I)
HEX_COLOR = re.compile(r"#[0-9a-fA-F]{3,8}\b")


def css_colors(value):
    """The color literals written in a CSS value: hex, color functions and named colors."""
    found = HEX_COLOR.findall(value) + [m.group(0) for m in COLOR_FUNCTION.finditer(value)]
    found += [w for w in re.findall(r"(?<![\w-])([a-zA-Z]+)(?![\w-])", value) if w.lower() in NAMED_COLORS]
    return found


def css_rules(text):
    """(selector, [(property, value, line)]) for each rule of a sheet, comments removed (at-rules are opened)."""
    lines = []
    clean = re.sub(r"/\*.*?\*/", lambda m: "\n" * m.group(0).count("\n"), text, flags=re.S)
    rules = []
    for m in re.finditer(r"([^{}]*)\{([^{}]*)\}", clean):
        selector = m.group(1).strip()
        start = clean.count("\n", 0, m.start(2)) + 1
        declarations = []
        for d in re.finditer(r"([\w-]+)\s*:\s*([^;]+)", m.group(2)):
            declarations.append((d.group(1), d.group(2).strip(), start + m.group(2).count("\n", 0, d.start())))
        rules.append((selector, declarations))
    return rules


def theme_pictures():
    """The picture variables, as js/theme.js lists them (PICTURES)."""
    text = (CLIENT / "js" / "theme.js").read_text(encoding="utf-8")
    block = re.search(r"PICTURES\s*=\s*\[([^\]]*)\]", text)
    return set(re.findall(r"'(--[\w-]+)'", block.group(1))) if block else set()


URL = re.compile(r"""url\(\s*(?:"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|([^)"'\s]*))\s*\)""", re.I)


def picture_address_problem(address):
    """Why the address of a theme's picture is refused, or None: only a path inside the game's folder, relative to
    the sheet (docs/theme.md): no scheme (https:, data:), no other host (//), not from the site's root (/), never
    up a folder (..), no escapes."""
    if not address:
        return "no address"
    if "\\" in address:
        return "an escape in %r" % address
    if re.match(r"[a-zA-Z][\w+.-]*:", address):
        return "a scheme in %r (only a path inside the game's folder)" % address
    if address.startswith("/"):
        return "%r starts at the site's root (only a path relative to the sheet)" % address
    if ".." in re.split(r"[/?#]", address):
        return "%r goes up a folder (only a path inside the game's folder)" % address
    return None


# The functions a variable that is no picture may hold: colors, color mixes and gradients, lengths worked out,
# other variables. Nothing that can name a file or an element (url, image-set, cross-fade, src, element, image…).
PLAIN_FUNCTIONS = {"var", "color-mix", "rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklab", "oklch", "color",
                   "light-dark", "calc", "min", "max", "clamp", "linear-gradient", "radial-gradient",
                   "conic-gradient", "repeating-linear-gradient", "repeating-radial-gradient",
                   "repeating-conic-gradient"}


def plain_value_problem(value):
    """Why a value is refused for a variable that is no picture, or None. It may hold colors, lengths, numbers
    and percentages, keywords, quoted font names, and the functions of PLAIN_FUNCTIONS (shadows are made of
    those); no backslash (an escape could write any function) and no other function, whatever its case."""
    if "\\" in value:
        return "a backslash"
    bare = re.sub(r'"[^"\n]*"|\'[^\'\n]*\'', '""', value)
    for name in re.findall(r"([\w-]+)\s*\(", bare):
        if name.lower() not in PLAIN_FUNCTIONS:
            return "the function %s()" % name
    if re.search(r"(^|[^\w-])\(", bare):
        return "a parenthesis without a function"
    return None


def theme_sheet_problems(text, variables, pictures):
    """What is wrong with a game's theme sheet (its text): a list of (line, message). One :root rule that gives
    values to the client's theme variables, and nothing else: no at-rule, no other rule, no text outside it; a
    url() only in a picture variable, to a path inside the game's folder."""
    problems = []
    clean = re.sub(r"/\*.*?\*/", lambda m: "\n" * m.group(0).count("\n"), text, flags=re.S)
    # Strings blanked (keeping their lines), so that an @ or a brace inside one is not read as CSS.
    bare = re.sub(r'"(?:[^"\\\n]|\\.)*"|\'(?:[^\'\\\n]|\\.)*\'', lambda m: '""', clean)
    for m in re.finditer(r"@[\w-]+", bare):
        problems.append((bare.count("\n", 0, m.start()) + 1, "a theme holds no at-rule (%s)" % m.group(0)))
    outside = re.sub(r"[^{}]*\{[^{}]*\}", "", bare).strip()
    if outside:
        problems.append((0, "text outside the :root rule: %r" % outside[:40]))
    for selector, declarations in css_rules(text):
        if selector != ":root":
            problems.append((0, "a theme only redefines theme variables in :root; it does not style %r" % selector))
        for prop, value, line in declarations:
            if prop not in variables:
                problems.append((line, "%s is not a theme variable of the client (style.css)" % prop))
            for name in re.findall(r"var\(\s*(--[\w-]+)", value):
                if name not in variables:
                    problems.append((line, "var(%s) is not a theme variable of the client" % name))
            if prop not in pictures:
                why = plain_value_problem(value)
                if why:
                    problems.append((line, "%s: %s; only the picture variables (%s) name a file"
                                     % (prop, why, ", ".join(sorted(pictures)))))
                continue
            rest = URL.sub("", value).replace(",", " ").strip()
            if rest not in ("", "none"):
                problems.append((line, "%s is none or url(\"PATH\"), not %r" % (prop, value)))
            for m in URL.finditer(value):
                why = picture_address_problem(next(g for g in m.groups() if g is not None))
                if why:
                    problems.append((line, "%s: %s" % (prop, why)))
            if re.search(r"url\(", value, re.I) and not URL.search(value):
                problems.append((line, "%s: a url() that is not read whole: %r" % (prop, value)))
    return problems


def theme_variables():
    """The variables block of style.css: its first rule, :root, as {name: (value, line)}."""
    rules = css_rules((CLIENT / "style.css").read_text(encoding="utf-8"))
    if not rules or rules[0][0] != ":root":
        return None
    return {p: (v, n) for p, v, n in rules[0][1] if p.startswith("--")}


# Theme sheets the check of a game's theme must refuse (each with why), and ones it must take: run on every
# validation, so that the check itself is tested.
BAD_THEMES = [
    ('@import url("other.css");\n:root { --surface: #ffffff; }', "an @import before the rule"),
    (':root { --surface: #ffffff; }\n@import "other.css";', "an @import after the rule, without braces"),
    ('@font-face { font-family: x; src: url(x.woff); }\n:root { --surface: #ffffff; }', "an @font-face"),
    ('@media (min-width: 1px) { :root { --surface: #ffffff; } }', "an @media"),
    ('body { color: #ff0000; }', "a rule that styles an element"),
    (':root { --not-a-variable: 1; }', "a variable the client does not have"),
    (':root { --surface: url("wood.png"); }', "url() in a variable that is no picture"),
    (':root { --surface-texture: url("https://example.org/wood.png"); }', "a picture with a scheme"),
    (':root { --surface-texture: url(data:image/png;base64,AAAA); }', "a picture written as data:"),
    (':root { --surface-texture: url(//example.org/wood.png); }', "a picture on another host"),
    (':root { --surface-texture: url("/wood.png"); }', "a picture from the root of the site"),
    (':root { --surface-texture: url("../wood.png"); }', "a picture outside the game's folder"),
    (':root { --hud-texture: url("art/../../wood.png"); }', "a picture that climbs out through a folder"),
    (':root { --panel-border-picture: url("a\\2e\\2e/wood.png"); }', "a picture with escapes"),
    (':root { --surface-texture: url(""); }', "a picture without an address"),
    (':root { --surface: #ffffff; } garbage', "text outside any rule"),
    (':root { --surface: \\75 rl(wood.png); }', "an escaped url() in a variable that is no picture"),
    (':root { --surface: image-set("wood.png" 1x); }', "image-set() in a variable that is no picture"),
    (':root { --surface: -webkit-image-set(url(wood.png) 1x); }', "-webkit-image-set()"),
    (':root { --surface: cross-fade(url(a.png), url(b.png)); }', "cross-fade()"),
    (':root { --surface: -webkit-cross-fade(url(a.png), url(b.png), 50%); }', "-webkit-cross-fade()"),
    (':root { --surface: src("wood.png"); }', "src()"),
    (':root { --surface: element(#map); }', "element()"),
    (':root { --surface: -moz-element(#map); }', "-moz-element()"),
    (':root { --surface: IMAGE-SET("wood.png" 1x); }', "a function written in capitals"),
    (':root { --surface: image("wood.png"); }', "image()"),
    (':root { --font-ui: "A\\ B", serif; }', "a backslash in a variable that is no picture"),
    (':root { --surface-texture-size: attr(data-size); }', "attr()"),
]
GOOD_THEMES = [
    ':root { --surface: rgb(10 20 30 / 50%); --overlay-hud: color-mix(in srgb, var(--overlay) 72%, transparent);'
    ' --screen-background: linear-gradient(#2c4250, var(--page-background)); --font-ui: "Pixel Font", system-ui;'
    ' --shadow: 0 4px 0 rgb(30 18 6 / 45%), inset 0 1px 0 hsl(40 50% 80%); --radius: calc(2px + 1px);'
    ' --text: oklch(30% 0.05 60); --surface-texture-size: 128px 64px; --damage-critical: rainbow; }',
    ':root { --surface: #ffffff; --surface-texture: url("wood.png"); --panel-border-picture: url(art/frame.png); }',
    ':root { --hud-texture: none; --hud-border-picture: url( "art/hud frame.png" ); }',
    ':root { --font-title: "Pixel Sans", var(--font-ui); --font-body: "Round Body", sans-serif; --font-size-body: 16px;'
    ' --font-weight-body: 600; --line-height-body: 1.6; --font-weight-label: 800; --font-size-help: 14px; }',
]


FONT_FAMILY = re.compile(r"[\w -]{1,64}")      # \w: letters of any alphabet, as js/main.js's \p{L}
FONT_FILE = re.compile(r"[\w./-]+\.(woff2|woff|ttf|otf)")
FONT_WEIGHT = re.compile(r"([1-9]\d{0,2}|1000)( ([1-9]\d{0,2}|1000))?")
# The test world's game file names two fonts that are not there on purpose (the fonts step's missing file and
# path out of the folder): these, and no other, are its problems.
TEST_WORLD_FONT_PROBLEMS = ["Missing Font: fonts/missing.woff2 is not in the game's folder",
                            "Outside: the file ../outside.ttf is not a font file inside the game's folder"]


def game_fonts_problems(game_file):
    """What is wrong with the fonts a game file names (as js/main.js, loadGameFonts, takes them): each a family of up
    to 64 letters, digits, spaces, hyphens and underscores, a .woff2, .woff, .ttf or .otf file inside the game's
    folder that is there, a weight ("400" or "200 1000") and a style (normal, italic, oblique) if any."""
    try:
        game = json.loads(Path(game_file).read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        return ["%s: %s" % (game_file, error)]
    fonts = game.get("fonts")
    if fonts is None:
        return []
    if not isinstance(fonts, list):
        return ["fonts is not a list"]
    folder = Path(game_file).resolve().parent
    problems = []
    for entry in fonts:
        if not isinstance(entry, dict):
            problems.append("%r is not {family, file}" % (entry,))
            continue
        family, file = entry.get("family"), entry.get("file")
        name = family if isinstance(family, str) else repr(family)
        if not isinstance(family, str) or not FONT_FAMILY.fullmatch(family.strip()):
            problems.append("%s: the family is not up to 64 letters (of any alphabet), digits, spaces, hyphens and underscores" % name)
        if not isinstance(file, str) or not FONT_FILE.fullmatch(file) or ".." in file:
            problems.append("%s: the file %s is not a font file inside the game's folder" % (name, file))
        elif not (folder / file).is_file():
            problems.append("%s: %s is not in the game's folder" % (name, file))
        if "weight" in entry and not FONT_WEIGHT.fullmatch(str(entry["weight"])):
            problems.append("%s: the weight %r is not one or two weights from 1 to 1000" % (name, entry["weight"]))
        if "style" in entry and entry["style"] not in ("normal", "italic", "oblique"):
            problems.append("%s: the style %r is not normal, italic or oblique" % (name, entry["style"]))
    return problems


COMPANION_PREFIX = re.compile(r"/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*/)+")     # as js/companion.js and tools/serve.py


def game_companion_problems(game_file):
    """What is wrong with the companion prefixes a game file declares (companionPages, as js/companion.js takes
    them): a list of paths that start and end with "/", made of whole names of letters, digits, ".", "-" and "_",
    none starting with a dot, at most 100 characters each."""
    try:
        game = json.loads(Path(game_file).read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        return ["%s: %s" % (game_file, error)]
    prefixes = game.get("companionPages")
    if prefixes is None:
        return []
    if not isinstance(prefixes, list):
        return ["companionPages is not a list"]
    return ["%r is not a companion prefix like /board/" % (prefix,) for prefix in prefixes
            if not isinstance(prefix, str) or len(prefix) > 100 or not COMPANION_PREFIX.fullmatch(prefix)]


def game_companion_warnings(game_file):
    """The companion prefixes of a game file that are the file server's own folders (/game/, /data/…): serve.py
    hands none of them on to a companion service, and what it serves there itself is not sandboxed."""
    try:
        prefixes = json.loads(Path(game_file).read_text(encoding="utf-8")).get("companionPages")
    except (OSError, ValueError, AttributeError):
        return []
    reserved = load_serve().COMPANION_RESERVED
    return ["%s is a folder of the file server's own: tools/serve.py hands it on to no companion service, and a "
            "page served there is not kept apart from the client (docs/deploying.md, \"Companion pages\")" % prefix
            for prefix in prefixes if isinstance(prefix, str) and COMPANION_PREFIX.fullmatch(prefix)
            and prefix.split("/")[1] in reserved] if isinstance(prefixes, list) else []


def validate_game_fonts(game_files):
    """The fonts and the companion prefixes of the game files given (--game FILE), and the test world's, whose
    fonts have their two problems on purpose."""
    failures = 0
    for game_file in game_files:
        for problem in game_fonts_problems(game_file):
            failures += 1
            print("FAIL: %s: fonts: %s" % (game_file, problem))
        for problem in game_companion_problems(game_file):
            failures += 1
            print("FAIL: %s: companionPages: %s" % (game_file, problem))
        for warning in game_companion_warnings(game_file):
            print("validate: WARNING: %s: companionPages: %s" % (game_file, warning))
    test_world = CLIENT / "test-world" / "game" / "game.json"
    for problem in game_companion_problems(test_world):
        failures += 1
        print("FAIL: test-world/game/game.json: companionPages: %s" % problem)
    module = (CLIENT / "js" / "companion.js").read_text(encoding="utf-8").replace("\\/", "/")
    if COMPANION_PREFIX.pattern != load_serve().COMPANION_PREFIX.pattern or "/^%s$/" % COMPANION_PREFIX.pattern not in module:
        failures += 1
        print("FAIL: a companion prefix is not the same in tools/validate.py, tools/serve.py and js/companion.js")
    found = game_fonts_problems(test_world)
    if found != TEST_WORLD_FONT_PROBLEMS:
        failures += 1
        print("FAIL: test-world/game/game.json: its fonts' problems are %r, not only its two on purpose" % found)
    return failures


def validate_theme_checker(variables):
    """The check of a game's theme refuses every sheet of BAD_THEMES and takes every one of GOOD_THEMES."""
    failures = 0
    pictures = theme_pictures()
    for text, why in BAD_THEMES:
        if not theme_sheet_problems(text, variables, pictures):
            failures += 1
            print("FAIL: tools/validate.py: the check of a game's theme takes %s: %r" % (why, text))
    for text in GOOD_THEMES:
        for problem in theme_sheet_problems(text, variables, pictures):
            failures += 1
            print("FAIL: tools/validate.py: the check of a game's theme refuses a good sheet (%s): %r" % (problem, text))
    return failures


def validate_theme(themes):
    """Colors live in the theme variables: none written in style.css outside its variables block, none in the
    JavaScript outside js/theme.js; no var(--...) without a declaration; a game's theme only redefines them."""
    failures = 0
    variables = theme_variables()
    if variables is None:
        print("FAIL: style.css: its first rule must be :root, the block of theme variables")
        return 1
    rules = css_rules((CLIENT / "style.css").read_text(encoding="utf-8"))
    for index, (selector, declarations) in enumerate(rules):
        for prop, value, line in declarations:
            used = re.findall(r"var\(\s*(--[\w-]+)", value)
            for name in used:
                if name not in variables:
                    failures += 1
                    print("FAIL: style.css:%d: var(%s) is not declared in the theme variables block" % (line, name))
            if index == 0 and prop.startswith("--"):
                continue
            for color in css_colors(value):
                failures += 1
                print("FAIL: style.css:%d: %s: the color %s is written outside the theme variables; use a variable "
                      "(docs/theme.md)" % (line, prop, color))
    # Strings of the code, comments skipped (a comment may name a color, as the dye of a path does).
    string = re.compile(r"//[^\n]*|/\*.*?\*/|'(?:[^'\\\n]|\\.)*'|\"(?:[^\"\\\n]|\\.)*\"|`(?:[^`\\]|\\.)*`", re.S)
    for file in sorted((CLIENT / "js").glob("*.js")):
        if file.name in ("packets.js", "theme.js"):
            continue
        text = file.read_text(encoding="utf-8")
        for m in string.finditer(text):
            if m.group(0).startswith("/"):
                continue
            literal = m.group(0)[1:-1]
            colors = HEX_COLOR.findall(literal) if re.fullmatch(r"\s*#[0-9a-fA-F]{3,8}\s*", literal) else []
            colors += [c.group(0) for c in COLOR_FUNCTION.finditer(literal)]
            if literal.strip().lower() in NAMED_COLORS:
                colors.append(literal)
            for color in colors:
                failures += 1
                print("FAIL: js/%s:%d: the color %s is written in the code; draw with the theme (js/theme.js)"
                      % (file.name, text.count("\n", 0, m.start()) + 1, color))
    theme_js = (CLIENT / "js" / "theme.js")
    if theme_js.is_file():
        for name in sorted(set(re.findall(r"'(--[\w-]+)'", theme_js.read_text(encoding="utf-8")))):
            if name not in variables:
                failures += 1
                print("FAIL: js/theme.js: reads %s, which style.css does not declare" % name)
    failures += validate_theme_checker(variables)
    pictures = theme_pictures()
    for theme in themes:
        for line, problem in theme_sheet_problems(Path(theme).read_text(encoding="utf-8"), variables, pictures):
            failures += 1
            print("FAIL: %s%s: %s" % (theme, ":%d" % line if line else "", problem))
    return failures


HEADER_LINES = 12          # how far into a file its license header is looked for


def validate_headers():
    """The license header of every code file: SPDX identifier with AGPL-3.0-or-later and CREDITS.md's copyright
    line; a file derived from another project (a row of CREDITS.md's table) also points to CREDITS.md."""
    credits = (CLIENT / "CREDITS.md").read_text(encoding="utf-8")
    copyright_line = next((line.strip().rstrip(".") for line in credits.splitlines() if line.startswith("Copyright")), None)
    if not copyright_line:
        print("FAIL: CREDITS.md: no Copyright line")
        return 1
    derived = set(re.findall(r"^\| `([^`]+)`", credits, re.M))
    failures = 0
    files = [f for glob in ("js/*.js", "languages/*.js", "tools/*.py", "*.html", "*.css", "test-world/*.py",
                            "test-world/*.sh", "test-world/game/*.css") for f in sorted(CLIENT.glob(glob))]
    for file in files:
        name = file.relative_to(CLIENT).as_posix()
        head = "\n".join(file.read_text(encoding="utf-8").splitlines()[:HEADER_LINES])
        spdx = re.search(r"SPDX-License-Identifier:\s*([^\n*]+?)\s*(?:-->|\*/|$)", head, re.M)
        if not spdx or "AGPL-3.0-or-later" not in spdx.group(1).split():
            failures += 1
            print("FAIL: %s: no license header in its first %d lines (SPDX-License-Identifier: AGPL-3.0-or-later)"
                  % (name, HEADER_LINES))
        if copyright_line not in head:
            failures += 1
            print("FAIL: %s: its header lacks the copyright line of CREDITS.md (%s)" % (name, copyright_line))
        if name in derived and "CREDITS.md" not in head:
            failures += 1
            print("FAIL: %s: derived from another project (CREDITS.md), its header must say so and point there" % name)
    # A license besides the client's own (LICENSE, the AGPL) that a header names has its text beside it, in
    # LICENSES/, which the file server serves and the license notice links to: the GPL asks that its text go with
    # the code.
    named = {spdx_id for file in files for spdx_id in re.findall(
        r"[A-Za-z0-9.+-]+-or-later|[A-Za-z0-9.+-]+-only",
        (re.search(r"SPDX-License-Identifier:\s*([^\n*]+)", file.read_text(encoding="utf-8")) or [None, ""])[1])}
    for spdx_id in sorted(named - {"AGPL-3.0-or-later"}):
        if not (CLIENT / "LICENSES" / ("%s.txt" % spdx_id)).is_file():
            failures += 1
            print("FAIL: a header names %s, whose text is not in LICENSES/%s.txt" % (spdx_id, spdx_id))
        if "LICENSES/%s.txt" % spdx_id not in credits:
            failures += 1
            print("FAIL: CREDITS.md does not name LICENSES/%s.txt, the text of a license a header names" % spdx_id)
    for name in derived - {f.relative_to(CLIENT).as_posix() for f in files}:
        failures += 1
        print("FAIL: CREDITS.md: lists %s, which is not a code file of the client" % name)
    return failures


def load_serve():
    """tools/serve.py as a module, for the checks that call its functions."""
    sys.path.insert(0, str(CLIENT / "tools"))
    try:
        import serve
    finally:
        sys.path.pop(0)
    return serve


# Range headers and what byte_range must make of them for a file of 10 bytes: (first, last), "unsatisfiable", or
# None (the whole file is sent). None of them may raise.
RANGES = [
    ("bytes=0-1", (0, 1)), ("bytes=5-", (5, 9)), ("bytes=-3", (7, 9)), ("bytes=-30", (0, 9)), ("bytes=0-99", (0, 9)),
    ("bytes=-0", "unsatisfiable"), ("bytes=10-", "unsatisfiable"), ("bytes=3-1", None), ("bytes=0-1,3-4", None),
    ("items=0-1", None), ("bytes=-", None), ("bytes=", None), ("bytes=abc", None), ("", None), (None, None),
    ("bytes=²-", None), ("bytes=-²", None), ("bytes=0-²", None),       # superscript two (latin-1 0xB2)
    ("bytes=١-", None), ("bytes=+1-", None), ("bytes=1_0-", None), ("bytes=0x1-", None),
    ("bytes=" + "9" * 5000 + "-", None), ("bytes=-" + "9" * 5000, None), ("bytes=0-" + "9" * 19, None),
    ("bytes=" + "9" * 18 + "-", "unsatisfiable"), ("bytes=0-" + "9" * 18, (0, 9)),
]

# Request targets and the status the file server must answer (with a data folder holding sfx/a.ogg and
# .hidden): what the page uses and the public documents are served; the tools, the documents, the test world,
# the caches and anything else are not, however the path is written; a target that is not an absolute path or is
# badly encoded is refused.
TARGETS = [
    ("/", 200), ("/index.html", 200), ("/js/main.js", 200), ("/languages/en.js", 200), ("/style.css", 200),
    ("/manifest.webmanifest", 200), ("/keys.html", 200), ("/LICENSE", 200), ("/CREDITS.md", 200),
    ("/LICENSES/GPL-2.0-or-later.txt", 200), ("/LICENSES/GPL-3.0-or-later.txt", 200), ("/LICENSES/", 404),
    ("/LICENSES/MIT.txt", 404), ("/config.json", 200), ("/data/sfx/a.ogg", 200), ("/js/main.js?v=1", 200),
    ("/./js/main.js", 200), ("/js//main.js", 200), ("/js/%6Dain.js", 200),
    ("/tools/serve.py", 404), ("/./tools/serve.py", 404), ("/js/../tools/smoke_test.py", 404),
    ("//tools/serve.py", 404), ("/tools/", 404), ("/tools", 404), ("/README.md", 404), ("/README.md/", 404),
    ("/GLOSSARY.md", 404), ("/ROADMAP.md", 404), ("/docs/testing.md", 404), ("/source.tar.gz", 404),
    ("/test-world/world.json", 404), ("/test-world/game/game.json", 404), ("/./__pycache__/x.pyc", 404),
    ("/tools/__pycache__/serve.cpython-313.pyc", 404), ("/%74ools/serve.py", 404), ("/js/%2e%2e/tools/serve.py", 404),
    ("/js%2f..%2ftools%2fserve.py", 404), ("/js/%252e%252e/tools/serve.py", 404), ("/%2E%2E/tools/serve.py", 404),
    ("/data/../tools/serve.py", 404), ("/data/%2e%2e/README.md", 404), ("/data/.hidden", 404), ("/.git/config", 404),
    ("/js/.eslintrc", 404), ("/js/main.js.orig", 404), ("/js", 404), ("/README.md%00", 400),
    ("tools/serve.py", 400), ("*", 400), ("http://localhost/tools/serve.py", 400), ("/js/main.js%00", 400),
    ("/js\\..\\tools\\serve.py", 400), ("/js/%5c..%5ctools%5cserve.py", 400), ("/%ff", 400), ("/js/%0a", 400),
]


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def ask(port, request):
    """Sends raw bytes to the server and returns its status code, or None when it answered nothing."""
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=10) as s:
            s.sendall(request)
            s.shutdown(socket.SHUT_WR)
            answer = b""
            while True:                  # all of it: a server cut off while writing would log an error
                chunk = s.recv(65536)
                if not chunk:
                    break
                answer += chunk
    except OSError:
        return None
    parts = answer.split(b"\r\n", 1)[0].split()
    return int(parts[1]) if len(parts) >= 2 and parts[1].isdigit() else None


def validate_file_server():
    """tools/serve.py: byte_range with the RANGES table; a server started on a free local port answering each of
    TARGETS, crafted Range and Content-Length headers, without ever failing to answer; and its connections
    time out."""
    failures = 0
    serve = load_serve()
    for header, wanted in RANGES:
        try:
            got = serve.byte_range(header, 10)
        except Exception as error:          # noqa: BLE001 (any exception is the failure being looked for)
            got = "raised %s" % type(error).__name__
        if got != wanted:
            failures += 1
            print("FAIL: tools/serve.py: byte_range(%r, 10) gives %r, not %r" % ((header or "")[:40], got, wanted))
    timeout = getattr(serve.Handler, "timeout", None)
    if not isinstance(timeout, (int, float)) or not 10 <= timeout <= 300:
        failures += 1
        print("FAIL: tools/serve.py: the handler's socket timeout is %r, not 10 to 300 s" % timeout)

    with tempfile.TemporaryDirectory() as temp:
        data = Path(temp) / "data"
        (data / "sfx").mkdir(parents=True)
        (data / "sfx" / "a.ogg").write_bytes(b"OggS" + bytes(60))
        (data / ".hidden").write_text("secret\n")
        log = Path(temp) / "log.txt"
        cases = [("GET %s" % target, ("GET %s HTTP/1.0\r\n\r\n" % target).encode("latin-1"), status)
                 for target, status in TARGETS]
        for header in ("bytes=\xb2-", "bytes=" + "9" * 5000 + "-", "bytes=-\xb9", "bytes=0-1"):
            cases.append(("Range: %s" % header[:30], ("GET /js/main.js HTTP/1.0\r\nRange: %s\r\n\r\n" % header)
                          .encode("latin-1"), 206 if header == "bytes=0-1" else 200))
        for length, body, status in (("5", "hello", 204), ("+5", "hello", 405), ("\xb2", "x", 405),
                                     ("9" * 5000, "x", 405), ("0x5", "hello", 405), ("5000", "x", 405)):
            cases.append(("POST /log, Content-Length %s" % length[:20], (
                "POST /log HTTP/1.0\r\nContent-Length: %s\r\n\r\n%s" % (length, body)).encode("latin-1"), status))
        # A game file that cannot be read: the page is served all the same (the client has its defaults).
        broken = Path(temp) / "game"
        broken.mkdir()
        (broken / "game.json").write_text("{not json")
        with_broken = [("GET %s with a broken game.json" % target, ("GET %s HTTP/1.0\r\n\r\n" % target).encode(),
                        200) for target in ("/", "/manifest.webmanifest", "/game.json")]
        for options, checks in ((["--log", str(log)], cases), (["--game", str(broken)], with_broken)):
            port = free_port()
            server = subprocess.Popen([sys.executable, str(CLIENT / "tools" / "serve.py"), "--port", str(port),
                                       "--data", str(data), *options],
                                      stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
            try:
                for _ in range(100):
                    if ask(port, b"HEAD / HTTP/1.0\r\n\r\n") is not None or server.poll() is not None:
                        break
                    time.sleep(0.1)
                for what, request, wanted in checks:
                    got = ask(port, request)
                    if got != wanted:
                        failures += 1
                        print("FAIL: tools/serve.py: %s answered %s, not %d" % (what, got or "nothing", wanted))
            finally:
                server.terminate()
                errors = server.communicate(timeout=10)[1].decode("utf-8", "replace")
            if "Traceback" in errors:
                failures += 1
                last = [line for line in errors.splitlines() if line.strip() and not line.startswith("---")]
                print("FAIL: tools/serve.py raised: %s" % last[-1])
    return failures


def validate_data_caching():
    """tools/serve.py's data version: /config.json says it (dataVersion, also in each entry of a server list), a
    data file asked for with it (?v=) is kept for good, without it or with another one is asked again each time,
    and so is one changed since the version was worked out; a data folder that changes gives another version."""
    failures = 0
    with tempfile.TemporaryDirectory() as temp:
        data = Path(temp) / "data"
        (data / "maps").mkdir(parents=True)
        (data / "maps" / "a.tmx").write_text("<map/>")

        def started():
            port = free_port()
            server = subprocess.Popen([sys.executable, str(CLIENT / "tools" / "serve.py"), "--port", str(port),
                                       "--data", str(data)], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
            for _ in range(100):
                if ask(port, b"HEAD / HTTP/1.0\r\n\r\n") is not None or server.poll() is not None:
                    break
                time.sleep(0.1)
            return server, port

        def get(port, path):
            try:
                with urllib.request.urlopen("http://127.0.0.1:%d%s" % (port, path), timeout=10) as reply:
                    return reply.status, reply.headers, reply.read()
            except urllib.error.HTTPError as error:
                return error.code, error.headers, b""

        versions = []
        for change in (False, True):
            if change:
                (data / "maps" / "a.tmx").write_text("<map width='2'/>")
            server, port = started()
            try:
                status, _, body = get(port, "/config.json")
                version = json.loads(body or b"{}").get("dataVersion") if status == 200 else None
                if not isinstance(version, str) or not version:
                    failures += 1
                    print("FAIL: tools/serve.py: /config.json gives no dataVersion: %r" % body[:200])
                    continue
                versions.append(version)
                for path, wanted in (("/data/maps/a.tmx?v=%s" % version, "public, max-age=31536000, immutable"),
                                     ("/data/maps/a.tmx", "no-cache"), ("/data/maps/a.tmx?v=other", "no-cache")):
                    status, headers, _ = get(port, path)
                    if status != 200 or headers.get("Cache-Control") != wanted:
                        failures += 1
                        print("FAIL: tools/serve.py: %s answered %d with Cache-Control %r, not %r" % (
                            path, status, headers.get("Cache-Control"), wanted))
                if not change:
                    # Changed after the version was worked out (a time ahead of now): not surely of that version.
                    (data / "maps" / "b.tmx").write_text("<map/>")
                    ahead = time.time_ns() + 3600 * 10**9
                    os.utime(data / "maps" / "b.tmx", ns=(ahead, ahead))
                    status, headers, _ = get(port, "/data/maps/b.tmx?v=%s" % version)
                    if status != 200 or headers.get("Cache-Control") != "no-cache":
                        failures += 1
                        print("FAIL: tools/serve.py: a data file changed after the version answered %d with "
                              "Cache-Control %r, not no-cache" % (status, headers.get("Cache-Control")))
            finally:
                server.terminate()
                server.communicate(timeout=10)
        if len(versions) == 2 and versions[0] == versions[1]:
            failures += 1
            print("FAIL: tools/serve.py: a data folder that changed kept its dataVersion %r" % versions[0])
    return failures


# A page of a client folder in miniature, for the versioned addresses: an attribute, an inline module's import,
# references that are not the client's own (an icon, a page, an address elsewhere), which stay as written.
VERSION_PAGE = """<!doctype html>
<html><head>
<link rel="stylesheet" href="style.css"><link rel="icon" href="icons/a.png"><link rel="manifest" href="manifest.webmanifest">
</head><body><header>x</header><a href="keys.html">keys</a><a href="https://example.org/js/a.js">elsewhere</a>
<script type="module" src="js/a.js"></script>
<script type="module">import { b } from './js/b.js'; import('./languages/en.js');</script>
</body></html>
"""


def validate_versions():
    """tools/serve.py's client version and versioned addresses: the page rewritten (only the client's code, style
    sheet and languages, attributes and imports) and carrying the version; /version never kept; an address of the
    version served kept for good, one of another version served but asked again, anything else under v/ refused;
    the page's entity tag answered with 304 only while the version holds; a change of a file seen without a
    restart."""
    failures = 0

    def fail(text):
        nonlocal failures
        failures += 1
        print("FAIL: tools/serve.py: %s" % text)
    serve = load_serve()
    with tempfile.TemporaryDirectory() as temp:
        client, data = Path(temp) / "client", Path(temp) / "data"
        for folder in (client / "js", client / "languages", client / "tools", data):
            folder.mkdir(parents=True)
        (client / "index.html").write_text(VERSION_PAGE)
        (client / "keys.html").write_text(VERSION_PAGE)
        for name in ("js/a.js", "js/b.js", "languages/en.js", "style.css", "README.md", "tools/x.py"):
            (client / name).write_text("// %s\n" % name)
        version = serve.client_version(client)
        page = serve.versioned_page(VERSION_PAGE, version)
        for wanted in ('<head>\n<meta name="client-version" content="%s">' % version,
                       'href="v/%s/style.css"' % version, 'src="v/%s/js/a.js"' % version,
                       "from './v/%s/js/b.js'" % version, "import('./v/%s/languages/en.js')" % version,
                       'href="icons/a.png"', 'href="manifest.webmanifest"', 'href="keys.html"',
                       'href="https://example.org/js/a.js"', "<header>x</header>"):
            if wanted not in page:
                fail("versioned_page leaves no %r" % wanted)
        (client / "README.md").write_text("changed\n")
        if serve.client_version(client) != version:
            fail("a change of a file it does not serve changes the client version")
        port = free_port()
        server = subprocess.Popen([sys.executable, str(CLIENT / "tools" / "serve.py"), "--port", str(port),
                                   "--client", str(client), "--data", str(data)],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)

        def get(path, headers=None):
            request = urllib.request.Request("http://127.0.0.1:%d%s" % (port, path), headers=headers or {})
            try:
                with urllib.request.urlopen(request, timeout=10) as reply:
                    return reply.status, reply.headers, reply.read().decode("utf-8", "replace")
            except urllib.error.HTTPError as error:
                return error.code, error.headers, ""
        try:
            for _ in range(100):
                if ask(port, b"HEAD / HTTP/1.0\r\n\r\n") is not None or server.poll() is not None:
                    break
                time.sleep(0.1)
            status, headers, body = get("/version")
            if (status, body) != (200, version) or headers.get("Cache-Control") != "no-store":
                fail("/version answers %d %r with Cache-Control %r" % (status, body, headers.get("Cache-Control")))
            for path in ("/", "/index.html", "/keys.html"):
                status, headers, body = get(path)
                if status != 200 or body != page or headers.get("ETag") != '"%s"' % version \
                        or headers.get("Cache-Control") != "no-cache" or headers.get("Last-Modified"):
                    fail("%s answers %d, ETag %r, Cache-Control %r, Last-Modified %r, the page %s" % (
                        path, status, headers.get("ETag"), headers.get("Cache-Control"), headers.get("Last-Modified"),
                        "as rewritten" if body == page else "not as rewritten"))
            if get("/", {"If-None-Match": '"%s"' % version})[0] != 304:
                fail("the page's own entity tag does not get 304")
            for path, status, cache in (("/v/%s/js/a.js" % version, 200, serve.KEPT_FOR_GOOD),
                                        ("/v/%s/languages/en.js" % version, 200, serve.KEPT_FOR_GOOD),
                                        ("/v/%s/style.css" % version, 200, serve.KEPT_FOR_GOOD),
                                        ("/v/0123456789ab/js/a.js", 200, "no-cache"), ("/js/a.js", 200, "no-cache"),
                                        ("/v/%s/README.md" % version, 404, None), ("/v/%s/index.html" % version, 404, None),
                                        ("/v/%s/tools/x.py" % version, 404, None), ("/v/%s/js/../tools/x.py" % version, 404, None),
                                        ("/v/%s/js/c.js" % version, 404, None), ("/v/XYZ/js/a.js" % (), 404, None)):
                got, headers, _ = get(path)
                if got != status or (cache and headers.get("Cache-Control") != cache):
                    fail("%s answers %d with Cache-Control %r, not %d %r" % (path, got, headers.get("Cache-Control"), status, cache))
            # A change of a served file: a new version, without a restart, within VERSION_REUSE.
            stat = (client / "js" / "b.js").stat()
            os.utime(client / "js" / "b.js", ns=(stat.st_atime_ns, stat.st_mtime_ns + 2_000_000_000))
            time.sleep(serve.VERSION_REUSE + 0.1)
            newer = get("/version")[2]
            if newer == version or not re.fullmatch(r"[0-9a-f]{%d}" % serve.VERSION_LENGTH, newer):
                fail("a file changed, and /version says %r (it was %r)" % (newer, version))
            status, headers, body = get("/", {"If-None-Match": '"%s"' % version})
            if status != 200 or 'src="v/%s/js/a.js"' % newer not in body:
                fail("after a change the page with the old entity tag answers %d, %s" % (
                    status, "with the new addresses" if 'v/%s/' % newer in body else "without the new addresses"))
            if get("/v/%s/js/a.js" % version)[1].get("Cache-Control") != "no-cache":
                fail("after a change an address of the old version is still kept for good")
            # A file whose time of change is past the moment the version was worked out (changed while the files
            # were looked at, or a clock ahead) may not be in it: served under the version, never kept for good.
            stat = (client / "js" / "a.js").stat()
            os.utime(client / "js" / "a.js", ns=(stat.st_atime_ns, time.time_ns() + 3_600_000_000_000))
            time.sleep(serve.VERSION_REUSE + 0.1)
            latest = get("/version")[2]
            for path, cache in (("/v/%s/js/a.js" % latest, "no-cache"), ("/v/%s/js/b.js" % latest, serve.KEPT_FOR_GOOD)):
                got = get(path)[1].get("Cache-Control")
                if got != cache:
                    fail("%s (%s) is served with Cache-Control %r, not %r" % (
                        path, "changed after the version" if "a.js" in path else "older than the version", got, cache))
        finally:
            server.terminate()
            errors = server.communicate(timeout=10)[1].decode("utf-8", "replace")
        if "Traceback" in errors:
            fail("raised: %s" % [line for line in errors.splitlines() if line.strip()][-1])
    return failures


class FakeBridge:
    """A stand-in for a WebSocket-TCP bridge: accepts connections on a free local port, notes the first line of
    what each one asks and answers that the WebSocket is open."""

    def __init__(self):
        self.asked = []
        self.headers = []          # per request, the names of its headers, in lower case and sorted
        self.listener = socket.socket()
        self.listener.bind(("127.0.0.1", 0))
        self.listener.listen(8)
        self.port = self.listener.getsockname()[1]
        threading.Thread(target=self._serve, daemon=True).start()

    def _serve(self):
        while True:
            try:
                connection, _ = self.listener.accept()
            except OSError:
                return
            with connection:
                connection.settimeout(5)
                try:
                    request = b""
                    while b"\r\n\r\n" not in request:
                        chunk = connection.recv(4096)
                        if not chunk:
                            break
                        request += chunk
                    self.asked.append(request.split(b"\r\n", 1)[0].decode("latin-1"))
                    self.headers.append(sorted(line.split(b":", 1)[0].decode("latin-1").lower()
                                               for line in request.split(b"\r\n")[1:] if b":" in line))
                    connection.sendall(b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n\r\n")
                except OSError:
                    pass

    def close(self):
        self.listener.close()


def upgrade(port, path):
    """Asks the file server for a WebSocket on `path`; returns the status of its answer, or None."""
    request = ("GET %s HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
               "Sec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\nSec-WebSocket-Version: 13\r\n"
               "Sec-WebSocket-Protocol: binary\r\nOrigin: http://127.0.0.1\r\nCookie: session=secret\r\n"
               "Authorization: Basic c2VjcmV0\r\nCF-Connecting-IP: 203.0.113.9\r\nX-Forwarded-For: 203.0.113.9\r\n"
               "X-Anything: else\r\n\r\n" % path)
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=10) as s:
            s.sendall(request.encode("latin-1"))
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


def started(options):
    """serve.py started with those options on a free local port: (process, port) once it answers, or once it
    ended by itself."""
    port = free_port()
    server = subprocess.Popen([sys.executable, str(CLIENT / "tools" / "serve.py"), "--port", str(port), *options],
                              stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    for _ in range(100):
        if ask(port, b"HEAD / HTTP/1.0\r\n\r\n") is not None or server.poll() is not None:
            break
        time.sleep(0.1)
    return server, port


def stopped(server):
    """Ends a server of started() and returns what it wrote as errors."""
    server.terminate()
    return server.communicate(timeout=10)[1].decode("utf-8", "replace")


# Of what upgrade() sends, the headers a bridge must get, and no other (no Cookie, no Authorization, nothing a
# proxy in front adds).
PASSED_HEADERS = ["connection", "host", "origin", "sec-websocket-key", "sec-websocket-protocol",
                  "sec-websocket-version", "upgrade"]

# For validate_server_list: WebSocket paths asked of a file server that lists three servers (0: game host
# 127.0.0.1, port 6901, the bridge A; 1: game host 127.0.0.2, port 7001, the bridge B, data of its own; 2: a
# bridge the browser reaches by itself), the status it must answer and, when it passes the connection on, which
# bridge must get it and with which path. Nothing else may reach a bridge.
PASSED_ON = [
    ("/bridge/0/127.0.0.1/6901", 101, "A", "/127.0.0.1/6901"), ("/bridge/1/127.0.0.2/7001", 101, "B", "/127.0.0.2/7001"),
    ("/bridge/1/127.0.0.2/6122", 101, "B", "/127.0.0.2/6122"), ("/bridge/01/127.0.0.2/7001", 101, "B", "/127.0.0.2/7001"),
    ("/127.0.0.1/6901", 101, "A", "/127.0.0.1/6901"), ("/bridge/127.0.0.1/6122", 101, "A", "/127.0.0.1/6122"),
    ("/bridge/game", 101, "A", "/127.0.0.1/6901"),
    ("/bridge/1/127.0.0.1/6901", 403, None, None), ("/bridge/0/127.0.0.2/7001", 403, None, None),
    ("/bridge/2/127.0.0.3/6901", 403, None, None), ("/bridge/3/127.0.0.1/6901", 403, None, None),
    ("/bridge/99/127.0.0.1/6901", 403, None, None), ("/127.0.0.2/7001", 403, None, None),
    ("/bridge/127.0.0.2/7001", 403, None, None), ("/bridge/1/10.1.2.3/80", 403, None, None),
    ("/bridge/1/127.000.000.002/7001", 403, None, None), ("/bridge/0/127.0.0.1./6901", 403, None, None),
    ("/bridge/1/127.0.0.2/7001/x", 404, None, None), ("/bridge/-1/127.0.0.1/6901", 404, None, None),
    ("/bridge/100/127.0.0.1/6901", 404, None, None), ("/bridge/1/127.0.0.2:9/7001", 404, None, None),
    ("/bridge/1/example.org/80", 404, None, None), ("/bridge/1//127.0.0.2/7001", 404, None, None),
    ("/bridge/1/127.0.0.2/7001?x=/127.0.0.1/1", 404, None, None), ("/bridge/0/%31%32%37.0.0.1/6901", 404, None, None),
    ("/servers/1/127.0.0.2/7001", 404, None, None),
]
# Server lists that must keep the file server from starting, each a list of entries changed from a good one.
GOOD_SERVER = {"name": "One", "gameHost": "127.0.0.1", "bridge": "127.0.0.1:1"}
BAD_SERVER_LISTS = [
    ("no server", []), ("not a list", {"servers": [GOOD_SERVER]}), ("no name", [dict(GOOD_SERVER, name="")]),
    ("a name twice", [GOOD_SERVER, GOOD_SERVER]), ("no game host", [{"name": "One", "bridge": "127.0.0.1:1"}]),
    ("a game host that is a name", [dict(GOOD_SERVER, gameHost="example.org")]),
    ("a game host out of range", [dict(GOOD_SERVER, gameHost="127.0.0.256")]),
    ("no bridge", [{"name": "One", "gameHost": "127.0.0.1"}]), ("a bridge without a port", [dict(GOOD_SERVER, bridge="127.0.0.1")]),
    ("a bridge that is a web address", [dict(GOOD_SERVER, bridge="http://127.0.0.1:1/")]),
    ("a port that is a text", [dict(GOOD_SERVER, gamePort="6901")]), ("a port out of range", [dict(GOOD_SERVER, gamePort=70000)]),
    ("an unknown key", [dict(GOOD_SERVER, gamehost="127.0.0.1")]), ("a data folder that is missing", [dict(GOOD_SERVER, data="/nonexistent/folder")]),
    ("trade that is not a switch", [dict(GOOD_SERVER, trade="no")]),
    ("a view range that is a text", [dict(GOOD_SERVER, viewRange="20")]),
    ("a view range that is not whole", [dict(GOOD_SERVER, viewRange=20.5)]),
    ("a view range under 5", [dict(GOOD_SERVER, viewRange=4)]), ("a view range over 40", [dict(GOOD_SERVER, viewRange=41)]),
    ("a view range that is a switch", [dict(GOOD_SERVER, viewRange=True)]),
]


def validate_server_list():
    """tools/serve.py with a server list (--servers): /config.json lists the servers; a WebSocket connection is
    passed on only to the bridge of the server its path numbers and only for that server's game host (PASSED_ON,
    seen from two stand-in bridges); a server's own data folder and item index are served under its number and
    nothing else is; a list that is wrong keeps the server from starting; and with the options of one server
    everything is as before."""
    failures = 0

    def fail(text):
        nonlocal failures
        failures += 1
        print("FAIL: tools/serve.py: %s" % text)

    with tempfile.TemporaryDirectory() as temp:
        temp = Path(temp)
        for folder, sound in (("data", "a.ogg"), ("own", "b.ogg")):
            (temp / folder / "sfx").mkdir(parents=True)
            (temp / folder / "sfx" / sound).write_bytes(b"OggS" + bytes(60))
        a, b = FakeBridge(), FakeBridge()
        bridges = {"A": a, "B": b}
        try:
            listed = [
                {"name": "First", "description": "The first one", "gameHost": "127.0.0.1", "bridge": "127.0.0.1:%d" % a.port},
                {"name": "Second", "gameHost": "127.0.0.2", "gamePort": 7001, "bridge": "127.0.0.1:%d" % b.port,
                 "data": [str(temp / "own")], "trade": False, "viewRange": 20},
                {"name": "Third", "gameHost": "127.0.0.3", "bridge": "wss://bridge.example/"},
            ]
            file = temp / "servers.json"
            file.write_text(json.dumps(listed))
            server, port = started(["--data", str(temp / "data"), "--servers", str(file)])
            try:
                try:
                    with urllib.request.urlopen("http://127.0.0.1:%d/config.json" % port, timeout=10) as answer:
                        config = json.load(answer)
                except (OSError, ValueError) as error:
                    config = {}
                    fail("with --servers, /config.json: %s" % error)
                wanted = [
                    {"name": "First", "description": "The first one", "gameHost": "127.0.0.1", "gamePort": 6901,
                     "bridge": "bridge/0/", "data": "data/"},
                    {"name": "Second", "description": "", "gameHost": "127.0.0.2", "gamePort": 7001, "bridge": "bridge/1/",
                     "data": "servers/1/data/", "itemIndex": "servers/1/index/items.json", "trade": False, "viewRange": 20},
                    {"name": "Third", "description": "", "gameHost": "127.0.0.3", "gamePort": 6901,
                     "bridge": "wss://bridge.example/", "data": "data/", "trade": True},
                ]
                wanted[0]["trade"] = True
                # Each entry says its data's version (validate_data_caching checks what it does): here only that it
                # is there, and that the two servers of the same folder share it.
                entries = [dict(e) for e in config.get("servers") or []]
                versions = [e.pop("dataVersion", None) for e in entries]
                if not all(versions) or versions[0] != versions[2] or versions[0] == versions[1]:
                    fail("with --servers, the entries' dataVersion are %r: each wanted, the same for the same folder" % versions)
                if entries != wanted:
                    fail("with --servers, /config.json lists %r, not %r" % (config.get("servers"), wanted))
                if (config.get("gameHost"), config.get("gamePort"), config.get("bridgeHere")) != ("127.0.0.1", 6901, True):
                    fail("with --servers, /config.json outside the list does not repeat the first server: %r" % config)
                for path, status, bridge, passed in PASSED_ON:
                    before = {name: len(each.asked) for name, each in bridges.items()}
                    got = upgrade(port, path)
                    time.sleep(0.05)
                    reached = {name: each.asked[before[name]:] for name, each in bridges.items() if each.asked[before[name]:]}
                    expected = {bridge: ["GET %s HTTP/1.1" % passed]} if bridge else {}
                    if got != status or reached != expected:
                        fail("a WebSocket for %s answered %s and reached %r, not %d and %r" % (
                            path, got, reached, status, expected))
                astray = [names for each in bridges.values() for names in each.headers if names != PASSED_HEADERS]
                if astray or not a.headers or not b.headers:
                    fail("a bridge was passed the headers %r, not only the WebSocket handshake's (%r)" % (
                        astray[:1], PASSED_HEADERS))
                if ask(port, b"GET /bridge/0/127.0.0.1/6901 HTTP/1.0\r\n\r\n") != 404 or a.asked[-1:] == ["GET /127.0.0.1/6901 HTTP/1.0"]:
                    fail("a request that is not a WebSocket was passed on to a bridge")
                for target, status in (("/servers/1/data/sfx/b.ogg", 200), ("/servers/1/index/items.json", 200),
                                       ("/servers/1/data/sfx/a.ogg", 404), ("/servers/0/data/sfx/a.ogg", 404),
                                       ("/servers/0/index/items.json", 404), ("/servers/2/data/sfx/b.ogg", 404),
                                       ("/servers/9/data/sfx/b.ogg", 404), ("/servers/1/data/../../tools/serve.py", 404),
                                       ("/servers/1/data/%2e%2e/servers.json", 404), ("/servers/1/", 404),
                                       ("/servers.json", 404), ("/data/sfx/a.ogg", 200), ("/data/sfx/b.ogg", 404),
                                       ("/index/items.json", 200)):
                    got = ask(port, ("GET %s HTTP/1.0\r\n\r\n" % target).encode())
                    if got != status:
                        fail("with --servers, GET %s answered %s, not %d" % (target, got or "nothing", status))
            finally:
                if "Traceback" in stopped(server):
                    fail("it raised while serving a server list")

            # Trade off on the first server only: each entry says its own, and outside the list only the first's.
            file.write_text(json.dumps([dict(listed[0], trade=False), dict(listed[2], trade=True), listed[2] | {"name": "Fourth"}]))
            for options, wanted in (([], [False, True, True]), (["--no-trade"], [False, True, False])):
                server, port = started(["--data", str(temp / "data"), "--servers", str(file), *options])
                try:
                    with urllib.request.urlopen("http://127.0.0.1:%d/config.json" % port, timeout=10) as answer:
                        config = json.load(answer)
                    got = [entry.get("trade") for entry in config.get("servers", [])]
                    if got != wanted or config.get("trade") is not False:
                        fail("trade off on the first server%s: the entries say %r (wanted %r), outside the list %r" % (
                            " with --no-trade" if options else "", got, wanted, config.get("trade")))
                except (OSError, ValueError) as error:
                    fail("trade off on the first server: %s" % error)
                finally:
                    stopped(server)
            file.write_text(json.dumps([dict(GOOD_SERVER, bridge="bridge_service-1.internal:8092")]))
            server, port = started(["--data", str(temp / "data"), "--servers", str(file)])
            if server.poll() is not None:
                fail("a bridge named as a container's service (with _) kept it from starting")
            stopped(server)

            # The options of one server: everything as before, and no list in /config.json.
            server, port = started(["--data", str(temp / "data"), "--game-host", "127.0.0.1",
                                    "--bridge", "127.0.0.1:%d" % a.port])
            try:
                with urllib.request.urlopen("http://127.0.0.1:%d/config.json" % port, timeout=10) as answer:
                    config = json.load(answer)
                wanted = {"gamePort": 6901, "bridgePort": 8092, "data": "data/", "gameHost": "127.0.0.1", "bridgeHere": True}
                if not config.pop("dataVersion", None) or config != wanted:
                    fail("with one server, /config.json is %r, not %r as before" % (config, wanted))
                for path, status in (("/127.0.0.1/6901", 101), ("/bridge/127.0.0.1/5122", 101), ("/bridge/game", 101),
                                     ("/bridge/0/127.0.0.1/6901", 101), ("/127.0.0.2/6901", 403),
                                     ("/bridge/1/127.0.0.1/6901", 403), ("/bridge/10.0.0.1/6901", 403)):
                    seen = len(a.asked)
                    got = upgrade(port, path)
                    time.sleep(0.05)
                    if got != status or (len(a.asked) > seen) != (status == 101):
                        fail("with one server, a WebSocket for %s answered %s, not %d" % (path, got, status))
            except (OSError, ValueError) as error:
                fail("with one server: %s" % error)
            finally:
                if "Traceback" in stopped(server):
                    fail("it raised while serving one server")

            # Without a bridge nothing is passed on, whatever is asked.
            server, port = started(["--data", str(temp / "data"), "--game-host", "127.0.0.1"])
            try:
                for path in ("/127.0.0.1/6901", "/bridge/0/127.0.0.1/6901", "/bridge/game"):
                    if upgrade(port, path) != 404:
                        fail("without --bridge, a WebSocket for %s was not answered 404" % path)
            finally:
                stopped(server)

            for what, entries in BAD_SERVER_LISTS:
                file.write_text(json.dumps(entries))
                server, port = started(["--data", str(temp / "data"), "--servers", str(file)])
                running = server.poll() is None
                errors = stopped(server)
                if running or "FAIL: --servers" not in errors or "Traceback" in errors:
                    fail("a server list with %s did not keep it from starting with a FAIL line" % what)
            file.write_text(json.dumps([GOOD_SERVER]))
            for option in (["--game-host", "127.0.0.1"], ["--bridge", "127.0.0.1:1"], ["--game-port", "6901"],
                           ["--bridge-port", "8092"]):
                server, port = started(["--data", str(temp / "data"), "--servers", str(file), *option])
                running = server.poll() is None
                stopped(server)
                if running:
                    fail("--servers together with %s was accepted" % option[0])
        finally:
            a.close()
            b.close()
    return failures



# A line of the pass-through log (serve.py, with --log or --verbose): what follows the time and the address.
class FakeCompanionService:
    """A stand-in for a game's companion service: notes what each request asked (its line, its headers in lower
    case, its body) and answers by the path's last part."""

    def __init__(self):
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        asked = self.asked = []

        class Handler(BaseHTTPRequestHandler):
            def _answer(self):
                length = int(self.headers.get("Content-Length") or 0)
                asked.append({"line": self.requestline, "headers": {k.lower(): v for k, v in self.headers.items()},
                              "body": self.rfile.read(length)})
                last = self.path.split("?")[0].rsplit("/", 1)[-1]
                if last == "slow":
                    time.sleep(3)
                body = b"x" * (3 * 1024 * 1024) if last == "large" else b"<p>page</p>"
                self.send_response({"moved": 302, "away": 302, "missing": 404, "broken": 500}.get(last, 200))
                self.send_header("Content-Type", "text/html; charset=utf-8")
                if last != "unsized":
                    self.send_header("Content-Length", str(len(body)))
                self.send_header("Set-Cookie", "kept=no")
                self.send_header("X-Own", "private")
                self.send_header("Access-Control-Allow-Origin", "*")
                if last == "moved":
                    self.send_header("Location", "/board/elsewhere")
                if last == "away":
                    self.send_header("Location", "http://elsewhere.example/board/")
                self.end_headers()
                self.wfile.write(body)
            do_GET = do_POST = do_OPTIONS = do_PUT = do_DELETE = do_HEAD = _answer

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()


def exchange(port, request):
    """Sends raw bytes to a server: (status, headers in lower case, body), or (None, {}, b"")."""
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=15) as s:
            s.sendall(request)
            answer = b""
            while True:
                chunk = s.recv(65536)
                if not chunk:
                    break
                answer += chunk
    except OSError:
        return None, {}, b""
    head, _, body = answer.partition(b"\r\n\r\n")
    lines = head.decode("latin-1").split("\r\n")
    parts = lines[0].split()
    headers = {}
    for line in lines[1:]:
        name, _, value = line.partition(":")
        headers.setdefault(name.strip().lower(), value.strip())
    return (int(parts[1]) if len(parts) >= 2 and parts[1].isdigit() else None), headers, body


# Options of --companion that serve.py must refuse to start with.
BAD_COMPANIONS = ["board=127.0.0.1:1", "/board=127.0.0.1:1", "/=127.0.0.1:1", "/board/", "/board/=nowhere",
                  "/board/=127.0.0.1:0", "/a/../b/=127.0.0.1:1", "//a/=127.0.0.1:1", "/.git/=127.0.0.1:1",
                  "/a b/=127.0.0.1:1", "/data/=127.0.0.1:1", "/game/x/=127.0.0.1:1", "/js/=127.0.0.1:1",
                  "/bridge/=127.0.0.1:1", "/v/=127.0.0.1:1", "/servers/=127.0.0.1:1", "/index/=127.0.0.1:1",
                  "/icons/=127.0.0.1:1", "/languages/=127.0.0.1:1", "/LICENSES/=127.0.0.1:1"]
# Targets under a companion prefix that are refused with 400, the service never asked: they climb out of the
# prefix, or would for a service that decodes them again.
CLIMBING = ["/board/../config.json", "/board/%2e%2e/config.json", "/board/%2E%2E/x", "/board/a/../../x",
            "/board/a%2fb", "/board/a%5cb", "/board//x", "/board/./x", "/board/%252e%252e/x", "/board/a\\b",
            "/board/a%00b", "/board/x?a=\x7f", "/board/" + "a" * 3000]


def validate_companion_service():
    """tools/serve.py --companion: the requests under a companion prefix are handed on to its companion service
    as asked (GET, POST and OPTIONS; query whole), with the player's address and without cookies, credentials or
    anything else of the browser's; what comes back loses its cookies and gains the sandbox; nothing climbs out
    of the prefix; bodies and answers are bounded, and a service that is slow or down gets an answer."""
    serve = load_serve()
    problems = []

    def fail(text):
        problems.append(text)
        print("FAIL: tools/serve.py --companion: %s" % text)

    if not hasattr(serve, "forwarded_address"):
        fail("serve.py does not say whose address a companion service is told (forwarded_address)")
        return 1
    # The player's address a companion service is told: what a proxy in front reports is believed only from
    # this machine or from a proxy named with --trusted-proxy, never because the server has a public name.
    def told(peer, reported, public="play.example", trusted=()):
        handler = types.SimpleNamespace(
            client_address=(peer, 4000), headers={"CF-Connecting-IP": reported} if reported else {},
            server=types.SimpleNamespace(public=public, trusted_proxies=set(trusted)))
        return serve.forwarded_address(handler)
    for peer, reported, trusted, wanted in (
            ("198.51.100.7", "203.0.113.9", (), "198.51.100.7"),            # anyone, with --public: not believed
            ("198.51.100.7", "203.0.113.9", ("198.51.100.7",), "203.0.113.9"),
            ("198.51.100.8", "203.0.113.9", ("198.51.100.7",), "198.51.100.8"),
            ("127.0.0.1", "203.0.113.9", (), "203.0.113.9"), ("::1", "2001:db8::9", (), "2001:db8::9"),
            ("127.0.0.1", "1.1.1.1, evil", (), "127.0.0.1"), ("127.0.0.1", "", (), "127.0.0.1"),
            ("198.51.100.7", "x" * 60, ("198.51.100.7",), "198.51.100.7")):
        got = told(peer, reported, trusted=trusted)
        if got != wanted:
            fail("a request from %s that reports %r (trusted proxies: %r) tells the service %r, not %r"
                 % (peer, reported[:20], trusted, got, wanted))
    with tempfile.TemporaryDirectory() as temp:
        data = Path(temp) / "data"
        data.mkdir()
        for bad in BAD_COMPANIONS:
            try:
                args = serve.parse_args(["--port", "0", "--data", str(data), "--companion", bad])
                serve.build_server(args, [data], b"{}").server_close()
                fail("it starts with --companion %s" % bad)
            except SystemExit:
                pass
        for bad in (["--trusted-proxy", "nowhere"], ["--trusted-proxy", "10.0.0.0/8"], ["--companion-wait", "0"],
                    ["--companion-wait", "1000"], ["--companion-wait", "soon"]):
            try:
                with open(os.devnull, "w") as quiet, contextlib.redirect_stderr(quiet):
                    args = serve.parse_args(["--port", "0", "--data", str(data), *bad])
                    serve.build_server(args, [data], b"{}").server_close()
                fail("it starts with %s" % " ".join(bad))
            except SystemExit:
                pass
        service = FakeCompanionService()
        closed = free_port()
        args = serve.parse_args(["--port", "0", "--data", str(data), "--companion-wait", "1",
                                 "--trusted-proxy", "198.51.100.7",
                                 "--companion", "/board/=127.0.0.1:%d" % service.port,
                                 "--companion", "/deep/er/=127.0.0.1:%d" % service.port,
                                 "--companion", "/down/=127.0.0.1:%d" % closed])
        with open(os.devnull, "w") as quiet, contextlib.redirect_stderr(quiet):
            server = serve.build_server(args, [data], b"{}")
            port = server.server_address[1]
            threading.Thread(target=server.serve_forever, daemon=True).start()
            try:
                browser = ("Host: play.example\r\nCookie: session=secret\r\nAuthorization: Basic c2VjcmV0\r\n"
                           "Referer: http://play.example/\r\nX-Forwarded-For: 198.51.100.7\r\nX-Anything: else\r\n"
                           "Accept: text/html\r\nAccept-Encoding: gzip\r\nOrigin: null\r\nConnection: close\r\n")
                # A GET, its query whole; the player's address as a proxy in front of this machine reports it.
                status, headers, body = exchange(port, (
                    "GET /board/page?x=1&y=%%2F&z=a+b HTTP/1.1\r\n%sCF-Connecting-IP: 203.0.113.9\r\n\r\n" % browser).encode())
                seen = service.asked[-1] if service.asked else {"line": "", "headers": {}, "body": b""}
                if status != 200 or body != b"<p>page</p>":
                    fail("a GET under the prefix answers %s %r" % (status, body[:40]))
                if seen["line"] != "GET /board/page?x=1&y=%2F&z=a+b HTTP/1.1":
                    fail("the service was asked %r" % seen["line"])
                wanted = {"accept": "text/html", "origin": "null", "x-forwarded-for": "203.0.113.9"}
                got = {k: v for k, v in seen["headers"].items()
                       if k not in ("host", "connection", "accept-encoding", "user-agent", "content-length")}
                if got != wanted:
                    fail("the service got the headers %r, not %r" % (got, wanted))
                if seen["headers"].get("accept-encoding", "identity") != "identity":
                    fail("the service was asked for a compressed answer, which is then not bounded")
                if "set-cookie" in headers or "x-own" in headers:
                    fail("the service's cookie or a header of its own was handed back: %r" % sorted(headers))
                if "sandbox" not in headers.get("content-security-policy", "") \
                        or "allow-same-origin" in headers.get("content-security-policy", ""):
                    fail("the answer's Content-Security-Policy is %r, not a sandbox without allow-same-origin"
                         % headers.get("content-security-policy"))
                if headers.get("x-content-type-options") != "nosniff" or not headers.get("content-type", "").startswith("text/html"):
                    fail("the answer's type is %r, sniffing %r" % (headers.get("content-type"), headers.get("x-content-type-options")))
                if headers.get("access-control-allow-origin") != "*":
                    fail("the service's Access-Control-Allow-Origin was not handed back")
                # An address a proxy could not have written is not believed: the connection's own.
                exchange(port, ("GET /board/page HTTP/1.1\r\n%sCF-Connecting-IP: 1.1.1.1, evil\r\n\r\n" % browser).encode())
                if service.asked[-1]["headers"].get("x-forwarded-for") != "127.0.0.1":
                    fail("the service was told the player's address is %r" % service.asked[-1]["headers"].get("x-forwarded-for"))
                # A POST with its body and type; OPTIONS; a deeper prefix; a redirect and a 404 as they are.
                status, _, _ = exchange(port, ("POST /board/write HTTP/1.1\r\n%sContent-Type: application/json\r\n"
                                               "Content-Length: 7\r\n\r\n{\"a\":1}" % browser).encode())
                seen = service.asked[-1]
                if status != 200 or not seen["line"].startswith("POST /board/write ") or seen["body"] != b'{"a":1}' \
                        or seen["headers"].get("content-type") != "application/json" or "cookie" in seen["headers"]:
                    fail("a POST answers %s; the service got %r %r %r" % (status, seen["line"], seen["body"], sorted(seen["headers"])))
                status, _, _ = exchange(port, ("OPTIONS /deep/er/x HTTP/1.1\r\n%sAccess-Control-Request-Method: POST\r\n\r\n" % browser).encode())
                seen = service.asked[-1]
                if status != 200 or not seen["line"].startswith("OPTIONS /deep/er/x ") \
                        or seen["headers"].get("access-control-request-method") != "POST":
                    fail("an OPTIONS under a deeper prefix answers %s; the service got %r" % (status, seen["line"]))
                status, headers, _ = exchange(port, ("GET /board/moved HTTP/1.1\r\n%s\r\n" % browser).encode())
                if status != 302 or headers.get("location") != "/board/elsewhere":
                    fail("the service's redirect comes back as %s to %r" % (status, headers.get("location")))
                # Whatever the status, an answer with a body is sandboxed: an error page runs scripts too.
                for last, wanted in (("missing", 404), ("moved", 302), ("broken", 500)):
                    status, headers, body = exchange(port, ("GET /board/%s HTTP/1.1\r\n%s\r\n" % (last, browser)).encode())
                    if status != wanted or not body:
                        fail("the service's %d comes back as %s with %d bytes" % (wanted, status, len(body)))
                    if "sandbox" not in headers.get("content-security-policy", ""):
                        fail("the service's %d comes back without the sandbox" % wanted)
                # A redirect to another site is not handed back: a companion page stays under the client's address.
                status, headers, _ = exchange(port, ("GET /board/away HTTP/1.1\r\n%s\r\n" % browser).encode())
                if status != 502 or "location" in headers:
                    fail("the service's redirect to another site comes back as %s to %r" % (status, headers.get("location")))
                # The client's own page lets its frames show this site alone: a companion page cannot take its
                # frame elsewhere.
                status, headers, _ = exchange(port, ("GET / HTTP/1.1\r\n%s\r\n" % browser).encode())
                if status != 200 or "frame-src 'self'" not in headers.get("content-security-policy", ""):
                    fail("the page is served (%s) with the Content-Security-Policy %r, not frame-src 'self'"
                         % (status, headers.get("content-security-policy")))
                status, _, body = exchange(port, ("GET /board/unsized HTTP/1.1\r\n%s\r\n" % browser).encode())
                if status != 200 or body != b"<p>page</p>":
                    fail("an answer of the service without a length comes back as %s %r" % (status, body[:40]))
                # What is never handed on.
                count = len(service.asked)
                for target in CLIMBING:
                    status, _, _ = exchange(port, ("GET %s HTTP/1.1\r\n%s\r\n" % (target, browser)).encode("latin-1"))
                    if status != 400:
                        fail("GET %s answers %s, not 400" % (target[:40], status))
                for method in ("PUT", "DELETE", "PATCH", "HEAD", "TRACE", "CONNECT"):
                    status, _, _ = exchange(port, ("%s /board/page HTTP/1.1\r\n%sContent-Length: 0\r\n\r\n" % (method, browser)).encode())
                    if status not in (405, 501):
                        fail("%s under the prefix answers %s, not 405" % (method, status))
                for what, lines, wanted in (
                        ("without a length", "", 411), ("with a chunked body", "Transfer-Encoding: chunked\r\n", 411),
                        ("of 70000 bytes", "Content-Length: 70000\r\n", 413), ("of a length that is no number", "Content-Length: 0x5\r\n", 400),
                        ("with two lengths", "Content-Length: 1\r\nContent-Length: 2\r\n", 400)):
                    status, _, _ = exchange(port, ("POST /board/write HTTP/1.1\r\n%s%s\r\n" % (browser, lines)).encode())
                    if status != wanted:
                        fail("a POST %s answers %s, not %d" % (what, status, wanted))
                status, _, _ = exchange(port, ("GET /board/page HTTP/1.1\r\n%sContent-Length: 3\r\n\r\nabc" % browser).encode())
                if status != 400:
                    fail("a GET with a body answers %s, not 400" % status)
                for target in ("/board", "/boardx/page", "/deep/page", "/Board/page"):
                    status, _, _ = exchange(port, ("GET %s HTTP/1.1\r\n%s\r\n" % (target, browser)).encode())
                    if status != 404:
                        fail("GET %s, under no companion prefix, answers %s" % (target, status))
                if len(service.asked) != count:
                    fail("the service was asked what should never reach it: %r" % [a["line"][:60] for a in service.asked[count:]])
                # Bounds: an answer too large, a service too slow, a service that is down.
                for target, wanted in (("/board/large", 502), ("/board/slow", 504), ("/down/page", 502)):
                    status, _, body = exchange(port, ("GET %s HTTP/1.1\r\n%s\r\n" % (target, browser)).encode())
                    if status != wanted or len(body) > 1024:
                        fail("GET %s answers %s with %d bytes, not %d" % (target, status, len(body), wanted))
                # The server's own rules are as they were.
                status, _, _ = exchange(port, ("GET /config.json HTTP/1.1\r\n%s\r\n" % browser).encode())
                if status != 200:
                    fail("/config.json answers %s beside companion prefixes" % status)
            finally:
                server.shutdown()
                server.server_close()
                service.close()
    return len(problems)


PASS_ASKED = re.compile(r"pass-through (\d+) (/[0-9.]+/[0-9]+) asked at \d\d:\d\d:\d\d\.\d{3}: request (\d+) of its "
                        r"connection, made ([0-9.]+) s before; bridge reached in (\d+) ms$")
PASS_CLOSED = re.compile(r"pass-through (\d+) closed by the (browser|bridge) at \d\d:\d\d:\d\d\.\d{3}, after "
                         r"([0-9.]+) s: (\d+) B up, (\d+) B down$")
PASS_UNREACHED = re.compile(r"pass-through (\d+) (/[0-9.]+/[0-9]+) asked at \d\d:\d\d:\d\d\.\d{3}: request (\d+) of "
                            r"its connection, made ([0-9.]+) s before; bridge not reached \(.+\)$")


def validate_pass_through_log():
    """tools/serve.py writes, with --log FILE and with --verbose, a line when each WebSocket connection it passes on
    to a bridge is asked for (its number, its destination, when, the how-manyth request of its HTTP connection,
    how long that connection was made before, how long the bridge took) and one when it closes (who closed it,
    after how long, the bytes each way); a bridge that cannot be reached gets one line that says so. Without
    either option, nothing is written."""
    failures = 0

    def fail(text):
        nonlocal failures
        failures += 1
        print("FAIL: tools/serve.py: %s" % text)

    with tempfile.TemporaryDirectory() as temp:
        temp = Path(temp)
        (temp / "data").mkdir()
        bridge = FakeBridge()
        try:
            log = temp / "client.log"
            server, port = started(["--data", str(temp / "data"), "--game-host", "127.0.0.1",
                                    "--bridge", "127.0.0.1:%d" % bridge.port, "--log", str(log), "--verbose"])
            try:
                for _ in range(2):
                    if upgrade(port, "/127.0.0.1/6901") != 101:
                        fail("a WebSocket for /127.0.0.1/6901 was not passed on to the bridge")
                time.sleep(0.3)
            finally:
                errors = stopped(server)
            written = log.read_text(encoding="utf-8").splitlines() if log.is_file() else []
            # Each line of the file: the time, the address and via=, then the text.
            texts = [line.split(" ", 3)[3] for line in written if len(line.split(" ", 3)) == 4]
            asked = [PASS_ASKED.match(text) for text in texts if text.startswith("pass-through ") and " asked " in text]
            closed = [PASS_CLOSED.match(text) for text in texts if text.startswith("pass-through ") and " closed " in text]
            if len(asked) != 2 or not all(asked) or len(closed) != 2 or not all(closed):
                fail("with --log, two WebSockets passed on wrote %r, not a line asked and a line closed for each" % texts)
            else:
                numbers = [m.group(1) for m in asked]
                if len(set(numbers)) != 2 or sorted(numbers) != sorted(m.group(1) for m in closed):
                    fail("the pass-through lines do not number each connection once: %r" % texts)
                if any(m.group(3) != "1" for m in asked):
                    fail("a WebSocket asked on a connection of its own is not told as its request 1: %r" % texts)
                answer = len(b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n\r\n")    # FakeBridge's
                if any((m.group(4), m.group(5)) != ("0", str(answer)) for m in closed):
                    fail("the pass-through lines count %r bytes up and down, not 0 and the bridge's answer (%d)" % (
                        [(m.group(4), m.group(5)) for m in closed], answer))
            if sum(1 for line in errors.splitlines() if PASS_ASKED.search(line) or PASS_CLOSED.search(line)) != 4:
                fail("with --verbose, the pass-through lines are not written to the errors: %r" % errors[-400:])
            if "Traceback" in errors:
                fail("it raised while writing the pass-through log")

            # A bridge that cannot be reached: one line that says so.
            log.unlink(missing_ok=True)
            server, port = started(["--data", str(temp / "data"), "--game-host", "127.0.0.1",
                                    "--bridge", "127.0.0.1:%d" % free_port(), "--log", str(log)])
            try:
                if upgrade(port, "/127.0.0.1/6901") != 502:
                    fail("a WebSocket for a bridge that cannot be reached was not answered 502")
            finally:
                errors = stopped(server)
            texts = [line.split(" ", 3)[3] for line in (log.read_text(encoding="utf-8").splitlines() if log.is_file() else [])]
            if len(texts) != 1 or not PASS_UNREACHED.match(texts[0]):
                fail("a bridge that cannot be reached wrote %r, not one line that says so" % texts)

            # Neither option: nothing written.
            server, port = started(["--data", str(temp / "data"), "--game-host", "127.0.0.1",
                                    "--bridge", "127.0.0.1:%d" % bridge.port])
            try:
                upgrade(port, "/127.0.0.1/6901")
                time.sleep(0.2)
            finally:
                errors = stopped(server)
            if "pass-through" in errors:
                fail("without --verbose, the pass-through lines are written: %r" % errors[-200:])
        finally:
            bridge.close()
    return failures

def main():
    failures = 0
    modules = sorted((CLIENT / "js").glob("*.js"))
    node = shutil.which("node")
    if not node:
        print("validate: WARNING: no node; the modules' syntax was not checked")
    for module in modules if node else []:
        r = subprocess.run([node, "--check", str(module)], capture_output=True, text=True)
        if r.returncode != 0:
            failures += 1
            print("FAIL: %s: %s" % (module.relative_to(CLIENT), (r.stderr.strip().splitlines() or ["does not pass node --check"])[-1]))
    if PROTOCOL.is_file():
        r = subprocess.run([sys.executable, str(CLIENT / "tools" / "packets.py"), "--check"],
                           capture_output=True, text=True)
        if r.returncode != 0:
            failures += 1
            print(r.stdout.strip() or "FAIL: js/packets.js: could not be checked")
    else:
        print("validate: WARNING: TMWA_PROTOCOL_PY (the server's protocol.py) was not given; packets.js was not compared")
    failures += validate_texts()
    failures += validate_no_game()
    failures += validate_headers()
    failures += validate_theme([sys.argv[i + 1] for i, a in enumerate(sys.argv[:-1]) if a == "--theme"])
    failures += validate_game_fonts([sys.argv[i + 1] for i, a in enumerate(sys.argv[:-1]) if a == "--game"])
    failures += validate_file_server()
    failures += validate_data_caching()
    failures += validate_versions()
    failures += validate_server_list()
    failures += validate_pass_through_log()
    failures += validate_companion_service()
    failures += validate_ci_jobs()
    if failures:
        return 1
    print("validate (web client): PASS (%d modules)" % len(modules))
    return 0


if __name__ == "__main__":
    sys.exit(main())
