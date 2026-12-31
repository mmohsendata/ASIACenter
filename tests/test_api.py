"""Black-box API tests. They start the real server as a subprocess with a
temporary data directory, so they exercise exactly what Render runs.

Run:  python -m unittest discover -s tests -v
"""
import http.client
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SERVER = os.environ.get("ASIA_TEST_SERVER", str(ROOT / "backend" / "server.py"))
PASSWORD = "correct-horse-battery"


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Client:
    def __init__(self, port):
        self.port = port
        self.cookie = ""

    def request(self, method, path, body=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        hdrs = {"Cookie": self.cookie} if self.cookie else {}
        hdrs.update(headers or {})
        payload = None
        if body is not None:
            payload = json.dumps(body).encode()
            hdrs["Content-Type"] = "application/json"
        conn.request(method, path, payload, hdrs)
        resp = conn.getresponse()
        raw = resp.read()
        set_cookie = resp.getheader("Set-Cookie")
        if set_cookie:
            pair = set_cookie.split(";", 1)[0]
            self.cookie = "" if pair.endswith("=") else pair
        try:
            data = json.loads(raw) if raw and resp.getheader("Content-Type", "").startswith("application/json") else raw
        except ValueError:
            data = raw
        conn.close()
        return resp.status, data, resp

    def get(self, path, **kw):
        return self.request("GET", path, **kw)

    def post(self, path, body=None, **kw):
        return self.request("POST", path, body if body is not None else {}, **kw)


class ServerCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.port = free_port()
        env = dict(os.environ, DATA_DIR=cls.tmp.name, PORT=str(cls.port), BROWSER="true", ASIA_NO_BROWSER="1")
        env.pop("RENDER", None)
        cls.proc = subprocess.Popen([sys.executable, SERVER], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        for _ in range(100):
            try:
                socket.create_connection(("127.0.0.1", cls.port), timeout=0.2).close()
                break
            except OSError:
                time.sleep(0.1)
        else:
            raise RuntimeError("server did not start: " + cls.proc.stderr.read().decode())

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(timeout=5)
        cls.proc.stderr.close()
        cls.tmp.cleanup()

    def client(self):
        return Client(self.port)


def empty_data():
    return {"courses": [], "allocations": [], "rooms": [], "roomColors": {}, "workspace": [],
            "dailyPayments": [], "expenses": [], "owners": [], "closings": []}


class TestApi(ServerCase):
    """Tests share one server; they are ordered by name because setup is one-shot."""

    def test_01_setup_login_session(self):
        c = self.client()
        status, body, _ = c.get("/api/auth/session")
        self.assertEqual(status, 200)
        self.assertEqual(body, {"authenticated": False, "setupRequired": True})

        status, body, _ = c.post("/api/auth/setup", {"username": "admin", "password": "short"})
        self.assertEqual(status, 400)

        status, body, resp = c.post("/api/auth/setup", {"username": "admin", "password": PASSWORD})
        self.assertEqual((status, body), (200, {"ok": True}))
        cookie_header = resp.getheader("Set-Cookie")
        self.assertIn("HttpOnly", cookie_header)
        self.assertIn("SameSite=Strict", cookie_header)

        status, body, _ = c.get("/api/auth/session")
        self.assertTrue(body["authenticated"])
        self.assertEqual(body["username"], "admin")
        self.assertIn("users.manage", body["permissions"])

        # setup can only run once
        status, _, _ = self.client().post("/api/auth/setup", {"username": "evil", "password": PASSWORD * 2})
        self.assertEqual(status, 409)

        # logout invalidates the session
        c.post("/api/auth/logout")
        status, body, _ = c.get("/api/auth/session")
        self.assertFalse(body["authenticated"])

        status, _, _ = c.post("/api/auth/login", {"username": "admin", "password": "wrong-password-x"})
        self.assertEqual(status, 401)
        status, _, _ = c.post("/api/auth/login", {"username": "admin", "password": PASSWORD})
        self.assertEqual(status, 200)

    def login(self):
        c = self.client()
        status, _, _ = c.post("/api/auth/login", {"username": "admin", "password": PASSWORD})
        self.assertEqual(status, 200)
        return c

    def test_02_data_requires_auth(self):
        c = self.client()
        self.assertEqual(c.get("/api/data")[0], 401)
        self.assertEqual(c.post("/api/data", empty_data())[0], 401)
        self.assertEqual(c.get("/api/data/export")[0], 401)
        self.assertEqual(c.get("/api/admin/users")[0], 401)

    def test_03_data_roundtrip_and_validation(self):
        c = self.login()
        status, body, _ = c.get("/api/data")
        self.assertEqual(status, 200)
        self.assertEqual(body["courses"], [])

        data = empty_data()
        data["rooms"] = ["Hall A"]
        data["courses"] = [{"name": "Math", "professor": "Dr X", "fee": 100, "students": [
            {"name": "Sara", "phone": "1", "fee": 100, "paid": 0, "sessions": []}]}]
        data["allocations"] = [{"id": "a1", "courseName": "Math", "day": 0, "startTime": "10:00",
                                "endTime": "12:00", "room": "Hall A", "weekStart": "", "weekEnd": ""}]
        self.assertEqual(c.post("/api/data", data)[0], 200)
        status, body, _ = c.get("/api/data")
        self.assertEqual(body["courses"][0]["name"], "Math")

        bad = json.loads(json.dumps(data))
        bad["allocations"][0]["room"] = "Nope"
        self.assertEqual(c.post("/api/data", bad)[0], 400)
        self.assertEqual(c.post("/api/data", {"courses": "x"})[0], 400)

        # overlapping allocation in the same room/day is rejected
        overlap = json.loads(json.dumps(data))
        overlap["allocations"].append(dict(overlap["allocations"][0], id="a2", startTime="11:00", endTime="13:00"))
        self.assertEqual(c.post("/api/data", overlap)[0], 400)

        status, body, _ = c.get("/api/allocation-data")
        self.assertEqual(status, 200)
        self.assertEqual(body["courses"], [{"name": "Math", "students": [{"name": "Sara"}]}])
        self.assertEqual(set(body), {"courses", "allocations", "rooms", "roomColors"})

        alloc = {"allocations": [], "rooms": ["Hall A"], "roomColors": {}}
        self.assertEqual(c.post("/api/allocation-data", alloc)[0], 200)
        self.assertEqual(c.post("/api/allocation-data", {"allocations": []})[0], 400)

    def test_04_roles_users_and_permissions(self):
        admin = self.login()
        status, roles, _ = admin.get("/api/admin/roles")
        self.assertEqual(status, 200)
        self.assertIn("data.view", roles["permissions"])

        status, _, _ = admin.post("/api/admin/roles", {"name": "Viewer", "permissions": ["courses.read"]})
        self.assertEqual(status, 400)  # needs data.view
        status, _, _ = admin.post("/api/admin/roles", {"name": "Viewer", "permissions": ["data.view", "courses.read"]})
        self.assertEqual(status, 200)
        status, roles, _ = admin.get("/api/admin/roles")
        viewer = next(r for r in roles["roles"] if r["name"] == "Viewer")

        status, _, _ = admin.post("/api/admin/users", {"action": "save", "username": "bob", "password": "short", "roleId": viewer["id"]})
        self.assertEqual(status, 400)
        status, _, _ = admin.post("/api/admin/users", {"action": "save", "username": "bob", "password": PASSWORD, "roleId": viewer["id"]})
        self.assertEqual(status, 200)

        bob = self.client()
        self.assertEqual(bob.post("/api/auth/login", {"username": "bob", "password": PASSWORD})[0], 200)
        status, session, _ = bob.get("/api/auth/session")
        self.assertIn("courses.view", session["permissions"])
        self.assertNotIn("courses.edit", session["permissions"])
        self.assertEqual(bob.get("/api/data")[0], 200)
        self.assertEqual(bob.get("/api/admin/users")[0], 403)
        self.assertEqual(bob.get("/api/data/export")[0], 403)

        # read-only user cannot change data
        status, data, _ = bob.get("/api/data")
        data["courses"].append({"name": "Physics", "professor": "P", "fee": 1, "students": []})
        status, body, _ = bob.post("/api/data", data)
        self.assertEqual(status, 403)
        self.assertIn("courses.manage", body["permissions"])

        # deactivated users lose access immediately
        admin.post("/api/admin/users", {"action": "save", "username": "bob", "roleId": viewer["id"], "active": False})
        self.assertEqual(bob.get("/api/data")[0], 401)

        # role in use cannot be deleted; own account cannot be deleted
        self.assertEqual(admin.post("/api/admin/roles", {"action": "delete", "id": viewer["id"]})[0], 409)
        self.assertEqual(admin.post("/api/admin/users", {"action": "delete", "username": "admin"})[0], 400)
        self.assertEqual(admin.post("/api/admin/users", {"action": "delete", "username": "bob"})[0], 200)
        self.assertEqual(admin.post("/api/admin/roles", {"action": "delete", "id": viewer["id"]})[0], 200)

    def test_05_backup_export_restore(self):
        c = self.login()
        status, backup, _ = c.get("/api/data/export")
        self.assertEqual(status, 200)
        self.assertEqual(backup["format"], "asia-center-backup")
        self.assertIn("admin", backup["accounts"]["users"])

        status, _, _ = c.post("/api/data/restore", {"format": "asia-center-backup", "version": 2, "data": {}})
        self.assertEqual(status, 400)
        status, _, _ = c.post("/api/data/restore", backup)
        self.assertEqual(status, 200)
        # full restore clears all sessions
        self.assertEqual(c.get("/api/data")[0], 401)

    def test_06_cross_origin_post_rejected(self):
        c = self.login()
        status, _, _ = c.post("/api/data", empty_data(), headers={"Origin": "https://evil.example"})
        self.assertEqual(status, 403)

    def test_07_static_files(self):
        c = self.client()
        status, body, resp = c.get("/")
        self.assertEqual(status, 200)
        self.assertIn(b"<html", body)
        self.assertEqual(resp.getheader("Cache-Control"), "no-cache, must-revalidate")
        self.assertEqual(c.get("/css/style.css")[0], 200)
        self.assertEqual(c.get("/definitely-missing")[0], 404)
        # path traversal must never leak files outside the frontend dir
        self.assertIn(c.get("/..%2f..%2fbackend%2fserver.py")[0], (301, 400, 403, 404))
        self.assertEqual(c.get("/../backend/server.py")[0] in (200,), False)
        # the database is never served
        self.assertEqual(c.get("/database/users.json")[0], 404)

    def test_08_malformed_requests(self):
        c = self.login()
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        conn.request("POST", "/api/data", b"{not json", {"Cookie": c.cookie, "Content-Type": "application/json"})
        self.assertEqual(conn.getresponse().status, 400)
        conn.close()

    def test_09_login_is_throttled_per_client(self):
        attacker = {"X-Forwarded-For": "203.0.113.50"}
        c = self.client()
        for _ in range(8):
            self.assertEqual(c.post("/api/auth/login", {"username": "admin", "password": "nope-nope-nope"}, headers=attacker)[0], 401)
        # even the right password is refused once the limit is hit
        self.assertEqual(c.post("/api/auth/login", {"username": "admin", "password": PASSWORD}, headers=attacker)[0], 429)
        # other clients are unaffected
        other = {"X-Forwarded-For": "203.0.113.51"}
        self.assertEqual(self.client().post("/api/auth/login", {"username": "admin", "password": PASSWORD}, headers=other)[0], 200)

    def test_10_security_headers(self):
        _, _, resp = self.client().get("/")
        self.assertEqual(resp.getheader("X-Content-Type-Options"), "nosniff")
        self.assertEqual(resp.getheader("X-Frame-Options"), "DENY")
        self.assertIn("frame-ancestors 'none'", resp.getheader("Content-Security-Policy"))
        _, _, api = self.client().get("/api/auth/session")
        self.assertEqual(api.getheader("X-Content-Type-Options"), "nosniff")
        self.assertEqual(api.getheader("Cache-Control"), "no-store")

    def test_11_diagnostics_and_self_hosted_assets(self):
        c = self.client()
        status, body, _ = c.get("/api/diag")
        self.assertEqual((status, body["ok"], body["cookieReceived"]), (200, True, False))
        c.get("/api/diag/cookie")
        self.assertTrue(c.get("/api/diag")[1]["cookieReceived"])
        self.assertEqual(c.post("/api/diag/echo", {})[0], 200)
        self.assertEqual(c.get("/diagnostics.html")[0], 200)
        # no third-party hosts: fonts and icons are served by us
        for path in ("/vendor/fonts/cairo.css", "/vendor/fontawesome/css/all.min.css",
                     "/vendor/fontawesome/webfonts/fa-solid-900.woff2", "/js/modules/main.js", "/css/theme.css"):
            self.assertEqual(c.get(path)[0], 200, path)
        # every url() inside the vendored stylesheets must resolve (catches broken relative paths)
        import re, posixpath
        for css_path in ("/vendor/fonts/cairo.css", "/vendor/fontawesome/css/all.min.css"):
            css = c.get(css_path)[1].decode()
            for ref in set(re.findall(r"url\(['\"]?([^)'\"?#]+)", css)):
                if ref.startswith("data:"):
                    continue
                target = ref if ref.startswith("/") else posixpath.normpath(posixpath.join(posixpath.dirname(css_path), ref))
                self.assertEqual(c.get(target)[0], 200, f"{css_path} -> {target}")
        _, page, _ = c.get("/")
        self.assertNotIn(b"googleapis", page)
        self.assertNotIn(b"cdnjs", page)

    def test_12_origin_behind_proxy(self):
        c = self.login()
        # a proxy that rewrites Host but forwards the public one is accepted...
        headers = {"Origin": "https://asia.example.com", "X-Forwarded-Host": "asia.example.com"}
        self.assertEqual(c.post("/api/diag/echo", {}, headers=headers)[0], 200)
        # ...while a genuinely foreign origin is still rejected
        self.assertEqual(c.post("/api/diag/echo", {}, headers={"Origin": "https://evil.example"})[0], 403)


if __name__ == "__main__":
    unittest.main()
