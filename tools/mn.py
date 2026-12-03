#!/usr/bin/env python3
"""Tiny Marionette client for testing chrome scripts in a running Zen.

Usage:
  mn.py js 'return 1+1'            run JS in the browser window (chrome context)
  mn.py jsfile path.js             same, from a file
  mn.py shot out.png               screenshot of the browser window
"""

import base64
import json
import os
import socket
import sys

PORT = int(os.environ.get("MN_PORT", "2829"))


class Client:
    def __init__(self):
        self.sock = socket.create_connection(("127.0.0.1", PORT), timeout=600)
        self.buf = b""
        self.msg_id = 0
        self._read()
        self.send("WebDriver:NewSession", {"capabilities": {}})
        self.send("Marionette:SetContext", {"value": "chrome"})
        handles = self.send("WebDriver:GetWindowHandles", {})
        handles = handles if isinstance(handles, list) else handles.get("value", [])
        for h in handles:
            self.send("WebDriver:SwitchToWindow", {"handle": h})
            url = self.send("WebDriver:GetCurrentURL", {})
            url = url.get("value") if isinstance(url, dict) else url
            if url and "browser.xhtml" in url:
                break

    def _recv(self):
        data = self.sock.recv(65536)
        if not data:
            raise EOFError("Zen closed the Marionette connection")
        return data

    def _read(self):
        while b":" not in self.buf:
            self.buf += self._recv()
        length, rest = self.buf.split(b":", 1)
        length = int(length)
        while len(rest) < length:
            rest += self._recv()
        self.buf = rest[length:]
        return json.loads(rest[:length])

    def send(self, name, params):
        self.msg_id += 1
        data = json.dumps([0, self.msg_id, name, params]).encode()
        self.sock.sendall(str(len(data)).encode() + b":" + data)
        while True:
            msg = self._read()
            if msg[0] == 1 and msg[1] == self.msg_id:
                if msg[2]:
                    raise RuntimeError(json.dumps(msg[2], indent=1))
                return msg[3]

    def js(self, script, timeout=30000):
        self.send("WebDriver:SetTimeouts", {"script": timeout})
        res = self.send(
            "WebDriver:ExecuteAsyncScript",
            {
                "script": (
                    "const __done = arguments[arguments.length - 1];"
                    f"(async () => {{{script}}})()"
                    ".then(__done, e => __done('ERROR: ' + e + '\\n' + e.stack));"
                ),
                "args": [],
                "newSandbox": True,
            },
        )
        return res.get("value") if isinstance(res, dict) else res


def main():
    c = Client()
    cmd = sys.argv[1]
    if cmd == "js":
        out = c.js(sys.argv[2])
    elif cmd == "jsfile":
        out = c.js(open(sys.argv[2]).read(), timeout=int(os.environ.get("MN_TIMEOUT", "180000")))
    elif cmd == "keys":
        # mn.py keys Alt Shift s   (modifiers are held while the last key is pressed)
        names = {
            "Alt": "\ue00a",
            "Shift": "\ue008",
            "Control": "\ue009",
            "Escape": "\ue00c",
            "Enter": "\ue007",
        }
        keys = [names.get(k, k) for k in sys.argv[2:]]
        actions = [{"type": "keyDown", "value": k} for k in keys] + [
            {"type": "keyUp", "value": k} for k in reversed(keys)
        ]
        c.send(
            "WebDriver:PerformActions",
            {"actions": [{"type": "key", "id": "kbd", "actions": actions}]},
        )
        c.send("WebDriver:ReleaseActions", {})
        out = "sent"
    elif cmd == "shot":
        res = c.send("WebDriver:TakeScreenshot", {"full": False, "hash": False})
        png = res.get("value") if isinstance(res, dict) else res
        with open(sys.argv[2], "wb") as f:
            f.write(base64.b64decode(png))
        out = sys.argv[2]
    else:
        raise SystemExit(__doc__)
    print(json.dumps(out, indent=1, ensure_ascii=False) if not isinstance(out, str) else out)
    # Scripts that threw, and test runs with failed checks, fail the process.
    failed = (isinstance(out, str) and out.startswith("ERROR:")) or (
        isinstance(out, list) and any(isinstance(x, str) and x.startswith("FAIL") for x in out)
    )
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
