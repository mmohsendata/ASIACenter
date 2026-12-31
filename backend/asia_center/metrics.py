"""Lightweight request metrics. Daily aggregates are kept in memory and flushed to metrics.json
(file based, like everything else) so usage history survives restarts and deploys."""
import hashlib
import json
import os
import threading
import time
from collections import deque

from . import config

KEEP_DAYS = 90
FLUSH_SECONDS = 60
_LOCK = threading.Lock()
_STARTED = time.time()
_DAYS = {}
_RECENT_LATENCY = deque(maxlen=1000)
_RECENT_ERRORS = deque(maxlen=25)
_DIRTY = False
_LOADED = False
_SALT = os.urandom(8).hex()


def _today():
    return time.strftime("%Y-%m-%d", time.gmtime())


def _empty_day():
    return {"requests": 0, "api": 0, "static": 0, "status": {"2xx": 0, "3xx": 0, "4xx": 0, "5xx": 0},
            "ms": 0.0, "maxMs": 0.0, "routes": {}, "visitors": [], "browsers": {}, "devices": {},
            "hours": [0] * 24, "loginFailures": 0}


def _load():
    global _LOADED
    if _LOADED:
        return
    _LOADED = True
    try:
        with config.METRICS_FILE.open("r", encoding="utf-8") as f:
            _DAYS.update(json.load(f).get("days", {}))
    except (OSError, ValueError):
        pass


def browser_of(user_agent):
    ua = (user_agent or "").lower()
    if not ua:
        return "unknown", "desktop"
    device = "tablet" if ("ipad" in ua or "tablet" in ua) else "mobile" if ("mobi" in ua or "android" in ua or "iphone" in ua) else "desktop"
    for needle, name in (("edg/", "Edge"), ("opr/", "Opera"), ("firefox", "Firefox"), ("chrome", "Chrome"),
                         ("safari", "Safari"), ("curl", "curl"), ("python", "script"), ("bot", "bot")):
        if needle in ua:
            return name, device
    return "other", device


def record(path, status, elapsed_ms, client, user_agent):
    """Called once per finished request."""
    global _DIRTY
    is_api = path.startswith("/api/")
    if path.startswith("/api/system/"):
        return  # the dashboard polling itself would distort the numbers
    browser, device = browser_of(user_agent)
    visitor = hashlib.sha256((_SALT + str(client)).encode()).hexdigest()[:10]
    with _LOCK:
        _load()
        day = _DAYS.setdefault(_today(), _empty_day())
        day["requests"] += 1
        day["api" if is_api else "static"] += 1
        bucket = f"{status // 100}xx"
        day["status"][bucket] = day["status"].get(bucket, 0) + 1
        day["ms"] += elapsed_ms
        day["maxMs"] = max(day["maxMs"], elapsed_ms)
        route = path if is_api else "(ملفات الواجهة)"
        if route in day["routes"] or len(day["routes"]) < 60:
            entry = day["routes"].setdefault(route, {"n": 0, "ms": 0.0, "err": 0})
            entry["n"] += 1
            entry["ms"] += elapsed_ms
            if status >= 500:
                entry["err"] += 1
        if visitor not in day["visitors"] and len(day["visitors"]) < 5000:
            day["visitors"].append(visitor)
        day["browsers"][browser] = day["browsers"].get(browser, 0) + 1
        day["devices"][device] = day["devices"].get(device, 0) + 1
        day["hours"][time.gmtime().tm_hour] += 1
        if path == "/api/auth/login" and status in (401, 429):
            day["loginFailures"] += 1
        if is_api:
            _RECENT_LATENCY.append(elapsed_ms)
        if status >= 500:
            _RECENT_ERRORS.append({"ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                                   "path": path, "status": status})
        _DIRTY = True


def flush():
    global _DIRTY
    with _LOCK:
        if not _DIRTY:
            return
        cutoff = sorted(_DAYS)[-KEEP_DAYS:]
        for key in [k for k in _DAYS if k not in cutoff]:
            del _DAYS[key]
        payload = json.dumps({"days": _DAYS}, ensure_ascii=False)
        _DIRTY = False
    try:
        config.METRICS_FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = config.METRICS_FILE.with_suffix(".json.tmp")
        tmp.write_text(payload, encoding="utf-8")
        os.replace(tmp, config.METRICS_FILE)
    except OSError as exc:
        print("metrics flush failed: %r" % exc)


def flusher():
    while True:
        time.sleep(FLUSH_SECONDS)
        flush()


def snapshot(days=30):
    """Aggregated view for the analytics page."""
    with _LOCK:
        _load()
        keys = sorted(_DAYS)[-days:]
        series = []
        totals = {"requests": 0, "api": 0, "static": 0, "ms": 0.0, "5xx": 0, "4xx": 0}
        browsers, devices, routes = {}, {}, {}
        hours = [0] * 24
        visitors_all = set()
        for key in keys:
            d = _DAYS[key]
            series.append({"day": key, "requests": d["requests"], "errors": d["status"].get("5xx", 0) + d["status"].get("4xx", 0),
                           "visitors": len(d["visitors"]),
                           "avgMs": round(d["ms"] / d["requests"], 1) if d["requests"] else 0})
            totals["requests"] += d["requests"]
            totals["api"] += d["api"]
            totals["static"] += d["static"]
            totals["ms"] += d["ms"]
            totals["5xx"] += d["status"].get("5xx", 0)
            totals["4xx"] += d["status"].get("4xx", 0)
            visitors_all.update(d["visitors"])
            for name, n in d["browsers"].items():
                browsers[name] = browsers.get(name, 0) + n
            for name, n in d["devices"].items():
                devices[name] = devices.get(name, 0) + n
            for i, n in enumerate(d["hours"]):
                hours[i] += n
            for name, r in d["routes"].items():
                acc = routes.setdefault(name, {"n": 0, "ms": 0.0, "err": 0})
                acc["n"] += r["n"]
                acc["ms"] += r["ms"]
                acc["err"] += r["err"]
        latencies = sorted(_RECENT_LATENCY)

        def pct(p):
            return round(latencies[min(len(latencies) - 1, int(len(latencies) * p))], 1) if latencies else 0

        top = sorted(routes.items(), key=lambda kv: -kv[1]["n"])[:12]
        return {
            "days": series,
            "totals": {"requests": totals["requests"], "api": totals["api"], "static": totals["static"],
                       "clientErrors": totals["4xx"], "serverErrors": totals["5xx"],
                       "avgMs": round(totals["ms"] / totals["requests"], 1) if totals["requests"] else 0,
                       "uniqueVisitors": len(visitors_all)},
            "latency": {"p50": pct(0.5), "p95": pct(0.95), "max": round(latencies[-1], 1) if latencies else 0,
                        "samples": len(latencies)},
            "browsers": browsers, "devices": devices, "hours": hours,
            "topRoutes": [{"route": k, "count": v["n"], "avgMs": round(v["ms"] / v["n"], 1) if v["n"] else 0,
                           "errors": v["err"]} for k, v in top],
            "recentErrors": list(_RECENT_ERRORS)[::-1],
            "startedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(_STARTED)),
            "uptimeSeconds": int(time.time() - _STARTED),
        }
