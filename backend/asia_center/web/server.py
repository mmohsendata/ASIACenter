"""HTTP transport: dispatches API routes through the router, serves static files otherwise."""
import json
import time
from http.server import SimpleHTTPRequestHandler
from urllib.parse import unquote

from .. import config, metrics
from .http import HttpError, Request, Response, router

# Fonts and icons are self-hosted (frontend/vendor), so nothing third-party is allowed.
# Inline handlers/styles are still used by the UI, hence 'unsafe-inline'.
CONTENT_SECURITY_POLICY = "; ".join((
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data:",
    # AI insights: the browser talks to the provider the user chose, with the user's own key.
    "connect-src 'self' https://api.anthropic.com https://api.openai.com https://generativelanguage.googleapis.com "
    "https://*.openai.azure.com https://*.cognitiveservices.azure.com https://*.services.ai.azure.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
))


class Handler(SimpleHTTPRequestHandler):
    # Drop connections that stall (half-open clients, scanners) instead of pinning a thread forever.
    timeout = 60

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(config.FRONTEND), **kwargs)

    # --- plumbing ---------------------------------------------------------
    def log_message(self, format, *args):
        print("[%s] %s" % (self.log_date_time_string(), format % args))

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "same-origin")
        self.send_header("Content-Security-Policy", CONTENT_SECURITY_POLICY)
        if self.headers.get("X-Forwarded-Proto", "").split(",", 1)[0].strip().lower() == "https":
            self.send_header("Strict-Transport-Security", "max-age=31536000")
        if self.path.split("?", 1)[0].lower().endswith((".html", ".js", ".css")):
            self.send_header("Cache-Control", "no-cache, must-revalidate")
        super().end_headers()

    def _send_json(self, payload, status=200, cookie=None, headers=None):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if cookie is not None:
            self.send_header("Set-Cookie", cookie)
        for name, value in (headers or {}).items():
            self.send_header(name, str(value))
        self.end_headers()
        self.wfile.write(body)

    # --- dispatch ---------------------------------------------------------
    def _dispatch(self, method):
        path = unquote(self.path.split("?", 1)[0])
        request = Request(self, path)
        if method == "POST" and path.startswith("/api/") and not request.same_origin():
            self._send_json({"ok": False, "error": "cross-origin request rejected"}, 403)
            return True
        match = router.match(method, path)
        if match is None:
            return False
        func, permission = match
        try:
            if permission:
                request.require(permission)
            result = func(request)
        except HttpError as exc:
            self._send_json(exc.payload, exc.status, headers=exc.headers)
            return True
        except Exception as exc:  # never leak internals or drop the connection
            print("Unhandled error on %s %s: %r" % (method, path, exc))
            self._send_json({"ok": False, "error": "internal error"}, 500)
            return True
        if isinstance(result, Response):
            self._send_json(result.payload, result.status, result.cookie, result.headers)
        else:
            self._send_json(result)
        return True

    # --- metrics ----------------------------------------------------------
    def send_response(self, code, message=None):
        self._status = code
        super().send_response(code, message)

    def _measured(self, handler):
        started = time.perf_counter()
        self._status = 0
        try:
            handler()
        finally:
            try:
                path = unquote(self.path.split("?", 1)[0])
                forwarded = self.headers.get("X-Forwarded-For", "")
                client = forwarded.split(",")[-1].strip() if forwarded else self.client_address[0]
                metrics.record(path, self._status or 500, (time.perf_counter() - started) * 1000,
                               client, self.headers.get("User-Agent", ""))
            except Exception:
                pass  # metrics must never break a request

    def do_GET(self):
        self._measured(self._handle_get)

    def do_POST(self):
        self._measured(self._handle_post)

    def _handle_get(self):
        if self._dispatch("GET"):
            return
        if unquote(self.path.split("?", 1)[0]) in ("/", "/index.html"):
            self.path = "/index.html"
        return super().do_GET()

    def _handle_post(self):
        if self._dispatch("POST"):
            return
        self.send_error(404, "Not Found")
