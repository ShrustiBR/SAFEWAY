"""Evaluator for the most common OpenStreetMap `opening_hours` patterns.

Supported:  "24/7"
            "Mo-Fr 09:00-21:00; Sa,Su 10:00-18:00"
            "09:00-23:00"                  (all days)
            "Mo-Su 18:00-02:00"            (past midnight)
            "Mo-Sa 10:00-14:00,17:00-22:00"
            "Su off"
Anything we cannot parse returns None (= unknown), never a guess.
"""
from __future__ import annotations

import re
from datetime import datetime, timedelta

DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]
_TIME = re.compile(r"^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})\+?$")
_DAYSEL = re.compile(r"^(Mo|Tu|We|Th|Fr|Sa|Su)(-(Mo|Tu|We|Th|Fr|Sa|Su))?$")


def _parse_days(sel: str) -> set[int] | None:
    days: set[int] = set()
    for part in sel.split(","):
        part = part.strip()
        if part == "PH":
            continue
        m = _DAYSEL.match(part)
        if not m:
            return None
        a = DAYS.index(m.group(1))
        b = DAYS.index(m.group(3)) if m.group(3) else a
        i = a
        while True:
            days.add(i)
            if i == b:
                break
            i = (i + 1) % 7
    return days


def _parse_rules(spec: str):
    """Returns list of (days:set[int], ranges:list[(start_min, end_min)] | 'off')."""
    rules = []
    for raw in spec.split(";"):
        raw = raw.strip()
        if not raw:
            continue
        tokens = raw.split(None, 1)
        if _parse_days(tokens[0]) is not None and not _TIME.match(tokens[0]):
            days = _parse_days(tokens[0])
            rest = tokens[1].strip() if len(tokens) > 1 else ""
        else:
            days = set(range(7))
            rest = raw
        if rest.lower() in ("off", "closed"):
            rules.append((days, "off"))
            continue
        if rest == "24/7" or rest == "00:00-24:00":
            rules.append((days, [(0, 24 * 60)]))
            continue
        ranges = []
        for tr in rest.split(","):
            m = _TIME.match(tr.strip())
            if not m:
                return None
            s = int(m.group(1)) * 60 + int(m.group(2))
            e = int(m.group(3)) * 60 + int(m.group(4))
            if e <= s:
                e += 24 * 60  # wraps past midnight
            ranges.append((s, e))
        rules.append((days, ranges))
    return rules


def is_open(spec: str | None, when: datetime) -> bool | None:
    if not spec:
        return None
    spec = spec.strip()
    if spec == "24/7":
        return True
    try:
        rules = _parse_rules(spec)
    except Exception:
        return None
    if not rules:
        return None

    def ranges_for(day: int):
        result = None  # later rules override earlier ones (OSM semantics)
        for days, rng in rules:
            if day in days:
                result = rng
        return result

    minute = when.hour * 60 + when.minute
    today = when.weekday()
    known = False
    rng = ranges_for(today)
    if rng is not None:
        known = True
        if rng != "off" and any(s <= minute < e for s, e in rng):
            return True
    # spill-over from yesterday's past-midnight range
    yday = ranges_for((today - 1) % 7)
    if yday is not None:
        known = True
        if yday != "off" and any(e > 1440 and minute < e - 1440 for s, e in yday):
            return True
    return False if known else None


def is_24_7(spec: str | None) -> bool:
    if not spec:
        return False
    s = spec.replace(" ", "")
    return s in ("24/7", "Mo-Su00:00-24:00", "00:00-24:00")


def next_change_hint(spec: str | None, when: datetime) -> str | None:
    """Human readable 'open until/closed' hint, only for parseable specs."""
    state = is_open(spec, when)
    if state is None:
        return None
    if is_24_7(spec):
        return "Open 24/7"
    t = when
    for _ in range(48 * 4):
        t += timedelta(minutes=15)
        if is_open(spec, t) != state:
            return ("Open until " if state else "Opens ") + t.strftime("%a %H:%M")
    return "Open" if state else "Closed"
