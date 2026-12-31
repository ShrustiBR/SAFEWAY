"""Active journeys: live location, sharing, check-ins, deviation, completion."""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.algorithms.geo_utils import haversine
from app.authentication.security import get_current_user
from app.config import get_settings
from app.database.session import get_db
from app.models import (CheckInEvent, Journey, JourneyPoint, NightActivityScore, RouteAlternative, TrustedContact, User,
                        UserPreference)
from app.schemas import CheckInIn, JourneyStartIn, LocationIn, ShareIn
from app.services.notifier import delivery_mode, notify_contacts

router = APIRouter(prefix="/api", tags=["journeys & live sharing"])
settings = get_settings()


def journey_view(j: Journey, include_geometry: bool = True) -> dict:
    d = {
        "id": j.id, "mode": j.mode, "status": j.status, "route_id": j.route_id, "route_name": j.route_name,
        "origin_label": j.origin_label, "dest_label": j.dest_label, "dest_lat": j.dest_lat, "dest_lon": j.dest_lon,
        "night_score": j.night_score, "distance_m": j.distance_m, "duration_s": j.duration_s,
        "started_at": j.started_at.isoformat() if j.started_at else None,
        "ended_at": j.ended_at.isoformat() if j.ended_at else None,
        "last_lat": j.last_lat, "last_lon": j.last_lon,
        "last_update": j.last_update.isoformat() if j.last_update else None,
        "remaining_m": j.remaining_m, "eta": j.eta, "sharing_active": j.sharing_active,
        "share_url": f"{settings.frontend_url}/track/{j.share_token}" if j.sharing_active and j.share_token else None,
        "checkin_interval_min": j.checkin_interval_min, "missed_checkins": j.missed_checkins, "deviations": j.deviations,
    }
    if include_geometry:
        d["geometry"] = j.geometry
    return d


def _own(db: Session, user: User, jid: int) -> Journey:
    j = db.get(Journey, jid)
    if not j or j.user_id != user.id:
        raise HTTPException(404, "Journey not found")
    return j


def _selected_contacts(db: Session, user: User, ids: list[int]) -> list[TrustedContact]:
    q = select(TrustedContact).where(TrustedContact.user_id == user.id)
    q = q.where(TrustedContact.id.in_(ids)) if ids else q.where(TrustedContact.receive_alerts.is_(True))
    return db.scalars(q).all()


async def _start_sharing(db: Session, user: User, j: Journey, contact_ids: list[int]) -> dict:
    if not j.share_token:
        j.share_token = secrets.token_urlsafe(18)
    j.sharing_active = True
    db.commit()
    contacts = _selected_contacts(db, user, contact_ids)
    link = f"{settings.frontend_url}/track/{j.share_token}"
    msg = (f"{user.full_name} is sharing a SAFEWAY journey with you to {j.dest_label or 'their destination'}. "
           f"Follow live: {link}")
    results = await notify_contacts(db, user.id, contacts, msg, "journey_share") if contacts else []
    return {"share_url": link, "message": msg, "delivery_mode": delivery_mode(), "notifications": results}


@router.post("/journeys", status_code=201)
async def start_journey(body: JourneyStartIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    route = db.get(RouteAlternative, body.route_id)
    if not route:
        raise HTTPException(404, "Route not found. Plan the route again.")
    # one active journey at a time
    for old in db.scalars(select(Journey).where(Journey.user_id == user.id, Journey.status == "active")).all():
        old.status, old.ended_at, old.sharing_active = "cancelled", datetime.now(timezone.utc), False
    req = route.request
    score = db.scalar(select(NightActivityScore).where(NightActivityScore.route_id == route.id))
    j = Journey(user_id=user.id, route_id=route.id, mode=req.mode, origin_label=req.origin_label, dest_label=req.dest_label,
                dest_lat=req.dest_lat, dest_lon=req.dest_lon, route_name=route.name,
                night_score=score.overall if score and score.overall >= 0 else None, distance_m=route.distance_m, duration_s=route.duration_s,
                geometry=route.geometry, checkin_interval_min=body.checkin_interval_min,
                remaining_m=route.distance_m)
    db.add(j)
    db.commit()
    share = await _start_sharing(db, user, j, body.contact_ids) if body.share_with_contacts else None
    return {"journey": journey_view(j), "steps": route.steps, "share": share}


@router.get("/journeys")
def journey_history(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Journey).where(Journey.user_id == user.id).order_by(Journey.started_at.desc()).limit(50)).all()
    return [journey_view(j, include_geometry=False) for j in rows]


@router.get("/journeys/active")
def active_journey(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    j = db.scalar(select(Journey).where(Journey.user_id == user.id, Journey.status == "active")
                  .order_by(Journey.started_at.desc()))
    if not j:
        return {"journey": None}
    route = db.get(RouteAlternative, j.route_id) if j.route_id else None
    return {"journey": journey_view(j), "steps": route.steps if route else []}


@router.post("/journeys/{jid}/location")
def update_location(jid: int, body: LocationIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    j = _own(db, user, jid)
    if j.status != "active":
        raise HTTPException(409, "Journey is not active")
    now = datetime.now(timezone.utc)
    j.last_lat, j.last_lon, j.last_update = body.lat, body.lon, now
    j.remaining_m = body.remaining_m if body.remaining_m is not None else haversine((body.lon, body.lat), (j.dest_lon, j.dest_lat))
    j.eta = body.eta
    db.add(JourneyPoint(journey_id=j.id, lat=body.lat, lon=body.lon, accuracy_m=body.accuracy_m))
    db.commit()
    return {"ok": True, "remaining_m": j.remaining_m}


@router.post("/journeys/{jid}/share")
async def share_journey(jid: int, body: ShareIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    j = _own(db, user, jid)
    if j.status != "active":
        raise HTTPException(409, "Only active journeys can be shared")
    return await _start_sharing(db, user, j, body.contact_ids)


@router.delete("/journeys/{jid}/share")
def stop_sharing(jid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    j = _own(db, user, jid)
    j.sharing_active = False
    j.share_token = None  # old links stop working immediately
    db.commit()
    return {"ok": True}


@router.post("/journeys/{jid}/checkin")
def checkin(jid: int, body: CheckInIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    j = _own(db, user, jid)
    db.add(CheckInEvent(journey_id=j.id, kind=body.kind))
    if body.kind == "confirmed":
        j.missed_checkins = 0
    elif body.kind == "missed":
        j.missed_checkins += 1
    elif body.kind.startswith("deviation"):
        j.deviations += 1
    db.commit()
    prefs = db.scalar(select(UserPreference).where(UserPreference.user_id == user.id))
    limit = prefs.checkin_missed_before_escalation if prefs else 2
    return {"missed_checkins": j.missed_checkins, "escalate": j.missed_checkins >= limit, "escalation_threshold": limit}


def _finish(db: Session, user: User, j: Journey, status: str):
    j.status, j.ended_at, j.sharing_active, j.share_token = status, datetime.now(timezone.utc), False, None
    prefs = db.scalar(select(UserPreference).where(UserPreference.user_id == user.id))
    if prefs and not prefs.store_journey_history:
        db.execute(delete(JourneyPoint).where(JourneyPoint.journey_id == j.id))
    db.commit()


@router.post("/journeys/{jid}/complete")
async def complete(jid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    j = _own(db, user, jid)
    was_shared = j.sharing_active
    _finish(db, user, j, "completed")
    note = None
    if was_shared:
        contacts = _selected_contacts(db, user, [])
        msg = f"{user.full_name} has arrived safely at {j.dest_label or 'their destination'} (SAFEWAY)."
        note = await notify_contacts(db, user.id, contacts, msg, "journey_share")
    return {"journey": journey_view(j, False), "arrival_notifications": note}


@router.post("/journeys/{jid}/cancel")
def cancel(jid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    j = _own(db, user, jid)
    _finish(db, user, j, "cancelled")
    return {"journey": journey_view(j, False)}


@router.get("/track/{token}")
def public_track(token: str, db: Session = Depends(get_db)):
    """Public live-tracking view for people the user shared a link with."""
    j = db.scalar(select(Journey).where(Journey.share_token == token))
    if not j or not j.sharing_active:
        raise HTTPException(404, "This tracking link has ended or is invalid")
    user = db.get(User, j.user_id)
    stale = j.last_update is None or (datetime.now(timezone.utc) - (j.last_update if j.last_update.tzinfo else
                                                                   j.last_update.replace(tzinfo=timezone.utc))) > timedelta(minutes=3)
    trail = db.scalars(select(JourneyPoint).where(JourneyPoint.journey_id == j.id)
                       .order_by(JourneyPoint.recorded_at.desc()).limit(200)).all()
    return {
        "traveller": user.full_name.split(" ")[0] if user else "Traveller",
        "journey": {k: v for k, v in journey_view(j).items() if k not in ("share_url",)},
        "trail": [[p.lon, p.lat] for p in reversed(trail)],
        "location_stale": stale,
    }


def purge_old_locations(db: Session) -> int:
    cutoff = datetime.now(timezone.utc) - timedelta(days=settings.location_retention_days)
    res = db.execute(delete(JourneyPoint).where(JourneyPoint.recorded_at < cutoff))
    db.commit()
    return res.rowcount or 0
