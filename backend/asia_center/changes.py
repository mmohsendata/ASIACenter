"""The single write path for business data: version check -> soft-delete copy -> audit -> save.

Every route that changes db.json goes through `commit`, so tracking and soft delete cannot be
bypassed by one endpoint forgetting to do it."""
import copy

from . import audit, config, trash
from .ids import ensure_ids
from .diffing import diff_data
from .permissions import data_change_permissions
from .storage import DATA_LOCK, load_data, read_json, save_data, write_json
from .validation import valid_data_shape
from .web.http import HttpError


def get_version():
    return int(read_json(config.META_FILE, {"version": 0}).get("version", 0))


def _bump_version():
    version = get_version() + 1
    write_json(config.META_FILE, {"version": version})
    return version


def check_version(expected):
    """Reject a save that was based on data someone else has since changed."""
    if expected is None:
        return  # older cached pages don't send it; they keep working
    if str(expected) != str(get_version()):
        raise HttpError(409, "conflict", code="conflict", currentVersion=get_version())


def commit(identity, old, new, expected_version=None, client=None, source="data"):
    """Persist `new` (caller holds DATA_LOCK and has authorised the change). Returns the new version."""
    check_version(expected_version)
    ensure_ids(new)
    events, removed = diff_data(old, new)
    if not events and old == new:
        return get_version()
    user = identity[1]
    try:
        trash.add(removed, user)            # 1. keep a copy of everything being removed
        audit.record(user, events, source, client)  # 2. record who did what
    except OSError:
        raise HttpError(500, "تعذر تسجيل التغيير في سجل التتبع، لم يتم حفظ البيانات.")
    save_data(new)                          # 3. only then change the live data
    return _bump_version()


# ---------------------------------------------------------------- restore from trash
FLAT_ENTITIES = {"allocation": "allocations", "workspace": "workspace", "payment": "dailyPayments",
                 "expense": "expenses", "owner": "owners", "closing": "closings"}


def _find(items, rid):
    return next((x for x in items if isinstance(x, dict) and x.get("id") == rid), None)


def apply_restore(data, item):
    """Put a trashed record back into `data` (mutating it). Raises HttpError(409) if it can't fit."""
    entity, payload, parent = item["entity"], copy.deepcopy(item["payload"]), item.get("parent", {})
    if entity == "course":
        if _find(data["courses"], payload["id"]) or any(c.get("name") == payload.get("name") for c in data["courses"]):
            raise HttpError(409, "توجد مادة بنفس الاسم حاليًا. غيّر اسمها أولًا ثم استرجع.")
        data["courses"].append(payload)
    elif entity == "student":
        course = _find(data["courses"], parent.get("courseId"))
        if course is None:
            raise HttpError(409, "المادة التي ينتمي إليها الطالب محذوفة. استرجع المادة أولًا.")
        if _find(course["students"], payload["id"]):
            raise HttpError(409, "الطالب موجود بالفعل.")
        course["students"].append(payload)
    elif entity == "session":
        course = _find(data["courses"], parent.get("courseId"))
        student = _find(course["students"], parent.get("studentId")) if course else None
        if student is None:
            raise HttpError(409, "الطالب غير موجود حاليًا. استرجع الطالب أولًا.")
        sessions = student.setdefault("sessions", [])
        if any(s.get("date") == payload.get("date") for s in sessions):
            raise HttpError(409, "يوجد سجل حضور في هذا التاريخ بالفعل.")
        sessions.append(payload)
    elif entity == "expenseCategory":
        name = payload["name"]
        if any(c.casefold() == name.casefold() for c in data["expenseCategories"]):
            raise HttpError(409, "التصنيف موجود بالفعل.")
        data["expenseCategories"].append(name)
    elif entity == "room":
        name = payload["name"]
        if name in data["rooms"]:
            raise HttpError(409, "القاعة موجودة بالفعل.")
        data["rooms"].append(name)
        color = payload.get("color")
        if color and color.lower() not in {c.lower() for c in data["roomColors"].values()}:
            data["roomColors"][name] = color
    elif entity in FLAT_ENTITIES:
        key = FLAT_ENTITIES[entity]
        if _find(data[key], payload["id"]):
            raise HttpError(409, "العنصر موجود بالفعل.")
        data[key].append(payload)
        if entity == "expense":  # a restored expense must not point at a category that no longer exists
            from .validation import migrate_expense_categories
            migrate_expense_categories(data)
    else:
        raise HttpError(400, "نوع غير مدعوم للاسترجاع.")


def restore_item(identity, trash_id, client=None):
    item = trash.get(trash_id)
    if item is None:
        raise HttpError(404, "العنصر غير موجود في المحذوفات.")
    if item.get("restoredAt"):
        raise HttpError(409, "تم استرجاع هذا العنصر من قبل.")
    with DATA_LOCK:
        old = load_data()
        new = copy.deepcopy(old)
        apply_restore(new, item)
        if not valid_data_shape(new):
            raise HttpError(409, "لا يمكن الاسترجاع الآن لأنه يتعارض مع البيانات الحالية "
                                 "(مثل قاعة أو مادة غير موجودة أو تعارض في مواعيد القاعات).")
        missing = data_change_permissions(old, new) - identity[3]
        if missing:
            raise HttpError(403, "permission denied", permissions=sorted(missing))
        audit.record(identity[1], [{
            "action": "restore", "entity": item["entity"], "entityId": item["entityId"],
            "label": item.get("label"), "context": item.get("context"),
        }], "trash", client)
        save_data(new)
        version = _bump_version()
        trash.mark_restored(trash_id, identity[1])
    return version
