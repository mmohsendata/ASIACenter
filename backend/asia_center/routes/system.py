"""Administrator analytics: website usage, server health and storage."""
import os
import platform
import shutil
import sys
import threading
import time
from collections import Counter

from .. import audit, config, metrics, trash
from ..security import SESSIONS
from ..storage import load_data
from ..web.http import router


def _process_memory():
    try:
        with open("/proc/self/status", encoding="utf-8") as f:
            for line in f:
                if line.startswith("VmRSS:"):
                    return int(line.split()[1]) * 1024
    except OSError:
        pass
    try:
        import resource
        usage = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        return usage if sys.platform == "darwin" else usage * 1024
    except Exception:
        return None


def _file_info(path):
    try:
        stat = path.stat()
        return {"size": stat.st_size, "modified": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(stat.st_mtime))}
    except OSError:
        return None


def _storage():
    base = config.DATABASE
    files = []
    for label, path in (("البيانات الرئيسية", config.DATA_FILE), ("المستخدمون والأدوار", config.USERS_FILE),
                        ("سجل التغييرات", config.AUDIT_FILE), ("المحذوفات", config.TRASH_FILE),
                        ("إصدار البيانات", config.META_FILE), ("إحصاءات الاستخدام", config.METRICS_FILE)):
        info = _file_info(path)
        if info:
            files.append({"name": path.name, "label": label, **info})
    backups = {"count": 0, "size": 0, "latest": None}
    if config.BACKUP_DIR.exists():
        for entry in config.BACKUP_DIR.iterdir():
            if entry.is_file():
                backups["count"] += 1
                size = entry.stat().st_size
                backups["size"] += size
                modified = entry.stat().st_mtime
                if backups["latest"] is None or modified > backups["latest"]["mtime"]:
                    backups["latest"] = {"name": entry.name, "mtime": modified}
    if backups["latest"]:
        backups["latest"] = {"name": backups["latest"]["name"],
                             "modified": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(backups["latest"]["mtime"]))}
    try:
        usage = shutil.disk_usage(base)
        disk = {"total": usage.total, "used": usage.used, "free": usage.free}
    except OSError:
        disk = None
    data_size = sum(f["size"] for f in files) + backups["size"]
    return {"path": str(base) if not config.ON_RENDER else "/var/data (Render disk)",
            "onRender": config.ON_RENDER, "files": files, "backups": backups, "disk": disk, "appDataBytes": data_size}


def _records():
    data = load_data()
    courses = data.get("courses", [])
    return [
        ("المواد", len(courses)),
        ("تسجيلات الطلاب", sum(len(c.get("students", [])) for c in courses)),
        ("المدفوعات", len(data.get("dailyPayments", []))),
        ("المصروفات", len(data.get("expenses", []))),
        ("التخصيصات", len(data.get("allocations", []))),
        ("القاعات", len(data.get("rooms", []))),
        ("سجلات الورك سبيس", len(data.get("workspace", []))),
        ("الملاك", len(data.get("owners", []))),
        ("الإقفالات", len(data.get("closings", []))),
    ]


def _activity():
    entries = audit.read_all()
    per_day = Counter(e.get("ts", "")[:10] for e in entries if e.get("ts"))
    days = sorted(per_day)[-30:]
    return {
        "total": len(entries),
        "perDay": [{"day": d, "events": per_day[d]} for d in days],
        "byUser": Counter(e.get("user") or "-" for e in entries).most_common(8),
        "byEntity": Counter(e.get("entity") or "-" for e in entries).most_common(8),
        "byAction": Counter(e.get("action") or "-" for e in entries).most_common(6),
        "firstEvent": entries[0].get("ts") if entries else None,
    }


@router.get("/api/system/stats", permission="system.view")
def system_stats(request):
    storage = _storage()
    activity = _activity()
    return {
        "usage": metrics.snapshot(30),
        "server": {
            "python": platform.python_version(), "platform": platform.platform(terse=True),
            "pid": os.getpid(), "threads": threading.active_count(), "cpus": os.cpu_count(),
            "load": list(os.getloadavg()) if hasattr(os, "getloadavg") else None,
            "memoryBytes": _process_memory(), "sessions": SESSIONS.count(),
            "environment": "Render" if config.ON_RENDER else "محلي",
            "serverTime": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        },
        "storage": storage,
        "records": [{"label": k, "count": v} for k, v in _records()],
        "trashItems": len(trash.list_items()),
        "activity": activity,
    }
