"""Google Maps Platform integration.

APIs used (enable them in Google Cloud Console for your key):
  * Routes API            – route alternatives (walking / driving)
  * Places API (New)      – nearby places with live open/closed status + popularity
  * Geocoding API         – reverse geocoding
  * Map Tiles API         – optional Google basemap (proxied, key never sent to the browser)

Live open/closed status is cached in memory for OPEN_STATUS_REFRESH_MIN minutes
(default 7), so it is re-checked every 5-10 minutes, never stored long-term.
A per-plan and per-day call budget protects your billing account.
"""
from __future__ import annotations

import asyncio
import time
from datetime import date, datetime

import httpx

from app.algorithms.geo_utils import haversine, resample_into_segments
from app.config import get_settings
from app.services.http import ProviderError

settings = get_settings()

ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes"
NEARBY_URL = "https://places.googleapis.com/v1/places:searchNearby"
AUTOCOMPLETE_URL = "https://places.googleapis.com/v1/places:autocomplete"
DETAILS_URL = "https://places.googleapis.com/v1/places/{pid}"
GEOCODE_URL = "https://maps.googleapis.com/maps/api/geocode/json"
TILE_SESSION_URL = "https://tile.googleapis.com/v1/createSession"
TILE_URL = "https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}"

VENUE_TYPES = ["restaurant", "cafe", "bakery", "bar", "meal_takeaway", "convenience_store", "supermarket",
               "store", "shopping_mall", "night_club", "movie_theater", "lodging", "atm"]
ASSIST_TYPES = ["hospital", "police", "pharmacy", "drugstore", "gas_station", "doctor"]
PLACE_FIELDS = ",".join("places." + f for f in (
    "id", "displayName", "location", "primaryType", "types", "businessStatus", "currentOpeningHours.openNow",
    "regularOpeningHours.periods", "regularOpeningHours.weekdayDescriptions", "userRatingCount", "rating",
    "nationalPhoneNumber", "shortFormattedAddress"))

_cache: dict[tuple, tuple[float, list[dict]]] = {}
_usage = {"day": date.today(), "places_calls": 0}
_tile_session: dict = {}


class BudgetExceeded(ProviderError):
    pass


def _headers(field_mask: str | None = None) -> dict:
    h = {"X-Goog-Api-Key": settings.google_maps_api_key, "Content-Type": "application/json"}
    if field_mask:
        h["X-Goog-FieldMask"] = field_mask
    return h


async def _post(url: str, body: dict, field_mask: str | None, timeout: float = 15) -> dict:
    if not settings.google_enabled:
        raise ProviderError("Google Maps key not configured")
    try:
        async with httpx.AsyncClient(timeout=timeout) as c:
            r = await c.post(url, json=body, headers=_headers(field_mask))
    except httpx.HTTPError as exc:
        raise ProviderError(f"Google: {exc}") from exc
    if r.status_code != 200:
        msg = r.text[:300]
        try:
            msg = r.json().get("error", {}).get("message", msg)
        except ValueError:
            pass
        raise ProviderError(f"Google {url.split('/')[2]} {r.status_code}: {msg}")
    return r.json()


def usage() -> dict:
    if _usage["day"] != date.today():
        _usage.update(day=date.today(), places_calls=0)
    return {"places_calls_today": _usage["places_calls"], "daily_limit": settings.google_places_daily_limit}


# ---------------------------------------------------------------- polyline
def decode_polyline(s: str) -> list[list[float]]:
    coords, index, lat, lng = [], 0, 0, 0
    while index < len(s):
        for which in (0, 1):
            shift = result = 0
            while True:
                b = ord(s[index]) - 63
                index += 1
                result |= (b & 0x1F) << shift
                shift += 5
                if b < 0x20:
                    break
            delta = ~(result >> 1) if result & 1 else result >> 1
            if which == 0:
                lat += delta
            else:
                lng += delta
        coords.append([lng / 1e5, lat / 1e5])
    return coords


# ---------------------------------------------------------------- routes
def _ll(p: tuple[float, float]) -> dict:
    return {"location": {"latLng": {"latitude": p[1], "longitude": p[0]}}}


async def compute_routes(mode: str, points: list[tuple[float, float]], alternatives: bool) -> list[dict]:
    """points = [origin, *vias, dest] as (lon, lat). Returns normalised routes."""
    body = {
        "origin": _ll(points[0]), "destination": _ll(points[-1]),
        "travelMode": "WALK" if mode == "walking" else "DRIVE",
        "polylineEncoding": "ENCODED_POLYLINE", "languageCode": "en-IN", "units": "METRIC",
    }
    if len(points) > 2:
        body["intermediates"] = [{**_ll(p), "via": True} for p in points[1:-1]]
    elif alternatives:
        body["computeAlternativeRoutes"] = True
    if mode == "driving":
        body["routingPreference"] = "TRAFFIC_AWARE"
    mask = ("routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.description,routes.routeLabels,"
            "routes.legs.steps.distanceMeters,routes.legs.steps.staticDuration,routes.legs.steps.startLocation,"
            "routes.legs.steps.navigationInstruction")
    data = await _post(ROUTES_URL, body, mask, timeout=20)
    out = []
    for r in data.get("routes", []):
        steps = []
        for leg in r.get("legs", []):
            for st in leg.get("steps", []):
                ll = st.get("startLocation", {}).get("latLng", {})
                steps.append({
                    "instruction": (st.get("navigationInstruction") or {}).get("instructions") or "Continue",
                    "name": "", "distance_m": st.get("distanceMeters", 0),
                    "duration_s": float(str(st.get("staticDuration", "0s")).rstrip("s") or 0),
                    "location": [ll.get("longitude"), ll.get("latitude")] if ll else None,
                })
        if steps:
            steps.append({"instruction": "You have arrived at your destination", "name": "", "distance_m": 0,
                          "duration_s": 0, "location": list(points[-1])})
        out.append({
            "geometry": decode_polyline(r["polyline"]["encodedPolyline"]),
            "distance_m": float(r.get("distanceMeters", 0)),
            "duration_s": float(str(r.get("duration", "0s")).rstrip("s") or 0),
            "steps": steps, "source": "google", "description": r.get("description"),
        })
    if not out:
        raise ProviderError("Google Routes: no route found")
    return out


# ---------------------------------------------------------------- places
def _week_minute(day_sun0: int, hour: int, minute: int) -> int:
    return day_sun0 * 1440 + hour * 60 + minute


def periods_open_at(periods: list[dict] | None, when: datetime) -> bool | None:
    """Evaluate Google regularOpeningHours.periods (day 0 = Sunday) at a local time."""
    if not periods:
        return None
    if len(periods) == 1 and "close" not in periods[0]:
        return True  # open 24/7
    t = _week_minute((when.weekday() + 1) % 7, when.hour, when.minute)
    for p in periods:
        o, c = p.get("open"), p.get("close")
        if not o or not c:
            continue
        start = _week_minute(o.get("day", 0), o.get("hour", 0), o.get("minute", 0))
        end = _week_minute(c.get("day", 0), c.get("hour", 0), c.get("minute", 0))
        if end <= start:
            end += 7 * 1440
        if start <= t < end or start <= t + 7 * 1440 < end:
            return True
    return False


def _category(types: list[str], primary: str | None) -> str:
    ts = set(types or []) | ({primary} if primary else set())
    if "hospital" in ts:
        return "hospital"
    if "police" in ts:
        return "police"
    if ts & {"pharmacy", "drugstore"}:
        return "pharmacy"
    if "gas_station" in ts:
        return "fuel"
    if "doctor" in ts:
        return "clinic"
    if ts & {"bus_station", "train_station", "subway_station", "transit_station", "bus_stop"}:
        return "transit"
    return "shop"


def _place_to_poi(p: dict, when: datetime) -> dict:
    loc = p.get("location", {})
    status = p.get("businessStatus")
    periods = (p.get("regularOpeningHours") or {}).get("periods")
    live = (p.get("currentOpeningHours") or {}).get("openNow")
    near_now = abs((when - datetime.now()).total_seconds()) <= 20 * 60
    if status in ("CLOSED_TEMPORARILY", "CLOSED_PERMANENTLY"):
        state = False
    elif near_now and live is not None:
        state = bool(live)  # live status from Google (includes holiday hours)
    else:
        state = periods_open_at(periods, when)
    desc = (p.get("regularOpeningHours") or {}).get("weekdayDescriptions")
    return {
        "id": "g:" + p["id"], "osm_id": None, "google_place_id": p["id"],
        "lat": loc.get("latitude"), "lon": loc.get("longitude"),
        "name": (p.get("displayName") or {}).get("text"),
        "category": _category(p.get("types", []), p.get("primaryType")),
        "subtype": p.get("primaryType"),
        "opening_hours": "; ".join(desc) if desc else None,
        "open_state": state, "open_source": "google-live" if (near_now and live is not None) else "google-hours",
        "is_24_7": bool(periods and len(periods) == 1 and "close" not in periods[0]),
        "rating": p.get("rating"), "rating_count": p.get("userRatingCount") or 0,
        "phone": p.get("nationalPhoneNumber"), "address": p.get("shortFormattedAddress"),
        "source": "Google Places",
    }


async def nearby(lat: float, lon: float, radius: float, types: list[str], kind: str) -> list[dict]:
    """Raw Places results, cached for OPEN_STATUS_REFRESH_MIN minutes."""
    key = (kind, round(lat, 4), round(lon, 4), int(radius))
    ttl = settings.open_status_refresh_min * 60
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < ttl:
        return hit[1]
    usage()
    if _usage["places_calls"] >= settings.google_places_daily_limit:
        raise BudgetExceeded("Daily Google Places budget reached (GOOGLE_PLACES_DAILY_LIMIT)")
    _usage["places_calls"] += 1
    body = {"includedTypes": types, "maxResultCount": 20, "rankPreference": "POPULARITY",
            "locationRestriction": {"circle": {"center": {"latitude": lat, "longitude": lon}, "radius": float(min(radius, 50000))}}}
    data = await _post(NEARBY_URL, body, PLACE_FIELDS)
    places = data.get("places", [])
    _cache[key] = (time.time(), places)
    if len(_cache) > 5000:  # simple memory bound
        for k in sorted(_cache, key=lambda k: _cache[k][0])[:1000]:
            _cache.pop(k, None)
    return places


def _sample_points(lines: list[list], step_m: float) -> list[tuple[float, float]]:
    pts, seen = [], set()
    cell = step_m / 2 / 111_000
    for line in lines:
        segs = resample_into_segments(line, step_m)
        cand = [s["coords"][len(s["coords"]) // 2] for s in segs]
        for lon, lat in cand:
            k = (round(lon / cell), round(lat / cell))
            if k not in seen:
                seen.add(k)
                pts.append((lon, lat))
    return pts


def _thin(points: list, cap: int) -> list:
    if len(points) <= cap:
        return points
    step = len(points) / cap
    return [points[int(i * step)] for i in range(cap)]


async def corridor_places(lines: list[list], mode: str, when: datetime) -> tuple[dict, dict]:
    """Venues + assistance points along the routes with live open status."""
    if mode == "walking":
        v_step, v_rad, a_step, a_rad = 350, 220, 1200, 700
    else:
        v_step, v_rad, a_step, a_rad = 1000, 450, 3000, 1500
    budget = max(4, settings.google_places_max_calls_per_plan)
    v_pts = _thin(_sample_points(lines, v_step), max(3, int(budget * 0.75)))
    a_pts = _thin(_sample_points(lines, a_step), max(1, budget - len(v_pts)))

    sem = asyncio.Semaphore(6)

    async def run(lat, lon, rad, types, kind):
        async with sem:
            return await nearby(lat, lon, rad, types, kind)

    tasks = [run(lat, lon, v_rad, VENUE_TYPES, "venue") for lon, lat in v_pts]
    tasks += [run(lat, lon, a_rad, ASSIST_TYPES, "assist") for lon, lat in a_pts]
    results = await asyncio.gather(*tasks, return_exceptions=True)

    errors = [r for r in results if isinstance(r, Exception)]
    ok = [r for r in results if not isinstance(r, Exception)]
    if not ok:
        raise errors[0] if errors else ProviderError("Google Places returned nothing")
    by_id: dict[str, dict] = {}
    for batch in ok:
        for p in batch:
            if p.get("id") and p.get("location"):
                by_id[p["id"]] = p
    feats = {"venues": [], "assistance": [], "transit": []}
    for p in by_id.values():
        poi = _place_to_poi(p, when)
        if poi["category"] == "shop":
            feats["venues"].append(poi)
        elif poi["category"] == "transit":
            feats["transit"].append(poi)
        else:
            feats["assistance"].append(poi)
    status = {
        "google": True, "calls": len(tasks), "failed_calls": len(errors),
        "open_status_checked_at": datetime.now().isoformat(timespec="seconds"),
        "refresh_min": settings.open_status_refresh_min,
        **({"warning": str(errors[0])} if errors else {}),
    }
    return feats, status


async def nearby_assistance(lat: float, lon: float, radius: int, when: datetime) -> list[dict]:
    places = await nearby(lat, lon, radius, ASSIST_TYPES, "assist")
    return [_place_to_poi(p, when) for p in places if p.get("location")]


def merge_pois(primary: list[dict], secondary: list[dict], tol_m: float = 30) -> list[dict]:
    """Google first; keep OSM items that are not the same place (within tol_m)."""
    out = list(primary)
    grid: dict[tuple[int, int], list[dict]] = {}
    for p in primary:
        grid.setdefault((int(p["lat"] * 2000), int(p["lon"] * 2000)), []).append(p)
    for s in secondary:
        k = (int(s["lat"] * 2000), int(s["lon"] * 2000))
        near = [p for dx in (-1, 0, 1) for dy in (-1, 0, 1) for p in grid.get((k[0] + dx, k[1] + dy), [])]
        if not any(haversine((p["lon"], p["lat"]), (s["lon"], s["lat"])) < tol_m for p in near):
            out.append(s)
    return out


# ---------------------------------------------------------------- geocoding & search
async def autocomplete(q: str, lat: float | None, lon: float | None) -> list[dict]:
    body: dict = {"input": q, "languageCode": "en"}
    if lat is not None and lon is not None:
        body["locationBias"] = {"circle": {"center": {"latitude": lat, "longitude": lon}, "radius": 30000.0}}
    else:
        body["includedRegionCodes"] = ["in"]
    data = await _post(AUTOCOMPLETE_URL, body, None, timeout=8)
    out = []
    for s in data.get("suggestions", []):
        pp = s.get("placePrediction")
        if not pp:
            continue
        sf = pp.get("structuredFormat") or {}
        out.append({"label": (sf.get("mainText") or {}).get("text") or (pp.get("text") or {}).get("text"),
                    "sublabel": (sf.get("secondaryText") or {}).get("text", ""),
                    "place_id": pp.get("placeId"), "lat": None, "lon": None, "kind": "google"})
    return out


async def place_details(pid: str) -> dict:
    if not settings.google_enabled:
        raise ProviderError("Google Maps key not configured")
    try:
        async with httpx.AsyncClient(timeout=8) as c:
            r = await c.get(DETAILS_URL.format(pid=pid), headers=_headers("id,displayName,formattedAddress,location"))
        r.raise_for_status()
        d = r.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise ProviderError(f"Google place details: {exc}") from exc
    return {"lat": d["location"]["latitude"], "lon": d["location"]["longitude"],
            "label": (d.get("displayName") or {}).get("text") or d.get("formattedAddress"), "address": d.get("formattedAddress")}


async def reverse_geocode(lat: float, lon: float) -> dict:
    if not settings.google_enabled:
        raise ProviderError("Google Maps key not configured")
    try:
        async with httpx.AsyncClient(timeout=8) as c:
            r = await c.get(GEOCODE_URL, params={"latlng": f"{lat},{lon}", "key": settings.google_maps_api_key})
        d = r.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise ProviderError(f"Google geocoding: {exc}") from exc
    if d.get("status") != "OK" or not d.get("results"):
        raise ProviderError(f"Google geocoding: {d.get('status')} {d.get('error_message', '')}")
    full = d["results"][0]["formatted_address"]
    return {"label": ", ".join(full.split(", ")[:3]), "full": full, "lat": lat, "lon": lon}


# ---------------------------------------------------------------- map tiles (proxied)
DARK_STYLE = [
    {"elementType": "geometry", "stylers": [{"color": "#16222d"}]},
    {"elementType": "labels.text.fill", "stylers": [{"color": "#8fa3b5"}]},
    {"elementType": "labels.text.stroke", "stylers": [{"color": "#101820"}]},
    {"featureType": "road", "elementType": "geometry", "stylers": [{"color": "#2b3e50"}]},
    {"featureType": "road.arterial", "elementType": "geometry", "stylers": [{"color": "#34495c"}]},
    {"featureType": "road.highway", "elementType": "geometry", "stylers": [{"color": "#3f5a70"}]},
    {"featureType": "water", "elementType": "geometry", "stylers": [{"color": "#0b131b"}]},
    {"featureType": "poi", "elementType": "geometry", "stylers": [{"color": "#1c2b38"}]},
    {"featureType": "poi.park", "elementType": "geometry", "stylers": [{"color": "#17302a"}]},
    {"featureType": "transit", "elementType": "geometry", "stylers": [{"color": "#233444"}]},
]


async def tile_session(theme: str) -> str:
    s = _tile_session.get(theme)
    if s and s["expires"] > time.time() + 300:
        return s["session"]
    body = {"mapType": "roadmap", "language": "en-IN", "region": "IN", "scale": "scaleFactor2x", "highDpi": True}
    if theme == "dark":
        body["styles"] = DARK_STYLE
    try:
        async with httpx.AsyncClient(timeout=10) as c:
            r = await c.post(TILE_SESSION_URL, params={"key": settings.google_maps_api_key}, json=body)
        r.raise_for_status()
        d = r.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise ProviderError(f"Google Map Tiles: {exc}") from exc
    _tile_session[theme] = {"session": d["session"], "expires": float(d.get("expiry", time.time() + 86400))}
    return d["session"]


async def fetch_tile(theme: str, z: int, x: int, y: int) -> tuple[bytes, str]:
    session = await tile_session(theme)
    try:
        async with httpx.AsyncClient(timeout=10) as c:
            r = await c.get(TILE_URL.format(z=z, x=x, y=y), params={"session": session, "key": settings.google_maps_api_key})
        r.raise_for_status()
    except httpx.HTTPError as exc:
        raise ProviderError(f"Google tile: {exc}") from exc
    return r.content, r.headers.get("content-type", "image/png")


def directions_link(origin: tuple, dest: tuple, mode: str, geometry: list | None = None) -> str:
    """Opens the chosen route in the Google Maps app/site (via points keep it on our route)."""
    import urllib.parse as up

    params = {"api": "1", "origin": f"{origin[1]},{origin[0]}", "destination": f"{dest[1]},{dest[0]}",
              "travelmode": "walking" if mode == "walking" else "driving"}
    if geometry and len(geometry) > 10:
        n = 8 if mode == "driving" else 3  # Google allows few waypoints on mobile for walking
        idx = [int(len(geometry) * (i + 1) / (n + 1)) for i in range(n)]
        params["waypoints"] = "|".join(f"{geometry[i][1]:.6f},{geometry[i][0]:.6f}" for i in idx)
    return "https://www.google.com/maps/dir/?" + up.urlencode(params, safe="|,")

