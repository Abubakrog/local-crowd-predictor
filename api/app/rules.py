"""Rule-based crowd baseline, used before there are enough reports (cold start).

The idea, simple enough to explain on one slide:
  1. Walk the train along its route. At every stop some people get on (homes in the morning towards
     the city, offices in the evening away from it) and a share of those on board get off.
     That gives a "load" number per stop.
  2. Scale the load by demand at that time of day: peak hour in the peak direction is high, midday is
     low, weekends are flatter.
  3. Fast trains draw riders from the stations they skip, and 15-car trains have more room.
  4. Sections differ: the part of the train near a station's main exit/bridge fills up first.
"""
import math

from .line_data import LINE_VOLUME
from .timetable import Station, Timetable, Train

SECTIONS = ("front", "middle", "back")
CLASS_OFFSET = {"general": 0.0, "ladies": -0.35, "first": -0.7}
RAIN_BUMP = 0.35
AC_DISCOUNT = 0.9


def compute_load(tt: Timetable, t: Train) -> list[float]:
    """Relative number of people on board as the train leaves each stop."""
    load, out = 0.0, []
    two_way = t.line in ("Trans-Harbour", "Port Line")
    if two_way:  # homes and offices at both ends: people board and leave everywhere
        board_w = alight_w = (lambda x: 0.5 * (x.res + x.biz))
    else:
        board_w = (lambda x: x.res) if t.direction == "up" else (lambda x: x.biz)
        alight_w = (lambda x: x.biz) if t.direction == "up" else (lambda x: x.res)
    for k, stop in enumerate(t.stops):
        s = tt.stations[stop.station_id]
        skipped: list[Station] = []
        if k:
            skipped = [tt.stations[i] for i in tt.between(t.stops[k - 1].station_id, s.id)]
        # a fast train's stop also serves people from the stations it skips
        board = board_w(s) + 0.5 * sum(board_w(x) for x in skipped)
        alight = alight_w(s) + 0.5 * sum(alight_w(x) for x in skipped)
        if two_way:
            board *= 1.4
        elif t.direction == "down":
            alight *= 0.4  # home stations are spread out, so each takes a smaller share of riders
            board *= 1.3   # the evening rush leaves from fewer stations, in a tighter window
        if k == len(t.stops) - 1:
            out.append(0.0)  # terminus: everyone gets off
            continue
        if k == 0:
            board = max(board * 2, 0.6)  # the whole platform queue at the starting terminus gets on
        load = load * math.exp(-alight) + board
        out.append(load)
    return out


def demand(minute: int, direction: str, day_type: str, line: str = "Western") -> float:
    h = (minute % 1440) / 60
    if day_type == "weekday":
        morning = math.exp(-((h - 9.25) / 1.25) ** 2 / 2)
        evening = math.exp(-((h - 18.75) / 1.5) ** 2 / 2)
        if line in ("Trans-Harbour", "Port Line"):
            m, e = 0.65, 0.65  # office belts at both ends, so the rush runs both ways
        else:
            m, e = (1.0, 0.3) if direction == "up" else (0.3, 1.0)
        d = 0.22 + 0.08 * math.exp(-((h - 13.5) / 2) ** 2 / 2) + m * morning + e * evening
    else:
        d = 0.2 + 0.35 * math.exp(-((h - 13.5) / 3.5) ** 2 / 2)
        if day_type == "holiday":
            d *= 0.85
    if h < 5.5 or h >= 23:
        d *= 0.6
    return d


def _fob_section(fob: str, direction: str) -> str:
    """The front of an up train points at Churchgate (the city end)."""
    if fob == "middle":
        return "middle"
    city_is_front = direction == "up"
    if fob == "city":
        return "front" if city_is_front else "back"
    return "back" if city_is_front else "front"


def section_bias(tt: Timetable, t: Train, idx: int, section: str) -> float:
    here = tt.stations[t.stops[idx].station_id]
    origin = tt.stations[t.stops[0].station_id]
    bias = {"front": -0.1, "middle": 0.2, "back": -0.1}[section]
    for station, weight in ((here, 0.6), (origin, 0.4)):
        busy = _fob_section(station.fob, t.direction)
        if section == busy:
            bias += 0.4 * weight
        elif busy != "middle" and section != "middle":
            bias -= 0.3 * weight  # the far end from the bridge
    return bias


def rule_level(tt: Timetable, t: Train, idx: int, section: str, day_type: str) -> float:
    """Predicted level 1-5 for the general coaches of one section, before rain and live reports."""
    if not t.load:
        t.load = compute_load(tt, t)
    load = t.load[idx]
    mult = LINE_VOLUME.get(t.line, 1.0)
    if t.kind == "fast":
        mult *= 1.15
        ends = {tt.stations[t.origin_id].code, tt.stations[t.destination_id].code}
        if ends & {"VR", "KYN", "BUD", "KSRA", "KJT", "ABH", "DI", "TLA"}:
            mult *= 1.1  # the long-distance fasts everyone fights for
    if t.coaches == 15:
        mult /= 1.2
    x = load * demand(t.stops[idx].minute, t.direction, day_type, t.line) * mult / 2.5
    level = 1 + 4 * (1 - math.exp(-x))
    crowd = (level - 1) / 4  # sections only differ once the train is busy
    level += section_bias(tt, t, idx, section) * min(1.0, crowd * 2)
    if t.ac and (day_type == "weekday" or not t.ac_weekdays_only):
        level -= AC_DISCOUNT * crowd
    return clamp(level)


def class_level(general: float, coach_class: str) -> float:
    """Ladies and first class coaches are usually a bit emptier than general ones."""
    off = CLASS_OFFSET.get(coach_class, 0.0)
    return clamp(general + off * min(1.0, (general - 1) / 2))


def to_general(level: float, coach_class: str) -> float:
    """Inverse of class_level, to put a ladies/first report on the general scale."""
    off = CLASS_OFFSET.get(coach_class, 0.0)
    return clamp(level - off * min(1.0, (level - 1) / 2))


def clamp(x: float) -> float:
    return max(1.0, min(5.0, x))
