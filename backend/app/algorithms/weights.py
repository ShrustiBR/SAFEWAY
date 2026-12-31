"""Configurable weighting profiles for the Night Activity Score.

Override at runtime by placing a JSON file at the path in SCORE_WEIGHTS_FILE
with the same shape as DEFAULT_PROFILES.
"""
from __future__ import annotations

import json
import os
from copy import deepcopy

DEFAULT_PROFILES: dict = {
    "walking": {
        "segment_length_m": 100,
        "search_radius_m": 60,
        "assistance_radius_m": 300,
        "transit_radius_m": 150,
        "weights": {
            "activity": 0.28,   # open commercial establishments
            "lighting": 0.20,   # street lamps / lit=yes roads
            "road": 0.14,       # road classification
            "assistance": 0.14, # hospitals, police, pharmacies, 24/7 fuel
            "transit": 0.09,    # bus stops, stations
            "cctv": 0.15,       # publicly mapped cameras
        },
        "dark_gap_threshold_m": 150,
        "dark_gap_weight": 1.0,
        "unknown_hours_credit": 0.25,
    },
    "driving": {
        "segment_length_m": 250,
        "search_radius_m": 90,
        "assistance_radius_m": 600,
        "transit_radius_m": 250,
        "weights": {
            "activity": 0.15,
            "lighting": 0.20,
            "road": 0.30,
            "assistance": 0.20,
            "transit": 0.05,
            "cctv": 0.10,
        },
        "dark_gap_threshold_m": 600,
        "dark_gap_weight": 0.5,
        "unknown_hours_credit": 0.25,
    },
}

ROAD_CLASS_SCORE = {
    "motorway": 0.7, "trunk": 1.0, "primary": 1.0, "secondary": 0.85,
    "tertiary": 0.7, "motorway_link": 0.6, "trunk_link": 0.85, "primary_link": 0.85,
    "secondary_link": 0.75, "tertiary_link": 0.65, "pedestrian": 0.6,
    "unclassified": 0.45, "residential": 0.4, "living_street": 0.35,
    "service": 0.25, "footway": 0.2, "cycleway": 0.2, "path": 0.12,
    "track": 0.08, "steps": 0.2,
}


def load_profiles() -> dict:
    profiles = deepcopy(DEFAULT_PROFILES)
    path = os.getenv("SCORE_WEIGHTS_FILE")
    if path and os.path.exists(path):
        with open(path, encoding="utf-8") as fh:
            custom = json.load(fh)
        for mode, cfg in custom.items():
            if mode in profiles:
                weights = cfg.pop("weights", None)
                profiles[mode].update(cfg)
                if weights:
                    profiles[mode]["weights"].update(weights)
    for cfg in profiles.values():  # normalise so weights always sum to 1
        total = sum(cfg["weights"].values()) or 1.0
        cfg["weights"] = {k: v / total for k, v in cfg["weights"].items()}
    return profiles
