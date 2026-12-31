"""Tiny framework layer: requests, responses, errors, and a route table."""
import json
from urllib.parse import urlsplit

from .. import config
from ..security import identify, session_id_from_headers


class HttpError(Exception):
    def __init__(self, status, error, headers=None, **extra):
        super().__init__(error)
        self.headers = headers or {}
        self.status = status
        self.payload = {"ok": False, "error": error, **extra}


class Response:
    def __init__(self, payload, status=200, cookie=None, headers=None):
        self.payload = payload
        self.status = status
        self.cookie = cookie
        self.headers = headers or {}


class Request:
    """Everything a route handler needs, with auth and body parsing as explicit steps."""

    def __init__(self, handler, path):
        self.handler = handler
        self.path = path
        self.headers = handler.headers
        self._identity = None
        self._identity_loaded = False

    # --- identity -------------------------------------------------------
    @property
    def identity(self):
        if not self._identity_loaded:
            self._identity = identify(self.headers)
            self._identity_loaded = True
        return self._identity

    @property
    def session_id(self):
        return session_id_from_headers(self.headers)

    def require(self, permission):
        identity = self.identity
        if identity is None:
            raise HttpError(401, "authentication required")
        if permission not in identity[3]:
            raise HttpError(403, "permission denied")
        return identity

    def client_key(self):
        """Address used for throttling; on Render the proxy appends the real client last."""
        forwarded = self.headers.get("X-Forwarded-For", "")
        if forwarded:
            return forwarded.split(",")[-1].strip()
        return self.handler.client_address[0]

    # --- body -----------------------------------------------------------
    def json(self, error="invalid request", require_object=True):
        try:
            length = int(self.headers.get("Content-Length", "0") or 0)
            if length < 0 or length > config.MAX_BODY_BYTES:
                raise ValueError("invalid request size")
            raw = self.handler.rfile.read(length) if length else b"{}"
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError, ValueError):
            raise HttpError(400, error)
        if require_object and not isinstance(data, dict):
            raise HttpError(400, error)
        return data

    # --- cookies --------------------------------------------------------
    def session_cookie(self, value, max_age):
        forwarded = self.headers.get("X-Forwarded-Proto", "").split(",", 1)[0].strip().lower()
        origin_scheme = urlsplit(self.headers.get("Origin", "")).scheme.lower()
        secure = "; Secure" if forwarded == "https" or origin_scheme == "https" else ""
        return (f"{config.SESSION_COOKIE}={value}; Path=/; HttpOnly; SameSite=Strict; "
                f"Max-Age={max_age}{secure}")

    def same_origin(self):
        origin = self.headers.get("Origin")
        if not origin:
            return True
        origin_host = urlsplit(origin).netloc.lower()
        # Behind a reverse proxy / VPN gateway the Host header may be rewritten to an
        # internal name; the original public host then arrives in X-Forwarded-Host.
        candidates = {self.headers.get("Host", "").lower()}
        forwarded_host = self.headers.get("X-Forwarded-Host", "")
        if forwarded_host:
            candidates.add(forwarded_host.split(",")[0].strip().lower())
        return origin_host in candidates


class Router:
    def __init__(self):
        self._routes = {}

    def route(self, method, path, permission=None):
        """Register a handler. `permission` is enforced before the handler runs."""
        def decorator(func):
            self._routes[(method, path)] = (func, permission)
            return func
        return decorator

    def get(self, path, permission=None):
        return self.route("GET", path, permission)

    def post(self, path, permission=None):
        return self.route("POST", path, permission)

    def match(self, method, path):
        return self._routes.get((method, path))

    def has_path(self, path):
        return any(p == path for _, p in self._routes)


router = Router()
