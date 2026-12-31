"""Authentication primitives: password hashing, sessions, login throttling."""
import hashlib
import hmac
import secrets
import threading
import time
from collections import defaultdict, deque
from http.cookies import SimpleCookie

from . import config
from .permissions import role_permissions
from .storage import get_user_store


def hash_password(password, salt=None):
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, config.PASSWORD_ITERATIONS)
    return {"salt": salt.hex(), "hash": digest.hex(), "iterations": config.PASSWORD_ITERATIONS}


def verify_password(password, stored):
    try:
        salt = bytes.fromhex(stored["salt"])
        iterations = int(stored["iterations"])
        if iterations < 100_000 or iterations > 1_000_000:
            return False
        expected = bytes.fromhex(stored["hash"])
        actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
        return hmac.compare_digest(actual, expected)
    except (KeyError, TypeError, ValueError):
        return False


class SessionStore:
    """In-memory, thread-safe session table. Sessions are cleared on restart by design."""

    def __init__(self):
        self._sessions = {}
        self._lock = threading.Lock()

    def create(self, username):
        sid = secrets.token_urlsafe(32)
        with self._lock:
            self._purge_locked()
            self._sessions[sid] = {"username": username, "expires": time.time() + config.SESSION_MAX_AGE}
        return sid

    def touch(self, sid):
        """Return the live session (extending it) or None."""
        with self._lock:
            session = self._sessions.get(sid)
            if not session:
                return None
            if session["expires"] <= time.time():
                del self._sessions[sid]
                return None
            session["expires"] = time.time() + config.SESSION_MAX_AGE
            return dict(session)

    def destroy(self, sid):
        with self._lock:
            self._sessions.pop(sid, None)

    def clear(self):
        with self._lock:
            self._sessions.clear()

    def count(self):
        with self._lock:
            self._purge_locked()
            return len(self._sessions)

    def _purge_locked(self):
        now = time.time()
        for sid in [s for s, v in self._sessions.items() if v["expires"] <= now]:
            del self._sessions[sid]


SESSIONS = SessionStore()


class LoginThrottle:
    """Sliding-window limiter on failed logins, keyed by client address."""

    def __init__(self, max_failures=None, window=None):
        self.max_failures = max_failures or config.LOGIN_MAX_FAILURES
        self.window = window or config.LOGIN_WINDOW_SECONDS
        self._failures = defaultdict(deque)
        self._lock = threading.Lock()

    def _trim(self, key, now):
        q = self._failures[key]
        while q and q[0] <= now - self.window:
            q.popleft()
        if not q:
            self._failures.pop(key, None)
        return q

    def blocked(self, key):
        with self._lock:
            return len(self._trim(key, time.time())) >= self.max_failures

    def record_failure(self, key):
        with self._lock:
            now = time.time()
            self._trim(key, now)
            self._failures[key].append(now)

    def reset(self, key):
        with self._lock:
            self._failures.pop(key, None)


LOGIN_THROTTLE = LoginThrottle()


def session_id_from_headers(headers):
    cookie = SimpleCookie()
    cookie.load(headers.get("Cookie", ""))
    morsel = cookie.get(config.SESSION_COOKIE)
    return morsel.value if morsel else None


def identify(headers):
    """Resolve the request's session to (store, username, user, permissions) or None."""
    sid = session_id_from_headers(headers)
    if not sid:
        return None
    session = SESSIONS.touch(sid)
    if not session:
        return None
    store = get_user_store()
    user = store["users"].get(session["username"])
    if not user or not user["active"]:
        SESSIONS.destroy(sid)
        return None
    return store, session["username"], user, role_permissions(store, user)
