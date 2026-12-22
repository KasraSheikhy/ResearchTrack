"""Optional local account server. Set RESEARCHTRACK_DATA to relocate account data."""
from contextlib import closing
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import time
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from mimetypes import guess_type
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = Path(os.getenv("RESEARCHTRACK_DATA", Path.home() / ".researchtrack"))
ASSETS = {"index.html", "app.js", "advisor.js", "workrooms.js", "google.js", "styles.css",
          "workrooms.css", "data/opportunities.js", "data/opportunities.json", "data/changes.json"}
LOGIN = """<!doctype html><meta name="viewport" content="width=device-width"><title>ResearchTrack account</title>
<link rel="stylesheet" href="/styles.css"><main class="panel panel-body" style="max-width:28rem;margin:10vh auto">
<h1>ResearchTrack</h1><form class="stack" method="post"><label>Username<input class="input" name="user" required maxlength="80"></label>
<label>Password<input class="input" type="password" name="password" required></label>
<button class="btn btn-accent" formaction="/login">Sign in</button><button class="btn" formaction="/register">Create account</button></form></main>"""


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, data=b"", kind="text/plain", **headers):
        self.send_response(status)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        for key, value in headers.items():
            self.send_header(key, value)
        self.end_headers()
        self.wfile.write(data)

    def token(self):
        cookie = SimpleCookie()
        cookie.load(self.headers.get("Cookie", ""))
        return hashlib.sha256(cookie["rt"].value.encode()).digest() if "rt" in cookie else b""

    def account(self, db):
        return db.execute("SELECT user FROM sessions WHERE token=? AND expires>?",
                          (self.token(), time.time())).fetchone()

    def do_GET(self):
        route = self.path.split("?")[0].strip("/")
        if route == "styles.css":
            return self.reply(200, (ROOT / route).read_bytes(), "text/css")
        with closing(sqlite3.connect(DATA / "accounts.db")) as db, db:
            user = self.account(db)
            if not user:
                return self.reply(200, LOGIN.encode(), "text/html") if not route else self.reply(401)
            if route in ("", "index.html"):
                html = (ROOT / "index.html").read_text().replace('<html lang="en">','<html lang="en" data-account="true">')
                html = html.replace("Your private application data stays in your browser", "Account workspace").replace("browser localStorage", "account storage")
                html = html.replace('<div class="side-foot">','<form method="post" action="/logout"><button class="btn">Sign out</button></form><div class="side-foot">')
                return self.reply(200, html.encode(), "text/html")
            if route == "workspace":
                body, revision = db.execute("SELECT workspace,hex(salt)||'.'||revision FROM users WHERE name=?", user).fetchone()
                return self.reply(200, body.encode(), "application/json", ETag=str(revision))
        if route in ASSETS:
            return self.reply(200, (ROOT / route).read_bytes(), guess_type(route)[0] or "application/octet-stream")
        self.reply(404)

    def do_POST(self):
        from urllib.parse import parse_qs, urlsplit
        origin = urlsplit(self.headers.get("Origin", ""))
        if origin.netloc != self.headers.get("Host") or origin.scheme not in ("http", "https"):
            return self.reply(403)
        size = int(self.headers.get("Content-Length", 0))
        if size < 0 or size > (8_000_000 if self.path == "/workspace" else 4096):
            return self.reply(413)
        body = self.rfile.read(size)
        with closing(sqlite3.connect(DATA / "accounts.db")) as db, db:
            if self.path == "/workspace":
                user = self.account(db)
                if not user:
                    return self.reply(401)
                try:
                    obj = json.loads(body)
                    if obj["version"] != 2 or not all(isinstance(obj[k], list) for k in ("applications","tasks","contacts")):
                        raise ValueError()
                except (ValueError, TypeError, KeyError):
                    return self.reply(400)
                updated = db.execute("UPDATE users SET workspace=?,revision=revision+1 WHERE name=? AND (hex(salt)||'.'||revision)=?",
                                     (body.decode(), user[0], self.headers.get("If-Match")))
                if not updated.rowcount:
                    return self.reply(409)
                tag = db.execute("SELECT hex(salt)||'.'||revision FROM users WHERE name=?", user).fetchone()[0]
                db.commit()
                return self.reply(200, ETag=tag)
            cookie = "; HttpOnly; Path=/; SameSite=Strict" + ("; Secure" if origin.scheme == "https" else "")
            if self.path == "/logout":
                db.execute("DELETE FROM sessions WHERE token=?", (self.token(),))
                return self.reply(303, Location="/", **{"Set-Cookie": "rt=; Max-Age=0" + cookie})
            if self.path not in ("/register", "/login"):
                return self.reply(404)
            fields = parse_qs(body.decode())
            name = fields.get("user", [""])[0].strip().casefold()
            password = fields.get("password", [""])[0].encode()
            if not name or len(name)>80 or len(password)<10:
                return self.reply(400, b"Use a username and a password of at least 10 characters. Go back to retry.")
            row = db.execute("SELECT salt,hash FROM users WHERE name=?", (name,)).fetchone()
            salt = row[0] if row else secrets.token_bytes(16)
            digest = hashlib.scrypt(password, salt=salt, n=16384, r=8, p=1)
            if self.path == "/register":
                try:
                    db.execute("INSERT INTO users VALUES(?,?,?,'null',0)", (name,salt,digest))
                except sqlite3.IntegrityError:
                    return self.reply(409, b"Username unavailable.")
            elif not row or not hmac.compare_digest(digest,row[1]):
                return self.reply(401, b"Invalid credentials. Go back to retry.")
            token = secrets.token_urlsafe(32)
            db.execute("DELETE FROM sessions WHERE expires<=?", (time.time(),))
            db.execute("INSERT INTO sessions VALUES(?,?,?)", (hashlib.sha256(token.encode()).digest(),name,time.time()+43200))
            db.commit()
            self.reply(303, Location="/", **{"Set-Cookie": "rt="+token+cookie})


def initialize():
    os.umask(0o077)
    DATA.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(DATA / "accounts.db")) as db, db:
        db.executescript("""CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY,salt BLOB,hash BLOB,workspace TEXT,revision INTEGER);
        CREATE TABLE IF NOT EXISTS sessions(token BLOB PRIMARY KEY,user TEXT,expires REAL);""")


if __name__ == "__main__":
    initialize()
    ThreadingHTTPServer(("127.0.0.1", int(os.getenv("PORT","8000"))), Handler).serve_forever()
