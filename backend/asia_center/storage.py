"""File-based persistence: one JSON document per concern, written atomically."""
import json
import os
import threading
from pathlib import Path

from . import config

# Single re-entrant lock guarding every read-modify-write of the data files.
DATA_LOCK = threading.RLock()


def read_json(path, fallback):
    path = Path(path)
    if not path.exists():
        return fallback
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def write_json(path, data):
    """Write atomically: temp file + fsync + rename, so a crash never leaves a torn file."""
    path = Path(path)
    with DATA_LOCK:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(path.suffix + ".tmp")
        with tmp.open("w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)


def default_data():
    return {
        "courses": [],
        "allocations": [],
        "rooms": [],
        "roomColors": {},
        "workspace": [],
        "dailyPayments": [],
        "expenses": [],
        "expenseCategories": [],
        "owners": [],
        "closings": [],
    }


def with_defaults(data):
    """Fill in any top-level collections missing from a stored document."""
    for key, value in default_data().items():
        data.setdefault(key, value)
    return data


def load_data():
    """Read the data document, giving legacy records ids (persisted once) so they are trackable."""
    from .ids import ensure_ids
    with DATA_LOCK:
        data = with_defaults(read_json(config.DATA_FILE, default_data()))
        from .validation import migrate_expense_categories
        changed = ensure_ids(data)
        changed = migrate_expense_categories(data) or changed
        if changed:
            write_json(config.DATA_FILE, data)
        return data


def save_data(data):
    write_json(config.DATA_FILE, data)


def empty_user_store():
    return {"users": {}, "roles": []}


def get_user_store():
    return read_json(config.USERS_FILE, empty_user_store())


def save_user_store(store):
    write_json(config.USERS_FILE, store)
