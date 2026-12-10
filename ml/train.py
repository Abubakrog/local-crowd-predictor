"""Version 2 of the prediction: learn crowd levels from stored reports.

    python -m ml.train

Trains LightGBM (falls back to scikit-learn's HistGradientBoosting if LightGBM isn't installed) on
hour, weekday, station, direction, fast/slow, section, rain, holiday and a few train attributes.
Holds out the most recent 7 days and reports mean absolute error against the rule-based baseline.
"""
import sys
import time
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import joblib  # noqa: E402
import numpy as np  # noqa: E402

from api.app import rules  # noqa: E402
from api.app.config import IST, MODEL_PATH  # noqa: E402
from api.app.db import apply_schema, connect  # noqa: E402
from api.app.timetable import Timetable  # noqa: E402
from ml.features import FEATURES, frame, row_features  # noqa: E402


def make_model():
    try:
        import lightgbm as lgb

        return "lightgbm", lgb.LGBMRegressor(
            n_estimators=300, learning_rate=0.05, num_leaves=31, min_child_samples=60,
            subsample=0.9, subsample_freq=1, colsample_bytree=0.9, verbose=-1)
    except ImportError:
        from sklearn.ensemble import HistGradientBoostingRegressor

        return "sklearn-hgb", HistGradientBoostingRegressor(max_iter=400, learning_rate=0.05,
                                                            categorical_features="from_dtype")


def load_dataset(conn, tt: Timetable):
    rows = conn.execute(
        "SELECT train_id, station_id, section, coach_class, level, created_at, day_type, rain, weight FROM reports"
    ).fetchall()
    X, y, w, ts, rule = [], [], [], [], []
    for r in rows:
        t = tt.trains.get(r["train_id"])
        if t is None or r["station_id"] not in t.index:
            continue
        weekday = datetime.fromtimestamp(r["created_at"], IST).weekday()
        X.append(row_features(tt, r["train_id"], r["station_id"], r["section"], weekday, r["day_type"], r["rain"]))
        y.append(rules.to_general(r["level"], r["coach_class"]))  # learn on the general-coach scale
        w.append(r["weight"])
        ts.append(r["created_at"])
        rule.append(rules.rule_level(tt, t, t.index[r["station_id"]], r["section"], r["day_type"])
                    + (rules.RAIN_BUMP if r["rain"] else 0))
    return frame(X), np.array(y), np.array(w), np.array(ts), np.array(rule)


def train(conn=None, verbose=True) -> dict:
    conn = conn or connect()
    apply_schema(conn)
    tt = Timetable(conn)
    X, y, w, ts, rule = load_dataset(conn, tt)
    if len(y) < 500:
        raise SystemExit(f"Only {len(y)} reports; run `python -m scripts.seed_history` first or collect more.")

    cutoff = ts.max() - 7 * 86400
    tr, te = ts < cutoff, ts >= cutoff
    name, model = make_model()
    model.fit(X[tr], y[tr], sample_weight=w[tr])
    pred = np.clip(model.predict(X[te]), 1, 5)
    # Judge both on trusted reports only, as the live blend does.
    trusted = w[te] >= 0.4
    mae_model = float(np.average(np.abs(pred - y[te])[trusted]))
    mae_rules = float(np.average(np.abs(rule[te] - y[te])[trusted]))

    # Refit on everything for production use.
    name, model = make_model()
    model.fit(X, y, sample_weight=w)
    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump({"model": model, "name": name, "features": FEATURES, "trained_at": time.time()}, MODEL_PATH)

    conn.execute(
        "INSERT INTO model_runs (created_at, model, train_rows, mae_model, mae_rules, notes) VALUES (?,?,?,?,?,?)",
        (time.time(), name, int(len(y)), mae_model, mae_rules, f"holdout: last 7 days, {int(te.sum())} rows"))
    conn.commit()
    out = {"model": name, "rows": int(len(y)), "mae_model": round(mae_model, 3), "mae_rules": round(mae_rules, 3)}
    if verbose:
        print(f"{name}: trained on {len(y)} reports. Holdout MAE {mae_model:.3f} (rules: {mae_rules:.3f}). "
              f"Saved {MODEL_PATH.name}")
    return out


if __name__ == "__main__":
    train()
