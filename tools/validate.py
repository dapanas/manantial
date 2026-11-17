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
     variables of that block. Allowed anywhere: transparent, currentColor, inherit and the other CSS-wide
     keywords, and color-mix() whose colors are variables or transparent;
  6. every code file of the client (js/, languages/, tools/*.py, the pages, style.css and the test world's
     scripts and theme) says its license in
     its first lines (SPDX-License-Identifier, with AGPL-3.0-or-later) and carries the copyright line of
     CREDITS.md, and each file CREDITS.md lists as derived from another project points to CREDITS.md there;
  7. the file server, tools/serve.py: byte_range against a table of Range headers; a server started on a free
     local port answers a table of request targets (what is served, what is not however it is written, what is
     refused), crafted Range and Content-Length headers, always and without raising; its connections time out.

Whatever the machine lacks is warned about and skipped: Node for step 1, the server's protocol.py for step 2.
Usage: tools/validate.py [--forbid WORD ...] [--forbid-file FILE ...] [--theme FILE ...]. Uses only the standard library.
"""
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

CLIENT = Path(__file__).resolve().parent.parent
PROTOCOL = Path(os.environ.get("TMWA_PROTOCOL_PY", "tmwa/tools/protocol.py"))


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


def theme_variables():
    """The variables block of style.css: its first rule, :root, as {name: (value, line)}."""
    rules = css_rules((CLIENT / "style.css").read_text(encoding="utf-8"))
    if not rules or rules[0][0] != ":root":
        return None
    return {p: (v, n) for p, v, n in rules[0][1] if p.startswith("--")}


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
    for theme in themes:
        for selector, declarations in css_rules(Path(theme).read_text(encoding="utf-8")):
            if selector != ":root":
                failures += 1
                print("FAIL: %s: a theme only redefines theme variables in :root; it does not style %r" % (theme, selector))
            for prop, value, line in declarations:
                if prop not in variables:
                    failures += 1
                    print("FAIL: %s:%d: %s is not a theme variable of the client (style.css)" % (theme, line, prop))
                for name in re.findall(r"var\(\s*(--[\w-]+)", value):
                    if name not in variables:
                        failures += 1
                        print("FAIL: %s:%d: var(%s) is not a theme variable of the client" % (theme, line, name))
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
    ("/config.json", 200), ("/data/sfx/a.ogg", 200), ("/js/main.js?v=1", 200),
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
    failures += validate_file_server()
    if failures:
        return 1
    print("validate (web client): PASS (%d modules)" % len(modules))
    return 0


if __name__ == "__main__":
    sys.exit(main())
