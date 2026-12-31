"""Backup, restore, and email-delivery endpoints."""
import os
import re
import smtplib
import time

from .. import audit, config
from ..changes import _bump_version
from ..backup import build_full_backup, send_backup_email
from ..security import SESSIONS
from ..storage import DATA_LOCK, default_data, empty_user_store, read_json, write_json
from ..validation import migrate_expense_categories, valid_data_shape, valid_user_store
from ..web.http import HttpError, router

EMAIL_RE = re.compile(r"[^\s@]+@[^\s@]+\.[^\s@]+")


@router.get("/api/data/export", permission="backups.view")
def export_backup(request):
    audit.record(request.identity[1], [{"action": "export", "entity": "backup", "label": "full backup"}],
                 "backup", request.client_key())
    return build_full_backup()


@router.post("/api/send-backup", permission="backups.edit")
def email_backup(request):
    data = request.json("بيانات الطلب غير صالحة.")
    recipient = str(data.get("recipient") or "").strip()
    if not EMAIL_RE.fullmatch(recipient):
        raise HttpError(400, "عنوان البريد الإلكتروني غير صالح.")
    if (not EMAIL_RE.fullmatch(os.environ.get("ASIA_GMAIL_ADDRESS", "").strip())
            or not re.sub(r"\s+", "", os.environ.get("ASIA_GMAIL_APP_PASSWORD", ""))):
        raise HttpError(503, "لم يتم إعداد Gmail على هذا الكمبيوتر. اضبط ASIA_GMAIL_ADDRESS "
                             "وASIA_GMAIL_APP_PASSWORD ثم أعد تشغيل البرنامج.")
    try:
        send_backup_email(recipient)
        audit.record(request.identity[1], [{"action": "email", "entity": "backup", "label": recipient}],
                     "backup", request.client_key())
    except (smtplib.SMTPException, OSError, RuntimeError) as exc:
        print("Backup email delivery failed: %s" % type(exc).__name__)
        raise HttpError(502, "تعذر إرسال البريد عبر Gmail. تحقق من إعدادات حساب المرسل واتصال الإنترنت.")
    return {"ok": True}


@router.post("/api/data/restore", permission="backups.delete")
def restore_backup(request):
    data = request.json("invalid backup data", require_object=False)
    if not isinstance(data, dict):
        raise HttpError(400, "invalid backup structure")
    is_full_backup = data.get("format") == "asia-center-backup"
    account_store = None
    if is_full_backup:
        if data.get("version") != 1 or not isinstance(data.get("data"), dict):
            raise HttpError(400, "unsupported backup format")
        backup_data = data["data"]
        account_store = data.get("accounts")
        if not valid_user_store(account_store):
            raise HttpError(400, "invalid account data in backup")
    else:
        backup_data = data
    for key, value in default_data().items():
        backup_data.setdefault(key, value)
    migrate_expense_categories(backup_data)
    if not valid_data_shape(backup_data):
        raise HttpError(400, "invalid backup structure")
    with DATA_LOCK:
        # Soft-delete for a bulk replace: keep a full copy of what is being overwritten.
        stamp = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
        write_json(config.BACKUP_DIR / f"pre_restore_{stamp}.json", build_full_backup())
        audit.record(request.identity[1], [{
            "action": "restore", "entity": "backup", "label": "full restore" if is_full_backup else "data restore",
            "context": f"previous state saved as pre_restore_{stamp}.json"}], "backup", request.client_key())
        previous_data = read_json(config.DATA_FILE, default_data())
        previous_accounts = read_json(config.USERS_FILE, empty_user_store()) if is_full_backup else None
        try:
            write_json(config.DATA_FILE, backup_data)
            if is_full_backup:
                write_json(config.USERS_FILE, account_store)
        except OSError:
            write_json(config.DATA_FILE, previous_data)
            if is_full_backup:
                write_json(config.USERS_FILE, previous_accounts)
            raise
        _bump_version()  # any page open on the old data must reload before saving again
    if is_full_backup:
        SESSIONS.clear()
    return {"ok": True}
