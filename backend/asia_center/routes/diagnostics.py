"""Unauthenticated, non-sensitive endpoints used by /diagnostics.html to debug connectivity
(proxies, VPNs, cookie blocking). They only echo what the browser already sent."""
import time

from ..web.http import Response, router

DIAG_COOKIE = "asia_diag"


@router.get("/api/diag")
def diag(request):
    return {
        "ok": True,
        "serverTime": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "host": request.headers.get("Host", ""),
        "forwardedHost": request.headers.get("X-Forwarded-Host", ""),
        "forwardedProto": request.headers.get("X-Forwarded-Proto", ""),
        "via": request.headers.get("Via", ""),
        "cookieReceived": DIAG_COOKIE in request.headers.get("Cookie", ""),
    }


@router.get("/api/diag/cookie")
def diag_cookie(request):
    secure = "; Secure" if request.headers.get("X-Forwarded-Proto", "").lower().startswith("https") else ""
    cookie = f"{DIAG_COOKIE}=1; Path=/; HttpOnly; SameSite=Strict; Max-Age=300{secure}"
    return Response({"ok": True}, cookie=cookie)


@router.post("/api/diag/echo")
def diag_echo(request):
    """Reaching this proves a same-origin POST survives the network path."""
    request.json()
    return {"ok": True, "origin": request.headers.get("Origin", "")}
