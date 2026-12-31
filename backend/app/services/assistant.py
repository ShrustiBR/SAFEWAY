"""AI Safety Assistant.

Answers are grounded ONLY in application data sent as `context` (route
comparison, nearby facilities, weather). With GEMINI_API_KEY set, Gemini
phrases the answer under strict instructions; without it, a deterministic
rule-based responder answers from the same data. Neither invents places,
hours or safety claims.
"""
from __future__ import annotations

import json

import httpx

from app.config import get_settings

settings = get_settings()

SYSTEM_PROMPT = """You are the SAFEWAY Safety Assistant inside a night-time navigation app.
Rules you must follow:
- Use ONLY the JSON application data provided. If the data does not contain the answer, say what is missing and suggest what the user can do in the app (e.g. "plan a route first", "open Safe Stops").
- Never invent places, addresses, phone numbers, opening hours, coordinates, crime data or safety statistics.
- Never say a route is "safe" or "guaranteed". Say "higher Night Activity Score" or "more mapped activity". Mapped CCTV does not mean coverage or protection.
- Mention data confidence and missing data when relevant.
- If the user indicates they are in danger, tell them to press SOS in the app and to call the local emergency number (112 in India) first.
- Be concise: at most 6 short sentences or bullet points."""


def _compact(ctx: dict) -> dict:
    routes = []
    for r in (ctx.get("routes") or [])[:3]:
        routes.append({k: r.get(k) for k in (
            "id", "name", "label", "night_score", "confidence", "distance_m", "duration_s", "dark_gap_count",
            "longest_dark_gap_m", "dark_gap_total_m", "open_establishments", "assistance_nearby", "cameras_nearby",
            "main_road_share", "advantages", "limitations", "missing_data", "explanation")})
    nearby = [{k: n.get(k) for k in ("name", "category", "distance_m", "open_now", "verified", "phone", "opening_hours", "address")}
              for n in (ctx.get("nearby") or [])[:15]]
    return {
        "mode": ctx.get("mode"), "departure_time": ctx.get("departure_time"),
        "origin": ctx.get("origin"), "destination": ctx.get("destination"),
        "selected_route_id": ctx.get("selected_route_id"), "routes": routes,
        "nearby_facilities": nearby, "weather": ctx.get("weather"),
        "data_status": ctx.get("data_status"),
    }


def _gemini_endpoints() -> list[tuple[str, dict, dict]]:
    """Google AI Studio keys start with "AIza"; Vertex AI express-mode keys (e.g. "AQ.…") use aiplatform."""
    key = settings.gemini_api_key
    models = list(dict.fromkeys([settings.gemini_model, "gemini-2.5-flash", "gemini-flash-latest"]))
    out = []
    for model in models:  # newer/older model names are tried if one is retired (404)
        studio = (f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent", {"x-goog-api-key": key}, {})
        vertex = (f"https://aiplatform.googleapis.com/v1/publishers/google/models/{model}:generateContent", {}, {"key": key})
        out += [studio, vertex] if key.startswith("AIza") else [vertex, studio]
    return out


async def _gemini(message: str, data: dict, history: list[dict]) -> str | None:
    contents = []
    for h in history[-6:]:
        role = "model" if h.get("role") == "assistant" else "user"
        if h.get("content"):
            contents.append({"role": role, "parts": [{"text": str(h["content"])[:1500]}]})
    contents.append({"role": "user", "parts": [{"text": f"APPLICATION DATA (JSON):\n{json.dumps(data)}\n\nUSER QUESTION: {message}"}]})
    body = {"systemInstruction": {"parts": [{"text": SYSTEM_PROMPT}]}, "contents": contents,
            "generationConfig": {"temperature": 0.2, "maxOutputTokens": 600}}
    for url, headers, params in _gemini_endpoints():
        try:
            async with httpx.AsyncClient(timeout=25) as client:
                r = await client.post(url, json=body, headers=headers, params=params)
            if r.status_code in (400, 401, 403, 404):
                continue  # wrong endpoint for this key type – try the other one
            r.raise_for_status()
            parts = r.json()["candidates"][0]["content"]["parts"]
            text = "".join(p.get("text", "") for p in parts).strip()
            if text:
                return text
        except (httpx.HTTPError, KeyError, IndexError, ValueError):
            continue
    return None


def _mins(s) -> str:
    return f"{round((s or 0) / 60)} min"


def _km(m) -> str:
    return f"{(m or 0) / 1000:.1f} km"


def _rule_based(message: str, d: dict) -> str:
    q = message.lower()
    routes = d["routes"]
    nearby = d["nearby_facilities"]
    if any(w in q for w in ("help me", "danger", "unsafe now", "followed", "scared", "emergency")):
        return ("If you feel in danger, press and hold the red SOS button and call 112 (India emergency). "
                "Open Safe Stops to see the nearest assistance points from the map data.")

    for cat, words in {"hospital": ("hospital",), "police": ("police",), "pharmacy": ("pharmacy", "chemist", "medical"),
                       "fuel": ("petrol", "fuel", "pump")}.items():
        if any(w in q for w in words):
            hits = sorted([n for n in nearby if n.get("category") == cat and n.get("distance_m") is not None],
                          key=lambda n: n["distance_m"])
            if not hits:
                return f"I don't have any {cat} in the nearby-facility data yet. Open Safe Stops (it uses your location) and ask again."
            n = hits[0]
            extra = f", phone {n['phone']}" if n.get("phone") else ""
            hours = f", hours: {n['opening_hours']}" if n.get("opening_hours") else ", opening hours not listed"
            return f"Nearest {cat} in the data: {n.get('name') or 'Unnamed'} – {round(n['distance_m'])} m away{hours}{extra}."
    if "assistance" in q or "safe stop" in q or "nearby" in q:
        if not nearby:
            return "No nearby facility data loaded yet. Open Safe Stops to load points around your current location."
        top = sorted([n for n in nearby if n.get("distance_m") is not None], key=lambda n: n["distance_m"])[:3]
        return "Closest assistance points in the data:\n" + "\n".join(
            f"• {n.get('name') or 'Unnamed'} ({n['category']}{', verified partner' if n.get('verified') else ''}) – {round(n['distance_m'])} m"
            for n in top)

    if not routes:
        if "score" in q:
            return _explain_engine()
        return "Plan a route first (Navigate tab) and I can compare the alternatives using their Night Activity Scores."

    best = max(routes, key=lambda r: r.get("night_score") or 0)
    fastest = min(routes, key=lambda r: r.get("duration_s") or 1e9)
    selected = next((r for r in routes if r.get("id") == d.get("selected_route_id")), best)

    if "dark" in q or "gap" in q:
        ranked = sorted(routes, key=lambda r: (r.get("dark_gap_count") or 0, r.get("dark_gap_total_m") or 0))
        lines = [f"• {r['name']}: {r.get('dark_gap_count', 0)} gap(s), longest {round(r.get('longest_dark_gap_m') or 0)} m"
                 for r in ranked]
        return f"{ranked[0]['name']} has the fewest identified dark gaps.\n" + "\n".join(lines)
    if "limitation" in q or "missing" in q or "confidence" in q:
        lim = selected.get("limitations") or ["No specific limitations recorded."]
        return (f"{selected['name']} (data confidence: {selected.get('confidence')}):\n" + "\n".join(f"• {x}" for x in lim)
                + "\nScores reflect mapped environmental indicators only, not a guarantee of safety.")
    if "alternative" in q or "another" in q or "suggest" in q:
        others = sorted([r for r in routes if r.get("id") != selected.get("id")], key=lambda r: -(r.get("night_score") or 0))
        if not others:
            return "The routing provider returned only one route for this trip."
        o = others[0]
        return (f"Alternative: {o['name']} – score {round(o.get('night_score') or 0)}, {_mins(o.get('duration_s'))}, "
                f"{_km(o.get('distance_m'))}, {o.get('dark_gap_count', 0)} dark gap(s). Select it on the route cards to view it.")
    if "score" in q and ("explain" in q or "what" in q or "how" in q):
        return _explain_engine()
    # default: why is this route recommended
    extra_min = round(((best.get("duration_s") or 0) - (fastest.get("duration_s") or 0)) / 60)
    trade = (f"It takes {extra_min} min longer than the fastest route ({fastest['name']}, score {round(fastest.get('night_score') or 0)})."
             if best is not fastest and extra_min > 0 else "It is also the fastest option.")
    adv = "; ".join((best.get("advantages") or [])[:3]) or "no specific advantages recorded"
    return (f"{best['name']} has the highest Night Activity Score ({round(best.get('night_score') or 0)}/100, "
            f"confidence {best.get('confidence')}). {trade} Reasons: {adv}. This is an estimate from mapped data, not a safety guarantee.")


def _explain_engine() -> str:
    return ("The Night Activity Score (0-100) splits each route into ~100 m (walking) or ~250 m (driving) segments and scores each "
            "on open establishments at your departure time, street lighting, road type, nearby hospitals/police/pharmacies/24-hour "
            "fuel, public transport and publicly mapped cameras. Closed venues are filtered out. Routes are penalised for long "
            "'dark gaps' and for activity that is clustered in one place instead of spread along the way. Missing data is excluded "
            "and shown, never guessed.")


async def answer(message: str, context: dict, history: list[dict]) -> dict:
    data = _compact(context or {})
    if settings.gemini_api_key:
        text = await _gemini(message, data, history or [])
        if text:
            return {"reply": text, "engine": f"gemini:{settings.gemini_model}", "grounded_on": list(k for k, v in data.items() if v)}
    return {"reply": _rule_based(message, data), "engine": "rule-based (no GEMINI_API_KEY or Gemini unavailable)",
            "grounded_on": list(k for k, v in data.items() if v)}
