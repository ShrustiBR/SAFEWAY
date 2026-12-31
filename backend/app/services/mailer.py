from __future__ import annotations

import smtplib
from email.message import EmailMessage

from app.config import get_settings

settings = get_settings()


def send_email(to: str, subject: str, body: str) -> bool:
    """Returns True only if the SMTP server accepted the message."""
    if not settings.email_enabled:
        return False
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = settings.smtp_from, to, subject
    msg.set_content(body)
    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as s:
            s.starttls()
            if settings.smtp_user:
                s.login(settings.smtp_user, settings.smtp_password)
            s.send_message(msg)
        return True
    except (smtplib.SMTPException, OSError) as e:
        print(f"Email not sent: {type(e).__name__}: {e}", flush=True)  # visible in Vercel logs
        return False
