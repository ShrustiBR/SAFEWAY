"""Night Activity Score Engine.

Scores a route from mapped environmental indicators. It is deterministic:
the same inputs always give the same score, and no number is random or
invented. Where a dataset is missing, its weight is removed and re-normalised
across the remaining parameters, and the gap is reported in `missing_data`.

Pipeline
1. Cut the route into fixed-length segments (100 m walking / 250 m driving).
2. For every segment compute six sub-scores in [0, 1]:
   activity, lighting, road, assistance, transit, cctv.
3. Segment score = weighted sum (mode specific weights) minus a
   community-report penalty.
4. Detect dark gaps: runs of consecutive segments with no open venue,
   no lighting evidence, a minor road and no assistance point.
5. Route score = length-weighted mean segment score x distribution factor
   (how evenly activity is spread) - dark-gap penalty.

The score is an estimate of environmental indicators, never a guarantee
that a route is safe.
"""
from __future__ import annotations

import math
from collections import Counter
from datetime import datetime
from typing import Sequence

from .geo_utils import Coord, GridIndex, haversine, resample_into_segments
from .opening_hours import is_24_7, is_open
from .weights import ROAD_CLASS_SCORE, load_profiles

PARAMS = ["activity", "lighting", "road", "assistance", "transit", "cctv"]
PARAM_LABELS = {
    "activity": "Open establishments",
    "lighting": "Street lighting",
    "road": "Road classification",
    "assistance": "Assistance points",
    "transit": "Public transport",
    "cctv": "Mapped CCTV",
}


def _sat(x: float, k: float) -> float:
    """Saturating curve: 0 -> 0, grows quickly, approaches 1."""
    return 1.0 - math.exp(-x / k) if x > 0 else 0.0


def venue_open_state(poi: dict, when: datetime) -> bool | None:
    """Live/precomputed state (e.g. Google Places) wins over parsing OSM opening_hours."""
    if "open_state" in poi:
        return poi["open_state"]
    return is_open(poi.get("opening_hours"), when)


def popularity_weight(poi: dict) -> float:
    """Public-interaction proxy: places with many reviews tend to have more footfall.
    1.0 for unknown/no reviews, up to 2.0 for ~1000+ reviews."""
    n = poi.get("rating_count") or 0
    return 1.0 + min(1.0, math.log10(1 + n) / 3.0)


def _assistance_available(poi: dict, when: datetime) -> bool:
    cat = poi.get("category")
    oh = poi.get("opening_hours")
    if "open_state" in poi and cat not in ("hospital", "police"):
        return poi["open_state"] is True or (cat == "fuel" and is_24_7(oh))
    if cat in ("hospital", "police"):
        if "open_state" in poi:
            return poi["open_state"] is not False
        return is_open(oh, when) is not False  # emergency services assumed staffed unless tagged otherwise
    if cat == "fuel":
        return is_24_7(oh) or is_open(oh, when) is True
    if cat in ("pharmacy", "clinic", "assistance_point"):
        return is_open(oh, when) is True
    return False


def score_route(
    coords: Sequence[Coord],
    features: dict,
    mode: str,
    when: datetime,
    data_status: dict | None = None,
    profiles: dict | None = None,
) -> dict:
    """Score one route.

    features: {"venues", "assistance", "transit", "lamps", "cameras", "ways", "reports"}
      POIs are dicts with lon, lat, category, name, opening_hours.
      ways are dicts with coords [(lon,lat)], highway, lit, name.
    data_status: {"overpass": bool, "fetched_at": iso str}
    """
    profiles = profiles or load_profiles()
    cfg = profiles["walking" if mode == "walking" else "driving"]
    weights = cfg["weights"]
    data_status = data_status or {"overpass": True}
    radius = cfg["search_radius_m"]

    venues = features.get("venues", [])
    assistance = features.get("assistance", [])
    transit = features.get("transit", [])
    lamps = features.get("lamps", [])
    cameras = features.get("cameras", [])
    ways = features.get("ways", [])
    reports = features.get("reports", [])

    # --- which datasets actually exist in this area ---------------------
    overpass_ok = bool(data_status.get("overpass"))
    has_lighting = overpass_ok and (bool(lamps) or any(w.get("lit") in ("yes", "no") for w in ways))
    has_roads = overpass_ok and bool(ways)
    has_cctv = overpass_ok and bool(cameras)
    available = {
        "activity": overpass_ok,
        "lighting": has_lighting,
        "road": has_roads,
        "assistance": overpass_ok,
        "transit": overpass_ok,
        "cctv": has_cctv,
    }
    missing = [p for p in PARAMS if not available[p]]

    # --- opening-hours filter (closed venues give no night-time benefit) --
    open_venues, unknown_venues, closed_count = [], [], 0
    for v in venues:
        state = venue_open_state(v, when)
        if state is True:
            open_venues.append(v)
        elif state is None:
            unknown_venues.append(v)
        else:
            closed_count += 1
    active_assist = [a for a in assistance if _assistance_available(a, when)]

    # --- spatial indexes --------------------------------------------------
    idx_open = GridIndex(open_venues)
    idx_unknown = GridIndex(unknown_venues)
    idx_assist = GridIndex(active_assist, cell_deg=0.004)
    idx_transit = GridIndex(transit)
    idx_lamps = GridIndex(lamps, cell_deg=0.001)
    idx_cams = GridIndex(cameras)
    idx_reports = GridIndex(reports)
    way_points = []
    for w in ways:
        wc = w.get("coords") or []
        for i, c in enumerate(wc):
            way_points.append({"lon": c[0], "lat": c[1], "way": w})
            if i + 1 < len(wc):  # densify long edges so matching stays accurate
                d = haversine(c, wc[i + 1])
                n = int(d // 25)
                for k in range(1, n + 1):
                    t = k / (n + 1)
                    way_points.append({
                        "lon": c[0] + (wc[i + 1][0] - c[0]) * t,
                        "lat": c[1] + (wc[i + 1][1] - c[1]) * t,
                        "way": w,
                    })
    idx_ways = GridIndex(way_points, cell_deg=0.001)

    hour = when.hour
    late_night = hour >= 23 or hour < 5
    transit_time_factor = 0.5 if late_night else (0.8 if hour >= 21 or hour < 6 else 1.0)

    segments = resample_into_segments(coords, cfg["segment_length_m"])
    seg_out = []
    seen_open, seen_assist, seen_cams, seen_transit = set(), set(), set(), set()
    road_names = Counter()

    for i, seg in enumerate(segments):
        line = seg["coords"]
        length = seg["length"]
        per100 = max(length, 1.0) / 100.0

        near_open = idx_open.near_line(line, radius)
        near_unknown = idx_unknown.near_line(line, radius)
        eff = sum(popularity_weight(v) for v, _ in near_open) + cfg["unknown_hours_credit"] * len(near_unknown)
        activity = _sat(eff / per100, 2.0)
        for v, _ in near_open:
            seen_open.add(v.get("id"))

        lamp_hits = idx_lamps.near_line(line, max(25.0, radius * 0.5))
        matched = idx_ways.near_line(line, 18.0)
        way_counts = Counter(id(p["way"]) for p, _ in matched)
        way_by_id = {id(p["way"]): p["way"] for p, _ in matched}
        main_way = way_by_id[way_counts.most_common(1)[0][0]] if way_counts else None

        lit_tag = main_way.get("lit") if main_way else None
        if lit_tag == "yes":
            lighting = max(0.85, _sat(len(lamp_hits) / per100, 1.5))
        elif lit_tag == "no":
            lighting = min(0.2, _sat(len(lamp_hits) / per100, 1.5))
        else:
            lighting = _sat(len(lamp_hits) / per100, 1.5)

        road_class = main_way.get("highway") if main_way else None
        road = ROAD_CLASS_SCORE.get(road_class, 0.35) if road_class else 0.3
        if main_way and main_way.get("name"):
            road_names[main_way["name"]] += length

        assist_hits = idx_assist.near_line(line, cfg["assistance_radius_m"])
        assist = max((1.0 - d / cfg["assistance_radius_m"] for _, d in assist_hits), default=0.0)
        for a, _ in assist_hits:
            seen_assist.add(a.get("id"))

        transit_hits = idx_transit.near_line(line, cfg["transit_radius_m"])
        transit_s = _sat(len(transit_hits), 2.0) * transit_time_factor
        for t, _ in transit_hits:
            seen_transit.add(t.get("id"))

        cam_hits = idx_cams.near_line(line, radius)
        cctv = _sat(len(cam_hits) / per100, 1.5)
        for c, _ in cam_hits:
            seen_cams.add(c.get("id"))

        report_hits = idx_reports.near_line(line, 75.0)
        report_penalty = min(0.5, sum(0.25 if r.get("status") == "verified" else 0.1 for r, _ in report_hits))

        values = {
            "activity": activity, "lighting": lighting, "road": road,
            "assistance": assist, "transit": transit_s, "cctv": cctv,
        }
        used = {p: weights[p] for p in PARAMS if available[p]}
        total_w = sum(used.values()) or 1.0
        raw = sum(values[p] * w for p, w in used.items()) / total_w
        score = max(0.0, raw - report_penalty) * 100

        lit_evidence = lighting >= 0.4 if available["lighting"] else False
        dark = (
            len(near_open) == 0
            and not lit_evidence
            and road < 0.6
            and assist < 0.5
        )
        mid = line[len(line) // 2]
        seg_out.append({
            "index": i,
            "start_m": round(seg["start_m"], 1),
            "length_m": round(length, 1),
            "coords": [list(c) for c in line],
            "midpoint": list(mid),
            "score": round(score, 1),
            "params": {p: round(v, 3) for p, v in values.items()},
            "open_venues": len(near_open),
            "unknown_hours_venues": len(near_unknown),
            "lamps": len(lamp_hits),
            "road_class": road_class,
            "lit_tag": lit_tag,
            "reports": len(report_hits),
            "dark": dark,
        })

    # --- dark gaps ------------------------------------------------------
    gaps, run = [], []
    for s in seg_out:
        if s["dark"]:
            run.append(s)
        elif run:
            gaps.append(run)
            run = []
    if run:
        gaps.append(run)
    thr = cfg["dark_gap_threshold_m"]
    dark_gaps = []
    for g in gaps:
        glen = sum(s["length_m"] for s in g)
        if glen >= thr:
            dark_gaps.append({
                "start_m": g[0]["start_m"],
                "length_m": round(glen, 1),
                "segment_indices": [s["index"] for s in g],
                "coords": [c for s in g for c in s["coords"]],
            })

    total_len = sum(s["length_m"] for s in seg_out) or 1.0
    base = sum(s["score"] * s["length_m"] for s in seg_out) / total_len
    active_len = sum(s["length_m"] for s in seg_out if s["open_venues"] > 0 or s["params"]["lighting"] >= 0.5)
    coverage = active_len / total_len
    distribution_factor = 0.75 + 0.25 * coverage

    gap_total = sum(g["length_m"] for g in dark_gaps)
    longest_gap = max((g["length_m"] for g in dark_gaps), default=0.0)
    # Gap penalty is proportional: a share of the score is removed according to
    # how much of the route is dark and how long the single worst stretch is.
    gap_fraction = 0.0
    if dark_gaps:
        gap_fraction = (gap_total / total_len) * 0.45 + min(0.25, max(0.0, longest_gap / thr - 1.0) * 0.03)
        gap_fraction = min(0.6, gap_fraction * cfg["dark_gap_weight"])
    pre_gap = base * distribution_factor
    gap_penalty = pre_gap * gap_fraction

    overall = max(0.0, min(100.0, pre_gap - gap_penalty))

    # --- breakdown & explanation --------------------------------------
    breakdown = {}
    for p in PARAMS:
        avg = sum(s["params"][p] * s["length_m"] for s in seg_out) / total_len
        breakdown[p] = {
            "label": PARAM_LABELS[p],
            "value": round(avg * 100, 1),
            "weight": round(weights[p], 3),
            "available": available[p],
        }

    venues_with_hours = len(open_venues) + closed_count
    hours_known_ratio = venues_with_hours / len(venues) if venues else 0.0
    conf_points = (
        (40 if overpass_ok else 0)
        + (20 if has_lighting else 0)
        + (15 if has_roads else 0)
        + (10 if has_cctv else 0)
        + 15 * hours_known_ratio
    )
    confidence = "High" if conf_points >= 75 else "Medium" if conf_points >= 50 else "Low"

    advantages, limitations = [], []
    if len(seen_open) >= 5:
        advantages.append(f"{len(seen_open)} establishments mapped as open at departure time")
    if coverage >= 0.6:
        advantages.append(f"Activity or lighting evidence along {round(coverage * 100)}% of the route")
    main_share = sum(s["length_m"] for s in seg_out if s["params"]["road"] >= 0.7) / total_len
    if has_roads and main_share >= 0.5:
        advantages.append(f"{round(main_share * 100)}% on main roads")
    if seen_assist:
        advantages.append(f"{len(seen_assist)} assistance point(s) available near the route")
    if seen_cams:
        advantages.append(f"{len(seen_cams)} publicly mapped camera(s) nearby (coverage not guaranteed)")
    if dark_gaps:
        limitations.append(
            f"{len(dark_gaps)} dark gap(s), longest {round(longest_gap)} m with no open venue, lighting evidence or main road"
        )
    if unknown_venues:
        limitations.append(f"{len(unknown_venues)} venue(s) have no opening-hours data and were only partly counted")
    for p in missing:
        limitations.append(f"No {PARAM_LABELS[p].lower()} data mapped here; parameter excluded from the score")
    if late_night:
        limitations.append("Late night: public transport activity reduced in the estimate (no live schedules)")
    if any(s["reports"] for s in seg_out):
        limitations.append(f"Community reports near {sum(1 for s in seg_out if s['reports'])} segment(s)")

    strongest = max((p for p in PARAMS if available[p]), key=lambda p: breakdown[p]["value"] * breakdown[p]["weight"], default=None)
    weakest = min((p for p in PARAMS if available[p]), key=lambda p: breakdown[p]["value"], default=None)
    explanation = (
        f"Score {round(overall)}/100 from {len(seg_out)} segments of ~{cfg['segment_length_m']} m ({mode} weights). "
        f"Average segment score {round(base)}; activity spread factor x{distribution_factor:.2f}; "
        f"dark-gap penalty -{gap_penalty:.1f}. "
        + (f"Strongest factor: {PARAM_LABELS[strongest].lower()}. " if strongest else "")
        + (f"Weakest factor: {PARAM_LABELS[weakest].lower()}." if weakest else "")
    )

    n_available = sum(1 for p in PARAMS if available[p])
    insufficient = (not available["activity"]) or n_available < 2
    if insufficient:
        limitations.insert(0, "Not enough environmental data could be loaded for this area, so no score is shown")
        confidence = "Insufficient"

    return {
        "overall": None if insufficient else round(overall, 1),
        "insufficient_data": insufficient,
        "base_segment_mean": round(base, 1),
        "distribution_factor": round(distribution_factor, 3),
        "activity_coverage": round(coverage, 3),
        "gap_penalty": round(gap_penalty, 1),
        "breakdown": breakdown,
        "segments": seg_out,
        "dark_gaps": dark_gaps,
        "dark_gap_count": len(dark_gaps),
        "dark_gap_total_m": round(gap_total, 1),
        "longest_dark_gap_m": round(longest_gap, 1),
        "open_establishments": len(seen_open),
        "closed_establishments_filtered": closed_count,
        "assistance_nearby": len(seen_assist),
        "transit_points": len(seen_transit),
        "cameras_nearby": len(seen_cams),
        "main_road_share": round(main_share, 3) if has_roads else None,
        "top_roads": [n for n, _ in road_names.most_common(2)],
        "confidence": confidence,
        "confidence_points": round(conf_points),
        "missing_data": missing,
        "advantages": advantages,
        "limitations": limitations,
        "explanation": explanation,
        "evaluated_at": when.isoformat(),
        "mode": mode,
    }
