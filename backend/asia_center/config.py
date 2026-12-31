"""Runtime configuration. Everything is read once from the environment."""
import os
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent.parent
FRONTEND = ROOT / "frontend"

ON_RENDER = bool(os.environ.get("RENDER"))
DEFAULT_DATABASE = "/var/data" if ON_RENDER else str(ROOT / "database")
DATABASE = Path(os.environ.get("DATA_DIR", DEFAULT_DATABASE))
DATA_FILE = DATABASE / "db.json"
USERS_FILE = DATABASE / "users.json"
BACKUP_DIR = DATABASE / "backups"
AUDIT_FILE = DATABASE / "audit.jsonl"
TRASH_FILE = DATABASE / "trash.json"
META_FILE = DATABASE / "meta.json"
METRICS_FILE = DATABASE / "metrics.json"
LAYOUTS_FILE = DATABASE / "layouts.json"

HOST = "0.0.0.0"
PORT = int(os.environ.get("PORT", "8080"))

SESSION_COOKIE = "asia_session"
SESSION_MAX_AGE = 8 * 60 * 60
PASSWORD_ITERATIONS = 310_000
MAX_BODY_BYTES = 12 * 1024 * 1024

# Brute-force protection for /api/auth/login (per client address).
LOGIN_MAX_FAILURES = 8
LOGIN_WINDOW_SECONDS = 15 * 60

BACKUP_TIMEZONE = ZoneInfo("Africa/Cairo")
BACKUP_HOUR = 5
BACKUP_MINUTE = 0
