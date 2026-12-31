"""Geocoding (Photon autocomplete, Nominatim reverse) and weather (Open-Meteo)."""
from __future__ import annotations

from app.config import get_settings
from app.services.http import get_json

settings = get_settings()


async def search_places(q: str, lat: float | None = None, lon: float | None = None, limit: int = 6) -> list[dict]:
    params: dict = {"q": q, "limit": limit, "lang": "en"}
    if lat is not None and lon is not None:
        params.update(lat=lat, lon=lon)
    data = await get_json(settings.photon_url, params=params, timeout=8)
    results = []
    for f in data.get("features", []):
        p = f.get("properties", {})
        lon_, lat_ = f["geometry"]["coordinates"]
        title = p.get("name") or " ".join(x for x in [p.get("housenumber"), p.get("street")] if x) or p.get("city") or "Unnamed place"
        sub = ", ".join(x for x in [p.get("street") if p.get("name") else None, p.get("district") or p.get("locality"),
                                   p.get("city"), p.get("state"), p.get("country")] if x)
        results.append({"label": title, "sublabel": sub, "lat": lat_, "lon": lon_,
                        "kind": p.get("osm_value") or p.get("type")})
    return results


async def reverse_geocode(lat: float, lon: float) -> dict:
    data = await get_json(f"{settings.nominatim_url}/reverse",
                          params={"lat": lat, "lon": lon, "format": "jsonv2", "zoom": 18, "addressdetails": 1}, timeout=8)
    a = data.get("address", {})
    short = ", ".join(x for x in [a.get("road"), a.get("suburb") or a.get("neighbourhood"), a.get("city") or a.get("town")] if x)
    return {"label": short or data.get("display_name", f"{lat:.5f}, {lon:.5f}"), "full": data.get("display_name"), "lat": lat, "lon": lon}


WEATHER_CODES = {0: "Clear", 1: "Mainly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 48: "Fog",
                 51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle", 61: "Light rain", 63: "Rain", 65: "Heavy rain",
                 71: "Light snow", 73: "Snow", 75: "Heavy snow", 80: "Rain showers", 81: "Rain showers", 82: "Violent showers",
                 95: "Thunderstorm", 96: "Thunderstorm with hail", 99: "Thunderstorm with hail"}


async def weather(lat: float, lon: float) -> dict:
    data = await get_json(settings.weather_url, params={
        "latitude": lat, "longitude": lon,
        "current": "temperature_2m,precipitation,weather_code,wind_speed_10m,is_day,visibility",
    }, timeout=8)
    c = data.get("current", {})
    code = c.get("weather_code")
    cond = WEATHER_CODES.get(code, "Unknown")
    warnings = []
    if c.get("precipitation", 0) and c["precipitation"] > 0.5:
        warnings.append("Rain may reduce pedestrian activity and visibility")
    if code in (45, 48) or (c.get("visibility") is not None and c["visibility"] < 1000):
        warnings.append("Low visibility (fog)")
    if code and code >= 95:
        warnings.append("Thunderstorm in the area")
    return {
        "condition": cond, "temperature_c": c.get("temperature_2m"), "precipitation_mm": c.get("precipitation"),
        "wind_kmh": c.get("wind_speed_10m"), "is_day": bool(c.get("is_day")), "warnings": warnings,
        "observed_at": c.get("time"), "source": "Open-Meteo",
    }
