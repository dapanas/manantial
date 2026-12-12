#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright © 2026 Daniel Pérez and contributors
"""The test world's companion service: a tiny HTTP server with one companion page, for the smoke test.

The file server hands the requests under /companion/ on to it (tools/serve.py --companion
/companion/=127.0.0.1:PORT), and the test world's game file declares that companion prefix. The Clerk's companion
link opens its page in the client's companion panel.

  GET  /companion/page.html   the page. Its script tells this service what it could reach from inside the
                              companion panel (its address's query and fragment; the storage, the cookies and
                              the page around it, each read or refused; whether it is framed) with a POST to /companion/report, and
                              writes the same on the page
  POST /companion/report      keeps what was sent (at most 4 KiB), with the request's headers as they arrived
  GET  /companion/report      {"reports": [{"body": ..., "headers": {...}}, ...]}: the last ones kept, oldest
                              first, for the smoke test to read through the file server
  POST /companion/reset       forgets them
  POST /companion/echo        answers with the form's fields as text (the page's own form, to try by hand)
  GET  /companion/large       3 MiB of text: more than the file server hands back
  GET  /companion/moved       a redirect out of the companion prefix (to /config.json)
  GET  /companion/left        keeps a report whose body is "left": where the page tries to take its frame when
                              asked to leave, through another name of the same machine

The page does more when its address asks: with ?leave=ADDRESS it tries to take its frame to that address once
it has reported; with ?ancestors=self it is served with "Content-Security-Policy: frame-ancestors 'self'", the
one a companion page may have; with ?close it asks the companion panel to close ({type: "companion-close"} posted to the page
around it), as it does on Escape and from its "Close" button.

It knows nothing of the game and keeps nothing on disk. It listens on this machine only.

Usage: test-world/companion.py [--port 8096]
Uses only the Python 3 standard library.
"""
import argparse
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

KEPT = 20                 # reports kept
BODY_LIMIT = 4096         # bytes of a report or a form

PAGE = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Test companion page</title>
<style>
  body { margin: 16px; font: 16px/1.4 system-ui, sans-serif; color: #222; background: #f6f1e4; }
  h1 { font-size: 20px; }
  dt { font-weight: 600; }
  dd { margin: 0 0 8px; overflow-wrap: anywhere; }
  input, button { font: inherit; padding: 8px; }
</style>
</head>
<body>
<h1>Test companion page</h1>
<p>A page of the test world, shown inside the client's companion panel.</p>
<dl id="seen"></dl>
<form method="post" action="/companion/echo">
  <label>A line <input name="line" maxlength="80"></label>
  <button>Send</button>
</form>
<p><button id="close" type="button">Close</button></p>
<script>
  // What the page reaches from where it is shown: each read, or the error that refused it.
  const tried = (read) => { try { return 'read: ' + String(read()); } catch (error) { return 'refused: ' + error.name; } };
  const report = {
    query: location.search,
    fragment: location.hash,
    referrer: document.referrer,
    origin: String(self.origin),
    storage: tried(() => localStorage.length),
    sessionStorage: tried(() => sessionStorage.length),
    cookies: tried(() => document.cookie),
    parent: tried(() => parent.document.title),
    top: tried(() => top.localStorage.length),
    framed: parent !== self,
  };
  const seen = document.getElementById('seen');
  for (const [name, value] of Object.entries(report)) {
    const term = document.createElement('dt'), told = document.createElement('dd');
    term.textContent = name;
    told.textContent = String(value);
    seen.append(term, told);
  }
  // The one thing the page may tell the client: that its panel can close.
  const close = () => parent.postMessage({ type: 'companion-close' }, '*');
  document.getElementById('close').addEventListener('click', close);
  addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
  const asked = new URLSearchParams(location.search);
  fetch('/companion/report', { method: 'POST', mode: 'no-cors', body: JSON.stringify(report) }).catch(() => {}).then(() => {
    if (asked.has('close')) close();
    if (asked.get('leave')) location.href = asked.get('leave');
  });
</script>
</body>
</html>
""".encode()


class Handler(BaseHTTPRequestHandler):
    server_version = "TestCompanion/0"
    timeout = 30

    def _keep(self, body):
        with self.server.lock:
            self.server.reports.append({"body": body, "path": self.path,
                                        "headers": {name.lower(): value for name, value in self.headers.items()}})
            del self.server.reports[:-KEPT]

    def _answer(self, status, body=b"", kind="text/plain; charset=utf-8", location=None, policy=None):
        self.send_response(status)
        if policy:
            self.send_header("Content-Security-Policy", policy)
        if location:
            self.send_header("Location", location)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        # A cookie the file server must not hand back to the browser.
        self.send_header("Set-Cookie", "companion-test=1; Path=/")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/companion/page.html":
            # ?ancestors=self: with a policy of its own that lets the client's address show it.
            self._answer(200, PAGE, "text/html; charset=utf-8",
                         policy="frame-ancestors 'self'" if "ancestors=self" in self.path else None)
        elif path == "/companion/report":
            with self.server.lock:
                body = json.dumps({"reports": self.server.reports}).encode()
            self._answer(200, body, "application/json")
        elif path == "/companion/large":
            self._answer(200, b"x" * (3 * 1024 * 1024))
        elif path == "/companion/moved":
            self._answer(302, location="/config.json")
        elif path == "/companion/left":
            self._keep("left")
            self._answer(200, b"left\n")
        else:
            self._answer(404, b"no such page\n")

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        try:
            length = int(self.headers.get("Content-Length") or "0")
        except ValueError:
            length = -1
        if not 0 <= length <= BODY_LIMIT:
            self._answer(413)
            return
        body = self.rfile.read(length).decode("utf-8", "replace")
        if path == "/companion/report":
            self._keep(body)
            self._answer(204)
        elif path == "/companion/reset":
            with self.server.lock:
                self.server.reports.clear()
            self._answer(204)
        elif path == "/companion/echo":
            self._answer(200, ("Received: %s\n" % body).encode())
        else:
            self._answer(404, b"no such page\n")

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def log_message(self, format, *args):
        pass


def build_server(port):
    """The service on that port of this machine (0: a free one), ready to serve_forever()."""
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.reports = []
    server.lock = threading.Lock()
    return server


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--port", type=int, default=8096)
    args = ap.parse_args()
    server = build_server(args.port)
    print("test companion service on 127.0.0.1 port %d" % args.port, flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
