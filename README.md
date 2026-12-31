# SAFEWAY – Mapping Safer Streets for Women

**Navigate Smarter. Travel with Confidence.**

SAFEWAY compares night-time routes by their surroundings (open shops, street lighting, road type, help points, transit, mapped CCTV and dark gaps), not only by minutes. It is a full-stack web app: React + Vite + Tailwind + MapLibre on the front, FastAPI + SQLAlchemy on the back, with OpenStreetMap data.

> Scores are estimates of mapped environmental indicators. SAFEWAY never says a route is "safe".

---

## 1. Quick start (about 5 minutes)

**Easiest:** from the `safeway` folder run
```bash
python run.py
```
It installs missing packages on the first run, starts the backend (port 8000) and frontend (port 5173), and opens the browser. Use `python run.py --backend` or `--frontend` to start just one. Ctrl+C stops both.

Or do it manually:

**You need:** Python 3.10+ and Node.js 18+.

### Backend (terminal 1)
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate     macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # Windows: copy .env.example .env
uvicorn app.main:app --reload --port 8000
```
- API: http://localhost:8000 · Swagger docs: http://localhost:8000/docs
- The SQLite database `backend/safeway.db` and its tables are created automatically.

### Frontend (terminal 2)
```bash
cd frontend
npm install
npm run dev
```
Open **http://localhost:5173**. Vite proxies `/api` to the backend.

Shortcut: `./start-backend.sh` and `./start-frontend.sh` (or the `.bat` files on Windows).

### First run
1. Register. **The first account becomes admin** when `ADMIN_EMAILS` is empty, so it can moderate reports and approve assistance points.
2. Add emergency contacts (you are sent there automatically).
3. Go to **Find Safer Routes**, tap the crosshair to use your location (the browser asks permission), search a destination, and press **Find Safer Routes**.
4. Compare the route cards, open the score breakdown, then **Start journey**.

> Geolocation, microphone and clipboard need a **secure context**: `localhost` works. To test on a phone over Wi-Fi, use HTTPS (for example `npx vite --host` behind an HTTPS tunnel such as ngrok or Cloudflare Tunnel) and add that URL to `CORS_ORIGINS` / `FRONTEND_URL`.

---

## 2. What works out of the box vs. what needs keys

| Feature | Without keys | With keys |
|---|---|---|
| Routing (OSRM), map data (Overpass), geocoding (Photon/Nominatim), weather (Open-Meteo) | ✅ Live, using free public servers (needs internet) | Self-host for production |
| Map tiles | ✅ CARTO basemaps (dark/light) | |
| Night Activity Score, dark gaps, comparison | ✅ | |
| Auth, contacts, journeys, reports, assistance network, audio | ✅ Stored in SQLite | PostgreSQL + PostGIS optional |
| SOS / journey-share messages | ⚠️ **Simulation mode**, clearly labelled. Users can still send the prepared alert from their own phone using the SMS/WhatsApp buttons. | `TWILIO_*` → real SMS |
| AI assistant | ✅ Rule-based answers from app data | `GEMINI_API_KEY` → Gemini, grounded on the same data |
| Password reset email | Dev mode shows the reset link on screen | `SMTP_*` |

Nothing is ever shown as "delivered" unless the SMS provider accepted it.

## 2a. Keys already configured in `backend/.env`

`backend/.env` already contains your Google Maps, Gemini and Twilio keys. **Don't post the zip publicly**, and regenerate the Twilio auth token after the hackathon.

**Google Maps.** In Google Cloud Console → *APIs & Services → Library*, enable these for the key's project (billing must be on):
- **Routes API**: route alternatives, walking and driving
- **Places API (New)**: nearby shops with **live open/closed status** and review counts (used as a footfall proxy)
- **Geocoding API**: address of your GPS position
- **Map Tiles API**: Google basemap. If this one isn't enabled, the map falls back to CARTO.

Open/closed status is cached for `OPEN_STATUS_REFRESH_MIN=7` minutes. The planner and the active-journey screen re-check every 7 minutes automatically; you can also press **Re-check**.

Cost guard: each route plan uses at most `GOOGLE_PLACES_MAX_CALLS_PER_PLAN=24` Places calls, and the app stops calling Places after `GOOGLE_PLACES_DAILY_LIMIT=800` calls per day, falling back to OpenStreetMap. Places calls that return opening hours are a paid SKU with a limited free monthly quota, so watch *Billing* in Cloud Console.

If a Google API isn't enabled, the planner shows the exact Google error under "Google Places not used: …" and keeps working with OpenStreetMap.

**Twilio (free option).** Instead of buying a phone number, alerts go through the free **Twilio WhatsApp Sandbox** (`TWILIO_WHATSAPP_FROM=whatsapp:+14155238886`). In the Twilio Console open *Messaging → Try it out → Send a WhatsApp message* to find your sandbox join code. Each emergency contact must send `join <your-code>` on WhatsApp to +1 415 523 8886 once; until they do, their alerts show as *Failed*. Sandbox joins can expire after about 3 days of inactivity, so have contacts re-join before the demo. Sandbox messages are for testing only. If you later get a Twilio number, set `TWILIO_FROM_NUMBER` and SOS switches to SMS.

**Gemini.** The assistant uses `GEMINI_API_KEY`. It accepts both Google AI Studio keys (`AIza…`) and Vertex AI express keys (`AQ.…`), and tries `gemini-2.5-flash` and `gemini-flash-latest`. If no Gemini endpoint accepts the key, the assistant falls back to rule-based answers; the engine name is shown in the chat.

### Why the Night Score showed 0 before (fixed)
The old version took all environmental data from the public Overpass server. When that server was busy or timed out, every parameter became "missing", and the formula produced 0. Now:
1. Shops, hospitals and pharmacies come from **Google Places** with live open/closed status. Busier places (more reviews) count more.
2. Overpass is split into two lighter queries, with two mirror servers as fallbacks.
3. If there still isn't enough data, the card shows **"–" / No data** instead of a fake 0.

---

## 3. Project structure
```
safeway/
├── backend/
│   ├── app/
│   │   ├── main.py                 FastAPI app, CORS, startup (create tables, purge old locations)
│   │   ├── config.py               all settings from .env
│   │   ├── api/                    auth, contacts, routes (plan + POIs + geo), journeys, emergency, community
│   │   ├── algorithms/             night_score.py, opening_hours.py, geo_utils.py, weights.py
│   │   ├── services/               routing (OSRM), overpass, geo (Photon/Nominatim/Open-Meteo), notifier (Twilio), assistant (Gemini), mailer
│   │   ├── models/entities.py      SQLAlchemy models (users, contacts, journeys, routes, segments, scores, POIs, reports, …)
│   │   ├── schemas/                Pydantic validation
│   │   ├── authentication/         bcrypt + JWT
│   │   └── database/               session + optional postgis_setup.sql
│   ├── tests/test_night_score.py   unit tests for the scoring engine
│   ├── requirements.txt · .env.example · weights.example.json
├── frontend/
│   └── src/
│       ├── pages/        Landing, Auth, Dashboard, Navigate, SafetyMap, Journey, Emergency, Reports, Assistance, Misc (Contacts, AI, Settings, Track)
│       ├── layouts/      AppLayout (sidebar on desktop, bottom nav + SOS on mobile, check-in/deviation modals)
│       ├── map/          MapView (MapLibre GL: routes, segment colours, dark gaps, POI icons, heatmap)
│       ├── navigation/   PlaceSearch (autocomplete), RouteCard (score breakdown, segment strip)
│       ├── emergency/    SOSButton (hold-to-activate), SafeStops
│       ├── audio/        AudioRecorder (MediaRecorder)
│       ├── contacts/     ContactsManager
│       ├── ai/           AssistantChat
│       ├── hooks/        useAuth, useJourney (tracking, check-ins, deviation), useGeolocation
│       ├── services/     api.js
│       ├── safety/       formatting, score bands, client geometry
│       └── styles/       Tailwind + theme tokens
└── docs/API.md · docs/ARCHITECTURE.md
```

---

## 4. The Night Activity Score (core innovation)

Implemented in `backend/app/algorithms/night_score.py`. It is deterministic: there are no random numbers.

1. **Segmentation.** Each route is cut into ~100 m pieces (walking) or ~250 m pieces (driving).
2. **Per-segment sub-scores (0–1):**
   - **activity:** commercial venues *open at the departure time* within 60/90 m. Closed venues are filtered out; venues without opening hours count 25%.
   - **lighting:** OSM `highway=street_lamp` density, or `lit=yes/no` on the road.
   - **road:** OSM `highway` class of the road travelled (primary 1.0 … footway 0.2, track 0.08).
   - **assistance:** distance to hospitals/police (assumed staffed), open pharmacies, 24/7 fuel and verified partners.
   - **transit:** bus stops and stations nearby, reduced late at night (there are no live schedules).
   - **cctv:** publicly mapped `man_made=surveillance` cameras. These are never presented as coverage.
3. **Weights** differ for walking and driving (`weights.py`). You can override them with `SCORE_WEIGHTS_FILE` (see `weights.example.json`). A parameter with **no data in the area is excluded** and its weight is re-normalised. It is listed under *missing data*.
4. **Community reports** within 75 m subtract up to 0.5 from a segment.
5. **Dark gaps** are runs of segments with no open venue, no lighting evidence, a minor road and no nearby help. A run counts when it is at least 150 m (walking) or 600 m (driving) long.
6. **Route score** = length-weighted mean segment score × *spread factor* (0.75–1.0, depending on how much of the route has activity or lighting) × (1 − dark-gap fraction).
   This is why 20 shops in one cluster followed by a long unlit stretch score **lower** than fewer, evenly spread shops. The unit test `test_clustered_shops_score_lower_than_spread` proves this.
7. **Confidence** (High/Medium/Low) reflects which datasets existed, plus the share of venues that have opening hours.

Run the tests (no external services needed):
```bash
cd backend && python -m unittest discover -s tests -v
```

---

## 5. Database

- **Default:** SQLite (`DATABASE_URL=sqlite:///./safeway.db`). There is nothing to install.
- **PostgreSQL + PostGIS:** `pip install "psycopg[binary]"`, then set
  `DATABASE_URL=postgresql+psycopg://safeway:safeway@localhost:5432/safeway`.
  Run the first half of `backend/app/database/postgis_setup.sql`, start the backend once, then run the second half (it adds geography columns and GiST indexes).

Models: users, trusted_contacts, user_preferences, route_requests, route_alternatives, route_segments, night_activity_scores, businesses, emergency_facilities, streetlight_records, surveillance_cameras, data_fetch_log, assistance_points, community_reports, report_confirmations, journeys, journey_points, checkin_events, emergency_incidents, audio_recordings, notifications.

OpenStreetMap results are cached in the POI tables with `fetched_at`. The UI shows data freshness. If Overpass is down, the app falls back to cached data and says so.

---

## 6. Safety and privacy decisions
- Location is read only after a user action (the "Use my location" button or starting a journey). There is **no fake fallback location**.
- Live sharing needs an explicit choice of contacts. Stopping sharing invalidates the link at once.
- SOS uses **press-and-hold (2 s)**. Simulation mode is labelled on the button page, in the toast and in the per-contact status.
- Route deviation **asks first** ("Was this intentional?") and offers a reroute, a check-in or help.
- Missed check-ins re-prompt, then escalate only after the user-configured number of misses.
- Audio recording starts only when the user taps it, shows a red indicator, and is stored per user (owner-only download, deletable).
- Journey location trails are purged after `LOCATION_RETENTION_DAYS` (default 7). Users can also disable trail storage or delete their account.
- The AI assistant gets only app data as context, and its prompt forbids inventing places, hours or safety claims.

## 7. Deviations from the original prompt (and why)
- **Auth:** JWT + bcrypt in FastAPI is used instead of Firebase Auth, so the project runs with no cloud account. Swapping to Firebase only means replacing `authentication/security.py`.
- **Notifications:** Twilio SMS is used instead of Firebase Cloud Messaging, because SMS reaches contacts who don't have the app.
- **Live updates:** polling every 10 s is used instead of WebSockets. It is simpler and survives flaky mobile networks; the tracker page refreshes every 10 s.
- **Weather:** Open-Meteo is used (no API key needed).

## 8. Known limitations
- Public OSRM/Overpass servers are rate-limited and can be slow (a route plan takes 5–30 s). Self-host them for a real deployment.
- OSM coverage of street lamps, opening hours and CCTV varies by city. That is why confidence and missing-data indicators exist.
- Browsers pause GPS and audio when the phone locks or the tab is in the background. A native app or PWA with background permissions would be needed for that.
- Emergency numbers are set for India (112, 100, 1091, 108). Change them in `api/emergency.py` and `pages/Emergency.jsx`.

Map data © OpenStreetMap contributors. Basemap © CARTO.
