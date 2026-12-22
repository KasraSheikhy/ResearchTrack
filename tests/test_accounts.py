"""Exercise the HTTP handler on a synthetic byte stream without opening a port."""
import io
import json
import tempfile
import unittest
from http.client import HTTPResponse
from pathlib import Path
from unittest.mock import patch

import server


class Stream:
    def __init__(self, data):
        self.data = data
        self.sent = bytearray()

    def makefile(self, *args):
        return io.BytesIO(self.data)

    def sendall(self, data):
        self.sent.extend(data)


def request(method, route, body="", cookie="", revision="", origin="http://localhost"):
    payload = body.encode()
    headers = f"Host: localhost\r\nOrigin: {origin}\r\nCookie: {cookie}\r\nIf-Match: {revision}\r\nContent-Length: {len(payload)}"
    stream = Stream(f"{method} {route} HTTP/1.0\r\n{headers}\r\n\r\n".encode() + payload)
    server.Handler(stream, ("localhost", 1234), None)
    response = HTTPResponse(Stream(stream.sent))
    response.begin()
    return response


class Accounts(unittest.TestCase):
    def test_account_lifecycle(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(server, "DATA", Path(directory)):
            import os
            mask = os.umask(0o077)
            try:
                server.initialize()
            finally:
                os.umask(mask)
            fields = "user=example&password=example-password"
            signup = request("POST", "/register", fields)
            self.assertEqual(signup.status, 303)
            cookie = signup.getheader("Set-Cookie").split(";")[0]
            self.assertEqual(request("GET", "/workspace").status, 401)
            self.assertIn(b'data-account="true"',request("GET","/",cookie=cookie).read())
            snapshot = request("GET", "/workspace", cookie=cookie)
            revision = snapshot.getheader("ETag")
            self.assertEqual(snapshot.read(), b"null")
            data = json.dumps(dict(version=2,applications=[],contacts=[],tasks=[]))
            self.assertEqual(request("POST", "/workspace", data,cookie,revision).status, 200)
            self.assertEqual(request("POST", "/workspace", data,cookie,revision).status, 409)
            self.assertEqual(request("POST", "/workspace", data,cookie,"1","https://elsewhere.invalid").status,403)
            other = request("POST","/register",fields.replace("user=example","user=second")).getheader("Set-Cookie").split(";")[0]
            self.assertEqual(request("GET","/workspace",cookie=other).read(),b"null")
            self.assertEqual(request("POST","/logout",cookie=cookie).status,303)
            self.assertEqual(request("GET","/workspace",cookie=cookie).status,401)
            signed_in=request("POST","/login",fields).getheader("Set-Cookie").split(";")[0]
            self.assertEqual(request("GET","/workspace",cookie=signed_in).read().decode(),data)
