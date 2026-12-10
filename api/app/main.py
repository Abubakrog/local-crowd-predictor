"""FastAPI backend for the Local Train Crowd Predictor.

Run from the project root:
    uvicorn api.app.main:app --reload --port 8000
"""
import asyncio
import json
import statistics
import time
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import date as Date
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from . import features
from . import reports as report_service
from . import rules
from .clock import day_type, fmt_12h, fmt_min, is_holiday, now_ist, parse_hhmm
from .config import CORS_ORIGINS, DB_PATH, LIVE_WINDOW_SEC, STRICT_CHECKS
from .db import apply_schema, get_conn
from .line_data import LINE_SHORT, LINES, SHORT_NAME
from .live_store import make_store
from .predictor import Predictor
from .railradar import RailRadar
from .timetable import Timetable, Train
from .weather import Weather

DATA_CREDIT = ("Timetable: Mumbai Data Atlas by Urbionic (CC BY-SA 4.0), from the official Western Railway "
               "(w.e.f. 1 May 2026) and Central Railway public timetables.")


class State:
    tt: Timetable
    predictor: Predictor
    live: object
    listeners: set[asyncio.Queue]
    heatmap_cache: dict
    railradar: RailRadar
    weather: Weather


state = State()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if not DB_PATH.exists():
        from db.build_db import build

        build()
    conn = get_conn()
    apply_schema(conn)
    state.tt = Timetable(conn)
    state.live = make_store()
    state.predictor = Predictor(state.tt, state.live)
    state.predictor.load_baselines(conn)
    state.listeners = set()
    state.heatmap_cache = {}
    state.railradar = RailRadar()
    state.weather = Weather()
    features.TIPS.load(conn)
    restored = report_service.load_recent_into(state.live, conn, LIVE_WINDOW_SEC)
    print(f"Loaded {len(state.tt.trains)} trains, baseline source: {state.predictor.baseline_source}, "
          f"{restored} live reports restored, RailRadar {'on' if state.railradar.enabled else 'off'}")
    yield


app = FastAPI(title="Local Train Crowd Predictor", version="2.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])


# ---------- helpers ----------

@dataclass
class When:
    minute: int
    day_type: str
    date: Date
    weekday: int
    holiday: bool


def _station(key: str):
    s = state.tt.station(key)
    if s is None:
        raise HTTPException(404, f"Unknown station '{key}'")
    return s


def _when(time_str: str | None, date_str: str | None) -> When:
    now = now_ist()
    d = Date.fromisoformat(date_str) if date_str else now.date()
    minute = parse_hhmm(time_str, now.hour * 60 + now.minute)
    if minute < 180:  # after midnight belongs to the previous service day
        minute += 1440
        if not date_str:
            d = Date.fromordinal(d.toordinal() - 1)
    return When(minute, day_type(d), d, d.weekday(), is_holiday(d))


def _coach_map(t: Train, pred: dict) -> list[dict]:
    layout = t.layout if t.direction == "up" else list(reversed(t.layout))
    per = len(layout) // 3
    out = []
    for i, cls in enumerate(layout):
        sec = rules.SECTIONS[min(2, i // per)]
        if t.ladies_special:
            cls = "ladies"
        level = pred["sections"][sec]["level"]
        out.append({"n": i + 1, "section": sec, "class": cls, "level": round(rules.class_level(level, cls), 2)})
    return out


def _trip(t: Train, a: int, b: int, w: When, rain: bool, now: float, rr: dict | None = None,
          live: bool = False) -> dict:
    tt, pr = state.tt, state.predictor
    pred = pr.predict(t, a, w.day_type, rain, now)
    journey = pr.journey(t, a, b, w.day_type, rain, now)
    peak = max(journey, key=lambda j: j["level"])
    dep, arr = t.stops[a].minute, t.stops[b].minute
    label = tt.label(t)
    label["ac"] = t.is_ac_on(w.weekday, w.holiday)
    return {
        "train": label,
        "from": tt.stations[t.stops[a].station_id].name,
        "to": tt.stations[t.stops[b].station_id].name,
        "station_id": t.stops[a].station_id,
        "depart": fmt_min(dep),
        "depart_min": dep,
        "arrive": fmt_min(arr),
        "arrive_min": arr,
        "duration": arr - dep,
        "stops_between": b - a - 1,
        "platform": t.stops[a].platform,
        "prediction": pred,
        "journey": journey,
        "peak": {"station": peak["station"], "level": peak["level"]},
        "coach_map": _coach_map(t, pred),
        "live": _with_platform(_live_info(t, a, w, now, rr), t.stops[a].platform) if live else None,
        "seat": features.seat_hint(journey, dep),
        "fare": features.fare_info(t, a, b, label["ac"]),
        "exit_tip": features.exit_tip(t, b),
        "disruptions": [d for d in features.disruptions_at(features.trip_ts(w, dep), features.trip_ts(w, arr),
                                                           t.line) if features.affects(d, t, a, b)],
    }


def _rain(rain: bool | None, w: When) -> tuple[bool, bool]:
    """Explicit rain wins; otherwise, for searches about now, ask the weather service."""
    if rain is not None:
        return rain, False
    if _is_now(w):
        r = state.weather.raining()
        return r, r
    return False, False


def _with_platform(info: dict | None, fallback) -> dict | None:
    if info is not None and not info.get("platform"):
        info["platform"] = fallback
    return info


def _score(trip: dict) -> float:
    """What a commuter feels: mostly the squeeze when boarding, partly the worst stretch of the ride."""
    return 0.6 * trip["prediction"]["overall"] + 0.4 * trip["peak"]["level"]


def _kind(t: dict) -> str:
    return "fast" if t["train"]["kind"] == "fast" else "slow"


def _whole(x: float) -> int:
    return max(1, min(5, int(x + 0.5)))


async def _broadcast(event: dict) -> None:
    msg = json.dumps(event)
    for q in list(state.listeners):
        try:
            q.put_nowait(msg)
        except asyncio.QueueFull:
            pass


def _at_risk(l1, l2, leg1: dict, leg2: dict, walk: int) -> bool:
    """Could a late first train make you miss the second? Assumes the delay carries to arrival."""
    d1 = leg1["live"]["delay_min"] if leg1["live"] else 0
    d2 = leg2["live"]["delay_min"] if leg2["live"] else 0
    arrive = l1[0].stops[l1[2]].minute + max(0, d1)
    leave = l2[0].stops[l2[1]].minute + max(0, d2)
    return leave - arrive < max(2, walk)


def _journeys(a, b, w: When, rain: bool, now: float, kind: str, limit: int = 4,
              rr: dict | None = None, live: bool = False) -> list[dict]:
    """Trips with one change, for station pairs no single train connects."""
    tt = state.tt
    hubs: list[tuple[int, int, int]] = []  # (get off at, get on at, walk minutes)
    for h in tt.reach.get(a.id, ()):
        st = tt.stations[h]
        if not (st.interchange or h in tt.walks):
            continue
        if b.id in tt.reach.get(h, ()):
            hubs.append((h, h, 0))
        for h2, mins in tt.walks.get(h, ()):
            if b.id in tt.reach.get(h2, ()):
                hubs.append((h, h2, mins))
    options = []
    for off, on, walk in hubs:
        for t1, i1, j1 in tt.departures(a.id, off, w.minute, before=w.minute + 60, kind=kind, limit=3,
                                        weekday=w.weekday, holiday=w.holiday):
            ready = t1.stops[j1].minute + max(3, walk)
            nxt = tt.departures(on, b.id, ready, before=ready + 45, kind=kind, limit=1,
                                weekday=w.weekday, holiday=w.holiday)
            if nxt:
                t2, i2, j2 = nxt[0]
                options.append((t2.stops[j2].minute, t1.stops[i1].minute, off, on, walk, (t1, i1, j1), (t2, i2, j2)))
    options.sort(key=lambda o: (o[0], -o[1]))
    out, seen = [], set()
    for arr, dep, off, on, walk, l1, l2 in options:
        if l1[0].id in seen:
            continue
        seen.add(l1[0].id)
        leg1 = _trip(*l1, w, rain, now, rr, live)
        if leg1["live"] and (leg1["live"]["cancelled"] or leg1["live"]["departed"]):
            continue
        # Leg 2 uses the change station's live board only when leg 1 is soon, to save API calls.
        rr2 = state.railradar.station_board(tt.stations[on].code) if live and len(out) < 2 else None
        leg2 = _trip(*l2, w, rain, now, rr2, live)
        change = tt.stations[off].name if off == on else f"{tt.stations[off].name} → {tt.stations[on].name}"
        out.append({
            "legs": [leg1, leg2],
            "change_at": change,
            "walk_min": walk,
            "wait_min": leg2["depart_min"] - leg1["arrive_min"],
            "depart": leg1["depart"], "depart_min": leg1["depart_min"],
            "arrive": leg2["arrive"], "arrive_min": leg2["arrive_min"],
            "duration": leg2["arrive_min"] - leg1["depart_min"],
            "level": round(max(leg1["prediction"]["overall"], leg2["prediction"]["overall"]), 2),
            "connection_at_risk": _at_risk(l1, l2, leg1, leg2, walk),
        })
        if len(out) >= limit:
            break
    return out


# ---------- endpoints ----------

@app.get("/health")
def health():
    return {"ok": True}


@app.get("/meta")
def meta():
    conn = get_conn()
    run = conn.execute("SELECT * FROM model_runs ORDER BY id DESC LIMIT 1").fetchone()
    now = now_ist()
    return {
        "lines": LINES,
        "stations": len(state.tt.stations),
        "trains": len(state.tt.trains),
        "reports_total": conn.execute("SELECT COUNT(*) FROM reports").fetchone()[0],
        "live_trains": len(state.live.active_trains()),
        "baseline_source": state.predictor.baseline_source,
        "model_run": dict(run) if run else None,
        "strict_checks": STRICT_CHECKS,
        "railradar": state.railradar.status(),
        "data_credit": DATA_CREDIT,
        "now": now.strftime("%H:%M"),
        "today": now.date().isoformat(),
        "day_type": day_type(now.date()),
    }


@app.get("/stations")
def stations():
    return [{"id": s.id, "code": s.code, "name": s.name, "line": s.line, "lines": s.lines, "km": s.km,
             "lat": s.lat, "lng": s.lng, "platforms": s.platforms, "interchange": s.interchange}
            for s in sorted(state.tt.stations.values(), key=lambda s: (LINES.index(s.line) if s.line in LINES else 9,
                                                                         s.km))]


@app.get("/trips")
def trips(
    from_: str = Query(..., alias="from"),
    to: str = Query(...),
    time_: str | None = Query(None, alias="time", description="HH:MM, default now"),
    date: str | None = None,
    rain: bool | None = Query(None, description="omit to use live weather for searches about now"),
    kind: Literal["all", "fast", "slow"] = "all",
    limit: int = Query(8, ge=1, le=30),
):
    a, b = _station(from_), _station(to)
    if a.id == b.id:
        raise HTTPException(422, "Pick two different stations")
    w = _when(time_, date)
    now = time.time()
    rain, rain_auto = _rain(rain, w)
    found = state.tt.departures(a.id, b.id, w.minute, before=w.minute + 180, kind=kind, limit=limit,
                                weekday=w.weekday, holiday=w.holiday)
    live = _is_now(w)
    rr = state.railradar.station_board(a.code) if live else None
    direct = [_trip(t, i, j, w, rain, now, rr, live) for t, i, j in found]
    cancelled = 0
    if live:
        # A cancelled train, or one that has already left, isn't an option.
        cancelled = sum(1 for d in direct if d["live"] and d["live"]["cancelled"])
        direct = [d for d in direct if not (d["live"] and (d["live"]["cancelled"] or d["live"]["departed"]))]
    journeys = []
    if len(direct) < 2:
        journeys = _journeys(a, b, w, rain, now, kind, rr=rr, live=live)
    return {
        "live": live, "live_source": ("railradar" if rr is not None else "reports") if live else None,
        "from": a.name, "to": b.name, "time": fmt_min(w.minute), "date": w.date.isoformat(), "day_type": w.day_type,
        "rain": rain, "rain_auto": rain_auto, "trips": direct, "journeys": journeys, "cancelled": cancelled,
        "disruptions": _route_disruptions(direct, journeys, w),
    } | _credit(direct + [leg for j in journeys for leg in j["legs"]], now)


def _route_disruptions(direct: list[dict], journeys: list[dict], w: When) -> list[dict]:
    seen, out = set(), []
    for tr in direct + [leg for j in journeys for leg in j["legs"]]:
        for d in tr["disruptions"]:
            if d["id"] not in seen:
                seen.add(d["id"])
                out.append(d)
    return out


def _credit(shown: list[dict], now: float) -> dict:
    features.credit_helped(shown, now)
    return {}


@app.get("/trains/{train_id}/live")
def train_live(train_id: int, station_id: int | None = None, date: str | None = None, rain: bool = False):
    t = state.tt.trains.get(train_id)
    if t is None:
        raise HTTPException(404, "Unknown train")
    idx = t.index.get(station_id, 0) if station_id else 0
    w = _when(None, date)
    now = time.time()
    pred = state.predictor.predict(t, idx, w.day_type, rain, now)
    recent = state.live.recent(t.id, now)
    delta = pred["overall"] - pred["baseline_overall"]
    unusual = pred["reports"] >= 2 and (delta >= 0.8 or pred["overall"] >= 4.5)
    st = state.tt.stations[t.stops[idx].station_id]
    label = state.tt.label(t)
    return {
        "train": label,
        "station": st.name,
        "depart": fmt_min(t.stops[idx].minute),
        "runs_today": t.runs_on(w.weekday, w.holiday),
        "prediction": pred,
        "coach_map": _coach_map(t, pred),
        "delta_vs_usual": round(delta, 2),
        "unusual": unusual,
        "message": (f"Your usual {fmt_12h(t.stops[idx].minute)} {label['destination']} {t.kind} is unusually packed "
                    f"today: level {_whole(pred['overall'])} instead of the usual "
                    f"{_whole(pred['baseline_overall'])}.") if unusual else None,
        "recent_reports": [
            {"section": r["section"], "coach_class": r.get("coach_class", "general"), "level": r["level"],
             "station": state.tt.stations[r["station_id"]].name, "age_sec": int(now - r["ts"]),
             "delay_min": r.get("delay_min")}
            for r in sorted(recent, key=lambda r: -r["ts"])[:10]
        ],
    }


def _reported_delay(train_id: int, now: float) -> int | None:
    delays = [r["delay_min"] for r in state.live.recent(train_id, now) if r.get("delay_min") is not None]
    return int(statistics.median(delays)) if delays else None


def _near(minute: int, ref: int) -> int:
    """Put a clock minute (0-1439) on the same day as ref, which may run past 1440."""
    return min((minute + k * 1440 for k in (-1, 0, 1, 2)), key=lambda m: abs(m - ref))


def _rr_match(rr: dict | None, t: Train, sched: int, used: set[int] | None = None) -> dict | None:
    """The RailRadar entry for this train at this stop: same number, scheduled within 20 minutes."""
    if not rr or t.number not in rr:
        return None
    cands = [x for x in rr[t.number] if used is None or id(x) not in used]
    if not cands:
        return None
    m = min(cands, key=lambda x: abs(_near(x["sched_min"], sched) - sched))
    return m if abs(_near(m["sched_min"], sched) - sched) <= 20 else None


def _is_now(w: When) -> bool:
    """Live data only makes sense for searches about the next hour or so, today."""
    n = now_ist()
    now_min = n.hour * 60 + n.minute
    today = n.date()
    if now_min < 180:
        now_min += 1440
        today = Date.fromordinal(today.toordinal() - 1)
    return w.date == today and -15 <= w.minute - now_min <= 90


def _live_info(t: Train, idx: int, w: When, now: float, rr: dict | None) -> dict | None:
    """Expected running at one stop, from RailRadar or else commuters' delay reports."""
    sched = t.stops[idx].minute
    m = _rr_match(rr, t, sched)
    if m:
        st = _trusted_status(m, sched, w.minute)
        # RailRadar's own delay figure; its clock times can sit a minute off our timetable (dwell).
        if m.get("delay") is not None:
            delay = int(m["delay"])
        elif m.get("expected_min") is not None:
            delay = _near(m["expected_min"], sched) - sched
        else:
            delay = 0
        expected = sched + delay
        if st == "departed" and m.get("departed_min") is not None:
            expected = _near(m["departed_min"], sched)
        return {"source": "railradar", "status": st, "expected_min": expected, "expected": fmt_min(expected),
                "delay_min": delay, "platform": m.get("platform"), "cancelled": st == "cancelled",
                "departed": st == "departed" and expected < w.minute}
    rep = _reported_delay(t.id, now)
    if rep is not None:
        return {"source": "reports", "status": None, "expected_min": sched + rep, "expected": fmt_min(sched + rep),
                "delay_min": rep, "platform": None, "cancelled": False, "departed": False}
    return None


def _trusted_status(x: dict, sched: int, now_min: int) -> str | None:
    """RailRadar sometimes marks future runs as departed without a departure time; ignore that."""
    st = x.get("status")
    if st == "departed" and x.get("departed_min") is None:
        expected = _near(x["expected_min"], sched) if x.get("expected_min") is not None else sched
        if expected > now_min + 1:
            return "upcoming"
    return st


def _status(mins: int, terminates: bool, rr_status: str | None) -> str:
    if rr_status == "cancelled":
        return "Cancelled"
    if rr_status == "departed" or (rr_status is None and mins < -1):
        return f"Left {max(1, -mins)} min ago" if mins < 0 else "Just left"
    if rr_status == "at-station" or (rr_status is None and mins >= -1 and mins <= 0):
        return "At platform"
    if mins <= 0:
        return "Arriving now"
    return f"{'Arrives' if terminates else 'Due'} in {mins} min"


@app.get("/stations/{key}/board")
def station_board(key: str, minutes: int = Query(60, ge=10, le=180), rain: bool | None = None,
                  line: str | None = None):
    """Live departure board: what's due, at the platform, or just gone, with crowd and delay."""
    st = _station(key)
    w = _when(None, None)
    rain, _ = _rain(rain, w)
    now = time.time()
    rr = state.railradar.station_board(st.code)
    used: set[int] = set()
    rows = []
    for t, idx in state.tt.calls_at(st.id, w.minute - 40, w.minute + minutes, w.weekday, w.holiday):
        if line and t.line != line:
            continue
        sched = t.stops[idx].minute
        expected, source, platform, rr_status, delay = sched, "timetable", t.stops[idx].platform, None, 0
        mins = None
        match = _rr_match(rr, t, sched, used)
        if match:
            used.add(id(match))
            source, rr_status = "railradar", _trusted_status(match, sched, w.minute)
            platform = match.get("platform") or platform
            if match.get("delay") is not None:
                expected = sched + int(match["delay"])
            elif match.get("expected_min") is not None:
                expected = _near(match["expected_min"], sched)
            delay = int(match["delay"]) if match.get("delay") is not None else expected - sched
            if rr_status == "departed" and match.get("departed_min") is not None:
                mins = _near(match["departed_min"], w.minute) - w.minute
        else:
            rep = _reported_delay(t.id, now)
            if rep is not None:
                delay, source = rep, "reports"
                expected = sched + rep
        if mins is None:
            mins = expected - w.minute
            if rr_status == "departed":
                mins = min(mins, 0)
        terminates = idx == len(t.stops) - 1
        if mins < -10 or (terminates and mins < -2) or (rr_status == "departed" and mins < -10):
            continue

        # Where the train is now, by timetable plus delay.
        where = None
        if mins > 0 and rr_status != "at-station":
            passed = [k for k in range(idx) if t.stops[k].minute + delay <= w.minute]
            if not passed:
                o = state.tt.stations[t.origin_id]
                where = f"Starts from {o.name} at {fmt_12h(t.stops[0].minute + delay)}"
            else:
                where = f"Near {state.tt.stations[t.stops[passed[-1]].station_id].name}"
        pred = state.predictor.predict(t, min(idx, len(t.stops) - 2), w.day_type, rain, now)
        label = state.tt.label(t)
        label["ac"] = t.is_ac_on(w.weekday, w.holiday)
        rows.append({
            "train": label,
            "scheduled": fmt_min(sched),
            "expected": fmt_min(expected),
            "delay_min": delay,
            "minutes_away": mins,
            "status": _status(mins, terminates, rr_status),
            "where": where,
            "terminates": terminates,
            "platform": platform,
            "source": source,
            "station_id": st.id,
            "crowd": pred["overall"],
            "best_section": pred["best_section"],
            "reports": pred["reports"],
        })

    # Trains RailRadar knows about that aren't in our timetable: show them, without a crowd level.
    for items in (rr or {}).values():
        for x in items:
            if id(x) in used:
                continue
            sched = _near(x["sched_min"], w.minute)
            if not (w.minute - 40 <= sched <= w.minute + minutes):
                continue
            expected = _near(x["expected_min"], sched) if x.get("expected_min") is not None else sched
            x_status = _trusted_status(x, sched, w.minute)
            if x_status == "departed":
                dep = x.get("departed_min")
                mins = min(0, (_near(dep, w.minute) if dep is not None else expected) - w.minute)
            else:
                mins = expected - w.minute
            if mins < -10:
                continue
            dest_code = x.get("destination_code") or ""
            dest = state.tt.by_code.get(dest_code)
            if line and dest and line not in dest.lines:
                continue
            rows.append({
                "train": {
                    "id": None, "number": x["number"], "code": None, "line": dest.line if dest else "",
                    "line_short": (LINE_SHORT.get(dest.line, "") if dest else ""), "direction": "",
                    "kind": "slow", "coaches": 12, "ac": "AC" in (x.get("name") or "").upper(),
                    "ladies_special": False, "origin": x.get("source_code") or "",
                    "destination": dest.name if dest else dest_code,
                    "destination_code": SHORT_NAME.get(dest_code, (dest.name.upper() if dest else dest_code)),
                },
                "scheduled": fmt_min(sched), "expected": fmt_min(expected),
                "delay_min": int(x["delay"]) if x.get("delay") is not None else expected - sched,
                "minutes_away": mins, "status": _status(mins, x.get("terminates", False), x_status),
                "where": None, "terminates": x.get("terminates", False), "platform": x.get("platform"),
                "source": "railradar", "station_id": st.id, "crowd": None, "best_section": None, "reports": 0,
                "not_in_timetable": True,
            })
    rows.sort(key=lambda r: r["minutes_away"])
    return {"station": st.name, "code": st.code, "lines": st.lines, "now": fmt_min(w.minute),
            "live_source": "railradar" if rr is not None else "timetable", "rows": rows,
            "disruptions": [d for d in features.disruptions_at(now, now + 3 * 3600)
                            if features.affects_station(d, st)]}


class ReportIn(BaseModel):
    device_id: str = Field(..., min_length=6, max_length=64)
    train_id: int
    station_id: int | None = None
    section: Literal["front", "middle", "back"]
    coach_class: Literal["general", "ladies", "first"] = "general"
    level: int = Field(..., ge=1, le=5)
    lat: float | None = None
    lng: float | None = None
    rain: bool = False
    delay_min: int | None = Field(None, ge=0, le=120)


@app.post("/reports")
async def post_report(body: ReportIn):
    try:
        result = report_service.submit(state, body.model_dump())
    except report_service.ReportRejected as e:
        return JSONResponse({"accepted": False, "detail": e.message}, status_code=e.status)
    t = state.tt.trains[body.train_id]
    w = _when(None, None)
    pred = state.predictor.predict(t, t.index[result["station_id"]], w.day_type, body.rain)
    result["prediction"] = pred
    await _broadcast({"type": "report", "train_id": t.id, "station_id": result["station_id"],
                      "section": body.section, "level": body.level, "overall": pred["overall"],
                      "delay_min": body.delay_min})
    return result


def _levels(diff: int) -> str:
    return "1 level" if diff == 1 else f"{diff} levels"


@app.get("/suggest")
def suggest(
    from_: str = Query(..., alias="from"),
    to: str = Query(...),
    time_: str | None = Query(None, alias="time", description="leave after HH:MM"),
    arrive_by: str | None = Query(None, description="arrive by HH:MM"),
    date: str | None = None,
    rain: bool | None = None,
    window: int = Query(30, ge=10, le=90, description="minutes you're willing to wait"),
):
    a, b = _station(from_), _station(to)
    now = time.time()
    if arrive_by:
        w = _when(arrive_by, date)
        rain, _ = _rain(rain, w)
        target = w.minute
        found = state.tt.departures(a.id, b.id, target - 120, before=target, limit=60,
                                    weekday=w.weekday, holiday=w.holiday)
        options = [_trip(t, i, j, w, rain, now) for t, i, j in found if t.stops[j].minute <= target]
        if not options:
            raise HTTPException(404, "No direct train gets there in time")
        latest = max(options, key=lambda o: o["depart_min"])
        options = [o for o in options if latest["depart_min"] - o["depart_min"] <= window]
        best = min(options, key=lambda o: (_score(o) + 0.02 * (latest["depart_min"] - o["depart_min"]),
                                           -o["depart_min"]))
        diff = _whole(_score(latest)) - _whole(_score(best))
        if best is latest or diff < 1:
            msg = (f"Take the {fmt_12h(latest['depart_min'])} {_kind(latest)}: it's the latest that gets you there by "
                   f"{fmt_12h(target)}, and no earlier train is less crowded.")
        else:
            earlier = latest["depart_min"] - best["depart_min"]
            msg = (f"Leave {earlier} min earlier on the {fmt_12h(best['depart_min'])} {_kind(best)}: about "
                   f"{_levels(diff)} less crowded than the last train that makes it by {fmt_12h(target)}.")
        return {"mode": "arrive_by", "message": msg, "best": best, "default": latest,
                "options": sorted(options, key=lambda o: o["depart_min"])[-8:]}

    w = _when(time_, date)
    rain, _ = _rain(rain, w)
    start = w.minute
    found = state.tt.departures(a.id, b.id, start, before=start + window, limit=30,
                                weekday=w.weekday, holiday=w.holiday)
    options = [_trip(t, i, j, w, rain, now) for t, i, j in found]
    if not options:
        raise HTTPException(404, "No direct trains in that window")
    first = options[0]
    best = min(options, key=lambda o: _score(o) + 0.02 * (o["depart_min"] - start))
    fastest = min(options, key=lambda o: o["arrive_min"])
    diff = _whole(_score(first)) - _whole(_score(best))
    if best is first or diff < 1:
        msg = (f"The {fmt_12h(first['depart_min'])} {_kind(first)} is your best bet: waiting won't get you a "
               f"less crowded train.")
    else:
        wait = best["depart_min"] - first["depart_min"]
        msg = (f"Leave {wait} min later on the {fmt_12h(best['depart_min'])} {_kind(best)}: "
               f"about {_levels(diff)} less crowded.")
    return {"mode": "depart", "message": msg, "best": best, "default": first, "fastest": fastest,
            "options": options}


@app.get("/lines")
def lines():
    tt = state.tt
    out = []
    for ln in LINES:
        order = tt.line_order(ln)
        out.append({"line": ln, "trains": sum(1 for t in tt.trains.values() if t.line == ln),
                    "stations": [tt.stations[i].name for i in order]})
    return out


@app.get("/heatmap")
def heatmap(line: str = "Western", direction: Literal["up", "down"] = "up",
            day: Literal["weekday", "weekend", "holiday"] = "weekday",
            kind: Literal["all", "fast", "slow"] = "all"):
    if line not in LINES:
        raise HTTPException(404, f"Unknown line '{line}'")
    key = (line, direction, day, kind, state.predictor.baseline_source)
    if key in state.heatmap_cache:
        return state.heatmap_cache[key]
    hours = list(range(5, 24))
    acc: dict[tuple[int, int], list[float]] = {}
    for t in state.tt.trains.values():
        if t.line != line or t.direction != direction or (kind != "all" and t.kind != kind):
            continue
        for i in range(len(t.stops) - 1):
            h = (t.stops[i].minute // 60) % 24
            if h not in hours:
                continue
            lv = sum(state.predictor.baseline(t, i, s, day) for s in rules.SECTIONS) / 3
            acc.setdefault((t.stops[i].station_id, h), []).append(lv)
    order = state.tt.line_order(line)
    if direction == "up":
        order = list(reversed(order))
    rows = [{
        "station": state.tt.stations[sid].name, "code": state.tt.stations[sid].code,
        "levels": [round(sum(v) / len(v), 2) if (v := acc.get((sid, h))) else None for h in hours],
    } for sid in order]
    rows = [r for r in rows if any(v is not None for v in r["levels"])]
    out = {"line": line, "direction": direction, "day": day, "kind": kind, "hours": hours, "rows": rows}
    state.heatmap_cache[key] = out
    return out


@app.get("/users/{device_id}")
def user(device_id: str):
    conn = get_conn()
    row = conn.execute("SELECT * FROM users WHERE id = ?", (device_id,)).fetchone()
    if row is None:
        return {"id": device_id, "trust_score": 0.6, "report_count": 0, "recent": []}
    recent = conn.execute(
        "SELECT train_id, station_id, section, coach_class, level, created_at FROM reports WHERE user_id = ? "
        "ORDER BY created_at DESC LIMIT 10", (device_id,)).fetchall()
    tt = state.tt
    out = []
    for r in recent:
        t = tt.trains.get(r["train_id"])
        if t is None or r["station_id"] not in t.index:
            continue
        out.append({
            "train": tt.label(t), "depart": fmt_min(t.stops[t.index[r["station_id"]]].minute),
            "station": tt.stations[r["station_id"]].name, "section": r["section"],
            "coach_class": r["coach_class"], "level": r["level"], "created_at": r["created_at"],
        })
    return {"id": device_id, "trust_score": round(row["trust_score"], 3), "report_count": row["report_count"],
            "recent": out}


@app.get("/events")
async def events(request: Request):
    """Server-sent events: one message per accepted report, so open screens refresh at once."""
    q: asyncio.Queue = asyncio.Queue(maxsize=100)
    state.listeners.add(q)

    async def stream():
        try:
            yield "retry: 3000\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    msg = await asyncio.wait_for(q.get(), timeout=15)
                    yield f"data: {msg}\n\n"
                except asyncio.TimeoutError:
                    yield ": keep-alive\n\n"
        finally:
            state.listeners.discard(q)

    return StreamingResponse(stream(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.post("/admin/reload", dependencies=[Depends(features.require_admin)])
def reload_baselines():
    """Call after the nightly job writes new baselines."""
    state.predictor.load_baselines(get_conn())
    state.heatmap_cache.clear()
    return {"baseline_source": state.predictor.baseline_source, "rows": len(state.predictor.baselines)}


@app.post("/admin/reset-live", dependencies=[Depends(features.require_admin)])
async def reset_live():
    """Demo helper: forget live reports (they stay in the database for training)."""
    state.live.clear()
    await _broadcast({"type": "reset"})
    return {"ok": True}


@app.get("/admin/railradar/test", dependencies=[Depends(features.require_admin)])
def railradar_test(station: str = "ADH"):
    """Spend one API call to see what RailRadar returns for a Mumbai station."""
    if not state.railradar.enabled:
        raise HTTPException(400, "Set RAILRADAR_API_KEY first")
    st = _station(station)
    state.railradar._cache.pop(st.code, None)
    data = state.railradar.station_board(st.code)
    return {"station": st.code, "status": state.railradar.status(),
            "trains_returned": sum(len(v) for v in data.values()) if data else 0,
            "sample": dict(list((data or {}).items())[:5])}


app.include_router(features.router)
