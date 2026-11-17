#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright © 2026 Daniel Pérez and contributors
"""Explores the web client as if it were a touch phone: keeps the page open in headless Chromium with a phone
screen, touches and an iPhone user agent, and takes single orders (tap, screenshot, evaluate JavaScript). It is
an exploration tool, not a test with a verdict: it is used to see in screenshots what happens on a tap. It does
not replace a phone: the engine is Chrome's and there is no on-screen keyboard to show.

Needs the browser up (see docs/testing.md, "Testing without a device") and the game server.

Usage:
  tools/phone_probe.py serve URL [WIDTH HEIGHT DPR]   (keeps running; default 390 844 3)
  tools/phone_probe.py tap X Y [MS]                   X and Y in CSS pixels
  tools/phone_probe.py screenshot PATH.png
  tools/phone_probe.py js EXPRESSION
  tools/phone_probe.py console [N]
  tools/phone_probe.py quit

Uses only the Python 3 standard library and the CDP client of cdp.py.
"""
import base64
import json
import os
import socket
import sys
import time
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cdp as devtools  # noqa: E402

ORDER_PORT = 9334
UA = ("Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) "
      "Version/18.5 Mobile/15E148 Safari/604.1")


def serve(url, width, height, dpr):
    version = json.load(urllib.request.urlopen("http://127.0.0.1:%d/json/version" % devtools.CDP_PORT, timeout=5))
    u = urllib.parse.urlparse(version["webSocketDebuggerUrl"])
    cdp = devtools.CDP(devtools.WS("ws://127.0.0.1:%d%s" % (devtools.CDP_PORT, u.path)))
    target = cdp.call("Target.createTarget", url="about:blank")["targetId"]
    cdp.session = cdp.call("Target.attachToTarget", targetId=target, flatten=True)["sessionId"]
    for domain in ("Page", "Runtime", "Log", "Network"):
        cdp.call(domain + ".enable")
    cdp.call("Emulation.setDeviceMetricsOverride", width=width, height=height, deviceScaleFactor=dpr, mobile=True)
    cdp.call("Emulation.setTouchEmulationEnabled", enabled=True, maxTouchPoints=5)
    cdp.call("Emulation.setEmitTouchEventsForMouse", enabled=False)
    cdp.call("Emulation.setUserAgentOverride", userAgent=UA, platform="iPhone")
    cdp.call("Page.navigate", url=url)

    console, sockets = [], []

    def digest(events):
        for e in events:
            m, p = e.get("method"), e.get("params", {})
            if m == "Runtime.consoleAPICalled":
                console.append(" ".join(str(a.get("value", a.get("description", ""))) for a in p.get("args", [])))
            elif m == "Runtime.exceptionThrown":
                console.append("EXCEPTION " + json.dumps(p.get("exceptionDetails", {}))[:300])
            elif m == "Network.webSocketCreated":
                sockets.append(p["url"])
                console.append("WEBSOCKET " + p["url"])

    srv = socket.socket()
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind(("127.0.0.1", ORDER_PORT))
    srv.listen(1)
    srv.settimeout(0.5)
    while True:
        digest(cdp.pump(0.2))
        try:
            c, _ = srv.accept()
        except socket.timeout:
            continue
        c.settimeout(30)
        order = json.loads(c.makefile().readline())
        o = order["o"]
        r = {"ok": True}
        try:
            if o == "tap":
                point = [{"x": order["x"], "y": order["y"], "id": 1, "radiusX": 8, "radiusY": 8, "force": 1}]
                cdp.call("Input.dispatchTouchEvent", type="touchStart", touchPoints=point)
                digest(cdp.pump(order.get("ms", 80) / 1000.0))
                cdp.call("Input.dispatchTouchEvent", type="touchEnd", touchPoints=[])
            elif o == "screenshot":
                data = cdp.call("Page.captureScreenshot", format="png")["data"]
                open(order["path"], "wb").write(base64.b64decode(data))
            elif o == "js":
                r["v"] = cdp.call("Runtime.evaluate", returnByValue=True, awaitPromise=True,
                                  expression=order["e"])["result"].get("value")
            elif o == "console":
                r["v"] = console[-order.get("n", 40):]
                r["sockets"] = sockets
            elif o == "type":
                cdp.call("Input.insertText", text=order["t"])
            elif o == "quit":
                c.sendall((json.dumps(r) + "\n").encode())
                break
        except SystemExit as e:
            r = {"ok": False, "error": str(e)}
        c.sendall((json.dumps(r, ensure_ascii=False) + "\n").encode())
        c.close()


def send_order(a):
    o = {"o": a[0]}
    if a[0] == "tap":
        o.update(x=float(a[1]), y=float(a[2]), ms=int(a[3]) if len(a) > 3 else 80)
    elif a[0] == "screenshot":
        o["path"] = os.path.abspath(a[1])
    elif a[0] == "js":
        o["e"] = a[1]
    elif a[0] == "console":
        o["n"] = int(a[1]) if len(a) > 1 else 40
    c = socket.socket()
    c.connect(("127.0.0.1", ORDER_PORT))
    c.sendall((json.dumps(o) + "\n").encode())
    r = json.loads(c.makefile().readline())
    if isinstance(r.get("v"), list):
        print("\n".join(str(x) for x in r["v"]))
    else:
        print(json.dumps(r, ensure_ascii=False))
    return 0 if r.get("ok") else 1


if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] not in ("serve", "tap", "screenshot", "js", "console", "quit"):
        raise SystemExit(__doc__)
    if sys.argv[1] == "serve":
        dims = sys.argv[3:6] + ["390", "844", "3"][len(sys.argv[3:6]):]
        serve(sys.argv[2], int(dims[0]), int(dims[1]), float(dims[2]))
    else:
        sys.exit(send_order(sys.argv[1:]))
