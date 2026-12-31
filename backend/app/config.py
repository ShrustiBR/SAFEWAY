"""Application settings, read from environment variables (.env supported)."""
from __future__ import annotations

import os
import re
import time
from functools import lru_cache
from pathlib import Path

try:
    from dotenv import load_dotenv

    load_dotenv(Path(__file__).resolve().parent.parent / ".env")

except ImportError:  # python-dotenv is optional
    pass

# Vercel servers run on UTC, but opening hours and displayed times are Indian local time.
if os.getenv("VERCEL") and hasattr(time, "tzset"):
    os.environ["TZ"] = "Asia/Kolkata"
    time.tzset()

BASE_DIR = Path(__file__).resolve().parent.parent


def _bool(name: str, default: bool = False) -> bool:
    return os.getenv(name, str(default)).strip().lower() in ("1", "true", "yes", "on")


class Settings:
    app_name = "SAFEWAY API"
    environment = os.getenv("ENVIRONMENT", "development")
    secret_key = os.getenv("SECRET_KEY", "change-me-in-production-please-32+chars")
    access_token_minutes = int(os.getenv("ACCESS_TOKEN_MINUTES", "1440"))
    database_url = re.sub(r"^postgres(ql)?://", "postgresql+psycopg://",
                          os.getenv("DATABASE_URL", f"sqlite:///{BASE_DIR / 'safeway.db'}"))
    frontend_url = os.getenv("FRONTEND_URL") or (f"https://{os.environ['VERCEL_PROJECT_PRODUCTION_URL']}" if os.getenv("VERCEL_PROJECT_PRODUCTION_URL") else "http://localhost:5173")
    cors_origins = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",") if o.strip()]
    admin_emails = [e.strip().lower() for e in os.getenv("ADMIN_EMAILS", "").split(",") if e.strip()]
    upload_dir = Path(os.getenv("UPLOAD_DIR", str(BASE_DIR / "uploads")))
    max_upload_mb = int(os.getenv("MAX_UPLOAD_MB", "15"))

    # Geospatial providers (public instances by default; self-host for production)
    osrm_car_url = os.getenv("OSRM_CAR_URL", "https://router.project-osrm.org/route/v1/driving")
    osrm_foot_url = os.getenv("OSRM_FOOT_URL", "https://routing.openstreetmap.de/routed-foot/route/v1/foot")
    overpass_url = os.getenv("OVERPASS_URL", "https://overpass-api.de/api/interpreter")
    overpass_mirrors = [u.strip() for u in os.getenv(
        "OVERPASS_MIRRORS", "https://overpass.kumi.systems/api/interpreter,https://overpass.private.coffee/api/interpreter").split(",") if u.strip()]

    # Google Maps Platform (Routes API, Places API (New), Geocoding API, Map Tiles API)
    google_maps_api_key = os.getenv("GOOGLE_MAPS_API_KEY", "")
    open_status_refresh_min = int(os.getenv("OPEN_STATUS_REFRESH_MIN", "7"))  # re-check shop open/closed every N minutes
    google_places_max_calls_per_plan = int(os.getenv("GOOGLE_PLACES_MAX_CALLS_PER_PLAN", "24"))
    google_places_daily_limit = int(os.getenv("GOOGLE_PLACES_DAILY_LIMIT", "800"))  # protects your billing
    photon_url = os.getenv("PHOTON_URL", "https://photon.komoot.io/api")
    nominatim_url = os.getenv("NOMINATIM_URL", "https://nominatim.openstreetmap.org")
    weather_url = os.getenv("WEATHER_URL", "https://api.open-meteo.com/v1/forecast")
    http_user_agent = os.getenv("HTTP_USER_AGENT", "SAFEWAY-prototype/1.0 (contact: team@example.com)")
    poi_cache_hours = int(os.getenv("POI_CACHE_HOURS", "6"))

    # AI
    gemini_api_key = os.getenv("GEMINI_API_KEY", "")
    gemini_model = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")

    # Notifications (real SMS only when Twilio is configured)
    twilio_sid = os.getenv("TWILIO_ACCOUNT_SID", "")
    twilio_token = os.getenv("TWILIO_AUTH_TOKEN", "")
    twilio_from = os.getenv("TWILIO_FROM_NUMBER", "")
    # Free option: Twilio WhatsApp Sandbox (recipients must first send "join <code>" to the sandbox number)
    twilio_whatsapp_from = os.getenv("TWILIO_WHATSAPP_FROM", "")

    # Email for password resets
    smtp_host = os.getenv("SMTP_HOST", "")
    smtp_port = int(os.getenv("SMTP_PORT", "587"))
    smtp_user = os.getenv("SMTP_USER", "")
    smtp_password = os.getenv("SMTP_PASSWORD", "").replace(" ", "")  # Gmail shows app passwords with spaces
    smtp_from = os.getenv("SMTP_FROM") or os.getenv("SMTP_USER") or "no-reply@safeway.local"

    # Privacy
    location_retention_days = int(os.getenv("LOCATION_RETENTION_DAYS", "7"))
    report_default_expiry_days = int(os.getenv("REPORT_EXPIRY_DAYS", "30"))
    offline_mode = _bool("OFFLINE_MODE", False)  # skip all external calls

    @property
    def sms_enabled(self) -> bool:
        return bool(self.twilio_sid and self.twilio_token and self.twilio_from)

    @property
    def whatsapp_enabled(self) -> bool:
        return bool(self.twilio_sid and self.twilio_token and self.twilio_whatsapp_from)

    @property
    def google_enabled(self) -> bool:
        return bool(self.google_maps_api_key) and not self.offline_mode

    @property
    def email_enabled(self) -> bool:
        return bool(self.smtp_host)


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    if os.getenv("VERCEL") and s.database_url.startswith("sqlite"):
        raise RuntimeError("Set DATABASE_URL in Vercel to your Neon connection string")
    return s
