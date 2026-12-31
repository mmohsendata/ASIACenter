"""Change log, soft delete, restore and overwrite protection."""
import copy
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_api import PASSWORD, Client, ServerCase, empty_data  # noqa: E402


def sample():
    data = empty_data()
    data["rooms"] = ["Hall A"]
    data["roomColors"] = {"Hall A": "#2563eb"}
    data["courses"] = [
        {"name": "Math", "professor": "X", "fee": 100, "students": [
            {"name": "Sara", "phone": "1", "fee": 100, "paid": 50, "sessions": [
                {"date": "2026-01-01", "present": True, "paid50": True, "paid50Method": "cash"}]},
            {"name": "Omar", "phone": "2", "fee": 100, "paid": 0, "sessions": []}]},
        {"name": "Physics", "professor": "Y", "fee": 200, "students": []},
    ]
    data["expenses"] = [{"date": "2026-01-01", "name": "Rent", "amount": 10, "type": "x"}]
    return data


class TestTracking(ServerCase):
    def login(self, user="admin"):
        c = self.client()
        self.assertEqual(c.post("/api/auth/login", {"username": user, "password": PASSWORD})[0], 200)
        return c

    def fetch(self, c):
        status, data, resp = c.get("/api/data")
        self.assertEqual(status, 200)
        return data, resp.getheader("X-Data-Version")

    def save(self, c, data, version=None):
        headers = {"If-Match": str(version)} if version is not None else {}
        status, body, resp = c.post("/api/data", data, headers=headers)
        return status, body, resp.getheader("X-Data-Version")

    def audit(self, c, **q):
        qs = "&".join(f"{k}={v}" for k, v in q.items())
        return c.get("/api/audit?" + qs)[1]

    def test_01_setup_and_ids_assigned(self):
        c = self.client()
        c.post("/api/auth/setup", {"username": "admin", "password": PASSWORD})
        data, version = self.fetch(c)
        self.assertEqual(self.save(c, sample(), version)[0], 200)
        data, _ = self.fetch(c)
        self.assertTrue(all(x["id"] for x in data["courses"]))
        self.assertTrue(all(s["id"] for s in data["courses"][0]["students"]))
        self.assertTrue(data["expenses"][0]["id"])

    def test_02_edit_is_logged_with_before_and_after(self):
        c = self.login()
        data, version = self.fetch(c)
        data["courses"][0]["students"][1]["paid"] = 75
        data["courses"][0]["students"][1]["name"] = "Omar K"
        self.assertEqual(self.save(c, data, version)[0], 200)
        entries = self.audit(c, entity="student", action="update")["entries"]
        change = entries[0]
        self.assertEqual((change["user"], change["label"], change["context"]), ("admin", "Omar K", "Math"))
        fields = {x["field"]: (x["from"], x["to"]) for x in change["changes"]}
        self.assertEqual(fields["paid"], (0, 75))
        self.assertEqual(fields["name"], ("Omar", "Omar K"))  # a rename is an update, not delete+create

    def test_03_delete_is_soft_and_restorable(self):
        c = self.login()
        data, version = self.fetch(c)
        data["expenses"] = []
        data["courses"][0]["students"].pop(0)  # Sara (has attendance + paid session)
        self.assertEqual(self.save(c, data, version)[0], 200)

        live, _ = self.fetch(c)
        self.assertEqual(live["expenses"], [])
        trash = c.get("/api/trash")[1]["items"]
        kinds = {(t["entity"], t["label"]) for t in trash}
        self.assertIn(("expense", "Rent"), kinds)
        self.assertIn(("student", "Sara"), kinds)
        self.assertNotIn("payload", trash[0])  # list endpoint is metadata only
        self.assertTrue(self.audit(c, action="delete")["total"] >= 2)

        for item in trash:
            if (item["entity"], item["label"]) in {("expense", "Rent"), ("student", "Sara")}:
                status, body, _ = c.post("/api/trash/restore", {"id": item["id"]})
                self.assertEqual(status, 200, body)
        live, _ = self.fetch(c)
        self.assertEqual(live["expenses"][0]["name"], "Rent")
        sara = next(s for s in live["courses"][0]["students"] if s["name"] == "Sara")
        self.assertEqual(sara["paid"], 50)  # money and attendance come back intact
        self.assertEqual(len(sara["sessions"]), 1)
        # restoring twice is refused, and the restore itself is logged
        again = next(t for t in c.get("/api/trash")[1]["items"] if t["label"] == "Sara")
        self.assertEqual(c.post("/api/trash/restore", {"id": again["id"]})[0], 409)
        self.assertTrue(self.audit(c, action="restore")["total"] >= 2)

    def test_04_restore_student_needs_its_course(self):
        c = self.login()
        data, version = self.fetch(c)
        omar_course = data["courses"][0]
        data["courses"] = [x for x in data["courses"] if x["name"] != "Math"]
        self.assertEqual(self.save(c, data, version)[0], 200)
        trash = c.get("/api/trash")[1]["items"]
        course = next(t for t in trash if t["entity"] == "course" and t["label"] == "Math" and not t.get("restoredAt"))
        self.assertEqual(c.post("/api/trash/restore", {"id": course["id"]})[0], 200)
        live, _ = self.fetch(c)
        restored = next(x for x in live["courses"] if x["name"] == "Math")
        self.assertEqual(len(restored["students"]), len(omar_course["students"]))

    def test_05_stale_save_is_rejected_not_silently_overwritten(self):
        a, b = self.login(), self.login()
        data_a, version_a = self.fetch(a)
        data_b, version_b = self.fetch(b)
        data_a["expenses"].append({"date": "2026-02-01", "name": "A", "amount": 1, "type": "x"})
        self.assertEqual(self.save(a, data_a, version_a)[0], 200)
        data_b["expenses"].append({"date": "2026-02-01", "name": "B", "amount": 1, "type": "x"})
        status, body, _ = self.save(b, data_b, version_b)
        self.assertEqual((status, body["code"]), (409, "conflict"))
        live, _ = self.fetch(a)
        self.assertIn("A", [e["name"] for e in live["expenses"]])
        self.assertNotIn("B", [e["name"] for e in live["expenses"]])
        # a page that doesn't send a version (older cached JS) still works
        self.assertEqual(self.save(b, live)[0], 200)

    def test_06_users_and_roles_are_soft_deleted(self):
        c = self.login()
        roles = c.get("/api/admin/roles")[1]["roles"]
        c.post("/api/admin/roles", {"name": "Temp", "permissions": ["data.view"]})
        role = next(r for r in c.get("/api/admin/roles")[1]["roles"] if r["name"] == "Temp")
        c.post("/api/admin/users", {"action": "save", "username": "temp", "password": PASSWORD, "roleId": role["id"]})
        self.assertEqual(c.post("/api/admin/users", {"action": "delete", "username": "temp"})[0], 200)
        self.assertNotIn("temp", [u["username"] for u in c.get("/api/admin/users")[1]["users"]])
        self.assertEqual(self.client().post("/api/auth/login", {"username": "temp", "password": PASSWORD})[0], 401)
        # the name can't be silently re-used; it must be restored from the trash
        self.assertEqual(c.post("/api/admin/users", {"action": "save", "username": "temp", "password": PASSWORD,
                                                      "roleId": role["id"]})[0], 409)
        items = c.get("/api/trash")[1]["items"]
        item = next(t for t in items if t["entity"] == "user" and t["label"] == "temp")
        self.assertEqual(c.post("/api/trash/restore", {"id": item["id"]})[0], 200)
        self.assertEqual(self.client().post("/api/auth/login", {"username": "temp", "password": PASSWORD})[0], 200)
        self.assertEqual(len(roles) + 1, len(c.get("/api/admin/roles")[1]["roles"]))

    def test_07_auth_and_admin_events_logged_and_visible_only_to_admins(self):
        c = self.login()
        self.client().post("/api/auth/login", {"username": "admin", "password": "wrong-wrong-wrong"})
        actions = {(e["entity"], e["action"]) for e in self.audit(c, limit=500)["entries"]}
        self.assertIn(("auth", "login"), actions)
        self.assertIn(("auth", "login_failed"), actions)
        self.assertIn(("user", "create"), actions)
        # a plain data user cannot read the log
        viewer = self.client()
        roles = c.get("/api/admin/roles")[1]["roles"]
        c.post("/api/admin/roles", {"name": "Plain", "permissions": ["data.view", "expenses.read"]})
        plain = next(r for r in c.get("/api/admin/roles")[1]["roles"] if r["name"] == "Plain")
        c.post("/api/admin/users", {"action": "save", "username": "plain", "password": PASSWORD, "roleId": plain["id"]})
        viewer.post("/api/auth/login", {"username": "plain", "password": PASSWORD})
        self.assertEqual(viewer.get("/api/audit")[0], 403)
        self.assertEqual(viewer.get("/api/trash")[0], 200)  # but can see trash

    def test_08_restore_respects_permissions(self):
        admin = self.login()
        data, version = self.fetch(admin)
        data["expenses"] = []
        self.save(admin, data, version)
        item = next(t for t in admin.get("/api/trash")[1]["items"] if t["entity"] == "expense" and not t.get("restoredAt"))
        plain = self.login("plain")
        self.assertEqual(plain.post("/api/trash/restore", {"id": item["id"]})[0], 403)

    def test_08b_non_admin_can_delete_with_delete_permissions(self):
        """Record ids must not make ordinary deletions look like admin-only changes."""
        admin = self.login()
        perms = ["data.view", "courses.delete", "students.delete", "attendance.delete", "payments.delete"]
        admin.post("/api/admin/roles", {"name": "Cleaner", "permissions": perms})
        role = next(r for r in admin.get("/api/admin/roles")[1]["roles"] if r["name"] == "Cleaner")
        admin.post("/api/admin/users", {"action": "save", "username": "cleaner", "password": PASSWORD, "roleId": role["id"]})
        data, version = self.fetch(admin)
        data["courses"].append({"name": "Chem", "professor": "Z", "fee": 1, "students": []})
        data["courses"].insert(0, {"name": "Bio", "professor": "Z", "fee": 1, "students": []})
        self.assertEqual(self.save(admin, data, version)[0], 200)
        cleaner = self.login("cleaner")
        data, version = self.fetch(cleaner)
        data["courses"] = [c for c in data["courses"] if c["name"] != "Bio"]  # deletes the FIRST course
        status, body, _ = self.save(cleaner, data, version)
        self.assertEqual(status, 200, body)

    def test_08c_student_move_and_room_rename_are_updates_not_deletes(self):
        c = self.login()
        data, version = self.fetch(c)
        math = next(x for x in data["courses"] if x["name"] == "Math")
        physics = next(x for x in data["courses"] if x["name"] == "Physics")
        student = math["students"].pop(0)
        physics["students"].append(student)
        self.assertEqual(self.save(c, data, version)[0], 200)
        moved = self.audit(c, entity="student", q="course")["entries"][0]
        self.assertEqual((moved["action"], moved["changes"][0]["field"]), ("update", "course"))
        self.assertEqual((moved["changes"][0]["from"], moved["changes"][0]["to"]), ("Math", "Physics"))
        trash = c.get("/api/trash")[1]["items"]
        self.assertFalse([t for t in trash if t["entity"] == "student" and t["label"] == student["name"]
                          and not t.get("restoredAt") and t["context"] == "Math" and t["deletedAt"] >= moved["ts"]])
        # renaming a room (allocations follow) is one update, no trash entry
        data, version = self.fetch(c)
        data["allocations"].append({"id": "r1", "courseName": "Math", "day": 1, "startTime": "10:00",
                                    "endTime": "11:00", "room": "Hall A", "weekStart": "", "weekEnd": ""})
        self.assertEqual(self.save(c, data, version)[0], 200)
        data, version = self.fetch(c)
        data["rooms"] = ["Main Hall"]
        data["roomColors"] = {"Main Hall": "#2563eb"}
        for slot in data["allocations"]:
            slot["room"] = "Main Hall"
        self.assertEqual(self.save(c, data, version)[0], 200)
        entry = self.audit(c, entity="room", action="update")["entries"][0]
        self.assertEqual((entry["changes"][0]["from"], entry["changes"][0]["to"]), ("Hall A", "Main Hall"))
        self.assertFalse([t for t in c.get("/api/trash")[1]["items"] if t["entity"] == "room" and t["label"] == "Hall A"])

    def test_08d_expense_categories_are_a_managed_list(self):
        c = self.login()
        data, version = self.fetch(c)
        # legacy free-text types were folded into the list on load
        self.assertIn("x", data["expenseCategories"])
        # an expense with a category outside the list is rejected
        bad = json.loads(json.dumps(data))
        bad["expenses"].append({"date": "2026-03-01", "name": "N", "amount": 5, "type": "غير موجود"})
        status, body, _ = self.save(c, bad, version)
        self.assertEqual(status, 400, body)
        # add a category and use it
        data["expenseCategories"].append("صيانة")
        data["expenses"].append({"date": "2026-03-01", "name": "N", "amount": 5, "type": "صيانة"})
        self.assertEqual(self.save(c, data, version)[0], 200)
        # rename = one update, expenses follow, nothing lands in the trash
        data, version = self.fetch(c)
        data["expenseCategories"] = ["x" if k != "صيانة" else "صيانة عامة" for k in data["expenseCategories"]]
        for e in data["expenses"]:
            if e["type"] == "صيانة":
                e["type"] = "صيانة عامة"
        self.assertEqual(self.save(c, data, version)[0], 200)
        entry = self.audit(c, entity="expenseCategory", action="update")["entries"][0]
        self.assertEqual((entry["changes"][0]["from"], entry["changes"][0]["to"]), ("صيانة", "صيانة عامة"))
        self.assertFalse([t for t in c.get("/api/trash")[1]["items"] if t["entity"] == "expenseCategory"])
        # deleting an unused category is soft and restorable
        data, version = self.fetch(c)
        data["expenseCategories"].append("مؤقت")
        self.save(c, data, version)
        data, version = self.fetch(c)
        data["expenseCategories"].remove("مؤقت")
        self.assertEqual(self.save(c, data, version)[0], 200)
        item = next(t for t in c.get("/api/trash")[1]["items"] if t["entity"] == "expenseCategory" and t["label"] == "مؤقت")
        self.assertEqual(c.post("/api/trash/restore", {"id": item["id"]})[0], 200)
        self.assertIn("مؤقت", self.fetch(c)[0]["expenseCategories"])
        # a page that omits the list (older cached JS) must not wipe it
        data, version = self.fetch(c)
        del data["expenseCategories"]
        self.assertEqual(self.save(c, data, version)[0], 200)
        self.assertIn("صيانة عامة", self.fetch(c)[0]["expenseCategories"])
        # a payload missing core collections is never read as "delete everything"
        self.assertEqual(c.post("/api/data", {"expenseCategories": []})[0], 400)

    def test_08e_ai_usage_log_is_admin_only_and_validated(self):
        admin = self.login()
        body = {"provider": "anthropic", "scope": "aggregated", "model": "m", "payloadChars": 1234}
        self.assertEqual(admin.post("/api/ai/log", body)[0], 200)
        self.assertEqual(admin.post("/api/ai/log", dict(body, provider="evil"))[0], 400)
        entry = self.audit(admin, entity="ai")["entries"][0]
        self.assertEqual((entry["user"], entry["label"]), ("admin", "anthropic"))
        self.assertNotIn("key", json.dumps(entry).lower().replace("payloadchars", ""))
        self.assertEqual(self.login("plain").post("/api/ai/log", body)[0], 403)
        # the CSP lets the page reach only the AI providers we support
        csp = admin.get("/")[2].getheader("Content-Security-Policy")
        self.assertIn("https://api.anthropic.com", csp)
        self.assertNotIn("script-src 'self' 'unsafe-inline' https", csp)

    def test_09_full_restore_keeps_a_snapshot(self):
        c = self.login()
        _, backup, _ = c.get("/api/data/export")
        self.assertEqual(c.post("/api/data/restore", backup)[0], 200)
        import os
        snaps = [f for f in os.listdir(os.path.join(self.tmp.name, "backups")) if f.startswith("pre_restore_")]
        self.assertTrue(snaps)
        c = self.login()
        self.assertTrue(any(e["entity"] == "backup" and e["action"] == "restore"
                            for e in self.audit(c, limit=500)["entries"]))

    def test_10_audit_filters(self):
        c = self.login()
        self.assertEqual(self.audit(c, entity="auth", user="admin")["entries"][0]["user"], "admin")
        self.assertEqual(self.audit(c, q="no-such-thing-xyz")["total"], 0)
        self.assertEqual(len(self.audit(c, limit=2)["entries"]), 2)

    def test_11_data_files_keep_the_trail_on_disk(self):
        import os
        names = set(os.listdir(self.tmp.name))
        self.assertTrue({"audit.jsonl", "trash.json", "db.json", "users.json"} <= names)
        with open(os.path.join(self.tmp.name, "audit.jsonl"), encoding="utf-8") as f:
            lines = f.read().splitlines()
        self.assertTrue(all(json.loads(line)["ts"] for line in lines))



class TestSystemStats(ServerCase):
    def login(self, user="admin"):
        c = self.client()
        c.post("/api/auth/setup", {"username": "admin", "password": PASSWORD})  # no-op once set up
        self.assertEqual(c.post("/api/auth/login", {"username": user, "password": PASSWORD})[0], 200)
        return c

    def test_requires_login_and_returns_sections(self):
        anon = self.client()
        self.assertEqual(anon.get("/api/system/stats")[0], 401)
        c = self.login()
        c.get("/api/data")  # generate some traffic
        status, body, _ = c.get("/api/system/stats")
        self.assertEqual(status, 200)
        for key in ("usage", "server", "storage", "records", "activity"):
            self.assertIn(key, body)
        self.assertGreaterEqual(body["usage"]["totals"]["requests"], 1)
        self.assertTrue(any(f["name"] == "db.json" for f in body["storage"]["files"]))
        self.assertGreater(body["server"]["pid"], 0)
        self.assertNotIn("password", json.dumps(body).lower())

    def test_polling_itself_is_not_counted(self):
        c = self.login()
        before = c.get("/api/system/stats")[1]["usage"]["totals"]["requests"]
        c.get("/api/system/stats")
        after = c.get("/api/system/stats")[1]["usage"]["totals"]["requests"]
        self.assertEqual(before, after)

if __name__ == "__main__":
    unittest.main()


class TestLayouts(ServerCase):
    def login(self):
        c = self.client()
        c.post("/api/auth/setup", {"username": "admin", "password": PASSWORD})
        self.assertEqual(c.post("/api/auth/login", {"username": "admin", "password": PASSWORD})[0], 200)
        return c

    def test_layouts_roundtrip_and_validation(self):
        self.assertEqual(self.client().get("/api/layouts")[0], 401)
        c = self.login()
        self.assertEqual(c.get("/api/layouts")[1]["layouts"], {"current": None, "bookmarks": {}})
        widget = {"id": "w1", "source": "trend", "type": "line", "title": "اتجاه", "w": 99, "h": 4, "limit": 5}
        store = {"current": {"widgets": [widget]}, "bookmarks": {"مفضلتي": {"widgets": [widget]}}}
        self.assertEqual(c.post("/api/layouts", {"layouts": store})[0], 200)
        saved = c.get("/api/layouts")[1]["layouts"]
        self.assertEqual(saved["current"]["widgets"][0]["w"], 12)  # clamped
        self.assertIn("مفضلتي", saved["bookmarks"])
        self.assertEqual(c.post("/api/layouts", {"layouts": {"current": {"widgets": [{"id": "", "source": "x", "type": "y"}]}}})[0], 400)
        self.assertEqual(c.post("/api/layouts", {"layouts": "nope"})[0], 400)
