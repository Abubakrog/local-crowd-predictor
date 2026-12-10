"""Create the SQLite database from the real Mumbai suburban timetable.

    python -m db.build_db            # build (keeps reports if the file exists)
    python -m db.build_db --fresh    # delete and rebuild everything

Source: Mumbai Data Atlas by Urbionic (github.com/naijilnj/mumbai-data-atlas), CC BY-SA 4.0,
extracted from the official Western Railway (SWTT-78, w.e.f. 2026-05-01) and Central Railway
(Main, Harbour, Trans-Harbour, Port Line) public timetables. Files live in db/data/wr and db/data/cr.

The source has no fast/slow flag and no per-train platform numbers. Fast/slow is inferred here:
a train that skips 3 or more stations in its span is fast. Platforms are left empty.
"""
import argparse
import csv
import math
import sys
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from api.app.config import DB_PATH  # noqa: E402
from api.app.db import apply_schema, connect  # noqa: E402
from api.app.line_data import CITY_TERMINI, DISPLAY_NAME, FOB  # noqa: E402

DATA = Path(__file__).resolve().parent / "data"
WRAP_BEFORE = 180  # trains starting before 03:00 belong to the previous service day


def read(path: Path) -> list[dict]:
    with open(path, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def km_between(lat1, lng1, lat2, lng2) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(a))


def dist_city(lat, lng) -> float:
    return min(km_between(lat, lng, a, b) for a, b in CITY_TERMINI.values())


def hhmm(s: str) -> int | None:
    s = (s or "").strip()
    if not s:
        return None
    h, m = s.split(":")[:2]
    return int(h) * 60 + int(m)


def build(fresh: bool = False) -> None:
    if fresh and DB_PATH.exists():
        DB_PATH.unlink()
        for suffix in ("-wal", "-shm"):
            Path(str(DB_PATH) + suffix).unlink(missing_ok=True)
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = connect(DB_PATH)
    apply_schema(conn)
    if conn.execute("SELECT COUNT(*) FROM trains").fetchone()[0]:
        print("Timetable already loaded; use --fresh to rebuild.")
        return

    # ---- stations (WR + CR, shared physical stations appear in both files with the same id)
    raw_st: dict[str, dict] = {}
    for r in read(DATA / "wr" / "stations.csv"):
        raw_st[r["station_id"]] = {**r, "primary": "Western", "interchange": False}
    for r in read(DATA / "cr" / "stations.csv"):
        if r["station_id"] in raw_st:
            raw_st[r["station_id"]]["interchange"] = True
            continue
        raw_st[r["station_id"]] = {**r, "primary": r["primary_corridor"],
                                   "interchange": r.get("is_interchange", "").lower() == "true"}

    # ---- trains and stops
    trains_raw = [(r, "Western") for r in read(DATA / "wr" / "trains.csv")]
    trains_raw += [(r, r["corridor"]) for r in read(DATA / "cr" / "trains.csv")]
    stops_by_train: dict[str, list[dict]] = {}
    for part in ("wr", "cr"):
        for r in read(DATA / part / "stop_times.csv"):
            stops_by_train.setdefault(r["train_id"], []).append(r)

    sid = {}  # source station id -> our int id
    code_of = {}
    for i, (k, r) in enumerate(sorted(raw_st.items()), start=1):
        sid[k] = i
        code_of[k] = r["station_code"]

    lines_at: dict[str, set[str]] = {k: set() for k in raw_st}
    trains, stops = [], []
    skipped_bad = 0
    for n, (r, line) in enumerate(trains_raw, start=1):
        rows = sorted(stops_by_train.get(r["train_id"], []), key=lambda x: int(x["stop_sequence"]))
        times = []
        prev = None
        for s in rows:
            t = hhmm(s["departure_time"]) if s["departure_time"] else hhmm(s["arrival_time"])
            if t is None:
                continue
            if prev is None and t < WRAP_BEFORE:
                t += 1440
            while prev is not None and t < prev - 30:
                t += 1440
            times.append((s, t))
            prev = t
        if len(times) < 2:
            skipped_bad += 1
            continue

        origin, dest = times[0][0]["station_id"], times[-1][0]["station_id"]
        d = r["direction"].lower()
        if d not in ("up", "down"):  # 'Through' services: decide by which end is nearer the city
            o, e = raw_st[origin], raw_st[dest]
            d = "up" if dist_city(float(e["latitude"]), float(e["longitude"])) < \
                dist_city(float(o["latitude"]), float(o["longitude"])) else "down"
        span, made = int(r["stations_in_span_count"] or 0), int(r["stops_count"] or 0)
        kind = "fast" if span - made >= 3 else "slow"
        notes = (r.get("notes") or "") + " " + (r.get("coach_type") or "")
        days = (r.get("service_days") or "").upper()
        coaches = int(float(r["coach_count"])) if r.get("coach_count") else 12
        trains.append((
            n, r["train_id"], r["train_number"], r.get("train_code") or None, line, d, kind,
            15 if coaches == 15 else 12,
            int(r["service_type"] == "AC EMU"),
            int("SAT & SUN NON AC" in notes.upper() or "NON-AC ON SATURDAY" in notes.upper()
                or "RUNS AS NON-AC" in notes.upper() or "NON-AC (SAT" in notes.upper()),
            int("LADIES SPECIAL" in (r["service_type"] + notes).upper()),
            int("NOT ON SUN" in days or "NOT ON SAT, SUN" in days),
            int("NOT ON SAT" in days),
            int("HOLIDAY" in days),
            sid[origin], sid[dest],
        ))
        for seq, (s, t) in enumerate(times):
            stops.append((n, sid[s["station_id"]], t, None, seq))
            lines_at[s["station_id"]].add(line)

    for k, r in raw_st.items():
        lat, lng = float(r["latitude"]), float(r["longitude"])
        code = r["station_code"]
        name = DISPLAY_NAME.get(code, r["station_name"])
        served = sorted(lines_at[k]) or [r["primary"]]
        fob = FOB.get(code) or ("city", "middle", "far")[zlib.crc32(code.encode()) % 3]
        conn.execute(
            "INSERT INTO stations (id, code, name, line, km, lines, platforms, lat, lng, interchange, fob) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (sid[k], code, name, r["primary"], round(dist_city(lat, lng), 2), "; ".join(served),
             int(r["platform_count"]) if r.get("platform_count") else None, lat, lng,
             int(r["interchange"] or len(served) > 1), fob))

    conn.executemany(
        "INSERT INTO trains (id, ext_id, number, code, line, direction, fast_or_slow, coaches, ac, ac_weekdays_only, "
        "ladies_special, not_sun, not_sat, not_holiday, origin_id, destination_id) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", trains)
    conn.executemany(
        "INSERT INTO stops (train_id, station_id, scheduled_min, platform, sequence) VALUES (?,?,?,?,?)", stops)
    conn.commit()
    print(f"Built {DB_PATH.name}: {len(raw_st)} stations, {len(trains)} trains, {len(stops)} stops"
          + (f" ({skipped_bad} trains without usable times skipped)" if skipped_bad else "") + ".")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--fresh", action="store_true")
    build(p.parse_args().fresh)
