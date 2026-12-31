"""Community safety reports, assistance network, AI assistant."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.algorithms.opening_hours import _parse_rules, is_open
from app.api.routes import report_view
from app.authentication.security import get_current_user, require_admin
from app.config import get_settings
from app.database.session import get_db
from app.models import AssistancePoint, CommunityReport, ReportConfirmation, User
from app.schemas import (REPORT_CATEGORIES, AssistanceIn, AssistanceReviewIn, AssistanceToggleIn, ChatIn,
                         ReportModerateIn)
from app.services.assistant import answer

router = APIRouter(prefix="/api", tags=["community, assistance network, AI"])
settings = get_settings()

EXPIRY_DAYS = {"broken_streetlight": 21, "poorly_lit": 60, "isolated_street": 90, "road_blockage": 3,
               "harassment": 30, "unsafe_infrastructure": 30}
PHOTO_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}


# ---------------- community reports ----------------
@router.post("/reports", status_code=201)
async def create_report(
    category: str = Form(...), description: str = Form(..., min_length=5, max_length=1000),
    lat: float = Form(..., ge=-90, le=90), lon: float = Form(..., ge=-180, le=180),
    photo: UploadFile | None = File(None),
    user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    if category not in REPORT_CATEGORIES:
        raise HTTPException(422, f"category must be one of {', '.join(REPORT_CATEGORIES)}")
    photo_path = None
    if photo is not None and photo.filename:
        mime = (photo.content_type or "").split(";")[0]
        if mime not in PHOTO_TYPES:
            raise HTTPException(415, "Photo must be JPEG, PNG or WebP")
        data = await photo.read()
        if len(data) > settings.max_upload_mb * 1024 * 1024:
            raise HTTPException(413, f"Photo must be under {settings.max_upload_mb} MB")
        folder = settings.upload_dir / "reports"
        folder.mkdir(parents=True, exist_ok=True)
        photo_path = str(folder / f"{uuid.uuid4().hex}{PHOTO_TYPES[mime]}")
        with open(photo_path, "wb") as fh:
            fh.write(data)
    r = CommunityReport(user_id=user.id, category=category, description=description.strip(), lat=lat, lon=lon,
                        photo_path=photo_path,
                        expires_at=datetime.now(timezone.utc) + timedelta(days=EXPIRY_DAYS.get(category, settings.report_default_expiry_days)))
    db.add(r)
    db.commit()
    return report_view(r)


@router.get("/reports/mine")
def my_reports(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(CommunityReport).where(CommunityReport.user_id == user.id)
                      .order_by(CommunityReport.created_at.desc())).all()
    return [report_view(r) for r in rows]


@router.get("/reports/recent")
def recent_reports(limit: int = 30, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    now = datetime.now(timezone.utc)
    rows = db.scalars(select(CommunityReport).where(CommunityReport.status.in_(["pending", "verified"]))
                      .order_by(CommunityReport.created_at.desc()).limit(min(limit, 100))).all()
    return [report_view(r) for r in rows if (r.expires_at if r.expires_at.tzinfo else r.expires_at.replace(tzinfo=timezone.utc)) > now]


@router.post("/reports/{rid}/confirm")
def confirm_report(rid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    r = db.get(CommunityReport, rid)
    if not r:
        raise HTTPException(404, "Report not found")
    if r.user_id == user.id:
        raise HTTPException(400, "You cannot confirm your own report")
    try:
        db.add(ReportConfirmation(report_id=rid, user_id=user.id))
        r.confirmations += 1
        if r.status == "pending" and r.confirmations >= 3:
            r.status = "verified"  # community-verified after 3 independent confirmations
        r.expires_at = max(r.expires_at if r.expires_at.tzinfo else r.expires_at.replace(tzinfo=timezone.utc),
                           datetime.now(timezone.utc) + timedelta(days=7))
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "You already confirmed this report")
    return report_view(r)


@router.get("/reports/{rid}/photo")
def report_photo(rid: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    r = db.get(CommunityReport, rid)
    if not r or not r.photo_path or (r.status == "rejected" and not user.is_admin):
        raise HTTPException(404, "No photo")
    return FileResponse(r.photo_path)


@router.get("/admin/reports")
def moderation_queue(status: str = "pending", admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.scalars(select(CommunityReport).where(CommunityReport.status == status)
                      .order_by(CommunityReport.created_at.desc()).limit(100)).all()
    return [report_view(r) for r in rows]


@router.post("/admin/reports/{rid}")
def moderate(rid: int, body: ReportModerateIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    r = db.get(CommunityReport, rid)
    if not r:
        raise HTTPException(404, "Report not found")
    r.status, r.moderated_by = body.status, admin.id
    db.commit()
    return report_view(r)


# ---------------- assistance network ----------------
def assist_view(a: AssistancePoint) -> dict:
    now = datetime.now()
    state = is_open(a.opening_hours, now)
    return {"id": a.id, "name": a.name, "category": a.category, "address": a.address, "lat": a.lat, "lon": a.lon,
            "phone": a.phone, "opening_hours": a.opening_hours, "open_now": state,
            "available_now": bool(a.assistance_available and state is not False and a.status == "verified"),
            "assistance_available": a.assistance_available, "services": a.services, "status": a.status,
            "review_note": a.review_note, "created_at": a.created_at.isoformat()}


@router.get("/assistance")
def list_assistance(db: Session = Depends(get_db)):
    rows = db.scalars(select(AssistancePoint).where(AssistancePoint.status == "verified")).all()
    return [assist_view(a) for a in rows]


@router.post("/assistance", status_code=201)
def register_assistance(body: AssistanceIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if body.opening_hours.strip() != "24/7" and _parse_rules(body.opening_hours) is None:
        raise HTTPException(422, 'Opening hours format not recognised. Examples: "24/7", "Mo-Su 08:00-23:00", "Mo-Fr 09:00-21:00; Sa 10:00-18:00"')
    a = AssistancePoint(submitted_by=user.id, **body.model_dump())
    db.add(a)
    db.commit()
    return assist_view(a)


@router.get("/assistance/mine")
def my_assistance(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return [assist_view(a) for a in db.scalars(select(AssistancePoint).where(AssistancePoint.submitted_by == user.id)).all()]


@router.patch("/assistance/{aid}")
def toggle_availability(aid: int, body: AssistanceToggleIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    a = db.get(AssistancePoint, aid)
    if not a or (a.submitted_by != user.id and not user.is_admin):
        raise HTTPException(404, "Assistance point not found")
    a.assistance_available = body.assistance_available
    db.commit()
    return assist_view(a)


@router.get("/admin/assistance")
def assistance_queue(status: str = "pending", admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return [assist_view(a) for a in db.scalars(select(AssistancePoint).where(AssistancePoint.status == status)).all()]


@router.post("/admin/assistance/{aid}")
def review_assistance(aid: int, body: AssistanceReviewIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    a = db.get(AssistancePoint, aid)
    if not a:
        raise HTTPException(404, "Assistance point not found")
    a.status = "verified" if body.approve else "rejected"
    a.reviewed_by, a.review_note = admin.id, body.note
    db.commit()
    return assist_view(a)


# ---------------- AI assistant ----------------
@router.post("/ai/chat")
async def ai_chat(body: ChatIn, user: User = Depends(get_current_user)):
    return await answer(body.message, body.context, body.history)
