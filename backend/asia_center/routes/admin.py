"""User and role administration."""
import re
import secrets

from ..permissions import ALL_PERMISSIONS, DATA_VIEW_REQUIRED_MODULES, PERMISSIONS, role_permissions
from ..security import hash_password
from ..storage import DATA_LOCK, get_user_store, save_user_store
from ..web.http import HttpError, router

USERNAME_RE = re.compile(r"[A-Za-z0-9_.-]{3,40}")
ADMIN_REQUIRED = "At least one active user must retain user-management permission."


def _has_admin(store):
    return any(user["active"] and "users.manage" in role_permissions(store, user)
               for user in store["users"].values())


@router.get("/api/admin/roles", permission="users.view")
def list_roles(request):
    return {"roles": request.identity[0]["roles"], "permissions": ALL_PERMISSIONS}


@router.get("/api/admin/users", permission="users.view")
def list_users(request):
    store = request.identity[0]
    return {"users": [
        {"username": username, "roleId": user["roleId"], "active": user["active"]}
        for username, user in store["users"].items()
    ], "roles": store["roles"]}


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
    if any(role["id"] != role_id and role["name"].casefold() == name.casefold() for role in store["roles"]):
        raise HttpError(409, "A role with that name already exists.")
    if role_id:
        role = next((item for item in store["roles"] if item["id"] == role_id), None)
        if role is None:
            raise HttpError(404, "Role not found.")
        role.update({"name": name, "permissions": sorted(set(permissions))})
    else:
        store["roles"].append({"id": secrets.token_urlsafe(12), "name": name,
                               "permissions": sorted(set(permissions))})


def _delete_role(data, store, permissions):
    if "users.delete" not in permissions:
        raise HttpError(403, "permission denied")
    role_id = str(data.get("id") or "")
    if not any(role["id"] == role_id for role in store["roles"]):
        raise HttpError(404, "Role not found.")
    if any(user["roleId"] == role_id for user in store["users"].values()):
        raise HttpError(409, "Role is assigned to users.")
    store["roles"] = [role for role in store["roles"] if role["id"] != role_id]


@router.post("/api/admin/roles", permission="users.edit")
def manage_roles(request):
    data = request.json()
    permissions = request.identity[3]
    with DATA_LOCK:
        store = get_user_store()
        if data.get("action") == "delete":
            _delete_role(data, store, permissions)
        else:
            _save_role(data, store)
        if not _has_admin(store):
            raise HttpError(409, ADMIN_REQUIRED)
        save_user_store(store)
    return {"ok": True}


def _delete_user(data, store, identity):
    username = str(data.get("username") or "").strip()
    if "users.delete" not in identity[3]:
        raise HttpError(403, "permission denied")
    if username not in store["users"]:
        raise HttpError(404, "User not found.")
    if username == identity[1]:
        raise HttpError(400, "You cannot remove your own account.")
    del store["users"][username]


def _save_user(data, store):
    username = str(data.get("username") or "").strip()
    role_id = str(data.get("roleId") or "")
    if not any(role["id"] == role_id for role in store["roles"]):
        raise HttpError(400, "Choose a valid role.")
    existing = store["users"].get(username)
    password = str(data.get("password") or "")
    if (not USERNAME_RE.fullmatch(username) or (existing is None and len(password) < 12) or
            (password and len(password) < 12)):
        raise HttpError(400, "Use a valid username and password of at least 12 characters.")
    if not isinstance(data.get("active", True), bool):
        raise HttpError(400, "Invalid active status.")
    if existing is None:
        existing = {"password": hash_password(password), "active": True}
        store["users"][username] = existing
    elif password:
        existing["password"] = hash_password(password)
    existing["roleId"] = role_id
    existing["active"] = data.get("active", True)


@router.post("/api/admin/users", permission="users.edit")
def manage_users(request):
    data = request.json()
    identity = request.identity
    action = data.get("action")
    if action not in ("delete", "save"):
        raise HttpError(400, "Invalid action.")
    with DATA_LOCK:
        store = get_user_store()
        if action == "delete":
            _delete_user(data, store, identity)
        else:
            _save_user(data, store)
        if not _has_admin(store):
            raise HttpError(409, ADMIN_REQUIRED)
        save_user_store(store)
    return {"ok": True}
