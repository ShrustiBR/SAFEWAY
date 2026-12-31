"""SAFEWAY API entry point.

Run:  uvicorn app.main:app --reload --port 8000
Docs: http://localhost:8000/docs
"""
from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware

from app.api import auth, community, contacts, emergency, journeys, routes
from app.config import get_settings
from app.database.session import SessionLocal, init_db

settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    with SessionLocal() as db:
        journeys.purge_old_locations(db)  # privacy: limited location retention
    yield


app = FastAPI(
    title="SAFEWAY – Mapping Safer Streets for Women",
    version="1.0.0",
    description="Night Activity Score routing, safety map data, journeys, SOS and community reporting.",
    lifespan=lifespan,
)
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"])

for r in (auth.router, contacts.router, routes.router, journeys.router, emergency.router, community.router):
    app.include_router(r)


@app.get("/api/health", tags=["system"])
def health():
    return {
        "status": "ok",
        "environment": settings.environment,
        "database": settings.database_url.split(":")[0],
        "integrations": {
            "routing": "OSRM", "map_data": "OpenStreetMap / Overpass", "geocoding": "Photon + Nominatim",
            "weather": "Open-Meteo", "ai": "gemini" if settings.gemini_api_key else "rule-based fallback",
            "google_maps": "enabled" if settings.google_enabled else "not configured",
            "routing_provider": "google routes (OSRM fallback)" if settings.google_enabled else "OSRM",
            "alerts": "twilio sms" if settings.sms_enabled else "twilio whatsapp sandbox" if settings.whatsapp_enabled else "simulation",
            "email": "smtp" if settings.email_enabled else "not configured",
            "offline_mode": settings.offline_mode,
        },
    }


# Production: serve the built React app from the same server (keep this last).
DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if DIST.is_dir():
    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path.startswith("api/"):
            raise HTTPException(404, "Not found")
        file = (DIST / path).resolve()
        return FileResponse(file if file.is_file() and file.is_relative_to(DIST) else DIST / "index.html")
