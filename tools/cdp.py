#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright © 2026 Daniel Pérez and contributors
"""Minimal client of the Chromium DevTools protocol (CDP) over WebSocket, to drive a headless browser from the
test tools (phone_probe.py, capture_page.py). Uses only the standard library.
"""
import base64
import json
import os
import socket
import struct
import time
import urllib.parse

CDP_PORT = 9333          # where phone_probe.py expects the browser: docker run -p 127.0.0.1:9333:9222 …


class WS:
    """Minimal WebSocket client (RFC 6455): text, no extensions. Enough for CDP."""

    def __init__(self, url):
        u = urllib.parse.urlparse(url)
        self.s = socket.create_connection((u.hostname, u.port), timeout=10)
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall(("GET %s HTTP/1.1\r\nHost: %s:%d\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                        "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n"
                        % (u.path, u.hostname, u.port, key)).encode())
        self.buf = b""
        while b"\r\n\r\n" not in self.buf:
            self.buf += self.s.recv(4096)
        header, self.buf = self.buf.split(b"\r\n\r\n", 1)
        if b" 101 " not in header.split(b"\r\n")[0]:
            raise SystemExit("FAIL: CDP: the WebSocket was not accepted: %r" % header[:80])

    def send(self, text):
        data = text.encode()
        mask = os.urandom(4)
        n = len(data)
        if n < 126:
            head = struct.pack("!BB", 0x81, 0x80 | n)
        elif n < 65536:
            head = struct.pack("!BBH", 0x81, 0x80 | 126, n)
        else:
            head = struct.pack("!BBQ", 0x81, 0x80 | 127, n)
        self.s.sendall(head + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

    def _read(self, n, deadline):
        while len(self.buf) < n:
            self.s.settimeout(max(0.01, deadline - time.time()))
            try:
                chunk = self.s.recv(1 << 16)
            except socket.timeout:
                return None
            if not chunk:
                raise SystemExit("FAIL: CDP: Chromium closed the connection")
            self.buf += chunk
        data, self.buf = self.buf[:n], self.buf[n:]
        return data

    def receive(self, wait):
        """One complete text message, or None if none arrives within `wait` seconds."""
        deadline = time.time() + wait
        message = b""
        while True:
            saved = self.buf
            head = self._read(2, deadline)
            if head is None:
                self.buf = saved
                return None
            n = head[1] & 0x7F
            if n == 126:
                ext = self._read(2, deadline + 5)
                n = struct.unpack("!H", ext)[0]
            elif n == 127:
                ext = self._read(8, deadline + 5)
                n = struct.unpack("!Q", ext)[0]
            body = self._read(n, deadline + 30)
            if body is None:
                raise SystemExit("FAIL: CDP: message cut short")
            op = head[0] & 0x0F
            if op == 9:      # ping
                continue
            if op == 8:
                raise SystemExit("FAIL: CDP: Chromium closed the WebSocket")
            message += body
            if head[0] & 0x80:
                return message.decode("utf-8", errors="replace")


class CDP:
    def __init__(self, ws):
        self.ws = ws
        self.n = 0
        self.session = None
        self.events = []

    def send(self, method, **params):
        """Sends a call without waiting for its answer, which is left among the events."""
        self.n += 1
        message = {"id": self.n, "method": method, "params": params}
        if self.session:
            message["sessionId"] = self.session
        self.ws.send(json.dumps(message))

    def call(self, method, **params):
        self.send(method, **params)
        deadline = time.time() + 60
        while time.time() < deadline:
            raw = self.ws.receive(deadline - time.time())
            if raw is None:
                break
            m = json.loads(raw)
            if m.get("id") == self.n:
                if "error" in m:
                    raise SystemExit("FAIL: CDP: %s: %s" % (method, m["error"]))
                return m.get("result", {})
            self.events.append(m)
        raise SystemExit("FAIL: CDP: %s did not answer" % method)

    def pump(self, seconds):
        deadline = time.time() + seconds
        while time.time() < deadline:
            raw = self.ws.receive(deadline - time.time())
            if raw is not None:
                self.events.append(json.loads(raw))
        events, self.events = self.events, []
        return events
