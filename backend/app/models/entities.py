"""SQLAlchemy models. Works on SQLite (default) and PostgreSQL.

Coordinates are stored as plain lat/lon floats so the prototype runs anywhere;
see database/postgis_setup.sql for optional PostGIS geography columns + indexes.
"""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import (JSON, Boolean, DateTime, Float, ForeignKey, Integer, LargeBinary,
                        String, Text, UniqueConstraint)
from sqlalchemy.types import TypeDecorator
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.session import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class UTCDateTime(TypeDecorator):
    """Always timezone-aware UTC in Python (SQLite drops tzinfo otherwise)."""
    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is not None and value.tzinfo is not None:
            value = value.astimezone(timezone.utc)
        return value

    def process_result_value(self, value, dialect):
        if value is not None and value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, onupdate=utcnow)


# 1. Users -------------------------------------------------------------------
class User(TimestampMixin, Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String(120))
    phone: Mapped[str | None] = mapped_column(String(20))
    password_hash: Mapped[str] = mapped_column(String(255))
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    reset_token_hash: Mapped[str | None] = mapped_column(String(128))
    reset_token_expires: Mapped[datetime | None] = mapped_column(UTCDateTime())

    contacts: Mapped[list["TrustedContact"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    preferences: Mapped["UserPreference"] = relationship(back_populates="user", cascade="all, delete-orphan", uselist=False)


# 2. Trusted contacts ----------------------------------------------------------
class TrustedContact(TimestampMixin, Base):
    __tablename__ = "trusted_contacts"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    relationship_type: Mapped[str] = mapped_column(String(40))  # father, mother, brother, sister, family, friend, other
    phone: Mapped[str] = mapped_column(String(20))  # E.164, e.g. +919876543210
    email: Mapped[str | None] = mapped_column(String(255))
    is_primary: Mapped[bool] = mapped_column(Boolean, default=False)
    receive_alerts: Mapped[bool] = mapped_column(Boolean, default=True)
    user: Mapped[User] = relationship(back_populates="contacts")


# 14. User preferences ---------------------------------------------------------
class UserPreference(TimestampMixin, Base):
    __tablename__ = "user_preferences"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    preferred_mode: Mapped[str] = mapped_column(String(10), default="walking")
    theme: Mapped[str] = mapped_column(String(10), default="dark")
    route_priority: Mapped[str] = mapped_column(String(20), default="balanced")  # safety | balanced | fastest
    avoid_dark_gaps: Mapped[bool] = mapped_column(Boolean, default=True)
    checkin_interval_min: Mapped[int] = mapped_column(Integer, default=10)
    checkin_missed_before_escalation: Mapped[int] = mapped_column(Integer, default=2)
    auto_share_on_journey: Mapped[bool] = mapped_column(Boolean, default=False)
    notify_push: Mapped[bool] = mapped_column(Boolean, default=True)
    notify_sms: Mapped[bool] = mapped_column(Boolean, default=True)
    store_journey_history: Mapped[bool] = mapped_column(Boolean, default=True)
    saved_locations: Mapped[list] = mapped_column(JSON, default=list)  # [{label, lat, lon}]
    user: Mapped[User] = relationship(back_populates="preferences")


# 3-6. Route requests, alternatives, segments, scores ----------------------------
class RouteRequest(TimestampMixin, Base):
    __tablename__ = "route_requests"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    origin_lat: Mapped[float] = mapped_column(Float)
    origin_lon: Mapped[float] = mapped_column(Float)
    origin_label: Mapped[str | None] = mapped_column(String(255))
    dest_lat: Mapped[float] = mapped_column(Float)
    dest_lon: Mapped[float] = mapped_column(Float)
    dest_label: Mapped[str | None] = mapped_column(String(255))
    mode: Mapped[str] = mapped_column(String(10))
    departure_time: Mapped[str] = mapped_column(String(40))
    alternatives: Mapped[list["RouteAlternative"]] = relationship(back_populates="request", cascade="all, delete-orphan")


class RouteAlternative(TimestampMixin, Base):
    __tablename__ = "route_alternatives"
    id: Mapped[int] = mapped_column(primary_key=True)
    request_id: Mapped[int] = mapped_column(ForeignKey("route_requests.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(160))
    source: Mapped[str] = mapped_column(String(40))  # osrm | osrm-via-variant
    distance_m: Mapped[float] = mapped_column(Float)
    duration_s: Mapped[float] = mapped_column(Float)
    geometry: Mapped[list] = mapped_column(JSON)  # [[lon, lat], ...]
    steps: Mapped[list] = mapped_column(JSON, default=list)
    request: Mapped[RouteRequest] = relationship(back_populates="alternatives")
    segments: Mapped[list["RouteSegment"]] = relationship(back_populates="route", cascade="all, delete-orphan")
    score: Mapped["NightActivityScore"] = relationship(back_populates="route", cascade="all, delete-orphan", uselist=False)


class RouteSegment(Base):
    __tablename__ = "route_segments"
    id: Mapped[int] = mapped_column(primary_key=True)
    route_id: Mapped[int] = mapped_column(ForeignKey("route_alternatives.id", ondelete="CASCADE"), index=True)
    seq: Mapped[int] = mapped_column(Integer)
    length_m: Mapped[float] = mapped_column(Float)
    score: Mapped[float] = mapped_column(Float)
    is_dark: Mapped[bool] = mapped_column(Boolean, default=False)
    params: Mapped[dict] = mapped_column(JSON)
    geometry: Mapped[list] = mapped_column(JSON)
    route: Mapped[RouteAlternative] = relationship(back_populates="segments")


class NightActivityScore(TimestampMixin, Base):
    __tablename__ = "night_activity_scores"
    id: Mapped[int] = mapped_column(primary_key=True)
    route_id: Mapped[int] = mapped_column(ForeignKey("route_alternatives.id", ondelete="CASCADE"), unique=True)
    overall: Mapped[float] = mapped_column(Float)
    confidence: Mapped[str] = mapped_column(String(10))
    breakdown: Mapped[dict] = mapped_column(JSON)
    dark_gap_count: Mapped[int] = mapped_column(Integer)
    dark_gap_total_m: Mapped[float] = mapped_column(Float)
    missing_data: Mapped[list] = mapped_column(JSON)
    data_fetched_at: Mapped[str | None] = mapped_column(String(40))
    explanation: Mapped[str] = mapped_column(Text)
    route: Mapped[RouteAlternative] = relationship(back_populates="score")


# 7-11. Cached OpenStreetMap data (with freshness) --------------------------------
class OsmPoiMixin:
    id: Mapped[int] = mapped_column(primary_key=True)
    osm_id: Mapped[str] = mapped_column(String(40), index=True)
    lat: Mapped[float] = mapped_column(Float, index=True)
    lon: Mapped[float] = mapped_column(Float, index=True)
    fetched_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)


class Business(OsmPoiMixin, Base):
    """Commercial establishments (shops, restaurants, cafes...)."""
    __tablename__ = "businesses"
    __table_args__ = (UniqueConstraint("osm_id", name="uq_business_osm"),)
    name: Mapped[str | None] = mapped_column(String(255))
    category: Mapped[str] = mapped_column(String(40))
    opening_hours: Mapped[str | None] = mapped_column(String(255))
    phone: Mapped[str | None] = mapped_column(String(40))
    address: Mapped[str | None] = mapped_column(String(255))


class EmergencyFacility(OsmPoiMixin, Base):
    """Hospitals, clinics, police, pharmacies, fuel stations, transit points from OSM."""
    __tablename__ = "emergency_facilities"
    __table_args__ = (UniqueConstraint("osm_id", name="uq_facility_osm"),)
    name: Mapped[str | None] = mapped_column(String(255))
    category: Mapped[str] = mapped_column(String(40))  # hospital, clinic, police, pharmacy, fuel, transit
    opening_hours: Mapped[str | None] = mapped_column(String(255))
    phone: Mapped[str | None] = mapped_column(String(40))
    address: Mapped[str | None] = mapped_column(String(255))


class StreetlightRecord(OsmPoiMixin, Base):
    __tablename__ = "streetlight_records"
    __table_args__ = (UniqueConstraint("osm_id", name="uq_lamp_osm"),)
    source: Mapped[str] = mapped_column(String(20), default="osm")


class SurveillanceCamera(OsmPoiMixin, Base):
    __tablename__ = "surveillance_cameras"
    __table_args__ = (UniqueConstraint("osm_id", name="uq_cam_osm"),)
    surveillance_type: Mapped[str | None] = mapped_column(String(40))
    operator: Mapped[str | None] = mapped_column(String(120))


class DataFetchLog(Base):
    """Which bounding boxes were fetched from Overpass and when (cache + freshness)."""
    __tablename__ = "data_fetch_log"
    id: Mapped[int] = mapped_column(primary_key=True)
    south: Mapped[float] = mapped_column(Float)
    west: Mapped[float] = mapped_column(Float)
    north: Mapped[float] = mapped_column(Float)
    east: Mapped[float] = mapped_column(Float)
    fetched_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)
    ok: Mapped[bool] = mapped_column(Boolean, default=True)
    kind: Mapped[str] = mapped_column(String(20), default="bbox")  # bbox (full viewport) | corridor (around a route)


# 8. Assistance network (registered businesses / institutions) -----------------
class AssistancePoint(TimestampMixin, Base):
    __tablename__ = "assistance_points"
    id: Mapped[int] = mapped_column(primary_key=True)
    submitted_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    name: Mapped[str] = mapped_column(String(160))
    category: Mapped[str] = mapped_column(String(40))  # hospital, pharmacy, fuel, police, shop, restaurant, other
    address: Mapped[str] = mapped_column(String(255))
    lat: Mapped[float] = mapped_column(Float)
    lon: Mapped[float] = mapped_column(Float)
    phone: Mapped[str] = mapped_column(String(20))
    opening_hours: Mapped[str] = mapped_column(String(160))  # OSM syntax, e.g. "Mo-Su 08:00-23:00" or "24/7"
    assistance_available: Mapped[bool] = mapped_column(Boolean, default=True)
    services: Mapped[list] = mapped_column(JSON, default=list)  # safe waiting area, phone charging, first aid, call help
    status: Mapped[str] = mapped_column(String(20), default="pending")  # pending | verified | rejected
    reviewed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    review_note: Mapped[str | None] = mapped_column(String(255))


# 12. Community reports ----------------------------------------------------------
class CommunityReport(TimestampMixin, Base):
    __tablename__ = "community_reports"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    category: Mapped[str] = mapped_column(String(40))
    description: Mapped[str] = mapped_column(Text)
    lat: Mapped[float] = mapped_column(Float, index=True)
    lon: Mapped[float] = mapped_column(Float, index=True)
    photo_mime: Mapped[str | None] = mapped_column(String(40))
    photo_data: Mapped[bytes | None] = mapped_column(LargeBinary, deferred=True)
    status: Mapped[str] = mapped_column(String(20), default="pending")  # pending | verified | rejected | resolved
    confirmations: Mapped[int] = mapped_column(Integer, default=0)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime())
    moderated_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class ReportConfirmation(Base):
    __tablename__ = "report_confirmations"
    __table_args__ = (UniqueConstraint("report_id", "user_id", name="uq_confirm_once"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    report_id: Mapped[int] = mapped_column(ForeignKey("community_reports.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))


# Journeys, tracking, check-ins ---------------------------------------------------
class Journey(TimestampMixin, Base):
    __tablename__ = "journeys"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    route_id: Mapped[int | None] = mapped_column(ForeignKey("route_alternatives.id", ondelete="SET NULL"))
    mode: Mapped[str] = mapped_column(String(10))
    origin_label: Mapped[str | None] = mapped_column(String(255))
    dest_label: Mapped[str | None] = mapped_column(String(255))
    dest_lat: Mapped[float] = mapped_column(Float)
    dest_lon: Mapped[float] = mapped_column(Float)
    route_name: Mapped[str | None] = mapped_column(String(160))
    night_score: Mapped[float | None] = mapped_column(Float)
    distance_m: Mapped[float] = mapped_column(Float)
    duration_s: Mapped[float] = mapped_column(Float)
    geometry: Mapped[list] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(String(20), default="active")  # active | completed | cancelled
    started_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)
    ended_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    last_lat: Mapped[float | None] = mapped_column(Float)
    last_lon: Mapped[float | None] = mapped_column(Float)
    last_update: Mapped[datetime | None] = mapped_column(UTCDateTime())
    remaining_m: Mapped[float | None] = mapped_column(Float)
    eta: Mapped[str | None] = mapped_column(String(40))
    share_token: Mapped[str | None] = mapped_column(String(64), unique=True, index=True)
    sharing_active: Mapped[bool] = mapped_column(Boolean, default=False)
    checkin_interval_min: Mapped[int] = mapped_column(Integer, default=0)
    missed_checkins: Mapped[int] = mapped_column(Integer, default=0)
    deviations: Mapped[int] = mapped_column(Integer, default=0)


class JourneyPoint(Base):
    """Short location trail; purged after LOCATION_RETENTION_DAYS."""
    __tablename__ = "journey_points"
    id: Mapped[int] = mapped_column(primary_key=True)
    journey_id: Mapped[int] = mapped_column(ForeignKey("journeys.id", ondelete="CASCADE"), index=True)
    lat: Mapped[float] = mapped_column(Float)
    lon: Mapped[float] = mapped_column(Float)
    accuracy_m: Mapped[float | None] = mapped_column(Float)
    recorded_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)


class CheckInEvent(Base):
    __tablename__ = "checkin_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    journey_id: Mapped[int] = mapped_column(ForeignKey("journeys.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(20))  # confirmed | missed | escalated | deviation_ok | deviation_help
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)


# Emergency incidents & audio ----------------------------------------------------------
class EmergencyIncident(TimestampMixin, Base):
    __tablename__ = "emergency_incidents"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    journey_id: Mapped[int | None] = mapped_column(ForeignKey("journeys.id", ondelete="SET NULL"))
    trigger: Mapped[str] = mapped_column(String(20), default="sos")  # sos | checkin_escalation | deviation
    lat: Mapped[float | None] = mapped_column(Float)
    lon: Mapped[float | None] = mapped_column(Float)
    message: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default="active")  # active | cancelled | resolved
    delivery_mode: Mapped[str] = mapped_column(String(20))  # sms | simulation


class AudioRecording(TimestampMixin, Base):
    __tablename__ = "audio_recordings"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    incident_id: Mapped[int | None] = mapped_column(ForeignKey("emergency_incidents.id", ondelete="SET NULL"))
    data: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)
    mime_type: Mapped[str] = mapped_column(String(60))
    size_bytes: Mapped[int] = mapped_column(Integer)
    duration_s: Mapped[float] = mapped_column(Float, default=0)
    label: Mapped[str | None] = mapped_column(String(120))


# 13. Notifications --------------------------------------------------------------------
class Notification(TimestampMixin, Base):
    __tablename__ = "notifications"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    incident_id: Mapped[int | None] = mapped_column(ForeignKey("emergency_incidents.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(String(30))  # sos | journey_share | checkin_escalation | system
    channel: Mapped[str] = mapped_column(String(20))  # sms | simulation | in_app
    recipient: Mapped[str | None] = mapped_column(String(120))
    message: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20))  # sent | failed | simulated | queued
    provider_ref: Mapped[str | None] = mapped_column(String(80))
    error: Mapped[str | None] = mapped_column(String(255))
