"""Structural validation and legacy-data migration for stored documents."""
import hashlib
import re
from datetime import date, datetime

from .permissions import PERMISSIONS, role_permissions


def valid_data_shape(data):
    list_fields = ("courses", "allocations", "workspace", "dailyPayments", "expenses", "owners", "closings")
    if not isinstance(data, dict) or any(not isinstance(data.get(field), list) for field in list_fields):
        return False
    if not isinstance(data.get("rooms"), list):
        return False
    if any(not isinstance(entry, dict) for field in list_fields for entry in data[field]):
        return False
    if not all(
        isinstance(course.get("students", []), list) and
        all(isinstance(student, dict) for student in course.get("students", []))
        for course in data["courses"]
    ):
        return False
    for course in data["courses"]:
        for student in course.get("students", []):
            sessions = student.get("sessions", [])
            if not isinstance(sessions, list):
                return False
            for session in sessions:
                if not isinstance(session, dict):
                    return False
                if "paid50Method" in session and (
                    session.get("paid50Method") not in ("cash", "transfer") or
                    session.get("paid50") is not True
                ):
                    return False
                if "paid50RecordedAt" in session:
                    try:
                        datetime.fromisoformat(session["paid50RecordedAt"].replace("Z", "+00:00"))
                    except (AttributeError, TypeError, ValueError):
                        return False

    for payment in data["dailyPayments"]:
        if ("paymentMethod" in payment and payment["paymentMethod"] not in ("cash", "transfer")):
            return False
        if "recordedAt" in payment:
            try:
                datetime.fromisoformat(payment["recordedAt"].replace("Z", "+00:00"))
            except (AttributeError, TypeError, ValueError):
                return False

    categories = data.get("expenseCategories", [])
    if (not isinstance(categories, list) or
            any(not isinstance(c, str) or not c.strip() or len(c) > 60 or c != c.strip() for c in categories) or
            len({c.casefold() for c in categories}) != len(categories)):
        return False
    known = {c.casefold() for c in categories}
    if any(isinstance(e.get("type"), str) and e["type"].strip() and e["type"].casefold() not in known
           for e in data["expenses"]):
        return False

    rooms = data["rooms"]
    if (any(not isinstance(room, str) or not room.strip() or len(room) > 80 for room in rooms) or
            len({room.casefold() for room in rooms}) != len(rooms)):
        return False
    room_colors = data.get("roomColors", {})
    if (not isinstance(room_colors, dict) or
            any(room not in rooms or not isinstance(color, str) or
                not re.fullmatch(r"#[0-9a-fA-F]{6}", color) for room, color in room_colors.items()) or
            len({color.lower() for color in room_colors.values()}) != len(room_colors)):
        return False
    course_names = {course.get("name") for course in data["courses"] if isinstance(course.get("name"), str)}
    allocation_ids = set()
    for slot in data["allocations"]:
        slot_id = slot.get("id")
        course_name = slot.get("courseName")
        day = slot.get("day")
        start_time = slot.get("startTime")
        end_time = slot.get("endTime")
        room = slot.get("room")
        week_start = slot.get("weekStart", "")
        week_end = slot.get("weekEnd", "")
        if (not isinstance(slot_id, str) or not slot_id or slot_id in allocation_ids or
                not isinstance(course_name, str) or course_name not in course_names or
                not isinstance(day, int) or isinstance(day, bool) or not 0 <= day <= 6 or
                not isinstance(start_time, str) or not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", start_time) or
                not isinstance(end_time, str) or not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", end_time) or
                start_time >= end_time or room not in rooms or
                not isinstance(week_start, str) or not isinstance(week_end, str) or
                bool(week_start) != bool(week_end)):
            return False
        if week_start:
            try:
                start_date = date.fromisoformat(week_start)
                end_date = date.fromisoformat(week_end)
                if (start_date.isoformat() != week_start or end_date.isoformat() != week_end or
                        start_date > end_date):
                    return False
            except ValueError:
                return False
        allocation_ids.add(slot_id)

    for index, slot in enumerate(data["allocations"]):
        for other in data["allocations"][index + 1:]:
            if (slot["day"] == other["day"] and slot["room"] == other["room"] and
                    slot["startTime"] < other["endTime"] and other["startTime"] < slot["endTime"]):
                slot_start = slot["weekStart"] or "0000-01-01"
                other_start = other["weekStart"] or "0000-01-01"
                slot_end = slot["weekEnd"] or "9999-12-31"
                other_end = other["weekEnd"] or "9999-12-31"
                if slot_start <= other_end and other_start <= slot_end:
                    return False
    return True


def migrate_legacy_session_payments(data):
    if not isinstance(data, dict):
        return False
    courses = data.get("courses", [])
    if not isinstance(courses, list):
        return False
    changed = False
    for course in courses:
        if not isinstance(course, dict):
            continue
        students = course.get("students", [])
        if not isinstance(students, list):
            continue
        for student in students:
            if not isinstance(student, dict):
                continue
            sessions = student.get("sessions", [])
            if not isinstance(sessions, list):
                continue
            for session in sessions:
                if (isinstance(session, dict) and session.get("paid50") is True and
                        "paid50Method" not in session):
                    session["paid50Method"] = "cash"
                    changed = True
    return changed


def valid_user_store(store):
    if not isinstance(store, dict) or not isinstance(store.get("users"), dict) or not isinstance(store.get("roles"), list):
        return False

    role_ids = set()
    for role in store["roles"]:
        if not isinstance(role, dict):
            return False
        role_id = role.get("id")
        name = role.get("name")
        permissions = role.get("permissions")
        if (not isinstance(role_id, str) or not role_id or role_id in role_ids or
                not isinstance(name, str) or not name or len(name) > 80 or
                not isinstance(permissions, list) or
                any(not isinstance(permission, str) or permission not in PERMISSIONS for permission in permissions)):
            return False
        role_ids.add(role_id)

    active_user_with_admin_access = False
    for username, user in store["users"].items():
        if (not isinstance(username, str) or not re.fullmatch(r"[A-Za-z0-9_.-]{3,40}", username) or
                not isinstance(user, dict) or not isinstance(user.get("active"), bool) or
                user.get("roleId") not in role_ids):
            return False
        password = user.get("password")
        if not isinstance(password, dict):
            return False
        try:
            salt = bytes.fromhex(password["salt"])
            digest = bytes.fromhex(password["hash"])
            iterations = int(password["iterations"])
        except (KeyError, TypeError, ValueError):
            return False
        if not salt or len(digest) != hashlib.sha256().digest_size or not 100_000 <= iterations <= 1_000_000:
            return False
        if user["active"] and "users.manage" in role_permissions(store, user):
            active_user_with_admin_access = True

    return not store["users"] or active_user_with_admin_access



def migrate_expense_categories(data):
    """Expenses used to carry a free-text type. Make the category list contain every type in use."""
    if not isinstance(data, dict) or not isinstance(data.get("expenses"), list):
        return False
    categories = data.setdefault("expenseCategories", [])
    if not isinstance(categories, list):
        return False
    known = {c.casefold() for c in categories if isinstance(c, str)}
    changed = False
    for expense in data["expenses"]:
        kind = expense.get("type") if isinstance(expense, dict) else None
        if isinstance(kind, str) and kind.strip() and kind.strip().casefold() not in known:
            categories.append(kind.strip())
            known.add(kind.strip().casefold())
            changed = True
        if isinstance(kind, str) and kind != kind.strip():
            expense["type"] = kind.strip()
            changed = True
    return changed
