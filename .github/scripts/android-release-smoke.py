"""Exercise a fresh release APK on the CI emulator; never persist UI dumps or tokens."""

import http.client
import json
import os
import re
import secrets
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from urllib.parse import urlsplit

PACKAGE = "ph.edu.cmu.scholarity"


def adb(*args, stdin=None):
    # Neither stderr nor a CalledProcessError should reproduce typed values or UI.
    proc = subprocess.run(["adb", "-e", *args], input=stdin, capture_output=True, timeout=90)
    if proc.returncode:
        raise SystemExit(f"adb {args[0]} failed ({proc.returncode})")
    return proc.stdout


def register(email, password, name):
    origin = urlsplit(os.environ["VITE_API_URL"])
    if origin.scheme != "https" or not origin.hostname or origin.path not in ("", "/"):
        raise SystemExit("Expected the release HTTPS API origin")
    conn = http.client.HTTPSConnection(origin.hostname, origin.port, timeout=30)
    try:
        body = dict(email=email, password=password, displayName=name, role="student", consent=True)
        conn.request("POST", "/api/auth/register", json.dumps(body), {"Content-Type": "application/json"})
        status = conn.getresponse().status  # Discard registration tokens; APK must log in itself.
        if status != 201:
            raise SystemExit(f"Worker student registration failed (HTTP {status})")
    finally:
        conn.close()


def labelled(label):
    return lambda node: label in (node.get("text"), node.get("content-desc"))


def field(key):
    return lambda n: n.get("class") == "android.widget.EditText" and (
        n.get("resource-id", "").split("/")[-1] == key or
        (n.get("password") == "true") == (key == "password")
    )


def wait(stage, *selectors):
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        # Force a tty so Android writes the XML to stdout, not to shared storage.
        raw = adb("shell", "-tt", "uiautomator", "dump", "/dev/tty")
        start, end = raw.find(b"<?xml"), raw.find(b"</hierarchy>")
        if start >= 0 and end > start:
            root = ET.fromstring(raw[start:end + len(b"</hierarchy>")])
            hits = []
            for selector in selectors:
                for node in root.iter("node"):
                    if node.get("package") != PACKAGE or not selector(node):
                        continue
                    bounds = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
                    if bounds:
                        x, y, right, bottom = map(int, bounds.groups())
                        if right > x and bottom > y:
                            hits.append(((x + right) // 2, (y + bottom) // 2))
                            break
            if len(hits) == len(selectors):
                return hits
        time.sleep(1)
    raise SystemExit(f"Timed out waiting for {stage}")


def tap(stage, selector):
    (x, y), = wait(stage, selector)
    adb("shell", "input", "tap", str(x), str(y))


def enter(value):
    # Generated values use only shell-safe, adb-input-safe ASCII. Keep them out of host argv.
    if not re.fullmatch(r"[a-zA-Z0-9.@-]+", value):
        raise ValueError("Unsupported smoke input")
    adb("shell", "-T", "sh", stdin=f"input text {value}\n".encode())


def main(apk):
    run, attempt = os.environ["GITHUB_RUN_ID"], os.environ["GITHUB_RUN_ATTEMPT"]
    if not all(re.fullmatch(r"[0-9]+", n) for n in (run, attempt)):
        raise SystemExit("Expected numeric Actions run ID and attempt")
    email = f"scholarity-smoke-{run}-{attempt}@example.com"
    password = secrets.token_hex(20)
    name = f"Smoke{run}x{attempt}"

    adb("install", apk)
    try:
        adb("shell", "settings", "put", "secure", "show_ime_with_hard_keyboard", "0")
        adb("shell", "settings", "put", "secure", "autofill_service", "null")
        adb("shell", "am", "start", "-W", "-n", f"{PACKAGE}/.MainActivity")
        tap("welcome sign-in link", labelled("Sign in"))
        wait("login form", labelled("Welcome back"), field("email"), field("password"))
        register(email, password, name)
        tap("email input", field("email"))
        enter(email)
        tap("password input", field("password"))
        enter(password)
        tap("login submit", labelled("Sign in"))
        wait("authenticated student Home", labelled("View profile"), labelled(name))
        print("Signed APK reached Home as the newly registered student.")
    finally:
        adb("uninstall", PACKAGE)


if __name__ == "__main__":
    main(sys.argv[1])
