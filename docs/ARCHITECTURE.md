# Architecture

```
 Browser (React + MapLibre)                         FastAPI backend                          External (open data)
 ┌──────────────────────────┐   /api (JSON, JWT)   ┌───────────────────────────────┐
 │ Navigate / Map / Journey │ ───────────────────▶ │ api/routes.py  plan_routes()  │──▶ OSRM (walking/driving, alternatives)
 │ Emergency / Reports / AI │                      │   ├ services/routing.py       │──▶ Overpass (POIs, lamps, CCTV, roads)
 │ useJourney: GPS watch,   │ ◀─────────────────── │   ├ services/overpass.py ─────┼──▶ cache tables (+fetched_at)
 │ deviation, check-ins     │   routes + scores    │   └ algorithms/night_score.py │
 └──────────────────────────┘                      │ api/journeys.py  (share link) │──▶ Twilio SMS (optional)
          ▲   public /track/:token (poll 10 s)     │ api/emergency.py (SOS, audio) │
          └────────────────────────────────────────│ api/community.py (reports,    │──▶ Gemini (optional)
                                                   │   assistance, AI chat)        │──▶ Photon / Nominatim / Open-Meteo
                                                   └──────────────┬────────────────┘
                                                                  ▼
                                                    SQLite (default) / PostgreSQL + PostGIS
```

## Route planning sequence
1. The client sends origin, destination, mode and the local departure time (ISO with offset).
2. OSRM returns up to 3 alternatives. If it returns fewer, perpendicular via-point variants are requested and near-duplicates (>80% overlap) are dropped. Generated variants are labelled.
3. One Overpass query fetches, for every route corridor: venues (60/90 m), facilities (300/600 m), transit, street lamps, cameras and road ways (20 m).
4. The data is written to cache tables. If Overpass fails, cached data in the bounding box is used and flagged.
5. Verified assistance partners and active community reports come from the database.
6. Each route is scored segment by segment. Labels are Fastest, Highest Night Score and Recommended (by the user's priority: safety, balanced or fastest).
7. Everything is persisted (route_requests → route_alternatives → route_segments + night_activity_scores) so journeys and history can reference it.

## Journey loop (client)
`watchPosition` → project onto the route polyline → off-route distance, remaining metres, ETA and current instruction →
- 2 consecutive confident fixes more than 50 m (walk) / 110 m (drive) off the route → deviation modal (it asks; it never assumes danger)
- within 40 m of the destination → arrival prompt
- every 10 s → `POST /journeys/{id}/location` (feeds the public tracker)
- check-in timer → modal with 60 s countdown → missed → re-prompt → escalate after N misses (SOS, `trigger=checkin_escalation`)
