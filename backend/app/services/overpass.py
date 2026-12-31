"""OpenStreetMap environmental data via the Overpass API.

Two query styles:
* corridor queries (`around:` the route line) for route scoring;
* bounding-box queries for the Safety Map layers.
Every successful fetch is written to the database (businesses, facilities,
street lights, cameras) with `fetched_at`, so the app can show data freshness
and fall back to the last cached data if Overpass is unavailable.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import (Business, DataFetchLog, EmergencyFacility,
                        StreetlightRecord, SurveillanceCamera)
from app.services.http import ProviderError, post_form_json

settings = get_settings()

VENUE_AMENITIES = "restaurant|cafe|fast_food|bar|pub|food_court|ice_cream|cinema|nightclub|bank|atm|marketplace|theatre"
FACILITY_AMENITIES = "hospital|clinic|doctors|police|pharmacy|fuel"
ROAD_CLASSES_ALL = ("motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|"
                    "pedestrian|footway|path|track|steps|cycleway|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link")
ROAD_CLASSES_MAIN = "motorway|trunk|primary|secondary|tertiary|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link"


def _around(line: list, r: int) -> str:
    step = max(1, len(line) // 60)
    pts = line[::step]
    if pts[-1] != line[-1]:
        pts.append(line[-1])
    return f"(around:{r}," + ",".join(f"{lat:.6f},{lon:.6f}" for lon, lat in pts) + ")"


def build_corridor_query(lines: list[list], mode: str, part: str = "pois") -> str:
    """part="pois": venues/facilities/transit/lamps/cameras; part="ways": road class + lit tags."""
    r_near = 60 if mode == "walking" else 90
    r_assist = 300 if mode == "walking" else 600
    r_transit = 150 if mode == "walking" else 250
    parts = []
    for line in lines:
        if part == "ways":
            roads = ROAD_CLASSES_ALL if mode == "walking" else ROAD_CLASSES_MAIN + "|unclassified|residential|service"
            parts.append(f'way["highway"~"^({roads})$"]{_around(line, 20)};')
            continue
        near, assist, tr = _around(line, r_near), _around(line, r_assist), _around(line, r_transit)
        parts += [
            f'node["shop"]{near};',
            f'node["amenity"~"^({VENUE_AMENITIES})$"]{near};',
            f'nwr["amenity"~"^({FACILITY_AMENITIES})$"]{assist};',
            f'node["shop"="chemist"]{assist};',
            f'node["highway"="bus_stop"]{tr};',
            f'nwr["public_transport"="station"]{tr};',
            f'node["railway"~"^(station|halt|subway_entrance|tram_stop)$"]{tr};',
            f'node["highway"="street_lamp"]{near};',
            f'node["man_made"="surveillance"]{near};',
        ]
    return "[out:json][timeout:28];(" + "".join(parts) + ");out tags geom;"


async def overpass(query: str, timeout: float = 30) -> dict:
    """POST to the main Overpass server, then mirrors. Public servers are often busy (429/504)."""
    errors = []
    for url in [settings.overpass_url] + [m for m in settings.overpass_mirrors if m != settings.overpass_url]:
        try:
            return await post_form_json(url, {"data": query}, timeout=timeout)
        except ProviderError as exc:
            errors.append(str(exc))
    raise ProviderError("All Overpass servers failed: " + " | ".join(e[:120] for e in errors))


def build_bbox_query(s: float, w: float, n: float, e: float) -> str:
    bb = f"({s},{w},{n},{e})"
    return (
        "[out:json][timeout:30];("
        f'node["shop"]{bb};'
        f'node["amenity"~"^({VENUE_AMENITIES})$"]{bb};'
        f'nwr["amenity"~"^({FACILITY_AMENITIES})$"]{bb};'
        f'node["highway"="bus_stop"]{bb};'
        f'node["railway"~"^(station|halt|subway_entrance)$"]{bb};'
        f'node["highway"="street_lamp"]{bb};'
        f'node["man_made"="surveillance"]{bb};'
        ");out center tags;"
    )


def _addr(tags: dict) -> str | None:
    parts = [tags.get("addr:housenumber"), tags.get("addr:street"), tags.get("addr:suburb") or tags.get("addr:city")]
    s = ", ".join(p for p in parts if p)
    return s or None


def parse_elements(elements: list[dict]) -> dict:
    out = {"venues": [], "assistance": [], "transit": [], "lamps": [], "cameras": [], "ways": []}
    seen = set()
    for el in elements:
        key = f"{el['type'][0]}{el['id']}"
        if key in seen:
            continue
        seen.add(key)
        tags = el.get("tags", {}) or {}
        if el["type"] == "way" and "highway" in tags and "geometry" in el and "amenity" not in tags:
            out["ways"].append({
                "id": key,
                "highway": tags["highway"],
                "lit": tags.get("lit"),
                "name": tags.get("name") or tags.get("ref"),
                "coords": [(g["lon"], g["lat"]) for g in el["geometry"]],
            })
            continue
        lat = el.get("lat") or (el.get("center") or {}).get("lat")
        lon = el.get("lon") or (el.get("center") or {}).get("lon")
        if (lat is None or lon is None) and el.get("geometry"):
            geo = [g for g in el["geometry"] if g]
            lat = sum(g["lat"] for g in geo) / len(geo)
            lon = sum(g["lon"] for g in geo) / len(geo)
        if lat is None or lon is None:
            continue
        base = {
            "id": key, "osm_id": key, "lat": lat, "lon": lon,
            "name": tags.get("name"),
            "opening_hours": tags.get("opening_hours"),
            "phone": tags.get("phone") or tags.get("contact:phone"),
            "address": _addr(tags),
        }
        amenity = tags.get("amenity")
        if amenity in ("hospital", "clinic", "doctors", "police", "pharmacy", "fuel") or tags.get("shop") == "chemist":
            cat = {"doctors": "clinic"}.get(amenity, amenity) or "pharmacy"
            out["assistance"].append({**base, "category": cat})
        elif tags.get("highway") == "bus_stop" or tags.get("public_transport") == "station" or tags.get("railway"):
            out["transit"].append({**base, "category": "transit"})
        elif tags.get("highway") == "street_lamp":
            out["lamps"].append({**base, "category": "streetlight"})
        elif tags.get("man_made") == "surveillance":
            if tags.get("surveillance") == "indoor":
                continue
            out["cameras"].append({**base, "category": "cctv", "surveillance_type": tags.get("surveillance:type"),
                                   "operator": tags.get("operator")})
        elif "shop" in tags or amenity:
            out["venues"].append({**base, "category": tags.get("shop") and "shop" or amenity, "subtype": tags.get("shop") or amenity})
    return out


def _persist(db: Session, data: dict) -> None:
    now = datetime.now(timezone.utc)

    cache: dict = {}

    def existing(model, ids: list[str]) -> dict:
        if model not in cache:
            cache[model] = {}
            for i in range(0, len(ids), 500):  # chunked IN() for large areas
                for row in db.scalars(select(model).where(model.osm_id.in_(ids[i:i + 500]))):
                    cache[model][row.osm_id] = row
        return cache[model]

    ids_b = [v["osm_id"] for v in data["venues"]]
    ids_f = [a["osm_id"] for a in data["assistance"] + data["transit"]]
    ids_l = [x["osm_id"] for x in data["lamps"]]
    ids_c = [x["osm_id"] for x in data["cameras"]]
    id_lists = {Business: ids_b, EmergencyFacility: ids_f, StreetlightRecord: ids_l, SurveillanceCamera: ids_c}

    def upsert(model, item: dict, **fields):
        rows = existing(model, id_lists[model])
        row = rows.get(item["osm_id"])
        if row is None:
            row = model(osm_id=item["osm_id"])
            db.add(row)
            rows[item["osm_id"]] = row
        row.lat, row.lon, row.fetched_at = item["lat"], item["lon"], now
        for k, v in fields.items():
            limit = getattr(model.__table__.c[k].type, "length", None)  # Postgres enforces String(n)
            setattr(row, k, v[:limit] if limit and isinstance(v, str) else v)

    for v in data["venues"]:
        upsert(Business, v, name=v["name"], category=v.get("subtype") or v["category"], opening_hours=v["opening_hours"],
               phone=v["phone"], address=v["address"])
    for a in data["assistance"] + data["transit"]:
        upsert(EmergencyFacility, a, name=a["name"], category=a["category"], opening_hours=a["opening_hours"],
               phone=a["phone"], address=a["address"])
    for lamp in data["lamps"]:
        upsert(StreetlightRecord, lamp)
    for c in data["cameras"]:
        upsert(SurveillanceCamera, c, surveillance_type=c.get("surveillance_type"), operator=c.get("operator"))


async def fetch_corridor(db: Session, lines: list[list], mode: str, bbox: tuple) -> tuple[dict, dict]:
    """Returns (features, status). POIs and road ways are fetched in parallel so one
    failing does not wipe out the other; falls back to cached DB data."""
    import asyncio

    pois_res, ways_res = await asyncio.gather(
        overpass(build_corridor_query(lines, mode, "pois")),
        overpass(build_corridor_query(lines, mode, "ways")),
        return_exceptions=True,
    )
    status: dict = {}
    if isinstance(pois_res, Exception):
        cached = load_cached(db, bbox)
        has_cache = any(cached[k] for k in ("venues", "assistance", "transit", "lamps"))
        feats = cached
        status = {"overpass": has_cache, "source": "cache" if has_cache else "unavailable",
                  "fetched_at": cached.get("_oldest"), "error": str(pois_res)[:300]}
    else:
        feats = parse_elements(pois_res.get("elements", []))
        try:
            _persist(db, feats)
            db.add(DataFetchLog(south=bbox[0], west=bbox[1], north=bbox[2], east=bbox[3], ok=True, kind="corridor"))
            db.commit()
        except Exception:  # cache write must never break route planning
            db.rollback()
        status = {"overpass": True, "source": "live", "fetched_at": datetime.now(timezone.utc).isoformat()}
    if isinstance(ways_res, Exception):
        feats["ways"] = []
        status["roads_error"] = str(ways_res)[:200]
    else:
        feats["ways"] = parse_elements(ways_res.get("elements", []))["ways"]
    return feats, status


def load_cached(db: Session, bbox: tuple) -> dict:
    s, w, n, e = bbox
    out = {"venues": [], "assistance": [], "transit": [], "lamps": [], "cameras": [], "ways": []}
    oldest = None

    def in_box(model):
        return db.scalars(select(model).where(model.lat.between(s, n), model.lon.between(w, e)).limit(5000)).all()

    for b in in_box(Business):
        out["venues"].append({"id": b.osm_id, "lat": b.lat, "lon": b.lon, "name": b.name, "category": "shop",
                              "subtype": b.category, "opening_hours": b.opening_hours, "phone": b.phone, "address": b.address})
        oldest = min(oldest or b.fetched_at, b.fetched_at)
    for f in in_box(EmergencyFacility):
        item = {"id": f.osm_id, "lat": f.lat, "lon": f.lon, "name": f.name, "category": f.category,
                "opening_hours": f.opening_hours, "phone": f.phone, "address": f.address}
        (out["transit"] if f.category == "transit" else out["assistance"]).append(item)
        oldest = min(oldest or f.fetched_at, f.fetched_at)
    for lamp in in_box(StreetlightRecord):
        out["lamps"].append({"id": lamp.osm_id, "lat": lamp.lat, "lon": lamp.lon, "category": "streetlight"})
    for c in in_box(SurveillanceCamera):
        out["cameras"].append({"id": c.osm_id, "lat": c.lat, "lon": c.lon, "category": "cctv",
                               "surveillance_type": c.surveillance_type, "operator": c.operator})
    out["_oldest"] = oldest.isoformat() if oldest else None
    return out


async def fetch_bbox(db: Session, bbox: tuple) -> tuple[dict, dict]:
    """Map-layer data for a viewport, served from cache when a fresh fetch covers it."""
    s, w, n, e = bbox
    fresh_after = datetime.now(timezone.utc) - timedelta(hours=settings.poi_cache_hours)
    logs = db.scalars(select(DataFetchLog).where(DataFetchLog.ok.is_(True), DataFetchLog.south <= s, DataFetchLog.west <= w,
                                                 DataFetchLog.north >= n, DataFetchLog.east >= e)).all()
    fresh = [lg for lg in logs if (lg.fetched_at if lg.fetched_at.tzinfo else lg.fetched_at.replace(tzinfo=timezone.utc)) >= fresh_after
             and lg.kind == "bbox"]
    if fresh:
        data = load_cached(db, bbox)
        return data, {"overpass": True, "source": "cache", "fetched_at": max(lg.fetched_at for lg in fresh).isoformat()}
    try:
        raw = await overpass(build_bbox_query(s, w, n, e), timeout=45)
        feats = parse_elements(raw.get("elements", []))
        _persist(db, feats)
        db.add(DataFetchLog(south=s, west=w, north=n, east=e, ok=True, kind="bbox"))
        db.commit()
        return feats, {"overpass": True, "source": "live", "fetched_at": datetime.now(timezone.utc).isoformat()}
    except ProviderError as exc:
        db.rollback()
        data = load_cached(db, bbox)
        return data, {"overpass": False, "source": "cache" if data["_oldest"] else "unavailable",
                      "fetched_at": data["_oldest"], "error": str(exc)}


async def fetch_nearby_facilities(db: Session, lat: float, lon: float, radius: int = 2000) -> tuple[list[dict], dict]:
    q = (f'[out:json][timeout:25];(nwr["amenity"~"^({FACILITY_AMENITIES})$"](around:{radius},{lat},{lon});'
         f'node["shop"="chemist"](around:{radius},{lat},{lon}););out tags geom;')
    try:
        raw = await overpass(q, timeout=35)
        feats = parse_elements(raw.get("elements", []))
        _persist(db, feats)
        db.commit()
        return feats["assistance"], {"source": "live", "fetched_at": datetime.now(timezone.utc).isoformat()}
    except ProviderError as exc:
        db.rollback()
        d = radius / 111_000
        cached = load_cached(db, (lat - d, lon - d * 1.1, lat + d, lon + d * 1.1))
        return cached["assistance"], {"source": "cache" if cached["assistance"] else "unavailable",
                                      "fetched_at": cached["_oldest"], "error": str(exc)}
