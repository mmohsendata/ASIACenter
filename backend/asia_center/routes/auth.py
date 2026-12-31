"""Authentication endpoints."""
import re
import secrets
import threading

from .. import audit, config
from ..permissions import ALL_PERMISSIONS
from ..security import LOGIN_THROTTLE, SESSIONS, hash_password, verify_password
from ..storage import DATA_LOCK, get_user_store, save_user_store
from ..web.http import HttpError, Response, router

SETUP_LOCK = threading.Lock()
USERNAME_RE = re.compile(r"[A-Za-z0-9_.-]{3,40}")


def _log(username, action, request):
    try:
        audit.record(username, [{"action": action, "entity": "auth", "entityId": username, "label": username}],
                     "auth", request.client_key())
    except OSError:
        pass  # never block sign-in because the log is briefly unwritable


@router.get("/api/auth/session")
def session(request):
    identity = request.identity
    if identity is None:
        return {"authenticated": False, "setupRequired": not get_user_store()["users"]}
    store, username, user, permissions = identity
    return {
        "authenticated": True,
        "username": username,
        "role": next((role["name"] for role in store["roles"] if role["id"] == user["roleId"]), ""),
        "permissions": sorted(permissions),
    }


def _start_session(request, username):
    sid = SESSIONS.create(username)
    return Response({"ok": True}, cookie=request.session_cookie(sid, config.SESSION_MAX_AGE))


@router.post("/api/auth/setup")
def setup(request):
    data = request.json()
    username = str(data.get("username") or "").strip()
    password = str(data.get("password") or "")
    if not USERNAME_RE.fullmatch(username) or len(password) < 12:
        raise HttpError(400, "Use a 3-40 character username and password of at least 12 characters.")
    with SETUP_LOCK:
        store = get_user_store()
        if store["users"]:
            raise HttpError(409, "setup already completed")
        admin_role = {"id": secrets.token_urlsafe(12), "name": "Administrator", "permissions": ALL_PERMISSIONS}
        store["roles"] = [admin_role]
        store["users"] = {username: {
            "password": hash_password(password),
            "roleId": admin_role["id"],
            "active": True,
        }}
        save_user_store(store)
    _log(username, "setup", request)
    return _start_session(request, username)


@router.post("/api/auth/login")
def login(request):
    data = request.json()
    key = request.client_key()
    if LOGIN_THROTTLE.blocked(key):
        raise HttpError(429, "Too many failed attempts. Try again in a few minutes.")
    username = str(data.get("username") or "").strip()
    user = get_user_store()["users"].get(username)
    if not user or not user["active"] or not verify_password(str(data.get("password") or ""), user["password"]):
        LOGIN_THROTTLE.record_failure(key)
        _log(username or "?", "login_failed", request)
        raise HttpError(401, "Invalid username or password.")
    LOGIN_THROTTLE.reset(key)
    _log(username, "login", request)
    return _start_session(request, username)


@router.post("/api/auth/logout")
def logout(request):
    request.json()
    sid = request.session_id
    if request.identity:
        _log(request.identity[1], "logout", request)
    if sid:
        SESSIONS.destroy(sid)
    return Response({"ok": True}, cookie=request.session_cookie("", 0))


@router.post("/api/auth/password")
def change_password(request):
    data = request.json()
    identity = request.identity
    if identity is None:
        raise HttpError(401, "authentication required")
    current_user = identity[2]
    old_password = str(data.get("oldPassword") or "")
    new_password = str(data.get("newPassword") or "")
    if not verify_password(old_password, current_user["password"]) or len(new_password) < 12:
        raise HttpError(400, "Current password is incorrect or new password is too short.")
    with DATA_LOCK:
        store = get_user_store()
        store["users"][identity[1]]["password"] = hash_password(new_password)
        save_user_store(store)
    _log(identity[1], "password_change", request)
    return {"ok": True}
