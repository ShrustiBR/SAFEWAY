"""Small, dependency-free geometry helpers.

All coordinates are (lon, lat) tuples, matching GeoJSON / OSRM output.
Distances are in metres. For the short distances involved in route scoring an
equirectangular projection is accurate to well under 1%.
"""
from __future__ import annotations

import math
from collections import defaultdict
from typing import Iterable, Sequence

EARTH_R = 6_371_000.0
Coord = tuple[float, float]  # (lon, lat)


def haversine(a: Coord, b: Coord) -> float:
    lon1, lat1 = map(math.radians, a)
    lon2, lat2 = map(math.radians, b)
    dlat, dlon = lat2 - lat1, lon2 - lon1
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 2 * EARTH_R * math.asin(math.sqrt(h))


def _xy(p: Coord, ref_lat: float) -> tuple[float, float]:
    k = math.cos(math.radians(ref_lat))
    return (math.radians(p[0]) * EARTH_R * k, math.radians(p[1]) * EARTH_R)


def point_segment_distance(p: Coord, a: Coord, b: Coord) -> float:
    """Shortest distance (m) from point p to segment a-b."""
    ref = p[1]
    px, py = _xy(p, ref)
    ax, ay = _xy(a, ref)
    bx, by = _xy(b, ref)
    dx, dy = bx - ax, by - ay
    seg_len2 = dx * dx + dy * dy
    if seg_len2 == 0:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / seg_len2))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def point_polyline_distance(p: Coord, line: Sequence[Coord]) -> float:
    if len(line) == 1:
        return haversine(p, line[0])
    return min(point_segment_distance(p, line[i], line[i + 1]) for i in range(len(line) - 1))


def polyline_length(line: Sequence[Coord]) -> float:
    return sum(haversine(line[i], line[i + 1]) for i in range(len(line) - 1))


def interpolate(a: Coord, b: Coord, t: float) -> Coord:
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)


def resample_into_segments(line: Sequence[Coord], step_m: float) -> list[dict]:
    """Cut a polyline into consecutive pieces of roughly `step_m` metres.

    Returns [{"coords": [...], "length": m, "start_m": m}].
    """
    line = [tuple(c) for c in line]
    if len(line) < 2:
        return [{"coords": list(line) * 2, "length": 0.0, "start_m": 0.0}] if line else []

    segments: list[dict] = []
    current: list[Coord] = [line[0]]
    current_len = 0.0
    travelled = 0.0
    seg_start = 0.0
    for i in range(len(line) - 1):
        a, b = line[i], line[i + 1]
        d = haversine(a, b)
        pos = 0.0
        while d - pos > 1e-6:
            remaining = step_m - current_len
            if d - pos >= remaining:
                t = (pos + remaining) / d
                cut = interpolate(a, b, t)
                current.append(cut)
                current_len += remaining
                travelled += remaining
                segments.append({"coords": current, "length": current_len, "start_m": seg_start})
                seg_start = travelled
                current = [cut]
                current_len = 0.0
                pos += remaining
            else:
                current.append(b)
                current_len += d - pos
                travelled += d - pos
                pos = d
    if current_len > 1.0 or not segments:
        segments.append({"coords": current, "length": current_len, "start_m": seg_start})
    elif segments:  # merge a tiny tail into the previous piece
        segments[-1]["coords"].extend(current[1:])
        segments[-1]["length"] += current_len
    return segments


def bbox_of(lines: Iterable[Sequence[Coord]], pad_m: float = 0.0) -> tuple[float, float, float, float]:
    """(south, west, north, east) padded by pad_m metres."""
    lons, lats = [], []
    for line in lines:
        for lon, lat in line:
            lons.append(lon)
            lats.append(lat)
    s, n, w, e = min(lats), max(lats), min(lons), max(lons)
    dlat = pad_m / 111_320.0
    dlon = pad_m / (111_320.0 * max(0.2, math.cos(math.radians((s + n) / 2))))
    return (s - dlat, w - dlon, n + dlat, e + dlon)


class GridIndex:
    """Uniform grid spatial index for fast 'what is near this segment' lookups."""

    def __init__(self, items: Iterable[dict], cell_deg: float = 0.002):
        self.cell = cell_deg
        self.buckets: dict[tuple[int, int], list[dict]] = defaultdict(list)
        for it in items:
            self.buckets[self._key(it["lon"], it["lat"])].append(it)

    def _key(self, lon: float, lat: float) -> tuple[int, int]:
        return (int(math.floor(lon / self.cell)), int(math.floor(lat / self.cell)))

    def near_line(self, line: Sequence[Coord], radius_m: float) -> list[tuple[dict, float]]:
        """Items within radius of polyline, with their distance."""
        pad = radius_m / 111_000.0 + self.cell
        lons = [c[0] for c in line]
        lats = [c[1] for c in line]
        kx0, ky0 = self._key(min(lons) - pad, min(lats) - pad)
        kx1, ky1 = self._key(max(lons) + pad, max(lats) + pad)
        out = []
        for kx in range(kx0, kx1 + 1):
            for ky in range(ky0, ky1 + 1):
                for it in self.buckets.get((kx, ky), ()):
                    d = point_polyline_distance((it["lon"], it["lat"]), line)
                    if d <= radius_m:
                        out.append((it, d))
        return out
