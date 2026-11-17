#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright © 2026 Daniel Pérez and contributors
"""Takes a screenshot of a page in headless Chromium, at the screen size asked for.

It is for looking at mock-ups or standalone pages from a machine that has no screen. It uses its own container, so as not to clash with the one of tools/phone_probe.py:

  tools/capture_page.py start FOLDER      starts the container; FOLDER is seen as /m
  tools/capture_page.py URL OUTPUT.png [WIDTH HEIGHT DPR] [--wait S] [--full]
                                              default 390 844 2; --full captures the page's whole height
  tools/capture_page.py stop

URL can be file:///m/file.html (a file of FOLDER) or an http address. The container is named
web-client-captures, or what the environment variable WEB_CLIENT_CAPTURE_CONTAINER says. Uses only the Python 3 standard library and the CDP client of cdp.py.
"""
import base64
import json
import os
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cdp as devtools  # noqa: E402

CONTAINER = os.environ.get("WEB_CLIENT_CAPTURE_CONTAINER") or "web-client-captures"
PORT = 9335


def main():
    args = sys.argv[1:]
    if args[:1] == ["stop"]:
        subprocess.run(["docker", "rm", "-f", CONTAINER], capture_output=True)
        return 0
    if args[:1] == ["start"] and len(args) == 2:
        subprocess.run(["docker", "rm", "-f", CONTAINER], capture_output=True)
        r = subprocess.run(["docker", "run", "-d", "--name", CONTAINER, "-p", "127.0.0.1:%d:9222" % PORT,
                            "-v", "%s:/m:ro" % Path(args[1]).resolve(), "--shm-size=1g",
                            "chromedp/headless-shell:158.0.8127.18", "--allow-file-access-from-files"],
                           capture_output=True, text=True)
        if r.returncode != 0:
            print("FAIL: the browser did not start: %s" % r.stderr.strip())
            return 1
        for _ in range(40):
            try:
                urllib.request.urlopen("http://127.0.0.1:%d/json/version" % PORT, timeout=1)
                return 0
            except OSError:
                time.sleep(0.25)
        print("FAIL: the browser did not answer")
        return 1
    wait, full, rest = 1.5, False, []
    i = 0
    while i < len(args):
        if args[i] == "--wait":
            wait, i = float(args[i + 1]), i + 2
        elif args[i] == "--full":
            full, i = True, i + 1
        else:
            rest.append(args[i])
            i += 1
    if len(rest) not in (2, 5):
        print(__doc__)
        return 1
    url, output = rest[0], rest[1]
    width, height, dpr = (int(rest[2]), int(rest[3]), float(rest[4])) if len(rest) == 5 else (390, 844, 2)
    version = json.load(urllib.request.urlopen("http://127.0.0.1:%d/json/version" % PORT, timeout=5))
    u = urllib.parse.urlparse(version["webSocketDebuggerUrl"])
    cdp = devtools.CDP(devtools.WS("ws://127.0.0.1:%d%s" % (PORT, u.path)))
    target = cdp.call("Target.createTarget", url="about:blank")["targetId"]
    cdp.session = cdp.call("Target.attachToTarget", targetId=target, flatten=True)["sessionId"]
    cdp.call("Page.enable")
    cdp.call("Emulation.setDeviceMetricsOverride", width=width, height=height, deviceScaleFactor=dpr, mobile=True)
    cdp.call("Page.navigate", url=url)
    time.sleep(wait)
    options = {"format": "png"}
    if full:
        size = cdp.call("Page.getLayoutMetrics")["cssContentSize"]
        options.update(captureBeyondViewport=True,
                       clip={"x": 0, "y": 0, "width": width, "height": size["height"], "scale": 1})
    data = cdp.call("Page.captureScreenshot", **options)["data"]
    Path(output).write_bytes(base64.b64decode(data))
    cdp.session = None
    cdp.call("Target.closeTarget", targetId=target)
    return 0


if __name__ == "__main__":
    sys.exit(main())
