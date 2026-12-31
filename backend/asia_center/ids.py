"""Stable identifiers. Records created before ids existed are given one on first load, so
changes can be tracked (and deletions recovered) per record even if a name is edited."""
import secrets


def new_id():
    return secrets.token_hex(8)


FLAT_COLLECTIONS = ("allocations", "workspace", "dailyPayments", "expenses", "owners", "closings")


def ensure_ids(data):
    """Add a missing `id` to every trackable record. Returns True if anything changed."""
    changed = False

    def stamp(record):
        nonlocal changed
        if isinstance(record, dict) and not record.get("id"):
            record["id"] = new_id()
            changed = True

    for collection in FLAT_COLLECTIONS:
        for record in data.get(collection, []):
            stamp(record)
    for course in data.get("courses", []):
        stamp(course)
        if isinstance(course, dict):
            for student in course.get("students", []):
                stamp(student)
    return changed
