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


FALLBACK_PORTS = (8080, 8081, 8082, 8000, 8888, 5000, 3000, 0)  # 0 = let the OS pick any free port


def bind_server():
    """Bind the HTTP server. Locally, a busy or reserved port (another program, a VPN client, Windows' reserved
    ranges) must not stop the app: try the next ports and, as a last resort, loopback only.
    On Render the port is dictated by the platform, so no fallback is attempted."""
    explicit = "PORT" in os.environ
    ports = [config.PORT] if (config.ON_RENDER or explicit) else [config.PORT] + [p for p in FALLBACK_PORTS if p != config.PORT]
    hosts = [config.HOST] if config.ON_RENDER else [config.HOST, "127.0.0.1"]
    last_error = None
    for host in hosts:
        for port in ports:
            try:
                server = ThreadingHTTPServer((host, port), Handler)
                if port != config.PORT or host != config.HOST:
                    print("Note: could not use %s:%s, listening on %s:%s instead" % (config.HOST, config.PORT, host, server.server_address[1]))
                return server
            except OSError as exc:
                last_error = exc
                print("Cannot listen on %s:%s (%s)" % (host, port, exc))
    raise RuntimeError("No usable network port was found (%s). Close the program using it, "
                       "or set PORT to a free port number." % last_error)


def main():
    prepare_storage()
    server = bind_server()
    port = server.server_address[1]
    server.daemon_threads = True
    if config.ON_RENDER:  # locally a restart would just be an annoyance
        threading.Thread(target=watchdog.run, args=(port,), name="watchdog", daemon=True).start()
    threading.Thread(target=metrics.flusher, name="metrics-flush", daemon=True).start()
    threading.Thread(target=daily_backup_scheduler, name="daily-full-backup", daemon=True).start()
    url = f"http://127.0.0.1:{port}/"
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
