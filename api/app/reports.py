"""Crowd report intake: location check, rate limits and trust scores."""
import math
import time

from . import rules
from .clock import day_type, now_ist
from .config import (
    DEFAULT_TRUST, NO_LOCATION_WEIGHT, RATE_PER_HOUR, RATE_SAME_TRAIN_SEC, STATION_RADIUS_KM, STRICT_CHECKS,
)
from .db import transaction


class ReportRejected(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def haversine_km(lat1, lng1, lat2, lng2) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def get_user(conn, user_id: str) -> dict:
    row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    if row is None:
        conn.execute("INSERT INTO users (id, trust_score, report_count, created_at) VALUES (?,?,0,?)",
                     (user_id, DEFAULT_TRUST, time.time()))
        return {"id": user_id, "trust_score": DEFAULT_TRUST, "report_count": 0}
    return dict(row)


def submit(state, body: dict) -> dict:
    tt, predictor = state.tt, state.predictor
    now = time.time()
    t = tt.trains.get(body["train_id"])
    if t is None:
        raise ReportRejected(404, "Unknown train")
    if body["section"] not in rules.SECTIONS:
        raise ReportRejected(422, "Section must be front, middle or back")

    notes = []
    weight_mult = 1.0
    station_id = body.get("station_id")
    lat, lng = body.get("lat"), body.get("lng")

    # 1. Location: must be near a station this train calls at.
    if lat is not None and lng is not None:
        nearest = min(
            ((haversine_km(lat, lng, tt.stations[s.station_id].lat, tt.stations[s.station_id].lng), s.station_id)
             for s in t.stops),
        )
        dist, near_id = nearest
        if dist > STATION_RADIUS_KM:
            raise ReportRejected(
                422, f"You seem to be {dist:.1f} km from {tt.stations[near_id].name}, the nearest station on this "
                     f"train's route. Reports only count near a station.")
        if station_id is None or station_id not in t.index:
            station_id = near_id
    else:
        if STRICT_CHECKS:
            raise ReportRejected(422, "Turn on location to report: reports only count near a station.")
        weight_mult *= NO_LOCATION_WEIGHT
        notes.append("No location, so this report counts for less.")
    if station_id is None or station_id not in t.index:
        raise ReportRejected(422, "This train does not stop at that station")

    # 2. Timing: the train should be at (or near) that station about now.
    now_dt = now_ist()
    now_min = now_dt.hour * 60 + now_dt.minute
    sched = t.stops[t.index[station_id]].minute
    diff = min(abs(sched - now_min), abs(sched - now_min - 1440), abs(sched - now_min + 1440))
    if diff > 45:
        if STRICT_CHECKS:
            raise ReportRejected(422, "This train isn't due at that station around now.")
        notes.append("Demo mode: accepted although the train isn't due now.")

    with transaction() as conn:
        user = get_user(conn, body["device_id"])
        # 3. Rate limits.
        last_same = conn.execute(
            "SELECT MAX(created_at) FROM reports WHERE user_id = ? AND train_id = ?",
            (user["id"], t.id)).fetchone()[0]
        if last_same and now - last_same < RATE_SAME_TRAIN_SEC:
            wait = int(RATE_SAME_TRAIN_SEC - (now - last_same)) + 1
            raise ReportRejected(429, f"You already reported this train. Try again in {wait} s.")
        hour_count = conn.execute(
            "SELECT COUNT(*) FROM reports WHERE user_id = ? AND created_at > ?",
            (user["id"], now - 3600)).fetchone()[0]
        if hour_count >= RATE_PER_HOUR:
            raise ReportRejected(429, "That's a lot of reports for one hour. Thanks! Try again later.")

        # 4. Trust: compare with what other people reported for this train in the last 20 min.
        coach_class = body.get("coach_class") or "general"
        others = [r for r in state.live.recent(t.id, now) if r["user_id"] != user["id"]]
        trust = user["trust_score"]
        agreement = None
        if len(others) >= 2:
            dt = day_type(now_dt.date())
            consensus = predictor.predict(t, t.index[station_id], dt, now=now, reports=others)
            expected = consensus["sections"][body["section"]]["live"]
            if expected is not None:
                gap = abs(rules.to_general(body["level"], coach_class) - expected)
                if gap <= 0.9:
                    trust, agreement = min(1.0, trust + 0.03), "agrees"
                elif gap >= 2:
                    trust, agreement = max(0.1, trust - 0.08), "disagrees"
        trust = min(1.0, trust + 0.005)  # a little credit for every accepted report

        weight = round(trust * weight_mult, 3)
        dt = day_type(now_dt.date())
        cur = conn.execute(
            "INSERT INTO reports (user_id, train_id, station_id, section, coach_class, level, created_at, day_type, "
            "rain, lat, lng, weight, delay_min, source) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, 'app')",
            (user["id"], t.id, station_id, body["section"], coach_class, body["level"], now, dt,
             int(bool(body.get("rain"))), lat, lng, weight, body.get("delay_min")),
        )
        conn.execute("UPDATE users SET trust_score = ?, report_count = report_count + 1 WHERE id = ?",
                     (trust, user["id"]))

    report = {
        "id": cur.lastrowid, "user_id": user["id"], "train_id": t.id, "station_id": station_id,
        "section": body["section"], "coach_class": coach_class, "level": body["level"], "ts": now, "weight": weight,
        "delay_min": body.get("delay_min"),
    }
    state.live.add(report)
    return {
        "accepted": True,
        "report_id": report["id"],
        "station_id": station_id,
        "weight": weight,
        "trust_score": round(trust, 3),
        "agreement": agreement,
        "notes": notes,
    }


def load_recent_into(live, conn, window_sec: int) -> int:
    """After a restart, put the last few minutes of reports back into the live store."""
    rows = conn.execute(
        "SELECT * FROM reports WHERE created_at > ? AND source = 'app'", (time.time() - window_sec,)).fetchall()
    for r in rows:
        live.add({"id": r["id"], "user_id": r["user_id"], "train_id": r["train_id"], "station_id": r["station_id"],
                  "section": r["section"], "coach_class": r["coach_class"], "level": r["level"],
                  "ts": r["created_at"], "weight": r["weight"], "delay_min": r["delay_min"]})
    return len(rows)
