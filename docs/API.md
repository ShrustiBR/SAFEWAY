# SAFEWAY API reference

Base URL: `http://localhost:8000`. Interactive docs (try every endpoint): **http://localhost:8000/docs**

Auth: `Authorization: Bearer <access_token>` from `/api/auth/login` or `/api/auth/register`.
🔒 = login required · 🛡 = admin only · 🌐 = public

## System
| Method | Path | | Description |
|---|---|---|---|
| GET | `/api/health` | 🌐 | Status + which integrations are live (SMS, AI, email) |

## Authentication & profile
| Method | Path | | Body / params |
|---|---|---|---|
| POST | `/api/auth/register` | 🌐 | `{full_name, email, password, phone?}` → `{access_token, user}` |
| POST | `/api/auth/login` | 🌐 | `{email, password}` |
| GET / PUT | `/api/auth/me` | 🔒 | PUT `{full_name?, phone?}` |
| POST | `/api/auth/change-password` | 🔒 | `{current_password, new_password}` |
| POST | `/api/auth/forgot-password` | 🌐 | `{email}` (dev mode returns the link if SMTP is not configured) |
| POST | `/api/auth/reset-password` | 🌐 | `{token, new_password}` |
| DELETE | `/api/auth/me` | 🔒 | Deletes account and all personal data |

## Emergency contacts & preferences
| Method | Path | | Notes |
|---|---|---|---|
| GET / POST | `/api/contacts` | 🔒 | POST `{name, relationship_type, phone(E.164), email?, is_primary, receive_alerts}` |
| PUT / DELETE | `/api/contacts/{id}` | 🔒 | |
| POST | `/api/contacts/{id}/primary` | 🔒 | Make primary |
| GET / PUT | `/api/preferences` | 🔒 | mode, theme, route_priority, check-in interval, escalation threshold, privacy toggles |

`relationship_type`: father, mother, brother, sister, family, friend, partner, colleague, other.

## Routing & Night Activity Score
| Method | Path | | Notes |
|---|---|---|---|
| POST | `/api/routes/plan` | 🌐 (🔒 for preferences) | `{origin:{lat,lon,label}, destination:{…}, mode:"walking"\|"driving", departure_time: ISO-8601}` |
| POST | `/api/routes/{id}/rescore?departure_time` | 🌐 | Re-check live open/closed status (cached 7 min) and recompute the score for one route |
| GET | `/api/score/weights` | 🌐 | Live weighting profiles |
| GET | `/api/pois?south&west&north&east&at` | 🌐 | Map layers for a viewport (≤ ~8 km across) |
| GET | `/api/pois/nearby?lat&lon&radius&at` | 🌐 | Safe Stop Finder (verified partners first) |
| GET | `/api/geo/search?q&lat&lon` | 🌐 | Autocomplete (Photon) |
| GET | `/api/geo/place/{place_id}` | 🌐 | Google place details (lat/lon for an autocomplete pick) |
| GET | `/api/geo/reverse?lat&lon` | 🌐 | Reverse geocode (Google, Nominatim fallback) |
| GET | `/api/maps/config` | 🌐 | Whether Google tiles/data are active, refresh interval, Places usage today |
| GET | `/api/maps/tiles/{dark\|light}/{z}/{x}/{y}` | 🌐 | Google basemap tiles proxied by the backend (key stays server-side) |
| GET | `/api/geo/weather?lat&lon` | 🌐 | Current weather (Open-Meteo) |

`/api/routes/plan` response (abridged):
```json
{
  "recommended_id": 12,
  "routes": [{
    "id": 12, "name": "Route A · via 100 Feet Road", "tags": ["Recommended", "Highest Night Score"],
    "distance_m": 1840, "duration_s": 1420, "night_score": 71.4, "confidence": "High",
    "breakdown": {"activity": {"value": 64.1, "weight": 0.28, "available": true}, "...": {}},
    "segments": [{"coords": [[77.6, 12.9], [77.601, 12.9]], "score": 82.0, "dark": false}],
    "dark_gaps": [{"start_m": 900, "length_m": 210, "coords": []}],
    "dark_gap_count": 1, "open_establishments": 18, "assistance_nearby": 3, "cameras_nearby": 2,
    "missing_data": [], "advantages": ["…"], "limitations": ["…"], "explanation": "…",
    "steps": [{"instruction": "Turn left onto …", "distance_m": 120, "location": [77.6, 12.9]}]
  }],
  "pois": {"venues": [], "assistance": [], "transit": [], "cameras": [], "lamps": [], "reports": []},
  "data_status": {"overpass": true, "source": "live", "fetched_at": "…"},
  "weather": {"condition": "Clear", "warnings": []}
}
```

## Journeys & live sharing
| Method | Path | | Notes |
|---|---|---|---|
| POST | `/api/journeys` | 🔒 | `{route_id, checkin_interval_min, share_with_contacts, contact_ids[]}` |
| GET | `/api/journeys` | 🔒 | History (last 50) |
| GET | `/api/journeys/active` | 🔒 | Resume after reload |
| POST | `/api/journeys/{id}/location` | 🔒 | `{lat, lon, accuracy_m, remaining_m, eta}` |
| POST / DELETE | `/api/journeys/{id}/share` | 🔒 | Start (notifies contacts) / stop (link stops working) |
| POST | `/api/journeys/{id}/checkin` | 🔒 | `{kind: confirmed\|missed\|deviation_ok\|deviation_help}` → `{escalate}` |
| POST | `/api/journeys/{id}/complete` | 🔒 | Sends "arrived safely" if shared |
| POST | `/api/journeys/{id}/cancel` | 🔒 | |
| GET | `/api/track/{token}` | 🌐 | Public tracking view for shared links |

## Emergency, audio, notifications
| Method | Path | | Notes |
|---|---|---|---|
| GET | `/api/emergency/status` | 🌐 | `delivery_mode: "sms" \| "simulation"` + India emergency numbers |
| POST | `/api/emergency/sos` | 🔒 | `{lat, lon, contact_ids[], message?, journey_id?, trigger}` → per-contact status (`sent`, `failed`, `simulated`) |
| POST | `/api/emergency/{id}/cancel` | 🔒 | Tells contacts you're OK |
| GET | `/api/emergency/incidents` | 🔒 | |
| GET | `/api/notifications` | 🔒 | Delivery log |
| POST | `/api/audio` | 🔒 | multipart: `file`, `duration_s`, `incident_id?`, `label?` |
| GET | `/api/audio` · `/api/audio/{id}/file` | 🔒 | Owner-only |
| PATCH / DELETE | `/api/audio/{id}` | 🔒 | Attach to incident / delete file |

## Community reports
| Method | Path | | Notes |
|---|---|---|---|
| POST | `/api/reports` | 🔒 | multipart: `category, description, lat, lon, photo?` |
| GET | `/api/reports/recent` · `/api/reports/mine` | 🔒 | |
| POST | `/api/reports/{id}/confirm` | 🔒 | 3 independent confirmations → community-verified |
| GET | `/api/reports/{id}/photo` | 🔒 | |
| GET | `/api/admin/reports?status=pending` | 🛡 | Moderation queue |
| POST | `/api/admin/reports/{id}` | 🛡 | `{status: verified\|rejected\|resolved\|pending}` |

Categories: broken_streetlight, poorly_lit, isolated_street, road_blockage, harassment, unsafe_infrastructure. Each has its own expiry (3–90 days).

## Assistance network
| Method | Path | | Notes |
|---|---|---|---|
| GET | `/api/assistance` | 🌐 | Verified points with `available_now` |
| POST | `/api/assistance` | 🔒 | Register (status `pending`) |
| GET | `/api/assistance/mine` | 🔒 | |
| PATCH | `/api/assistance/{id}` | 🔒 | `{assistance_available}` (owner/admin) |
| GET | `/api/admin/assistance?status=pending` | 🛡 | |
| POST | `/api/admin/assistance/{id}` | 🛡 | `{approve, note?}` |

## AI assistant
| Method | Path | | Notes |
|---|---|---|---|
| POST | `/api/ai/chat` | 🔒 | `{message, context, history}` — context = route comparison + nearby facilities from the app. Gemini if `GEMINI_API_KEY` is set, otherwise a deterministic rule-based responder. |
