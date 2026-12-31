"""Emergency / journey notifications.

Real delivery happens ONLY when Twilio credentials are configured. Otherwise
every message is stored with status "simulated" and the API says so plainly;
nothing is ever reported as delivered when it was not.
"""
from __future__ import annotations

import httpx
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Notification, TrustedContact

settings = get_settings()


def delivery_mode() -> str:
    if settings.sms_enabled:
        return "sms"
    if settings.whatsapp_enabled:
        return "whatsapp"
    return "simulation"


async def _send_sms(to: str, body: str, whatsapp: bool = False) -> tuple[str, str | None, str | None]:
    url = f"https://api.twilio.com/2010-04-01/Accounts/{settings.twilio_sid}/Messages.json"
    sender = settings.twilio_from
    if whatsapp:
        sender = settings.twilio_whatsapp_from
        sender = sender if sender.startswith("whatsapp:") else f"whatsapp:{sender}"
        to = f"whatsapp:{to}"
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            r = await client.post(url, data={"To": to, "From": sender, "Body": body[:1500]},
                                  auth=(settings.twilio_sid, settings.twilio_token))
        if r.status_code in (200, 201):
            return "sent", r.json().get("sid"), None
        return "failed", None, f"Twilio {r.status_code}: {r.text[:200]}"
    except httpx.HTTPError as exc:
        return "failed", None, str(exc)[:200]


async def notify_contacts(db: Session, user_id: int, contacts: list[TrustedContact], message: str, kind: str,
                          incident_id: int | None = None) -> list[dict]:
    results = []
    for c in contacts:
        if settings.sms_enabled:
            status, ref, err = await _send_sms(c.phone, message)
            channel = "sms"
        elif settings.whatsapp_enabled:
            status, ref, err = await _send_sms(c.phone, message, whatsapp=True)
            channel = "whatsapp"
            if err and "63015" in err:
                err = "Contact has not joined the Twilio WhatsApp sandbox yet (they must send the join code first)"
        else:
            status, ref, err, channel = "simulated", None, None, "simulation"
        n = Notification(user_id=user_id, incident_id=incident_id, kind=kind, channel=channel,
                         recipient=f"{c.name} ({c.phone})", message=message, status=status, provider_ref=ref, error=err)
        db.add(n)
        results.append({"contact_id": c.id, "name": c.name, "phone": c.phone, "channel": channel, "status": status, "error": err})
    db.commit()
    return results
