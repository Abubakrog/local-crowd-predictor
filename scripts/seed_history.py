"""Seed realistic past crowd reports so the ML model has something to learn from (cold-start fallback).

    python -m scripts.seed_history --days 42

The fake history follows the rule model plus things the rules can't know, which the ML model has to
discover from data: some trains are always worse or better than the rules say, Dadar and Andheri are
busier than their weights suggest, rain adds crowding, and a few spammers submit random levels.
"""
import argparse
import random
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from api.app import rules  # noqa: E402
from api.app.clock import day_type, is_holiday  # noqa: E402
from api.app.config import IST  # noqa: E402
from api.app.db import apply_schema, connect  # noqa: E402
from api.app.timetable import Timetable  # noqa: E402

STATION_QUIRK = {"DDR": 0.35, "DR": 0.35, "ADH": 0.3, "BA": 0.15, "PL": 0.2, "MMCT": -0.15, "TNA": 0.3,
                 "CLA": 0.25, "GC": 0.2, "DI": 0.25, "VSH": 0.15}


def train_quirk(train_id: int) -> float:
    r = random.Random(train_id * 7919).random()
    if r < 0.08:
        return 0.7   # the notorious ones
    if r < 0.14:
        return -0.5  # the "secret" emptier ones
    return 0.0


def main(days: int, per_day: int, seed: int) -> None:
    random.seed(seed)
    conn = connect()
    apply_schema(conn)
    tt = Timetable(conn)
    conn.execute("DELETE FROM reports WHERE source = 'seed'")
    conn.execute("DELETE FROM users WHERE id LIKE 'seed-%'")

    users = [(f"seed-{i:04d}", 0.2 if i % 20 == 0 else round(random.uniform(0.5, 0.95), 2)) for i in range(300)]
    conn.executemany("INSERT INTO users (id, trust_score, report_count, created_at) VALUES (?,?,0,?)",
                     [(u, t, time.time()) for u, t in users])

    trains = list(tt.trains.values())
    today = datetime.now(IST).date()
    rows = []
    for back in range(days, 0, -1):
        d = today - timedelta(days=back)
        dt = day_type(d)
        running = [t for t in trains if t.runs_on(d.weekday(), is_holiday(d))]
        rain = random.random() < 0.12
        midnight = datetime(d.year, d.month, d.day, tzinfo=IST).timestamp()
        made = 0
        while made < per_day:
            t = random.choice(running)
            idx = random.randrange(len(t.stops) - 1)
            minute = t.stops[idx].minute
            busy = rules.demand(minute, t.direction, dt)
            if random.random() > min(1.0, busy):  # people report more when trains are busy
                continue
            section = random.choice(rules.SECTIONS)
            code = tt.stations[t.stops[idx].station_id].code
            truth = (rules.rule_level(tt, t, idx, section, dt) + train_quirk(t.id)
                     + STATION_QUIRK.get(code, 0.0) * min(1.0, busy) + (rules.RAIN_BUMP if rain else 0.0))
            uid, trust = random.choice(users)
            if trust == 0.2:
                level = random.randint(1, 5)  # spammer
            else:
                cls = random.choices(["general", "ladies", "first"], [0.7, 0.2, 0.1])[0]
                level = round(rules.class_level(rules.clamp(truth + random.gauss(0, 0.5)), cls))
                level = int(min(5, max(1, level)))
            if trust == 0.2:
                cls = "general"
            ts = midnight + minute * 60 + random.uniform(-300, 300)
            rows.append((uid, t.id, t.stops[idx].station_id, section, cls, level, ts, dt, int(rain), trust))
            made += 1

    conn.executemany(
        "INSERT INTO reports (user_id, train_id, station_id, section, coach_class, level, created_at, day_type, rain, "
        "weight, source) VALUES (?,?,?,?,?,?,?,?,?,?, 'seed')", rows)
    conn.execute("UPDATE users SET report_count = (SELECT COUNT(*) FROM reports r WHERE r.user_id = users.id) "
                 "WHERE id LIKE 'seed-%'")
    conn.commit()
    print(f"Seeded {len(rows)} historical reports over {days} days from {len(users)} users.")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--days", type=int, default=42)
    p.add_argument("--per-day", type=int, default=3000)
    p.add_argument("--seed", type=int, default=7)
    a = p.parse_args()
    main(a.days, a.per_day, a.seed)
