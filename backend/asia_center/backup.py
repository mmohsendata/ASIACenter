"""Full-system backups: building, daily scheduling, and email delivery."""
import json
import os
import re
import smtplib
import ssl
import time
from datetime import date, datetime, timedelta
from email.message import EmailMessage

from . import config
from .storage import DATA_LOCK, empty_user_store, load_data, read_json, write_json


def build_full_backup():
    with DATA_LOCK:
        return {
            "format": "asia-center-backup",
            "version": 1,
            "createdAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "data": load_data(),
            "accounts": read_json(config.USERS_FILE, empty_user_store()),
        }


def daily_backup_path(day):
    return config.BACKUP_DIR / f"asia_center_backup_{day.isoformat()}.json"


def run_daily_backup(now):
    backup_file = daily_backup_path(now.date())
    with DATA_LOCK:
        if backup_file.exists():
            return backup_file
        write_json(backup_file, build_full_backup())
    return backup_file


def seconds_until_next_daily_backup(now):
    scheduled_today = now.replace(hour=config.BACKUP_HOUR, minute=config.BACKUP_MINUTE, second=0, microsecond=0)
    if now >= scheduled_today and not daily_backup_path(now.date()).exists():
        return 0
    next_backup = scheduled_today if now < scheduled_today else scheduled_today + timedelta(days=1)
    return max(1, (next_backup - now).total_seconds())


def daily_backup_scheduler():
    while True:
        now = datetime.now(config.BACKUP_TIMEZONE)
        wait_seconds = seconds_until_next_daily_backup(now)
        if wait_seconds == 0:
            try:
                saved_file = run_daily_backup(now)
                print(f"Daily full backup saved: {saved_file}")
            except (OSError, ValueError, TypeError) as exc:
                print(f"Daily full backup failed: {exc}")
                time.sleep(60)
                continue
            continue

        time.sleep(wait_seconds)



def send_backup_email(recipient):
    sender = os.environ.get("ASIA_GMAIL_ADDRESS", "").strip()
    app_password = re.sub(r"\s+", "", os.environ.get("ASIA_GMAIL_APP_PASSWORD", ""))
    if not sender or not app_password:
        raise RuntimeError("Email sender is not configured")

    backup = build_full_backup()
    message = EmailMessage()
    message["Subject"] = f"نسخة احتياطية - بيانات سنتر آسيا بتاريخ {date.today().isoformat()}"
    message["From"] = sender
    message["To"] = recipient
    message.set_content("مرفق نسخة بيانات سنتر آسيا الاحتياطية.")
    message.add_attachment(
        json.dumps(backup, ensure_ascii=False, indent=2).encode("utf-8"),
        maintype="application",
        subtype="json",
        filename=f"asia_center_backup_{date.today().isoformat()}.json",
    )

    context = ssl.create_default_context()
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, context=context, timeout=30) as smtp:
        smtp.login(sender, app_password)
        smtp.send_message(message)
