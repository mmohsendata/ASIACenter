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

## Change tracking and soft delete
Every write to business data goes through `changes.commit()`:
version check -> copy removed records to `trash.json` -> append to `audit.jsonl` -> save `db.json`.
- **Audit log** (`audit.jsonl`, append-only): computed server-side from old vs new data, so the browser
  cannot skip it. Records who, when, what, and before/after values; also logins, failed logins,
  password changes, user/role changes, backup export/restore/email.
- **Soft delete**: nothing is ever purged. Removed courses, students, paid sessions, payments, expenses,
  workspace rows, owners, closings, allocations and rooms are kept in `trash.json` and restored from the
  *Trash* page (restore needs the same permission as editing that data). Users/roles are flagged
  `deleted` in `users.json`. A full-system restore first saves `backups/pre_restore_<time>.json`.
- **Overwrite protection**: `/api/data` returns `X-Data-Version`; saves send `If-Match`. A stale save gets
  409 `conflict` instead of silently overwriting someone else's work.
- Records get stable `id`s (assigned once, on first load of legacy data) so a rename is an update, not a delete.
- Permission `audit.view` (granted automatically to roles with user-management access) gates the log.

## Self-service corrections (no developer needed)
All live inside the existing screens, gated by the usual permissions, and every one is in the change log:
payments (edit / cancel with reason / reactivate, session fees too) and a balance check on *Payment history*;
expenses (edit in place); students (move to another course, merge duplicates, duplicate warning) from the
edit-student dialog; room and owner rename; closings (undo a distribution, reopen, cancel).
Cancelled payments stay on record, are struck through, and never count in totals. Edits that touch a
closed period or a future date ask for confirmation first.

## Expense categories
`expenseCategories` is a managed list (dropdown + *Manage categories* dialog). The server rejects any expense whose
category is not in the list; renaming a category updates its expenses; only unused categories can be deleted (soft).
Legacy free-text types are folded into the list on first load.

## AI insights (bring your own AI account)
*AI insights* page (`js/modules/ai.js`, permission `ai.use`, admin-level roles). The user picks Claude, ChatGPT or
Gemini or Copilot (Azure OpenAI) and pastes **their own API key**; the browser calls the provider directly, so the key and the
answer never touch this server (key kept in `sessionStorage`, or `localStorage` if the user opts in).
- Default payload = anonymous aggregates only. Student names/phones are sent only if the user ticks an explicit box;
  a *Preview* button shows exactly what leaves the browser; a consent prompt appears once per session.
- `POST /api/ai/log` records provider, model, scope and size in the change log (client-reported; no question/answer/key).
- CSP `connect-src` allows only `api.anthropic.com`, `api.openai.com`, `generativelanguage.googleapis.com` (Gemini) and Azure OpenAI hosts.
- Microsoft 365 Copilot and GitHub Copilot expose no public chat API; "Copilot" here means Azure OpenAI.

## Deployment (Render)
`render.yaml` is unchanged: `python backend/server.py`, health check `/api/auth/session`,
disk mounted at `/var/data`. Pushes to `main` auto-deploy.
Optional env vars: `ASIA_GMAIL_ADDRESS`, `ASIA_GMAIL_APP_PASSWORD` (email backups), `DATA_DIR`.


## System analytics and reliability
- **تحليلات النظام والخادم** page (`system.view`, admin-level): server uptime/memory/load/sessions, disk and file sizes,
  record counts, request volume, unique (anonymous, hashed) visitors, latency, errors, browsers/devices, peak hours and
  change-log activity. Usage aggregates are kept in `metrics.json` on the data disk (last 90 days).
- **Watchdog** (`watchdog.py`, Render only): the server checks its own `/api/auth/session` every minute and exits after
  three consecutive failures so Render restarts it immediately instead of leaving a wedged process up. Idle client
  connections are dropped after 60 s, and the backup scheduler thread survives any error.
- `render.yaml` already uses the `starter` plan (no free-tier spin-down). For outside-in monitoring, point an uptime
  monitor (e.g. UptimeRobot) at `/api/auth/session`.
