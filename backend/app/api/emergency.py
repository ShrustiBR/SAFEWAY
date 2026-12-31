"""SOS incidents, emergency audio recordings and notification log."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.authentication.security import get_current_user
from app.config import get_settings
from app.database.session import get_db
from app.models import AudioRecording, EmergencyIncident, Journey, Notification, TrustedContact, User
from app.schemas import SOSIn
from app.services.notifier import delivery_mode, notify_contacts

router = APIRouter(prefix="/api", tags=["emergency"])
settings = get_settings()
AUDIO_TYPES = {"audio/webm": ".webm", "audio/ogg": ".ogg", "audio/mp4": ".m4a", "audio/mpeg": ".mp3",
               "audio/wav": ".wav", "audio/x-m4a": ".m4a", "audio/aac": ".aac"}


@router.get("/emergency/status")
def emergency_status():
    return {
        "delivery_mode": delivery_mode(),
        "sms_configured": settings.sms_enabled,
        "explanation": {
            "sms": "Alerts are sent by SMS through Twilio.",
            "whatsapp": ("Alerts are sent on WhatsApp through the free Twilio Sandbox. Each contact must first send the "
                         "sandbox join code to the sandbox number once, or Twilio will reject the message."),
            "simulation": ("SIMULATION MODE: no SMS provider is configured, so no message leaves this server. "
                           "Use the 'Send from my phone' buttons to send the alert yourself via SMS/WhatsApp."),
        }[delivery_mode()],
        "whatsapp_sandbox_number": settings.twilio_whatsapp_from.replace("whatsapp:", "") if settings.whatsapp_enabled else None,
        "emergency_numbers": {"all_emergencies": "112", "police": "100", "women_helpline": "1091",
                              "ambulance": "108", "women_helpline_domestic_abuse": "181", "country": "India"},
    }


@router.post("/emergency/sos", status_code=201)
async def trigger_sos(body: SOSIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    q = select(TrustedContact).where(TrustedContact.user_id == user.id)
    q = q.where(TrustedContact.id.in_(body.contact_ids)) if body.contact_ids is not None else q.where(TrustedContact.receive_alerts.is_(True))
    contacts = db.scalars(q).all()

    link = f"https://www.openstreetmap.org/?mlat={body.lat:.6f}&mlon={body.lon:.6f}#map=18/{body.lat:.6f}/{body.lon:.6f}" \
        if body.lat is not None and body.lon is not None else None
    tracking = None
    if body.journey_id:
        j = db.get(Journey, body.journey_id)
        if j and j.user_id == user.id and j.sharing_active and j.share_token:
            tracking = f"{settings.frontend_url}/track/{j.share_token}"
    message = body.message or (
        f"EMERGENCY ALERT from {user.full_name}: I may need assistance. "
        + (f"My current location is {link}. " if link else "My location is unavailable. ")
        + (f"Live tracking: {tracking}. " if tracking else "")
        + "Please contact me immediately."
    )
    incident = EmergencyIncident(user_id=user.id, journey_id=body.journey_id, trigger=body.trigger, lat=body.lat, lon=body.lon,
                                 message=message, delivery_mode=delivery_mode())
    db.add(incident)
    db.commit()
    results = await notify_contacts(db, user.id, contacts, message, body.trigger, incident.id) if contacts else []
    return {
        "incident_id": incident.id, "message": message, "location_link": link, "delivery_mode": delivery_mode(),
        "notifications": results,
        "contacts_for_manual_send": [{"id": c.id, "name": c.name, "phone": c.phone} for c in contacts],
        "warning": None if contacts else "No emergency contacts selected or saved. Add contacts so alerts can reach someone.",
    }


@router.post("/emergency/{iid}/cancel")
async def cancel_sos(iid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    inc = db.get(EmergencyIncident, iid)
    if not inc or inc.user_id != user.id:
        raise HTTPException(404, "Incident not found")
    if inc.status != "active":
        return {"ok": True, "status": inc.status}
    inc.status = "cancelled"
    db.commit()
    contacts = db.scalars(select(TrustedContact).where(TrustedContact.user_id == user.id,
                                                       TrustedContact.receive_alerts.is_(True))).all()
    res = await notify_contacts(db, user.id, contacts, f"Update from {user.full_name}: the earlier SAFEWAY alert was cancelled. I am OK.",
                                "sos", inc.id) if contacts else []
    return {"ok": True, "status": "cancelled", "notifications": res}


@router.get("/emergency/incidents")
def incidents(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(EmergencyIncident).where(EmergencyIncident.user_id == user.id)
                      .order_by(EmergencyIncident.created_at.desc()).limit(30)).all()
    return [{"id": i.id, "trigger": i.trigger, "status": i.status, "delivery_mode": i.delivery_mode, "lat": i.lat, "lon": i.lon,
             "created_at": i.created_at.isoformat(), "message": i.message} for i in rows]


@router.get("/notifications")
def notifications(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Notification).where(Notification.user_id == user.id)
                      .order_by(Notification.created_at.desc()).limit(50)).all()
    return [{"id": n.id, "kind": n.kind, "channel": n.channel, "recipient": n.recipient, "status": n.status, "error": n.error,
             "message": n.message, "created_at": n.created_at.isoformat()} for n in rows]


# --- audio recordings (stored privately on the server, served only to owner) ---
def _audio_view(a: AudioRecording) -> dict:
    return {"id": a.id, "incident_id": a.incident_id, "mime_type": a.mime_type, "size_bytes": a.size_bytes,
            "duration_s": a.duration_s, "label": a.label, "created_at": a.created_at.isoformat()}


@router.post("/audio", status_code=201)
async def upload_audio(file: UploadFile = File(...), duration_s: float = Form(0), incident_id: int | None = Form(None),
                       label: str | None = Form(None), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    mime = (file.content_type or "").split(";")[0]
    if mime not in AUDIO_TYPES:
        raise HTTPException(415, f"Unsupported audio type {mime}")
    data = await file.read()
    if len(data) > settings.max_upload_mb * 1024 * 1024 * 4:
        raise HTTPException(413, "Recording too large")
    if incident_id:
        inc = db.get(EmergencyIncident, incident_id)
        if not inc or inc.user_id != user.id:
            raise HTTPException(404, "Incident not found")
    folder = settings.upload_dir / "audio" / str(user.id)
    folder.mkdir(parents=True, exist_ok=True)
    name = f"{datetime.now(timezone.utc):%Y%m%d-%H%M%S}-{uuid.uuid4().hex[:8]}{AUDIO_TYPES[mime]}"
    (folder / name).write_bytes(data)
    rec = AudioRecording(user_id=user.id, incident_id=incident_id, file_path=str(folder / name), mime_type=mime,
                         size_bytes=len(data), duration_s=duration_s, label=(label or "")[:120] or None)
    db.add(rec)
    db.commit()
    return _audio_view(rec)


@router.get("/audio")
def list_audio(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(AudioRecording).where(AudioRecording.user_id == user.id)
                      .order_by(AudioRecording.created_at.desc())).all()
    return [_audio_view(a) for a in rows]


def _own_audio(db: Session, user: User, aid: int) -> AudioRecording:
    a = db.get(AudioRecording, aid)
    if not a or a.user_id != user.id:
        raise HTTPException(404, "Recording not found")
    return a


@router.get("/audio/{aid}/file")
def audio_file(aid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    a = _own_audio(db, user, aid)
    return FileResponse(a.file_path, media_type=a.mime_type)


@router.patch("/audio/{aid}")
def attach_audio(aid: int, incident_id: int | None = None, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    a = _own_audio(db, user, aid)
    if incident_id:
        inc = db.get(EmergencyIncident, incident_id)
        if not inc or inc.user_id != user.id:
            raise HTTPException(404, "Incident not found")
    a.incident_id = incident_id
    db.commit()
    return _audio_view(a)


@router.delete("/audio/{aid}")
def delete_audio(aid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    import os

    a = _own_audio(db, user, aid)
    try:
        os.remove(a.file_path)
    except FileNotFoundError:
        pass
    db.delete(a)
    db.commit()
    return {"ok": True}
