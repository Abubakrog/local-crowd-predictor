"""Feature building shared by training (ml/train.py) and the nightly baseline job (worker/nightly.py)."""
import pandas as pd

from api.app import rules

from api.app.timetable import Timetable

SECTION_CODE = {"front": 0, "middle": 1, "back": 2}
LINE_CODE = {"Western": 0, "Central Main": 1, "Harbour": 2, "Trans-Harbour": 3, "Port Line": 4}
FEATURES = [
    "line", "hour", "weekday", "is_weekend", "is_holiday", "station_id", "station_km", "direction_up", "fast",
    "section", "ac", "coaches", "rain", "stop_frac", "origin_km", "dest_km", "rule_level",
]
CATEGORICAL = ["line", "station_id", "section"]


def row_features(tt: Timetable, train_id: int, station_id: int, section: str, weekday: int,
                 day_type: str, rain: int) -> dict:
    t = tt.trains[train_id]
    idx = t.index[station_id]
    return {
        "line": LINE_CODE.get(t.line, 9),
        "hour": (t.stops[idx].minute % 1440) / 60,
        "weekday": weekday,
        "is_weekend": int(day_type == "weekend"),
        "is_holiday": int(day_type == "holiday"),
        "station_id": station_id,
        "station_km": tt.stations[station_id].km,
        "direction_up": int(t.direction == "up"),
        "fast": int(t.kind == "fast"),
        "section": SECTION_CODE[section],
        "ac": int(t.ac and (day_type == "weekday" or not t.ac_weekdays_only)),
        "coaches": t.coaches,
        "rain": rain,
        "stop_frac": idx / max(1, len(t.stops) - 1),
        "origin_km": tt.stations[t.origin_id].km,
        "dest_km": tt.stations[t.destination_id].km,
        # the rule model's estimate, so the ML model learns corrections on top of it
        "rule_level": rules.rule_level(tt, t, idx, section, day_type),
    }


def frame(rows: list[dict]) -> pd.DataFrame:
    df = pd.DataFrame(rows, columns=FEATURES)
    for c in CATEGORICAL:
        df[c] = df[c].astype("category")
    return df
