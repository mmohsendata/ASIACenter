"""Application wiring and process entry point."""
import os
import threading
import webbrowser
from http.server import ThreadingHTTPServer

from . import config
from . import metrics, watchdog
from .backup import daily_backup_scheduler
from .storage import default_data, write_json
from .web.server import Handler
from .routes import admin, ai, audit, auth, backup, data, diagnostics, layouts, system  # noqa: F401  (importing registers the routes)


def prepare_storage():
    if config.ON_RENDER and not config.DATABASE.is_mount():
        raise RuntimeError(
            f"Persistent storage is not mounted at {config.DATABASE}. "
            "Attach a Render persistent disk at this path before starting."
        )
    config.DATABASE.mkdir(parents=True, exist_ok=True)
    if not config.DATA_FILE.exists():
        write_json(config.DATA_FILE, default_data())


def main():
    prepare_storage()
    server = ThreadingHTTPServer((config.HOST, config.PORT), Handler)
    server.daemon_threads = True
    if config.ON_RENDER:  # locally a restart would just be an annoyance
        threading.Thread(target=watchdog.run, args=(config.PORT,), name="watchdog", daemon=True).start()
    threading.Thread(target=metrics.flusher, name="metrics-flush", daemon=True).start()
    threading.Thread(target=daily_backup_scheduler, name="daily-full-backup", daemon=True).start()
    url = f"http://127.0.0.1:{config.PORT}/"
    print("Asia Center is running")
    print(url)
    if not config.ON_RENDER:
        print("Close this window to stop.")
        if not os.environ.get("ASIA_NO_BROWSER"):
            try:
                webbrowser.open(url)
            except Exception:
                pass
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        metrics.flush()
