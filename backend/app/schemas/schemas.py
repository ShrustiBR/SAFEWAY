"""Pydantic request/response schemas with validation."""
from __future__ import annotations

import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

E164 = re.compile(r"^\+[1-9]\d{7,14}$")
RELATIONSHIPS = ("father", "mother", "brother", "sister", "family", "friend", "partner", "colleague", "other")
REPORT_CATEGORIES = ("broken_streetlight", "poorly_lit", "isolated_street", "road_blockage", "harassment", "unsafe_infrastructure")
ASSIST_CATEGORIES = ("hospital", "clinic", "pharmacy", "fuel", "police", "shop", "restaurant", "hotel", "other")


def _phone(v: str | None) -> str | None:
    if v is None or v == "":
        return None
    v = re.sub(r"[\s\-()]", "", v)
    if not E164.match(v):
        raise ValueError("Phone must include country code, e.g. +919876543210")
    return v


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# --- auth -----------------------------------------------------------------
class RegisterIn(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    phone: str | None = None

    @field_validator("phone")
    @classmethod
    def valid_phone(cls, v: str | None) -> str | None:
        return _phone(v)

    @field_validator("password")
    @classmethod
    def strong(cls, v: str) -> str:
        if not (re.search(r"[A-Za-z]", v) and re.search(r"\d", v)):
            raise ValueError("Password needs at least one letter and one number")
        return v


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class ForgotIn(BaseModel):
    email: EmailStr


class ResetIn(BaseModel):
    token: str = Field(min_length=10)
    new_password: str = Field(min_length=8, max_length=128)


class ChangePasswordIn(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=128)


class UserOut(ORM):
    id: int
    email: str
    full_name: str
    phone: str | None
    is_admin: bool
    created_at: datetime


class UserUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    phone: str | None = None
    @field_validator("phone")
    @classmethod
    def valid_phone(cls, v: str | None) -> str | None:
        return _phone(v)


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# --- contacts ------------------------------------------------------------------
class ContactIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    relationship_type: Literal[RELATIONSHIPS]  # type: ignore[valid-type]
    phone: str
    email: EmailStr | None = None
    is_primary: bool = False
    receive_alerts: bool = True

    @field_validator("phone")
    @classmethod
    def valid_phone(cls, v: str) -> str:
        out = _phone(v)
        if not out:
            raise ValueError("Phone number is required")
        return out


class ContactOut(ORM):
    id: int
    name: str
    relationship_type: str
    phone: str
    email: str | None
    is_primary: bool
    receive_alerts: bool


# --- preferences -------------------------------------------------------------------
class PreferencesIO(ORM):
    preferred_mode: Literal["walking", "driving"] = "walking"
    theme: Literal["dark", "light"] = "dark"
    route_priority: Literal["safety", "balanced", "fastest"] = "balanced"
    avoid_dark_gaps: bool = True
    checkin_interval_min: int = Field(default=10, ge=0, le=120)
    checkin_missed_before_escalation: int = Field(default=2, ge=1, le=5)
    auto_share_on_journey: bool = False
    notify_push: bool = True
    notify_sms: bool = True
    store_journey_history: bool = True
    saved_locations: list[dict] = []


# --- routing -------------------------------------------------------------------
class Place(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    label: str | None = Field(default=None, max_length=255)


class RoutePlanIn(BaseModel):
    origin: Place
    destination: Place
    mode: Literal["walking", "driving"] = "walking"
    departure_time: datetime | None = None  # ISO-8601 with offset; defaults to now (server tz)


# --- journeys -----------------------------------------------------------------------
class JourneyStartIn(BaseModel):
    route_id: int
    checkin_interval_min: int = Field(default=0, ge=0, le=120)
    share_with_contacts: bool = False
    contact_ids: list[int] = []


class LocationIn(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    accuracy_m: float | None = None
    remaining_m: float | None = None
    eta: str | None = None


class ShareIn(BaseModel):
    contact_ids: list[int] = []


class CheckInIn(BaseModel):
    kind: Literal["confirmed", "missed", "deviation_ok", "deviation_help"]


# --- emergency --------------------------------------------------------------------------
class SOSIn(BaseModel):
    lat: float | None = Field(default=None, ge=-90, le=90)
    lon: float | None = Field(default=None, ge=-180, le=180)
    contact_ids: list[int] | None = None  # None = all contacts with alerts on; [] = nobody
    message: str | None = Field(default=None, max_length=600)
    journey_id: int | None = None
    trigger: Literal["sos", "checkin_escalation", "deviation"] = "sos"


# --- reports -------------------------------------------------------------------------------
class ReportModerateIn(BaseModel):
    status: Literal["verified", "rejected", "resolved", "pending"]


# --- assistance -------------------------------------------------------------------------
class AssistanceIn(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    category: Literal[ASSIST_CATEGORIES]  # type: ignore[valid-type]
    address: str = Field(min_length=3, max_length=255)
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    phone: str
    opening_hours: str = Field(min_length=3, max_length=160)
    assistance_available: bool = True
    services: list[str] = []

    @field_validator("phone")
    @classmethod
    def valid_phone(cls, v: str) -> str:
        out = _phone(v)
        if not out:
            raise ValueError("Phone number is required")
        return out


class AssistanceReviewIn(BaseModel):
    approve: bool
    note: str | None = Field(default=None, max_length=255)


class AssistanceToggleIn(BaseModel):
    assistance_available: bool


# --- AI ------------------------------------------------------------------------------------
class ChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=1000)
    context: dict = {}
    history: list[dict] = []
