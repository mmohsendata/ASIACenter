# Asia Center

Course, attendance, payment and accounting management for the center. Pure Python standard
library on the back end (no dependencies), vanilla JS on the front end, **file-based storage**.

## Run locally
    python backend/server.py        # or start.bat on Windows
    python -m unittest discover -s tests -v

## Back end — `backend/asia_center/`
| Module | Responsibility |
|---|---|
| `config.py` | Environment-driven settings (paths, ports, limits) |
| `storage.py` | Atomic, fsync'd JSON read/write behind one lock (`db.json`, `users.json`) |
| `permissions.py` | Permission catalogue, role resolution, change/delete permission analysis |
| `validation.py` | Data-shape validation and legacy migrations |
| `security.py` | PBKDF2 passwords, session store, login throttling |
| `backup.py` | Full backups, 05:00 Cairo daily scheduler, email delivery |
| `web/http.py` | `Request`, `Response`, `HttpError`, and the decorator-based `Router` |
| `web/server.py` | HTTP transport, security headers, static files |
| `routes/*.py` | One module per API area: `auth`, `admin`, `data`, `backup`, `diagnostics` |

Adding an endpoint = one function with `@router.get/post(path, permission=...)` in `routes/`.
`backend/server.py` stays as the entry point so Render's start command is unchanged.

## Front end — `frontend/`
- `css/theme.css` — design tokens; light by default, dark via `html[data-theme="dark"]`.
  **Never hardcode colors in components; use the tokens.** Canvas charts read tokens via `chartTheme()`.
- `css/style.css` — components and responsive rules (phones ≤600px, tablets ≤1100px, laptops).
- `js/theme-init.js` — runs in `<head>` to avoid a flash of the wrong theme.
- `js/modules/*.js` — feature modules (classic scripts sharing globals; load order is in `index.html`).
- `vendor/` — self-hosted Font Awesome and Cairo (no third-party CDN calls).
- `diagnostics.html` — connectivity self-check for VPN/proxy problems.

## Deployment (Render)
`render.yaml` is unchanged: `python backend/server.py`, health check `/api/auth/session`,
disk mounted at `/var/data`. Pushes to `main` auto-deploy.
Optional env vars: `ASIA_GMAIL_ADDRESS`, `ASIA_GMAIL_APP_PASSWORD` (email backups), `DATA_DIR`.
