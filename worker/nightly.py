"""Nightly job: retrain the model and write fresh baselines.

    python -m worker.nightly            # train + write baselines + tell the API to reload
    python -m worker.nightly --no-train # only rewrite baselines from the saved model

For every train, stop, section and day type the baseline is the model's prediction, pulled towards
the actual average of past reports where there are enough of them:
    baseline = (count * report_avg + K * model) / (count + K)
Schedule it with cron / Windows Task Scheduler / Render cron jobs.
"""
import argparse
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import joblib  # noqa: E402
import numpy as np  # noqa: E402

from api.app import rules  # noqa: E402
from api.app.config import MODEL_PATH  # noqa: E402
from api.app.db import apply_schema, connect  # noqa: E402
from api.app.timetable import Timetable  # noqa: E402
from ml.features import frame, row_features  # noqa: E402

K = 5
DAY_TYPES = {"weekday": 2, "weekend": 6, "holiday": 2}  # representative weekday number for each


def write_baselines(conn) -> int:
    tt = Timetable(conn)
    bundle = joblib.load(MODEL_PATH)
    model = bundle["model"]

    keys, feats = [], []
    for t in tt.trains.values():
        for idx in range(len(t.stops) - 1):
            sid = t.stops[idx].station_id
            for sec in rules.SECTIONS:
                for dt, wd in DAY_TYPES.items():
                    keys.append((t.id, sid, sec, dt))
                    feats.append(row_features(tt, t.id, sid, sec, wd, dt, 0))
    pred = np.clip(model.predict(frame(feats)), 1, 5)

    agg = {}
    for r in conn.execute(
            "SELECT train_id, station_id, section, day_type, level, coach_class, weight FROM reports "
            "WHERE rain = 0 AND weight >= 0.4"):
        k = (r[0], r[1], r[2], r[3])
        s = agg.setdefault(k, [0.0, 0])
        s[0] += rules.to_general(r[4], r[5])
        s[1] += 1

    rows = []
    for k, p in zip(keys, pred):
        total, n = agg.get(k, (0.0, 0))
        avg = (total + K * p) / (n + K)
        rows.append((*k, round(float(avg), 3), n))
    conn.execute("DELETE FROM baselines")
    conn.executemany(
        "INSERT INTO baselines (train_id, station_id, section, day_type, avg_level, sample_count) VALUES (?,?,?,?,?,?)",
        rows)
    conn.commit()
    return len(rows)


def notify_api(url: str) -> None:
    try:
        import httpx

        r = httpx.post(f"{url}/admin/reload", timeout=5)
        print(f"API reloaded: {r.json()}")
    except Exception as e:
        print(f"API not reachable at {url} ({e.__class__.__name__}); it will pick up baselines on next start.")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--no-train", action="store_true")
    p.add_argument("--api", default="http://127.0.0.1:8000")
    a = p.parse_args()
    conn = connect()
    apply_schema(conn)
    start = time.time()
    if not a.no_train:
        from ml.train import train

        train(conn)
    n = write_baselines(conn)
    print(f"Wrote {n} baselines in {time.time() - start:.1f}s")
    notify_api(a.api)


if __name__ == "__main__":
    main()
