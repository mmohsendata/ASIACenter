"""Per-user dashboard layouts (the widget board and its saved bookmarks). Preferences only, not business
data, so they are not audited and never touch db.json."""
import json

from .. import config
from ..storage import DATA_LOCK, read_json, write_json
from ..web.http import HttpError, router

MAX_WIDGETS = 40
MAX_BOOKMARKS = 30
MAX_BYTES = 96 * 1024


def _text(value, limit):
    return value[:limit] if isinstance(value, str) else ""


def _widget(raw):
    if not isinstance(raw, dict):
        raise HttpError(400, "invalid layout")
    try:
        w, h = int(raw.get("w", 4)), int(raw.get("h", 4))
        limit = int(raw.get("limit", 5))
    except (TypeError, ValueError):
        raise HttpError(400, "invalid layout")
    widget = {"id": _text(raw.get("id"), 40), "source": _text(raw.get("source"), 40), "type": _text(raw.get("type"), 20),
              "title": _text(raw.get("title"), 80), "w": max(1, min(12, w)), "h": max(1, min(14, h)),
              "limit": max(1, min(30, limit))}
    if not widget["id"] or not widget["source"] or not widget["type"]:
        raise HttpError(400, "invalid layout")
    return widget


def _layout(raw):
    if not isinstance(raw, dict) or not isinstance(raw.get("widgets"), list) or len(raw["widgets"]) > MAX_WIDGETS:
        raise HttpError(400, "invalid layout")
    return {"widgets": [_widget(w) for w in raw["widgets"]]}


def clean_store(raw):
    if not isinstance(raw, dict):
        raise HttpError(400, "invalid layout")
    store = {"current": _layout(raw["current"]) if raw.get("current") else None, "bookmarks": {}}
    bookmarks = raw.get("bookmarks") or {}
    if not isinstance(bookmarks, dict) or len(bookmarks) > MAX_BOOKMARKS:
        raise HttpError(400, "too many bookmarks")
    for name, layout in bookmarks.items():
        name = _text(name, 60).strip()
        if name:
            store["bookmarks"][name] = _layout(layout)
    return store


@router.get("/api/layouts", permission="data.view")
def get_layouts(request):
    store = read_json(config.LAYOUTS_FILE, {}).get(request.identity[1])
    return {"layouts": store or {"current": None, "bookmarks": {}}}


@router.post("/api/layouts", permission="data.view")
def save_layouts(request):
    data = request.json()
    store = clean_store(data.get("layouts"))
    if len(json.dumps(store, ensure_ascii=False)) > MAX_BYTES:
        raise HttpError(400, "layout too large")
    with DATA_LOCK:
        everything = read_json(config.LAYOUTS_FILE, {})
        everything[request.identity[1]] = store
        write_json(config.LAYOUTS_FILE, everything)
    return {"ok": True}
