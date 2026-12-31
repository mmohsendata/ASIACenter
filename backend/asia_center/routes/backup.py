"""Backup, restore, and email-delivery endpoints."""
import os
import re
import smtplib

from .. import config
from ..backup import build_full_backup, send_backup_email
from ..security import SESSIONS
from ..storage import DATA_LOCK, default_data, empty_user_store, read_json, write_json
from ..validation import valid_data_shape, valid_user_store
from ..web.http import HttpError, router

EMAIL_RE = re.compile(r"[^\s@]+@[^\s@]+\.[^\s@]+")


@router.get("/api/data/export", permission="backups.view")
def export_backup(request):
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
    if not valid_data_shape(backup_data):
        raise HttpError(400, "invalid backup structure")
    with DATA_LOCK:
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
    if is_full_backup:
        SESSIONS.clear()
    return {"ok": True}
