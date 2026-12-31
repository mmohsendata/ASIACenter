"""Append-only audit trail (JSON Lines). Entries are never edited or removed."""
import json
import os
import threading
import time

from . import config
from .ids import new_id

_LOCK = threading.Lock()


def _now():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def record(user, events, source="data", client=None):
    """Durably append events. Raises OSError if the log cannot be written."""
    if not events:
        return
    ts = _now()
    lines = []
    for event in events:
        entry = {"id": new_id(), "ts": ts, "user": user, "source": source}
        if client:
            entry["client"] = client
        entry.update(event)
        lines.append(json.dumps(entry, ensure_ascii=False))
    with _LOCK:
        config.AUDIT_FILE.parent.mkdir(parents=True, exist_ok=True)
        with config.AUDIT_FILE.open("a", encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")
            f.flush()
            os.fsync(f.fileno())


def read_all():
    if not config.AUDIT_FILE.exists():
        return []
    entries = []
    with config.AUDIT_FILE.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                entries.append(json.loads(line))
            except ValueError:
                continue  # a torn final line must not break the viewer
    return entries


def search(entity="", user="", action="", query="", date_from="", date_to="", limit=100, offset=0):
    """Newest first, filtered. Returns (page, total_matching)."""
    query = query.strip().casefold()
    matched = []
    for entry in reversed(read_all()):
        if entity and entry.get("entity") != entity:
            continue
        if user and entry.get("user") != user:
            continue
        if action and entry.get("action") != action:
            continue
        day = entry.get("ts", "")[:10]
        if date_from and day < date_from:
            continue
        if date_to and day > date_to:
            continue
        if query and query not in json.dumps(entry, ensure_ascii=False).casefold():
            continue
        matched.append(entry)
    return matched[offset:offset + limit], len(matched)
