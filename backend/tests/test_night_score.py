"""Run: python -m unittest discover -s tests  (from backend/)"""
import unittest
from datetime import datetime

from app.algorithms.night_score import score_route
from app.algorithms.opening_hours import is_open

# A straight 2 km east-west street in Bengaluru (lon, lat)
START = (77.5800, 12.9700)
def line(n=41, length_deg=0.0184):
    return [(START[0] + length_deg * i / (n - 1), START[1]) for i in range(n)]

NIGHT = datetime(2026, 12, 5, 22, 30)  # Saturday 22:30

def shop(i, lon, oh="Mo-Su 09:00-23:30"):
    return {"id": f"s{i}", "lon": lon, "lat": START[1] + 0.0002, "category": "shop", "opening_hours": oh}


class OpeningHoursTests(unittest.TestCase):
    def test_basic(self):
        self.assertTrue(is_open("24/7", NIGHT))
        self.assertTrue(is_open("Mo-Su 18:00-02:00", datetime(2026, 12, 6, 1, 0)))
        self.assertFalse(is_open("Mo-Fr 09:00-18:00", NIGHT))
        self.assertFalse(is_open("Mo-Su 09:00-21:00; Sa off", NIGHT))
        self.assertIsNone(is_open("sunrise-sunset", NIGHT))
        self.assertIsNone(is_open(None, NIGHT))


class NightScoreTests(unittest.TestCase):
    def test_clustered_shops_score_lower_than_spread(self):
        coords = line()
        clustered = [shop(i, START[0] + 0.0001 * i) for i in range(20)]  # all in first ~200 m
        spread = [shop(i, START[0] + 0.0184 * i / 9) for i in range(10)]  # evenly along 2 km
        status = {"overpass": True}
        a = score_route(coords, {"venues": clustered}, "walking", NIGHT, status)
        b = score_route(coords, {"venues": spread}, "walking", NIGHT, status)
        self.assertGreater(a["open_establishments"], b["open_establishments"])
        self.assertGreater(b["overall"], a["overall"])
        self.assertGreater(a["longest_dark_gap_m"], b["longest_dark_gap_m"])

    def test_closed_venues_filtered(self):
        coords = line()
        closed = [shop(i, START[0] + 0.0184 * i / 9, "Mo-Fr 09:00-18:00") for i in range(10)]
        r = score_route(coords, {"venues": closed}, "walking", NIGHT, {"overpass": True})
        self.assertEqual(r["open_establishments"], 0)
        self.assertEqual(r["closed_establishments_filtered"], 10)

    def test_missing_data_is_reported_not_invented(self):
        r = score_route(line(), {}, "driving", NIGHT, {"overpass": False})
        self.assertIn("lighting", r["missing_data"])
        self.assertIsNone(r["overall"])  # no fake 0 when data is missing
        self.assertTrue(r["insufficient_data"])

    def test_deterministic(self):
        f = {"venues": [shop(i, START[0] + 0.002 * i) for i in range(8)]}
        a = score_route(line(), f, "walking", NIGHT, {"overpass": True})
        b = score_route(line(), f, "walking", NIGHT, {"overpass": True})
        self.assertEqual(a["overall"], b["overall"])

    def test_main_lit_road_beats_dark_lane(self):
        coords = line()
        main = {"coords": coords, "highway": "primary", "lit": "yes", "name": "Main Rd"}
        lane = {"coords": coords, "highway": "service", "lit": "no", "name": "Back Lane"}
        a = score_route(coords, {"ways": [main]}, "driving", NIGHT, {"overpass": True})
        b = score_route(coords, {"ways": [lane]}, "driving", NIGHT, {"overpass": True})
        self.assertGreater(a["overall"], b["overall"] + 20)
        self.assertEqual(a["top_roads"], ["Main Rd"])

    def test_live_open_state_overrides_hours(self):
        coords = line()
        v = [dict(shop(i, START[0] + 0.0184 * i / 9, "Mo-Fr 09:00-18:00"), open_state=True) for i in range(10)]
        r = score_route(coords, {"venues": v}, "walking", NIGHT, {"overpass": True})
        self.assertEqual(r["open_establishments"], 10)

    def test_popular_places_raise_activity(self):
        coords = line()
        quiet = [dict(shop(i, START[0] + 0.0184 * i / 9), rating_count=0) for i in range(10)]
        busy = [dict(shop(i, START[0] + 0.0184 * i / 9), rating_count=2000) for i in range(10)]
        a = score_route(coords, {"venues": quiet}, "walking", NIGHT, {"overpass": True})
        b = score_route(coords, {"venues": busy}, "walking", NIGHT, {"overpass": True})
        self.assertGreater(b["overall"], a["overall"])


if __name__ == "__main__":
    unittest.main()
