"""Self-health watchdog. If the server stops answering its own health endpoint (a wedged process
is the usual reason a site 'goes down after a while'), exit so the platform restarts it at once."""
import http.client
import os
import time

CHECK_SECONDS = 60
TIMEOUT_SECONDS = 15
MAX_CONSECUTIVE_FAILURES = 3


def healthy(port):
    try:
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=TIMEOUT_SECONDS)
        conn.request("GET", "/api/auth/session")
        ok = conn.getresponse().status == 200
        conn.close()
        return ok
    except Exception:
        return False


def run(port, check_seconds=CHECK_SECONDS, exit_func=None):
    exit_func = exit_func or (lambda: os._exit(1))
    failures = 0
    time.sleep(check_seconds)  # grace period while the server finishes starting
    while True:
        failures = 0 if healthy(port) else failures + 1
        if failures:
            print("Watchdog: health check failed (%d/%d)" % (failures, MAX_CONSECUTIVE_FAILURES))
        if failures >= MAX_CONSECUTIVE_FAILURES:
            print("Watchdog: server unresponsive, exiting so it is restarted")
            exit_func()
            return
        time.sleep(check_seconds)
