"""Route alternatives from OSRM (public FOSSGIS/Project-OSRM servers by default).

OSRM often returns only 1-2 alternatives. When fewer than three come back we
request extra candidates through a via-point offset to either side of the
direct line, and drop any candidate that overlaps an existing one by >80%.
Those are labelled source="osrm-via-variant" so the UI can say so.
"""
from __future__ import annotations

import math

from app.algorithms.geo_utils import haversine
from app.config import get_settings
from app.services.http import ProviderError, get_json

settings = get_settings()


def _base(mode: str) -> str:
    return settings.osrm_foot_url if mode == "walking" else settings.osrm_car_url


async def _osrm(mode: str, points: list[tuple[float, float]], alternatives: bool):
    coord_str = ";".join(f"{lon:.6f},{lat:.6f}" for lon, lat in points)
    params = {"overview": "full", "geometries": "geojson", "steps": "true"}
    if alternatives:
        params["alternatives"] = "3"
    data = await get_json(f"{_base(mode)}/{coord_str}", params=params, timeout=20)
    if data.get("code") != "Ok":
        raise ProviderError(f"OSRM: {data.get('code')} {data.get('message', '')}")
    return data["routes"]


def _instruction(step: dict) -> str:
    m = step.get("maneuver", {})
    typ, mod = m.get("type", ""), m.get("modifier", "")
    name = step.get("name") or step.get("ref") or "the road"
    if typ == "depart":
        return f"Head {mod or 'out'} on {name}".strip()
    if typ == "arrive":
        return "You have arrived at your destination"
    if typ in ("roundabout", "rotary"):
        return f"At the roundabout, take exit {m.get('exit', '')} onto {name}"
    verb = {"turn": "Turn", "new name": "Continue", "continue": "Continue", "merge": "Merge",
            "fork": "Keep", "end of road": "Turn", "on ramp": "Take the ramp", "off ramp": "Take the exit"}.get(typ, "Continue")
    return f"{verb} {mod} onto {name}".replace("  ", " ")


def _normalise(route: dict, source: str) -> dict:
    steps = []
    for leg in route.get("legs", []):
        for st in leg.get("steps", []):
            loc = st.get("maneuver", {}).get("location")
            steps.append({
                "instruction": _instruction(st),
                "name": st.get("name", ""),
                "distance_m": round(st.get("distance", 0), 1),
                "duration_s": round(st.get("duration", 0), 1),
                "location": loc,
            })
    return {
        "geometry": route["geometry"]["coordinates"],
        "distance_m": route["distance"],
        "duration_s": route["duration"],
        "steps": steps,
        "source": source,
    }


def _overlap(a: list, b: list, tol_m: float = 25.0) -> float:
    """Share of sampled points of `a` lying within tol of any point of `b`."""
    sa = a[:: max(1, len(a) // 60)]
    sb = b[:: max(1, len(b) // 300)]
    hits = sum(1 for p in sa if any(haversine(p, q) < tol_m * 2 for q in sb))
    return hits / max(1, len(sa))


def _walking_duration(distance_m: float) -> float:
    return distance_m / 1.3  # ~4.7 km/h; public foot servers sometimes return car-like timings


async def _provider_routes(provider: str, mode: str, points: list, alternatives: bool) -> list[dict]:
    if provider == "google":
        from app.services import google_maps

        return await google_maps.compute_routes(mode, points, alternatives)
    return [_normalise(r, "osrm") for r in await _osrm(mode, points, alternatives)]


async def get_alternatives(mode: str, origin: tuple[float, float], dest: tuple[float, float]) -> list[dict]:
    """Google Routes API first (if a key is set), OSRM as fallback."""
    providers = (["google"] if settings.google_enabled else []) + ["osrm"]
    routes, provider, errors = None, None, []
    for prov in providers:
        try:
            routes = await _provider_routes(prov, mode, [origin, dest], True)
            provider = prov
            break
        except ProviderError as exc:
            errors.append(str(exc))
    if not routes:
        raise ProviderError("; ".join(errors))

    if len(routes) < 3:
        direct = haversine(origin, dest)
        mid_lon, mid_lat = (origin[0] + dest[0]) / 2, (origin[1] + dest[1]) / 2
        k = math.cos(math.radians(mid_lat))
        dx, dy = (dest[0] - origin[0]) * k, dest[1] - origin[1]
        norm = math.hypot(dx, dy) or 1.0
        px, py = -dy / norm, dx / norm
        cap = 700 if mode == "walking" else 2500
        offset_m = min(cap, max(150, direct * 0.22))
        for sign in (1, -1):
            if len(routes) >= 3:
                break
            via = (mid_lon + sign * px * offset_m / (111_320 * k), mid_lat + sign * py * offset_m / 111_320)
            try:
                cand = (await _provider_routes(provider, mode, [origin, via, dest], False))[0]
            except ProviderError:
                continue
            cand["source"] = f"{provider}-via-variant"
            if cand["distance_m"] > routes[0]["distance_m"] * 1.6:
                continue  # too long to be a sensible alternative
            if all(_overlap(cand["geometry"], r["geometry"]) < 0.8 for r in routes):
                routes.append(cand)

    if mode == "walking":
        for r in routes:
            if r["source"].startswith("osrm"):
                r["duration_s"] = max(r["duration_s"], _walking_duration(r["distance_m"]))
    return routes[:3]
