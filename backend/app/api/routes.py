"""Route planning + Night Activity Score + map POI layers."""
from __future__ import annotations

from datetime import datetime, timezone

import asyncio
import time

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.algorithms.geo_utils import bbox_of, haversine
from app.algorithms.night_score import score_route
from app.algorithms.opening_hours import is_24_7, is_open, next_change_hint
from app.algorithms.weights import load_profiles
from app.authentication.security import get_optional_user
from app.database.session import get_db
from app.models import (AssistancePoint, CommunityReport, NightActivityScore, RouteAlternative, RouteRequest,
                        RouteSegment, User, UserPreference)
from app.schemas import RoutePlanIn
from app.config import get_settings
from app.services import geo as geo_service
from app.services import google_maps
from app.services.http import ProviderError
from app.services.overpass import fetch_bbox, fetch_corridor, fetch_nearby_facilities
from app.services.routing import get_alternatives

router = APIRouter(prefix="/api", tags=["routing & map data"])
settings = get_settings()

# OSM features per route (lamps/roads/cameras don't change minute to minute), reused on rescore.
_osm_cache: dict[int, tuple[float, dict, dict]] = {}


def active_reports(db: Session, bbox: tuple) -> list[CommunityReport]:
    s, w, n, e = bbox
    now = datetime.now(timezone.utc)
    rows = db.scalars(select(CommunityReport).where(
        CommunityReport.lat.between(s, n), CommunityReport.lon.between(w, e),
        CommunityReport.status.in_(["pending", "verified"]))).all()
    out = []
    for r in rows:
        exp = r.expires_at if r.expires_at.tzinfo else r.expires_at.replace(tzinfo=timezone.utc)
        if exp > now:
            out.append(r)
    return out


def verified_assistance(db: Session, bbox: tuple | None = None) -> list[AssistancePoint]:
    q = select(AssistancePoint).where(AssistancePoint.status == "verified")
    if bbox:
        s, w, n, e = bbox
        q = q.where(AssistancePoint.lat.between(s, n), AssistancePoint.lon.between(w, e))
    return db.scalars(q).all()


def _local_time(dt: datetime | None) -> datetime:
    # Keep the user's local wall-clock time: opening hours are local.
    if dt is None:
        return datetime.now()
    return dt.replace(tzinfo=None)


def poi_view(p: dict, when: datetime) -> dict:
    google = "open_state" in p
    state = p["open_state"] if google else is_open(p.get("opening_hours"), when)
    return {
        "id": p["id"], "lat": p["lat"], "lon": p["lon"], "name": p.get("name"),
        "category": p.get("category"), "subtype": p.get("subtype"),
        "opening_hours": p.get("opening_hours"), "open_now": state,
        "is_24_7": p.get("is_24_7") if google else is_24_7(p.get("opening_hours")),
        "hours_hint": None if google else next_change_hint(p.get("opening_hours"), when),
        "phone": p.get("phone"), "address": p.get("address"), "verified": p.get("verified", False),
        "source": p.get("source", "OpenStreetMap"), "rating": p.get("rating"), "rating_count": p.get("rating_count"),
        "open_source": p.get("open_source", "osm-hours" if p.get("opening_hours") else None),
    }


@router.get("/score/weights")
def score_weights():
    """The live weighting configuration (edit SCORE_WEIGHTS_FILE to change)."""
    return load_profiles()


async def gather_environment(db: Session, lines: list[list], mode: str, when: datetime) -> tuple[dict, dict, dict]:
    """Google Places (live open status, popularity) + OpenStreetMap (lamps, roads, CCTV, extra venues),
    fetched in parallel. Returns (merged features, osm-only features, status)."""
    pad = 650 if mode == "driving" else 350
    bbox = bbox_of(lines, pad)
    tasks = [fetch_corridor(db, lines, mode, bbox)]
    if settings.google_enabled:
        tasks.append(google_maps.corridor_places(lines, mode, when))
    results = await asyncio.gather(*tasks, return_exceptions=True)
    osm_res = results[0]
    if isinstance(osm_res, Exception):
        osm, osm_status = {"venues": [], "assistance": [], "transit": [], "lamps": [], "cameras": [], "ways": []}, \
            {"overpass": False, "source": "unavailable", "error": str(osm_res)[:200]}
    else:
        osm, osm_status = osm_res
    g_feats, g_status = None, {"google": False, "reason": "GOOGLE_MAPS_API_KEY not set" if not settings.google_enabled else None}
    if len(results) > 1:
        if isinstance(results[1], Exception):
            g_status = {"google": False, "reason": str(results[1])[:300]}
        else:
            g_feats, g_status = results[1]
    feats = _merge(osm, g_feats)
    feats, status = _add_db_layers(db, feats, bbox, osm_status, g_status)
    return feats, osm, status


def _merge(osm: dict, g_feats: dict | None) -> dict:
    feats = {k: list(osm.get(k, [])) for k in ("venues", "assistance", "transit", "lamps", "cameras", "ways")}
    if g_feats:
        feats["venues"] = google_maps.merge_pois(g_feats["venues"], feats["venues"])
        feats["assistance"] = google_maps.merge_pois(g_feats["assistance"], feats["assistance"])
        feats["transit"] = google_maps.merge_pois(g_feats["transit"], feats["transit"])
    return feats


def _add_db_layers(db: Session, feats: dict, bbox: tuple, osm_status: dict, g_status: dict) -> tuple[dict, dict]:
    reports = active_reports(db, bbox)
    feats["reports"] = [{"id": f"r{r.id}", "lat": r.lat, "lon": r.lon, "status": r.status, "category": r.category}
                        for r in reports]
    feats["_report_rows"] = reports
    partners = verified_assistance(db, bbox)
    feats["assistance"] = feats["assistance"] + [
        {"id": f"ap{a.id}", "lat": a.lat, "lon": a.lon, "name": a.name,
         "category": "assistance_point" if a.assistance_available else "closed_partner",
         "opening_hours": a.opening_hours, "phone": a.phone, "address": a.address, "verified": True, "source": "SAFEWAY partner"}
        for a in partners]
    sources = []
    if g_status.get("google"):
        sources.append("Google Places (live open status)")
    if osm_status.get("overpass"):
        sources.append("OpenStreetMap" + (" (cached)" if osm_status.get("source") == "cache" else ""))
    status = {
        # "overpass" = core environmental data available (scorer flag), from either provider
        "overpass": bool(osm_status.get("overpass") or g_status.get("google")),
        "osm": osm_status, "google": g_status, "sources": sources,
        "source": "live" if (g_status.get("google") or osm_status.get("source") == "live") else osm_status.get("source", "unavailable"),
        "fetched_at": osm_status.get("fetched_at") or g_status.get("open_status_checked_at"),
        "open_status_checked_at": g_status.get("open_status_checked_at"),
        "refresh_min": settings.open_status_refresh_min,
    }
    return feats, status


def route_payload(alt_id: int, name: str, tags: list[str], r: dict, s: dict, origin: tuple, dest: tuple, mode: str) -> dict:
    return {
        "id": alt_id, "name": name, "tags": tags, "source": r["source"],
        "distance_m": round(r["distance_m"]), "duration_s": round(r["duration_s"]),
        "geometry": r["geometry"], "steps": r["steps"],
        "google_maps_url": google_maps.directions_link(origin, dest, mode, r["geometry"]),
        "night_score": s["overall"], **{k: s[k] for k in (
            "insufficient_data", "confidence", "breakdown", "dark_gaps", "dark_gap_count", "dark_gap_total_m",
            "longest_dark_gap_m", "open_establishments", "closed_establishments_filtered", "assistance_nearby",
            "transit_points", "cameras_nearby", "main_road_share", "missing_data", "advantages", "limitations",
            "explanation", "base_segment_mean", "distribution_factor", "gap_penalty", "activity_coverage")},
        "segments": [{"coords": sg["coords"], "score": sg["score"], "dark": sg["dark"], "open_venues": sg["open_venues"],
                      "road_class": sg["road_class"], "lamps": sg["lamps"], "length_m": sg["length_m"]}
                     for sg in s["segments"]],
    }


def pois_payload(feats: dict, when: datetime) -> dict:
    pois = {k: [poi_view(p, when) for p in feats.get(k, [])][:1500] for k in ("venues", "assistance", "transit", "cameras")}
    pois["lamps"] = [{"id": p["id"], "lat": p["lat"], "lon": p["lon"]} for p in feats.get("lamps", [])][:3000]
    pois["reports"] = [report_view(r) for r in feats.get("_report_rows", [])]
    return pois


@router.post("/routes/plan")
async def plan_routes(body: RoutePlanIn, db: Session = Depends(get_db), user: User | None = Depends(get_optional_user)):
    origin = (body.origin.lon, body.origin.lat)
    dest = (body.destination.lon, body.destination.lat)
    direct = haversine(origin, dest)
    if direct < 30:
        raise HTTPException(400, "Start and destination are the same place")
    if body.mode == "walking" and direct > 25_000:
        raise HTTPException(400, "That is too far to walk (over 25 km). Switch to driving.")
    if direct > 150_000:
        raise HTTPException(400, "Trips over 150 km are outside this prototype's scope")

    try:
        raw_routes = await get_alternatives(body.mode, origin, dest)
    except ProviderError as exc:
        raise HTTPException(502, f"Routing provider unavailable: {exc}. Try again in a moment.")
    if not raw_routes:
        raise HTTPException(404, "No route found between these points")

    when = _local_time(body.departure_time)
    lines = [r["geometry"] for r in raw_routes]
    features, osm_feats, status = await gather_environment(db, lines, body.mode, when)

    profiles = load_profiles()
    scored = [(r, score_route(r["geometry"], features, body.mode, when, status, profiles)) for r in raw_routes]
    val = lambda i: scored[i][1]["overall"] if scored[i][1]["overall"] is not None else -1  # noqa: E731

    idx = range(len(scored))
    fastest_i = min(idx, key=lambda i: scored[i][0]["duration_s"])
    safest_i = max(idx, key=val)
    fastest = scored[fastest_i]
    prefs = db.scalar(select(UserPreference).where(UserPreference.user_id == user.id)) if user else None
    priority = prefs.route_priority if prefs else "balanced"

    def balanced_value(i):
        r, s = scored[i]
        extra_min = (r["duration_s"] - fastest[0]["duration_s"]) / 60
        return val(i) - 2.0 * extra_min - (5 if s["dark_gap_count"] else 0)

    all_insufficient = all(s["insufficient_data"] for _, s in scored)
    rec_i = fastest_i if all_insufficient else {"safety": safest_i, "fastest": fastest_i}.get(priority)
    if rec_i is None:
        rec_i = max(idx, key=balanced_value)

    req = RouteRequest(user_id=user.id if user else None, origin_lat=body.origin.lat, origin_lon=body.origin.lon,
                       origin_label=body.origin.label, dest_lat=body.destination.lat, dest_lon=body.destination.lon,
                       dest_label=body.destination.label, mode=body.mode, departure_time=when.isoformat())
    db.add(req)
    db.flush()

    out_routes = []
    letters = "ABC"
    for i, (r, s) in enumerate(scored):
        via = s["top_roads"][0] if s["top_roads"] else (r.get("description") or None)
        name = f"Route {letters[i]}" + (f" · via {via}" if via else "")
        tags = []
        if i == fastest_i:
            tags.append("Fastest")
        if i == safest_i and not all_insufficient:
            tags.append("Highest Night Score")
        if i == rec_i:
            tags.append("Recommended")
        if r["source"].endswith("via-variant"):
            tags.append("Generated variant")
        alt = RouteAlternative(request_id=req.id, name=name, source=r["source"], distance_m=r["distance_m"],
                               duration_s=r["duration_s"], geometry=r["geometry"], steps=r["steps"])
        db.add(alt)
        db.flush()
        for seg in s["segments"]:
            db.add(RouteSegment(route_id=alt.id, seq=seg["index"], length_m=seg["length_m"], score=seg["score"],
                                is_dark=seg["dark"], params=seg["params"], geometry=seg["coords"]))
        db.add(NightActivityScore(route_id=alt.id, overall=s["overall"] if s["overall"] is not None else -1,
                                  confidence=s["confidence"], breakdown=s["breakdown"],
                                  dark_gap_count=s["dark_gap_count"], dark_gap_total_m=s["dark_gap_total_m"],
                                  missing_data=s["missing_data"], data_fetched_at=status.get("fetched_at"),
                                  explanation=s["explanation"]))
        _osm_cache[alt.id] = (time.time(), osm_feats, {"mode": body.mode})
        out_routes.append(route_payload(alt.id, name, tags, r, s, origin, dest, body.mode))
    db.commit()
    if len(_osm_cache) > 300:
        for k in sorted(_osm_cache, key=lambda k: _osm_cache[k][0])[:100]:
            _osm_cache.pop(k, None)

    weather = None
    try:
        weather = await geo_service.weather(body.origin.lat, body.origin.lon)
    except ProviderError:
        weather = None
    if weather and weather["warnings"]:
        for r in out_routes:
            r["limitations"] = r["limitations"] + [f"Weather: {w}" for w in weather["warnings"]]

    return {
        "request_id": req.id, "mode": body.mode, "departure_time": when.isoformat(),
        "origin": body.origin.model_dump(), "destination": body.destination.model_dump(),
        "recommended_id": out_routes[rec_i]["id"],
        "priority": priority, "routes": out_routes, "pois": pois_payload(features, when), "data_status": status,
        "weather": weather,
        "disclaimer": "Night Activity Scores estimate mapped environmental indicators. They are not a guarantee of safety.",
    }


@router.post("/routes/{route_id}/rescore")
async def rescore_route(route_id: int, departure_time: datetime | None = None, db: Session = Depends(get_db)):
    """Re-checks open/closed status (Google cache expires every OPEN_STATUS_REFRESH_MIN minutes)
    and recomputes the score for one stored route. The app calls this every few minutes."""
    alt = db.get(RouteAlternative, route_id)
    if not alt:
        raise HTTPException(404, "Route not found")
    req = alt.request
    when = _local_time(departure_time)
    line = alt.geometry
    pad = 650 if req.mode == "driving" else 350
    bbox = bbox_of([line], pad)
    cached = _osm_cache.get(route_id)
    if cached:
        osm = cached[1]
        osm_status = {"overpass": True, "source": "cache", "fetched_at": None}
    else:
        osm, osm_status = await fetch_corridor(db, [line], req.mode, bbox)
        _osm_cache[route_id] = (time.time(), osm, {"mode": req.mode})
    g_feats, g_status = None, {"google": False}
    if settings.google_enabled:
        try:
            g_feats, g_status = await google_maps.corridor_places([line], req.mode, when)
        except ProviderError as exc:
            g_status = {"google": False, "reason": str(exc)[:300]}
    feats, status = _add_db_layers(db, _merge(osm, g_feats), bbox, osm_status, g_status)
    s = score_route(line, feats, req.mode, when, status, load_profiles())
    score_row = db.scalar(select(NightActivityScore).where(NightActivityScore.route_id == alt.id))
    if score_row and s["overall"] is not None:
        score_row.overall = s["overall"]
        db.commit()
    origin, dest = (req.origin_lon, req.origin_lat), (req.dest_lon, req.dest_lat)
    r = {"source": alt.source, "distance_m": alt.distance_m, "duration_s": alt.duration_s, "geometry": line, "steps": alt.steps}
    return {"route": route_payload(alt.id, alt.name, [], r, s, origin, dest, req.mode),
            "pois": pois_payload(feats, when), "data_status": status, "evaluated_at": when.isoformat()}


def report_view(r: CommunityReport) -> dict:
    return {"id": r.id, "lat": r.lat, "lon": r.lon, "category": r.category, "description": r.description,
            "status": r.status, "confirmations": r.confirmations, "has_photo": bool(r.photo_mime),
            "created_at": r.created_at.isoformat(), "expires_at": r.expires_at.isoformat()}


@router.get("/pois")
async def map_pois(
    south: float = Query(ge=-90, le=90), west: float = Query(ge=-180, le=180),
    north: float = Query(ge=-90, le=90), east: float = Query(ge=-180, le=180),
    at: datetime | None = None, db: Session = Depends(get_db),
):
    if north <= south or east <= west:
        raise HTTPException(400, "Invalid bounding box")
    if (north - south) * (east - west) > 0.006:  # roughly 8 km x 8 km
        raise HTTPException(413, "Zoom in further to load safety layers (max ~8 km across)")
    when = _local_time(at)
    bbox = (south, west, north, east)
    data, status = await fetch_bbox(db, bbox)
    partners = verified_assistance(db, bbox)
    result = {k: [poi_view(p, when) for p in data.get(k, [])] for k in ("venues", "assistance", "transit", "cameras")}
    result["assistance"] += [poi_view({"id": f"ap{a.id}", "lat": a.lat, "lon": a.lon, "name": a.name, "category": a.category,
                                       "opening_hours": a.opening_hours, "phone": a.phone, "address": a.address,
                                       "verified": True, "source": "SAFEWAY verified partner"}, when) for a in partners]
    result["lamps"] = [{"id": p["id"], "lat": p["lat"], "lon": p["lon"]} for p in data.get("lamps", [])]
    result["reports"] = [report_view(r) for r in active_reports(db, bbox)]
    result["data_status"] = status
    result["evaluated_at"] = when.isoformat()
    return result


@router.get("/pois/nearby")
async def safe_stops(lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180),
                     radius: int = Query(2000, ge=200, le=5000), at: datetime | None = None,
                     db: Session = Depends(get_db)):
    """Safe Stop Finder: verified partners first, then Google Places / OSM facilities."""
    when = _local_time(at)
    jobs = [fetch_nearby_facilities(db, lat, lon, radius)]
    if settings.google_enabled:
        jobs.append(google_maps.nearby_assistance(lat, lon, radius, when))
    res = await asyncio.gather(*jobs, return_exceptions=True)
    facilities, status = res[0] if not isinstance(res[0], Exception) else ([], {"source": "unavailable"})
    if len(res) > 1 and not isinstance(res[1], Exception):
        facilities = google_maps.merge_pois(res[1], facilities)
        status = {**status, "google": True, "source": "live"}
    d = radius / 111_000
    partners = verified_assistance(db, (lat - d, lon - d * 1.2, lat + d, lon + d * 1.2))
    items = []
    for a in partners:
        v = poi_view({"id": f"ap{a.id}", "lat": a.lat, "lon": a.lon, "name": a.name, "category": a.category,
                      "opening_hours": a.opening_hours, "phone": a.phone, "address": a.address, "verified": True,
                      "source": "SAFEWAY verified partner"}, when)
        v["assistance_available"] = a.assistance_available and v["open_now"] is not False
        v["services"] = a.services
        items.append(v)
    for f in facilities:
        v = poi_view(f, when)
        v["assistance_available"] = None  # unknown for non-partners
        items.append(v)
    for v in items:
        v["distance_m"] = round(haversine((lon, lat), (v["lon"], v["lat"])))
    items = [v for v in items if v["distance_m"] <= radius]
    items.sort(key=lambda v: (not v["verified"], v["open_now"] is False, v["distance_m"]))
    return {"items": items[:60], "data_status": status, "evaluated_at": when.isoformat()}


@router.get("/geo/search")
async def geo_search(q: str = Query(min_length=2, max_length=120), lat: float | None = None, lon: float | None = None):
    if settings.google_enabled:
        try:
            return {"results": await google_maps.autocomplete(q, lat, lon), "provider": "google"}
        except ProviderError:
            pass  # fall back to Photon
    try:
        return {"results": await geo_service.search_places(q, lat, lon), "provider": "photon"}
    except ProviderError as exc:
        raise HTTPException(502, f"Search provider unavailable: {exc}")


@router.get("/geo/place/{place_id}")
async def geo_place(place_id: str):
    try:
        return await google_maps.place_details(place_id)
    except ProviderError as exc:
        raise HTTPException(502, f"Could not load place: {exc}")


@router.get("/geo/reverse")
async def geo_reverse(lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180)):
    if settings.google_enabled:
        try:
            return await google_maps.reverse_geocode(lat, lon)
        except ProviderError:
            pass
    try:
        return await geo_service.reverse_geocode(lat, lon)
    except ProviderError:
        return {"label": f"{lat:.5f}, {lon:.5f}", "full": None, "lat": lat, "lon": lon, "approximate": True}


@router.get("/geo/weather")
async def geo_weather(lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180)):
    try:
        return await geo_service.weather(lat, lon)
    except ProviderError as exc:
        raise HTTPException(502, f"Weather provider unavailable: {exc}")


# ---------------- map config & Google basemap (proxied so the key never reaches the browser) -------------
_tiles_ok: dict = {"checked": 0.0, "ok": False, "error": None}


@router.get("/maps/config")
async def maps_config():
    if settings.google_enabled and time.time() - _tiles_ok["checked"] > 600:
        try:
            await google_maps.tile_session("dark")
            _tiles_ok.update(ok=True, error=None)
        except ProviderError as exc:
            _tiles_ok.update(ok=False, error=str(exc)[:200])
        _tiles_ok["checked"] = time.time()
    return {
        "google_tiles": bool(settings.google_enabled and _tiles_ok["ok"]),
        "google_tiles_error": _tiles_ok["error"],
        "google_data": settings.google_enabled,
        "open_status_refresh_min": settings.open_status_refresh_min,
        "places_usage": google_maps.usage() if settings.google_enabled else None,
    }


@router.get("/maps/tiles/{theme}/{z}/{x}/{y}")
async def map_tile(theme: str, z: int, x: int, y: int):
    if theme not in ("dark", "light") or not settings.google_enabled or not (0 <= z <= 22):
        raise HTTPException(404, "Tile not available")
    try:
        content, ctype = await google_maps.fetch_tile(theme, z, x, y)
    except ProviderError as exc:
        raise HTTPException(502, str(exc)[:200])
    return Response(content=content, media_type=ctype, headers={"Cache-Control": "private, max-age=3600"})
