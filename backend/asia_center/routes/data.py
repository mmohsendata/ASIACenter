"""Business-data endpoints (courses, students, payments, allocations, ...)."""
from ..permissions import data_change_permissions, data_delete_permissions
from ..storage import DATA_LOCK, load_data, read_json, save_data
from ..storage import default_data
from .. import config
from ..validation import migrate_legacy_session_payments, valid_data_shape
from ..web.http import HttpError, router


@router.get("/api/data", permission="data.view")
def get_data(request):
    with DATA_LOCK:
        data = load_data()
        if migrate_legacy_session_payments(data):
            save_data(data)
    return data


@router.post("/api/data", permission="data.view")
def save_all_data(request):
    identity = request.identity
    data = request.json("invalid data", require_object=False)
    if not valid_data_shape(data):
        raise HttpError(400, "invalid data")
    for key, value in default_data().items():
        data.setdefault(key, value)
    with DATA_LOCK:
        old_data = read_json(config.DATA_FILE, {})
        required = data_change_permissions(old_data, data) | data_delete_permissions(old_data, data)
        missing = required - identity[3]
        if missing:
            raise HttpError(403, "permission denied", permissions=sorted(missing))
        save_data(data)
    return {"ok": True}


@router.get("/api/allocation-data", permission="allocations.view")
def get_allocation_data(request):
    with DATA_LOCK:
        data = load_data()
    if not valid_data_shape(data):
        raise HttpError(500, "invalid allocation data")
    return {
        "courses": [
            {
                "name": course.get("name", ""),
                "students": [
                    {"name": student.get("name", "")}
                    for student in course.get("students", [])
                    if isinstance(student, dict)
                ],
            }
            for course in data["courses"]
        ],
        "allocations": data["allocations"],
        "rooms": data["rooms"],
        "roomColors": data["roomColors"],
    }


@router.post("/api/allocation-data", permission="allocations.edit")
def save_allocation_data(request):
    identity = request.identity
    allocation_data = request.json("invalid data", require_object=False)
    if (not isinstance(allocation_data, dict) or
            set(allocation_data) != {"allocations", "rooms", "roomColors"}):
        raise HttpError(400, "invalid allocation data")
    with DATA_LOCK:
        data = load_data()
        old_allocations = data["allocations"]
        old_rooms = data["rooms"]
        data.update(allocation_data)
        if not valid_data_shape(data):
            raise HttpError(400, "invalid allocation data")
        new_ids = {
            slot.get("id") for slot in allocation_data["allocations"]
            if isinstance(slot, dict) and slot.get("id") is not None
        }
        removed_allocation = any(
            (slot.get("id") not in new_ids)
            if isinstance(slot, dict) and slot.get("id") is not None
            else slot not in allocation_data["allocations"]
            for slot in old_allocations
        )
        removed_room = any(room not in allocation_data["rooms"] for room in old_rooms)
        if (removed_allocation or removed_room) and "allocations.delete" not in identity[3]:
            raise HttpError(403, "permission denied", permissions=["allocations.delete"])
        save_data(data)
    return {"ok": True}
