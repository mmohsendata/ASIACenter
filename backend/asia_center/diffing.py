"""Turn an (old, new) pair of data documents into audit events and soft-delete records.

Matching is by record id, so renaming something is an *update*, not a delete + create."""
import json

IGNORED = {"id"}
LABEL_KEYS = ("name", "studentName", "courseName", "title", "date")
MAX_VALUE = 300


def _short(value):
    if isinstance(value, (dict, list)):
        text = json.dumps(value, ensure_ascii=False)
        return text if len(text) <= MAX_VALUE else text[:MAX_VALUE] + "…"
    return value


def _label(record):
    for key in LABEL_KEYS:
        if record.get(key):
            return str(record[key])
    return str(record.get("id", ""))


def _field_changes(old, new, skip=()):
    changes = []
    for key in sorted((set(old) | set(new)) - IGNORED - set(skip)):
        if old.get(key) != new.get(key):
            changes.append({"field": key, "from": _short(old.get(key)), "to": _short(new.get(key))})
    return changes


def _by_id(records):
    return {r["id"]: r for r in records if isinstance(r, dict) and r.get("id")}


def _diff_list(entity, old_list, new_list, events, removed, context=None, parent=None, skip=()):
    old_map, new_map = _by_id(old_list), _by_id(new_list)
    for rid, record in new_map.items():
        if rid not in old_map:
            events.append({"action": "create", "entity": entity, "entityId": rid,
                           "label": _label(record), "context": context})
        else:
            changes = _field_changes(old_map[rid], record, skip)
            if changes:
                events.append({"action": "update", "entity": entity, "entityId": rid,
                               "label": _label(record), "context": context, "changes": changes})
    for rid, record in old_map.items():
        if rid not in new_map:
            events.append({"action": "delete", "entity": entity, "entityId": rid,
                           "label": _label(record), "context": context})
            removed.append({"entity": entity, "entityId": rid, "label": _label(record),
                            "context": context, "parent": parent or {}, "payload": record})
    return old_map, new_map


def _diff_sessions(student, old_sessions, new_sessions, course, events, removed):
    old_map = {s.get("date"): s for s in old_sessions if isinstance(s, dict)}
    new_map = {s.get("date"): s for s in new_sessions if isinstance(s, dict)}
    context = f"{course.get('name', '')} / {student.get('name', '')}"
    for day, session in new_map.items():
        if day not in old_map:
            events.append({"action": "create", "entity": "attendance", "entityId": student["id"],
                           "label": day, "context": context,
                           "changes": _field_changes({}, session, skip=("date",))})
        else:
            changes = _field_changes(old_map[day], session, skip=("date",))
            if changes:
                events.append({"action": "update", "entity": "attendance", "entityId": student["id"],
                               "label": day, "context": context, "changes": changes})
    for day, session in old_map.items():
        if day in new_map:
            continue
        events.append({"action": "delete", "entity": "attendance", "entityId": student["id"],
                       "label": day, "context": context,
                       "changes": _field_changes(session, {}, skip=("date",))})
        if session.get("paid50"):  # money-bearing sessions are recoverable from the trash
            removed.append({"entity": "session", "entityId": f"{student['id']}:{day}", "label": day,
                            "context": context, "parent": {"courseId": course["id"], "studentId": student["id"]},
                            "payload": session})


def diff_data(old, new):
    """Return (events, removed) describing what changed between two data documents."""
    events, removed = [], []

    old_courses, new_courses = _diff_list(
        "course", old.get("courses", []), new.get("courses", []), events, removed, skip=("students",))
    for cid, course in new_courses.items():
        previous = old_courses.get(cid)
        if previous is None:
            continue
        old_students, new_students = _diff_list(
            "student", previous.get("students", []), course.get("students", []), events, removed,
            context=course.get("name"), parent={"courseId": cid, "courseName": course.get("name")},
            skip=("sessions",))
        for sid, student in new_students.items():
            before = old_students.get(sid)
            if before is not None:
                _diff_sessions(student, before.get("sessions", []), student.get("sessions", []),
                               course, events, removed)

    for entity, key in (("allocation", "allocations"), ("workspace", "workspace"),
                        ("payment", "dailyPayments"), ("expense", "expenses"),
                        ("owner", "owners"), ("closing", "closings")):
        _diff_list(entity, old.get(key, []), new.get(key, []), events, removed)

    old_rooms, new_rooms = old.get("rooms", []), new.get("rooms", [])
    old_colors, new_colors = old.get("roomColors", {}), new.get("roomColors", {})
    for room in new_rooms:
        if room not in old_rooms:
            events.append({"action": "create", "entity": "room", "entityId": room, "label": room})
    for room in old_rooms:
        if room not in new_rooms:
            events.append({"action": "delete", "entity": "room", "entityId": room, "label": room})
            removed.append({"entity": "room", "entityId": room, "label": room, "context": None,
                            "parent": {}, "payload": {"name": room, "color": old_colors.get(room)}})
    for room in new_rooms:
        if room in old_rooms and old_colors.get(room) != new_colors.get(room):
            events.append({"action": "update", "entity": "room", "entityId": room, "label": room,
                           "changes": [{"field": "color", "from": old_colors.get(room), "to": new_colors.get(room)}]})
    return events, removed
