"""Soft-delete store. Removed records are copied here *before* they leave the live data, and
nothing in the application ever purges this file."""
import time

from . import config
from .ids import new_id
from .storage import DATA_LOCK, read_json, write_json


def _load():
    return read_json(config.TRASH_FILE, [])


def add(records, user):
    if not records:
        return
    now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    with DATA_LOCK:
        items = _load()
        for record in records:
            items.append({"id": new_id(), "deletedAt": now, "deletedBy": user, **record})
        write_json(config.TRASH_FILE, items)


def list_items():
    """Metadata only (no payload), newest first."""
    out = []
    for item in reversed(_load()):
        out.append({k: v for k, v in item.items() if k != "payload"})
    return out


def get(trash_id):
    return next((item for item in _load() if item["id"] == trash_id), None)


def mark_restored(trash_id, user):
    with DATA_LOCK:
        items = _load()
        for item in items:
            if item["id"] == trash_id:
                item["restoredAt"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                item["restoredBy"] = user
        write_json(config.TRASH_FILE, items)
