"""Commuter features built on top of the core predictor.

- Seat finder: where seats usually free up on your trip.
- Station tips: which part of the train is nearest the exit, lifts, escalators, the coach for
  people with disabilities. Commuter-sourced: one vote per device per question.
- Disruptions: mega blocks and other alerts, entered by an admin from official notices.
- Fares: distance for every trip; rupee fares once official slabs are added to db/fares.json.
- Reporter stats: streaks, reports this week, searches your reports fed into, line leaderboard.
- Accuracy: what we expected for a train on its last reported day vs what commuters reported.
- Best times: a day-by-hour grid of usual crowd for a station pair.
- Line map: where every running train is, from the timetable plus known delays.
"""
import json
import math
import os
import statistics
import time
from collections import Counter, defaultdict
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field

from . import rules
from .clock import fmt_min, now_ist
from .config import IST, ROOT
from .db import get_conn
from .line_data import LINES, SHORT_NAME

router = APIRouter()

ADMIN_TOKEN = os.environ.get("ADMIN_TOKEN", "")
SEAT_LEVEL = 2.5          # rounds to 2 ("Seats free") or better
TIP_SECTIONS = ("front", "middle", "back")
FARES_PATH = ROOT / "db" / "fares.json"
UTS_URL = "https://www.utsonmobile.indianrail.gov.in/"


def _m():
    """The running app's state and helpers (imported late to avoid a circular import)."""
    from . import main
    return main


def require_admin(x_admin_token: str | None = Header(None)):
    """Admin endpoints need X-Admin-Token when ADMIN_TOKEN is set. Unset = local demo mode."""
    if ADMIN_TOKEN and x_admin_token != ADMIN_TOKEN:
        raise HTTPException(401, "Admin token required")


# ---------- seat finder ----------

def seat_hint(journey: list[dict], depart_min: int) -> dict:
    """journey[i] is the level when the train leaves stop i, so a low level at stop k means
    enough people got off at k to free seats there."""
    for k, j in enumerate(journey):
        if j["level"] < SEAT_LEVEL:
            if k == 0:
                return {"when": "boarding", "station": j["station"], "after_min": 0}
            return {"when": "after", "station": j["station"], "after_min": j["minute"] - depart_min}
    return {"when": "none", "station": None, "after_min": None}


# ---------- fares ----------

def _load_fares() -> dict:
    try:
        return json.loads(FARES_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"slabs": {}}


FARES = _load_fares()


def _haversine(a, b) -> float:
    r = 6371.0
    p1, p2 = math.radians(a.lat), math.radians(b.lat)
    dp, dl = p2 - p1, math.radians(b.lng - a.lng)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def trip_km(t, a: int, b: int) -> float | None:
    tt = _m().state.tt
    stations = [tt.stations[t.stops[i].station_id] for i in range(a, b + 1)]
    if any(s.lat is None or s.lng is None for s in stations):
        return None
    # Track runs a little longer than straight lines between stops.
    return round(1.08 * sum(_haversine(x, y) for x, y in zip(stations, stations[1:])), 1)


def fare_info(t, a: int, b: int, ac: bool) -> dict:
    km = trip_km(t, a, b)
    out = {"km": km, "uts_url": UTS_URL, "second": None, "first": None, "ac": None,
           "source": FARES.get("source")}
    if km is None:
        return out
    for cls in ("second", "first", "ac"):
        if cls == "ac" and not ac:
            continue
        for max_km, fare in FARES.get("slabs", {}).get(cls, []):
            if km <= max_km:
                out[cls] = fare
                break
    return out


# ---------- station tips ----------

class TipStore:
    def __init__(self):
        self.votes: dict[tuple[int, str], dict[str, str]] = defaultdict(dict)  # (station, key) -> user -> value

    def load(self, conn) -> None:
        self.votes.clear()
        for r in conn.execute("SELECT station_id, key, value, user_id FROM station_tips"):
            self.votes[(r[0], r[1])][r[3]] = r[2]

    def counts(self, station_id: int, key: str) -> dict[str, int]:
        return dict(Counter(self.votes.get((station_id, key), {}).values()))

    def summary(self, station_id: int, key: str) -> dict | None:
        c = self.counts(station_id, key)
        if not c:
            return None
        value, n = max(c.items(), key=lambda kv: kv[1])
        total = sum(c.values())
        return {"value": value, "votes": n, "total": total, "counts": c}


TIPS = TipStore()


def tip_values(key: str) -> tuple[str, ...]:
    if key in ("exit:up", "exit:down") or key.startswith("pwd_coach:"):
        return TIP_SECTIONS
    if key in ("lift", "escalator"):
        return ("yes", "no")
    return ()


def exit_tip(t, b: int) -> dict | None:
    """Which part of this train do commuters say is nearest the exit where you get off?"""
    return TIPS.summary(t.stops[b].station_id, f"exit:{t.direction}")


class TipIn(BaseModel):
    device_id: str = Field(..., min_length=6, max_length=64)
    key: str
    value: str


@router.get("/stations/{key}/tips")
def station_tips(key: str, device_id: str | None = None):
    m = _m()
    st = m._station(key)
    lines = st.lines or [st.line]
    out = {
        "station": st.name,
        "exit": {"up": TIPS.summary(st.id, "exit:up"), "down": TIPS.summary(st.id, "exit:down")},
        "lift": TIPS.summary(st.id, "lift"),
        "escalator": TIPS.summary(st.id, "escalator"),
        "pwd_coach": {ln: TIPS.summary(0, f"pwd_coach:{ln}") for ln in lines},
        "directions": {"up": "towards " + ("CSMT" if st.line != "Western" else "Churchgate"),
                       "down": "away from " + ("CSMT" if st.line != "Western" else "Churchgate")},
        "yours": {},
    }
    if device_id:
        for (sid, k), users in TIPS.votes.items():
            if device_id in users and (sid == st.id or (sid == 0 and k.split(":", 1)[-1] in lines)):
                out["yours"][k] = users[device_id]
    return out


@router.post("/stations/{key}/tips")
def add_tip(key: str, body: TipIn):
    m = _m()
    st = m._station(key)
    allowed = tip_values(body.key)
    if not allowed or body.value not in allowed:
        raise HTTPException(422, "Unknown question or answer")
    station_id = st.id
    if body.key.startswith("pwd_coach:"):
        line = body.key.split(":", 1)[1]
        if line not in (st.lines or [st.line]):
            raise HTTPException(422, "That line doesn't stop here")
        station_id = 0
    conn = get_conn()
    conn.execute("INSERT INTO station_tips (station_id, key, value, user_id, created_at) VALUES (?,?,?,?,?) "
                 "ON CONFLICT (station_id, key, user_id) DO UPDATE SET value = excluded.value, "
                 "created_at = excluded.created_at", (station_id, body.key, body.value, body.device_id, time.time()))
    conn.commit()
    TIPS.votes[(station_id, body.key)][body.device_id] = body.value
    return {"ok": True, "summary": TIPS.summary(station_id, body.key)}


# ---------- disruptions ----------

class DisruptionIn(BaseModel):
    line: str
    from_station: str | None = None
    to_station: str | None = None
    starts_at: str = Field(..., description="ISO time in IST, e.g. 2026-12-13T10:35")
    ends_at: str
    kind: str = Field("block", pattern="^(block|cancellation|waterlogging|other)$")
    message: str = Field(..., min_length=5, max_length=300)
    source_url: str | None = None


def _ist_ts(s: str) -> float:
    dt = datetime.fromisoformat(s)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=IST)
    return dt.timestamp()


def _disruption_row(r) -> dict:
    tt = _m().state.tt
    name = lambda sid: tt.stations[sid].name if sid in tt.stations else None  # noqa: E731
    return {"id": r["id"], "line": r["line"], "kind": r["kind"], "message": r["message"],
            "from_station": name(r["from_station_id"]), "to_station": name(r["to_station_id"]),
            "from_station_id": r["from_station_id"], "to_station_id": r["to_station_id"],
            "starts_at": datetime.fromtimestamp(r["starts_at"], IST).strftime("%a %d %b, %H:%M"),
            "ends_at": datetime.fromtimestamp(r["ends_at"], IST).strftime("%a %d %b, %H:%M"),
            "starts_ts": r["starts_at"], "ends_ts": r["ends_at"], "source_url": r["source_url"]}


def disruptions_at(ts_from: float, ts_to: float | None = None, line: str | None = None) -> list[dict]:
    ts_to = ts_to or ts_from
    q = "SELECT * FROM disruptions WHERE starts_at <= ? AND ends_at >= ?"
    args: list = [ts_to, ts_from]
    if line:
        q += " AND line = ?"
        args.append(line)
    return [_disruption_row(r) for r in get_conn().execute(q + " ORDER BY starts_at", args).fetchall()]


def affects(d: dict, t, a: int, b: int) -> bool:
    if d["line"] != t.line:
        return False
    if d["from_station_id"] is None or d["to_station_id"] is None:
        return True
    order = _m().state.tt.line_order(t.line)
    pos = {sid: i for i, sid in enumerate(order)}
    if d["from_station_id"] not in pos or d["to_station_id"] not in pos:
        return True
    lo, hi = sorted((pos[d["from_station_id"]], pos[d["to_station_id"]]))
    return any(lo <= pos.get(t.stops[i].station_id, -1) <= hi for i in range(a, b + 1))


def affects_station(d: dict, st) -> bool:
    if d["line"] not in (st.lines or [st.line]):
        return False
    if d["from_station_id"] is None or d["to_station_id"] is None:
        return True
    order = _m().state.tt.line_order(d["line"])
    pos = {sid: i for i, sid in enumerate(order)}
    if st.id not in pos or d["from_station_id"] not in pos or d["to_station_id"] not in pos:
        return True
    lo, hi = sorted((pos[d["from_station_id"]], pos[d["to_station_id"]]))
    return lo <= pos[st.id] <= hi


def trip_ts(w, minute: int) -> float:
    midnight = datetime(w.date.year, w.date.month, w.date.day, tzinfo=IST)
    return (midnight + timedelta(minutes=minute)).timestamp()


@router.get("/disruptions")
def list_disruptions(line: str | None = None, hours: int = Query(48, ge=1, le=24 * 14)):
    now = time.time()
    return disruptions_at(now, now + hours * 3600, line)


@router.post("/admin/disruptions", dependencies=[Depends(require_admin)])
def add_disruption(body: DisruptionIn):
    m = _m()
    if body.line not in LINES:
        raise HTTPException(422, f"Line must be one of {LINES}")
    a = m._station(body.from_station).id if body.from_station else None
    b = m._station(body.to_station).id if body.to_station else None
    s, e = _ist_ts(body.starts_at), _ist_ts(body.ends_at)
    if e <= s:
        raise HTTPException(422, "ends_at must be after starts_at")
    conn = get_conn()
    cur = conn.execute("INSERT INTO disruptions (line, from_station_id, to_station_id, starts_at, ends_at, kind, "
                       "message, source_url, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
                       (body.line, a, b, s, e, body.kind, body.message, body.source_url, time.time()))
    conn.commit()
    return _disruption_row(conn.execute("SELECT * FROM disruptions WHERE id = ?", (cur.lastrowid,)).fetchone())


@router.delete("/admin/disruptions/{did}", dependencies=[Depends(require_admin)])
def delete_disruption(did: int):
    conn = get_conn()
    conn.execute("DELETE FROM disruptions WHERE id = ?", (did,))
    conn.commit()
    return {"ok": True}


# ---------- reporter stats ----------

def iso_week(dt: datetime | None = None) -> str:
    y, w, _ = (dt or now_ist()).isocalendar()
    return f"{y}-W{w:02d}"


def credit_helped(trips: list[dict], now: float) -> None:
    """Each search that showed a train with live reports counts once for each of its reporters."""
    live = _m().state.live
    users: set[str] = set()
    seen: set[int] = set()
    for tr in trips:
        tid = tr["train"]["id"]
        if tr["prediction"]["reports"] > 0 and tid not in seen:
            seen.add(tid)
            users.update(r["user_id"] for r in live.recent(tid, now))
    if not users:
        return
    week = iso_week()
    conn = get_conn()
    conn.executemany("INSERT INTO reporter_helped (user_id, week, helped) VALUES (?, ?, 1) "
                     "ON CONFLICT (user_id, week) DO UPDATE SET helped = helped + 1", [(u, week) for u in users])
    conn.commit()


def _public_name(user_id: str) -> str:
    return "Commuter " + user_id[-4:].upper()


def _month_start() -> float:
    n = now_ist()
    return datetime(n.year, n.month, 1, tzinfo=IST).timestamp()


@router.get("/users/{device_id}/stats")
def user_stats(device_id: str):
    conn = get_conn()
    tt = _m().state.tt
    rows = conn.execute("SELECT train_id, created_at FROM reports WHERE user_id = ? AND source = 'app'",
                        (device_id,)).fetchall()
    days = {datetime.fromtimestamp(r["created_at"], IST).date() for r in rows}
    today = now_ist().date()
    streak = 0
    d = today if today in days else today - timedelta(days=1)
    while d in days:
        streak += 1
        d -= timedelta(days=1)
    week = iso_week()
    week_reports = sum(1 for r in rows if iso_week(datetime.fromtimestamp(r["created_at"], IST)) == week)
    helped_week = conn.execute("SELECT helped FROM reporter_helped WHERE user_id = ? AND week = ?",
                               (device_id, week)).fetchone()
    helped_total = conn.execute("SELECT COALESCE(SUM(helped), 0) FROM reporter_helped WHERE user_id = ?",
                                (device_id,)).fetchone()[0]
    month = _month_start()
    by_line = Counter(tt.trains[r["train_id"]].line for r in rows
                      if r["created_at"] >= month and r["train_id"] in tt.trains)
    rank = None
    if by_line:
        line = by_line.most_common(1)[0][0]
        board = _line_counts(line, month)
        rank = {"line": line, "rank": next(i + 1 for i, (u, _) in enumerate(board) if u == device_id),
                "of": len(board), "reports": by_line[line]}
    return {"streak_days": streak, "reported_today": today in days, "week_reports": week_reports,
            "helped_week": helped_week[0] if helped_week else 0, "helped_total": helped_total,
            "month_rank": rank}


def _line_counts(line: str, since: float) -> list[tuple[str, int]]:
    rows = get_conn().execute(
        "SELECT r.user_id, COUNT(*) AS n FROM reports r JOIN trains t ON t.id = r.train_id "
        "WHERE r.source = 'app' AND r.created_at >= ? AND t.line = ? GROUP BY r.user_id ORDER BY n DESC",
        (since, line)).fetchall()
    return [(r["user_id"], r["n"]) for r in rows]


@router.get("/leaderboard")
def leaderboard(line: str = "Western", device_id: str | None = None, limit: int = Query(10, ge=3, le=50)):
    if line not in LINES:
        raise HTTPException(404, f"Unknown line '{line}'")
    board = _line_counts(line, _month_start())
    return {"line": line, "month": now_ist().strftime("%B %Y"), "reporters": len(board),
            "top": [{"rank": i + 1, "name": "You" if u == device_id else _public_name(u), "reports": n,
                     "you": u == device_id} for i, (u, n) in enumerate(board[:limit])]}


# ---------- accuracy ----------

@router.get("/trains/{train_id}/accuracy")
def accuracy(train_id: int):
    """On the last day commuters reported this train: what we expected vs what they said."""
    m = _m()
    t = m.state.tt.trains.get(train_id)
    if t is None:
        raise HTTPException(404, "Unknown train")
    n = now_ist()
    today_start = datetime(n.year, n.month, n.day, tzinfo=IST).timestamp()
    rows = get_conn().execute(
        "SELECT station_id, section, coach_class, level, created_at, day_type FROM reports "
        "WHERE train_id = ? AND created_at < ? AND created_at > ? ORDER BY created_at DESC LIMIT 500",
        (train_id, today_start, today_start - 30 * 86400)).fetchall()
    by_day: dict = defaultdict(list)
    for r in rows:
        if r["station_id"] in t.index:
            by_day[datetime.fromtimestamp(r["created_at"], IST).date()].append(r)
    for d in sorted(by_day, reverse=True):
        rs = by_day[d]
        if len(rs) < 3:
            continue
        reported = statistics.mean(rules.to_general(r["level"], r["coach_class"]) for r in rs)
        expected = statistics.mean(m.state.predictor.baseline(t, t.index[r["station_id"]], r["section"],
                                                                r["day_type"]) for r in rs)
        diff = round(reported) - round(expected)
        return {"date": d.isoformat(), "day": d.strftime("%a %d %b"), "reports": len(rs),
                "expected": round(expected, 2), "reported": round(reported, 2),
                "expected_level": max(1, min(5, round(expected))), "reported_level": max(1, min(5, round(reported))),
                "verdict": "spot on" if diff == 0 else (f"{abs(diff)} level{'s' if abs(diff) > 1 else ''} "
                                                         f"{'busier' if diff > 0 else 'emptier'} than expected")}
    return {"date": None, "reports": 0}


# ---------- best times ----------

_pattern_cache: dict = {}
DAY_ROWS = [("Weekdays", 2, "weekday"), ("Saturday", 5, "weekend"), ("Sunday", 6, "weekend")]
PATTERN_HOURS = list(range(5, 24))


@router.get("/pattern")
def pattern(from_: str = Query(..., alias="from"), to: str = Query(...)):
    """Usual crowd when boarding, by day and departure hour, for one station pair."""
    m = _m()
    a, b = m._station(from_), m._station(to)
    key = (a.id, b.id, m.state.predictor.baseline_source)
    if key in _pattern_cache:
        return _pattern_cache[key]
    tt, pr = m.state.tt, m.state.predictor
    rows = []
    for label, weekday, dt in DAY_ROWS:
        levels = []
        for h in PATTERN_HOURS:
            found = tt.departures(a.id, b.id, h * 60, before=h * 60 + 59, limit=30, weekday=weekday, holiday=False)
            vals = [sum(pr.baseline(t, i, s, dt) for s in rules.SECTIONS) / 3 for t, i, _ in found]
            levels.append(round(statistics.mean(vals), 2) if vals else None)
        rows.append({"label": label, "levels": levels})
    out = {"from": a.name, "to": b.name, "hours": PATTERN_HOURS, "rows": rows}
    peak_hours = [i for i, h in enumerate(PATTERN_HOURS) if 7 <= h <= 10]
    wk = [(rows[0]["levels"][i], PATTERN_HOURS[i]) for i in peak_hours if rows[0]["levels"][i] is not None]
    if wk:
        lv, h = min(wk)
        out["tip"] = f"On weekday mornings the {h}–{h + 1} slot is usually the calmest (about level {round(lv)})"
    _pattern_cache[key] = out
    return out


# ---------- line map ----------

@router.get("/lines/{line}/positions")
def positions(line: str):
    """Every train running on a line now, placed between stations by timetable plus known delay."""
    m = _m()
    if line not in LINES:
        raise HTTPException(404, f"Unknown line '{line}'")
    tt, pr = m.state.tt, m.state.predictor
    w = m._when(None, None)
    now = time.time()
    order = tt.line_order(line)
    pos = {sid: i for i, sid in enumerate(order)}
    rr_delays = m.state.railradar.cached_delays()
    out = []
    for t in tt.trains.values():
        if t.line != line or not t.runs_on(w.weekday, w.holiday):
            continue
        if not (t.stops[0].minute - 2 <= w.minute <= t.stops[-1].minute + 30):
            continue
        delay, source = 0, "timetable"
        if t.number in rr_delays:
            delay, source = rr_delays[t.number], "railradar"
        else:
            rep = m._reported_delay(t.id, now)
            if rep is not None:
                delay, source = rep, "reports"
        eff = w.minute - delay
        if eff < t.stops[0].minute or eff > t.stops[-1].minute:
            continue
        k = max(i for i in range(len(t.stops)) if t.stops[i].minute <= eff)
        if k >= len(t.stops) - 1:
            continue
        s0, s1 = t.stops[k], t.stops[k + 1]
        if s0.station_id not in pos or s1.station_id not in pos:
            continue
        span = max(1, s1.minute - s0.minute)
        frac = (eff - s0.minute) / span
        x = pos[s0.station_id] + frac * (pos[s1.station_id] - pos[s0.station_id])
        label = tt.label(t)
        out.append({"id": t.id, "number": t.number, "direction": t.direction, "kind": t.kind,
                    "destination": label["destination"], "destination_code": label["destination_code"],
                    "x": round(x, 3), "at": tt.stations[s0.station_id].name, "next": tt.stations[s1.station_id].name,
                    "delay_min": delay, "source": source, "ac": t.is_ac_on(w.weekday, w.holiday),
                    "crowd": pr.predict(t, k, w.day_type, now=now)["overall"]})
    return {"line": line, "now": fmt_min(w.minute),
            "stations": [{"name": tt.stations[s].name, "code": tt.stations[s].code,
                          "short": SHORT_NAME.get(tt.stations[s].code, tt.stations[s].code)} for s in order],
            "trains": out}


# ---------- weather ----------

@router.get("/weather")
def weather():
    v = _m().state.weather.current()
    return v or {"raining": None, "source": "Open-Meteo", "detail": "unavailable"}
