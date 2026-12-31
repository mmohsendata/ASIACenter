"""Business-data endpoints (courses, students, payments, allocations, ...)."""
from ..changes import commit, get_version
from ..permissions import data_change_permissions, data_delete_permissions
from ..storage import DATA_LOCK, default_data, load_data
from ..validation import migrate_expense_categories, migrate_legacy_session_payments, valid_data_shape
from ..storage import save_data
from ..web.http import HttpError, Response, router


def _versioned(payload):
    return Response(payload, headers={"X-Data-Version": get_version()})


def _expected_version(request):
    return request.headers.get("If-Match")


@router.get("/api/data", permission="data.view")
def get_data(request):
    with DATA_LOCK:
        data = load_data()
        if migrate_legacy_session_payments(data):
            save_data(data)
        return _versioned(data)


@router.post("/api/data", permission="data.view")
def save_all_data(request):
    identity = request.identity
    data = request.json("invalid data", require_object=False)
    required_keys = ("courses", "allocations", "rooms", "workspace", "dailyPayments", "expenses", "owners", "closings")
    if not isinstance(data, dict) or any(key not in data for key in required_keys):
        raise HttpError(400, "invalid data")  # never treat a partial payload as "delete everything"
    with DATA_LOCK:
        old_data = load_data()
        if "expenseCategories" not in data:
            # An older cached page that predates categories: keep the stored list and fold in
            # any new free-text types so its saves keep working.
            data["expenseCategories"] = list(old_data.get("expenseCategories", []))
            migrate_expense_categories(data)
        for key, value in default_data().items():
            data.setdefault(key, value)
        if not valid_data_shape(data):
            raise HttpError(400, "invalid data (تأكد أن تصنيف كل مصروف موجود في قائمة التصنيفات)")
        required = data_change_permissions(old_data, data) | data_delete_permissions(old_data, data)
        missing = required - identity[3]
        if missing:
            raise HttpError(403, "permission denied", permissions=sorted(missing))
        version = commit(identity, old_data, data, _expected_version(request), request.client_key())
    return Response({"ok": True, "version": version}, headers={"X-Data-Version": version})


@router.get("/api/allocation-data", permission="allocations.view")
def get_allocation_data(request):
    with DATA_LOCK:
        data = load_data()
    if not valid_data_shape(data):
        raise HttpError(500, "invalid allocation data")
    return _versioned({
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
    })


@router.post("/api/allocation-data", permission="allocations.edit")
def save_allocation_data(request):
    identity = request.identity
    allocation_data = request.json("invalid data", require_object=False)
    if (not isinstance(allocation_data, dict) or
            set(allocation_data) != {"allocations", "rooms", "roomColors"}):
        raise HttpError(400, "invalid allocation data")
    import copy
    with DATA_LOCK:
        old_data = load_data()
        data = copy.deepcopy(old_data)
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
            for slot in old_data["allocations"]
        )
        removed_room = any(room not in allocation_data["rooms"] for room in old_data["rooms"])
        if (removed_allocation or removed_room) and "allocations.delete" not in identity[3]:
            raise HttpError(403, "permission denied", permissions=["allocations.delete"])
        version = commit(identity, old_data, data, _expected_version(request), request.client_key())
    return Response({"ok": True, "version": version}, headers={"X-Data-Version": version})
