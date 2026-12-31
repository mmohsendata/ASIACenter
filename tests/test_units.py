"""Fast unit tests for the pure backend logic."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from asia_center.permissions import (  # noqa: E402
    data_change_permissions, data_delete_permissions, role_permissions,
)
from asia_center.security import LoginThrottle, hash_password, verify_password  # noqa: E402
from asia_center.validation import migrate_legacy_session_payments, valid_data_shape  # noqa: E402
from asia_center.storage import default_data  # noqa: E402


def course(name="Math", students=()):
    return {"name": name, "professor": "P", "fee": 100, "students": list(students)}


def student(name="Sara", paid=0, sessions=()):
    return {"name": name, "phone": "1", "fee": 100, "paid": paid, "sessions": list(sessions)}


class PermissionDiffTests(unittest.TestCase):
    def setUp(self):
        self.old = default_data()
        self.old["courses"] = [course(students=[student(paid=50, sessions=[{"date": "2026-01-01"}])])]

    def clone(self):
        import copy
        return copy.deepcopy(self.old)

    def test_no_change_needs_nothing(self):
        self.assertEqual(data_change_permissions(self.old, self.clone()), set())
        self.assertEqual(data_delete_permissions(self.old, self.clone()), set())

    def test_payment_change(self):
        new = self.clone()
        new["courses"][0]["students"][0]["paid"] = 100
        self.assertEqual(data_change_permissions(self.old, new), {"payments.manage"})

    def test_lowering_payment_is_a_delete(self):
        new = self.clone()
        new["courses"][0]["students"][0]["paid"] = 10
        self.assertIn("payments.delete", data_delete_permissions(self.old, new))

    def test_removing_course_needs_cascading_deletes(self):
        new = self.clone()
        new["courses"] = []
        need = data_delete_permissions(self.old, new)
        self.assertEqual(need, {"courses.delete", "students.delete", "attendance.delete", "payments.delete"})

    def test_unknown_top_level_field_needs_admin(self):
        new = self.clone()
        new["sneaky"] = 1
        self.assertEqual(data_change_permissions(self.old, new), {"users.manage"})

    def test_expenses_edit(self):
        new = self.clone()
        new["expenses"] = [{"amount": 5}]
        self.assertEqual(data_change_permissions(self.old, new), {"expenses.manage"})


class RoleTests(unittest.TestCase):
    def test_edit_implies_view_and_legacy_manage(self):
        store = {"roles": [{"id": "r", "name": "n", "permissions": ["courses.edit"]}]}
        perms = role_permissions(store, {"roleId": "r"})
        self.assertTrue({"courses.view", "courses.edit", "courses.manage"} <= perms)
        self.assertNotIn("courses.delete", perms)

    def test_courses_manage_grants_allocations(self):
        store = {"roles": [{"id": "r", "name": "n", "permissions": ["courses.manage"]}]}
        self.assertIn("allocations.edit", role_permissions(store, {"roleId": "r"}))

    def test_unknown_role_has_nothing(self):
        self.assertEqual(role_permissions({"roles": []}, {"roleId": "x"}), set())


class SecurityTests(unittest.TestCase):
    def test_password_roundtrip(self):
        stored = hash_password("a-long-enough-password")
        self.assertTrue(verify_password("a-long-enough-password", stored))
        self.assertFalse(verify_password("wrong", stored))
        self.assertFalse(verify_password("x", {"salt": "zz"}))

    def test_throttle_window(self):
        t = LoginThrottle(max_failures=2, window=60)
        self.assertFalse(t.blocked("ip"))
        t.record_failure("ip"); t.record_failure("ip")
        self.assertTrue(t.blocked("ip"))
        t.reset("ip")
        self.assertFalse(t.blocked("ip"))


class ValidationTests(unittest.TestCase):
    def test_default_data_is_valid(self):
        self.assertTrue(valid_data_shape(default_data()))

    def test_rejects_non_dict_and_missing_fields(self):
        self.assertFalse(valid_data_shape([]))
        self.assertFalse(valid_data_shape({}))

    def test_legacy_migration(self):
        data = default_data()
        data["courses"] = [course(students=[student(sessions=[{"date": "d", "paid50": True}])])]
        self.assertTrue(migrate_legacy_session_payments(data))
        self.assertEqual(data["courses"][0]["students"][0]["sessions"][0]["paid50Method"], "cash")
        self.assertFalse(migrate_legacy_session_payments(data))


if __name__ == "__main__":
    unittest.main()


class TestWatchdog(unittest.TestCase):
    def test_exits_after_consecutive_failures(self):
        from asia_center import watchdog
        calls = []
        watchdog.healthy = lambda port: False
        watchdog.run(1, check_seconds=0, exit_func=lambda: calls.append(1))
        self.assertEqual(calls, [1])
