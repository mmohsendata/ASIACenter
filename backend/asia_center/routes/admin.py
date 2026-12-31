"""User and role administration. Deleting is always soft: records are flagged, never removed."""
import re
import secrets
import time

from .. import audit
from ..permissions import ALL_PERMISSIONS, DATA_VIEW_REQUIRED_MODULES, PERMISSIONS, role_permissions
from ..security import hash_password
from ..storage import DATA_LOCK, get_user_store, save_user_store
from ..web.http import HttpError, router

USERNAME_RE = re.compile(r"[A-Za-z0-9_.-]{3,40}")
ADMIN_REQUIRED = "At least one active user must retain user-management permission."


def _now():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def _live_roles(store):
    return [role for role in store["roles"] if not role.get("deleted")]


def _live_users(store):
    return {name: user for name, user in store["users"].items() if not user.get("deleted")}


def _has_admin(store):
    return any(user["active"] and not user.get("deleted") and "users.manage" in role_permissions(store, user)
               for user in store["users"].values())


@router.get("/api/admin/roles", permission="users.view")
def list_roles(request):
    return {"roles": _live_roles(request.identity[0]), "permissions": ALL_PERMISSIONS}


@router.get("/api/admin/users", permission="users.view")
def list_users(request):
    store = request.identity[0]
    return {"users": [
        {"username": username, "roleId": user["roleId"], "active": user["active"]}
        for username, user in _live_users(store).items()
    ], "roles": _live_roles(store)}


def _save_role(data, store):
    role_id = str(data.get("id") or "")
    name = str(data.get("name") or "").strip()
    permissions = data.get("permissions")
    if (not name or len(name) > 80 or not isinstance(permissions, list) or
            any(not isinstance(item, str) or item not in PERMISSIONS for item in permissions)):
        raise HttpError(400, "Invalid role name or permissions.")
    requires_data_view = any(
        any(f"{module}.{level}" in permissions for level in ("read", "edit", "delete"))
        or f"{module}.manage" in permissions
        for module in DATA_VIEW_REQUIRED_MODULES
    )
    if requires_data_view and "data.view" not in permissions:
        raise HttpError(400, "Data-management permissions require data.view.")
    if any(role["id"] != role_id and role["name"].casefold() == name.casefold() for role in _live_roles(store)):
        raise HttpError(409, "A role with that name already exists.")
    if role_id:
        role = next((item for item in _live_roles(store) if item["id"] == role_id), None)
        if role is None:
            raise HttpError(404, "Role not found.")
        role.update({"name": name, "permissions": sorted(set(permissions))})
        return "update", name
    store["roles"].append({"id": secrets.token_urlsafe(12), "name": name,
                           "permissions": sorted(set(permissions))})
    return "create", name


def _delete_role(data, store, permissions, actor):
    if "users.delete" not in permissions:
        raise HttpError(403, "permission denied")
    role_id = str(data.get("id") or "")
    role = next((r for r in _live_roles(store) if r["id"] == role_id), None)
    if role is None:
        raise HttpError(404, "Role not found.")
    if any(user["roleId"] == role_id for user in _live_users(store).values()):
        raise HttpError(409, "Role is assigned to users.")
    role.update({"deleted": True, "deletedAt": _now(), "deletedBy": actor})  # soft delete
    return "delete", role["name"]


@router.post("/api/admin/roles", permission="users.edit")
def manage_roles(request):
    data = request.json()
    permissions, actor = request.identity[3], request.identity[1]
    with DATA_LOCK:
        store = get_user_store()
        if data.get("action") == "delete":
            action, label = _delete_role(data, store, permissions, actor)
        else:
            action, label = _save_role(data, store)
        if not _has_admin(store):
            raise HttpError(409, ADMIN_REQUIRED)
        audit.record(actor, [{"action": action, "entity": "role", "entityId": label, "label": label}],
                     "admin", request.client_key())
        save_user_store(store)
    return {"ok": True}


def _delete_user(data, store, identity):
    username = str(data.get("username") or "").strip()
    if "users.delete" not in identity[3]:
        raise HttpError(403, "permission denied")
    if username not in _live_users(store):
        raise HttpError(404, "User not found.")
    if username == identity[1]:
        raise HttpError(400, "You cannot remove your own account.")
    user = store["users"][username]
    user.update({"deleted": True, "active": False, "deletedAt": _now(), "deletedBy": identity[1]})  # soft delete
    return "delete", username


def _save_user(data, store):
    username = str(data.get("username") or "").strip()
    role_id = str(data.get("roleId") or "")
    if not any(role["id"] == role_id for role in _live_roles(store)):
        raise HttpError(400, "Choose a valid role.")
    existing = store["users"].get(username)
    if existing is not None and existing.get("deleted"):
        raise HttpError(409, "هذا المستخدم محذوف سابقًا. استرجعه من صفحة المحذوفات.")
    password = str(data.get("password") or "")
    if (not USERNAME_RE.fullmatch(username) or (existing is None and len(password) < 12) or
            (password and len(password) < 12)):
        raise HttpError(400, "Use a valid username and password of at least 12 characters.")
    if not isinstance(data.get("active", True), bool):
        raise HttpError(400, "Invalid active status.")
    action = "update"
    if existing is None:
        existing = {"password": hash_password(password), "active": True}
        store["users"][username] = existing
        action = "create"
    elif password:
        existing["password"] = hash_password(password)
    existing["roleId"] = role_id
    existing["active"] = data.get("active", True)
    return action, username


@router.post("/api/admin/users", permission="users.edit")
def manage_users(request):
    data = request.json()
    identity = request.identity
    action = data.get("action")
    if action not in ("delete", "save"):
        raise HttpError(400, "Invalid action.")
    with DATA_LOCK:
        store = get_user_store()
        event, label = _delete_user(data, store, identity) if action == "delete" else _save_user(data, store)
        if not _has_admin(store):
            raise HttpError(409, ADMIN_REQUIRED)
        audit.record(identity[1], [{"action": event, "entity": "user", "entityId": label, "label": label}],
                     "admin", request.client_key())
        save_user_store(store)
    return {"ok": True}


def restore_account_item(request, trash_id):
    """Undo a soft-deleted user or role."""
    request.require("users.edit")
    kind, _, key = trash_id.partition(":")
    with DATA_LOCK:
        store = get_user_store()
        if kind == "user":
            record = store["users"].get(key)
            if not record or not record.get("deleted"):
                raise HttpError(404, "العنصر غير موجود في المحذوفات.")
            role = next((r for r in store["roles"] if r["id"] == record["roleId"]), None)
            if role is None or role.get("deleted"):
                raise HttpError(409, "دور هذا المستخدم محذوف. استرجع الدور أولًا.")
            label = key
            record.update({"deleted": False, "active": True})
        else:
            record = next((r for r in store["roles"] if r["id"] == key and r.get("deleted")), None)
            if record is None:
                raise HttpError(404, "العنصر غير موجود في المحذوفات.")
            if any(r["id"] != key and not r.get("deleted") and r["name"].casefold() == record["name"].casefold()
                   for r in store["roles"]):
                raise HttpError(409, "يوجد دور بنفس الاسم حاليًا.")
            label = record["name"]
            record["deleted"] = False
        for field in ("deletedAt", "deletedBy"):
            record.pop(field, None)
        audit.record(request.identity[1], [{"action": "restore", "entity": kind, "entityId": label,
                                            "label": label}], "trash", request.client_key())
        save_user_store(store)
