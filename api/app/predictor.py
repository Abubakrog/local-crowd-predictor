"""crowd = w * live + (1 - w) * baseline,  w = n / (n + 3)

baseline: nightly table (ML model blended with past reports) when present, rules otherwise.
live:     trust- and recency-weighted average of the last 20 minutes of reports for this train.
          A report made at another station or for another section is carried over by the
          difference in baselines, so a report at Borivali also informs the prediction at Andheri.
"""
import sqlite3
import time

from . import rules
from .config import BLEND_K, RECENCY_HALF_LIFE_SEC
from .live_store import MemoryLiveStore
from .timetable import Timetable, Train

SECTIONS = rules.SECTIONS
OTHER_SECTION_WEIGHT = 0.35


class Predictor:
    def __init__(self, tt: Timetable, live: MemoryLiveStore):
        self.tt = tt
        self.live = live
        self.baselines: dict[tuple, float] = {}
        self.baseline_source = "rules"
        for t in tt.trains.values():
            t.load = rules.compute_load(tt, t)

    def load_baselines(self, conn: sqlite3.Connection) -> None:
        rows = conn.execute("SELECT train_id, station_id, section, day_type, avg_level FROM baselines").fetchall()
        self.baselines = {(r[0], r[1], r[2], r[3]): r[4] for r in rows}
        self.baseline_source = "model" if self.baselines else "rules"

    def baseline(self, t: Train, idx: int, section: str, day_type: str) -> float:
        key = (t.id, t.stops[idx].station_id, section, day_type)
        v = self.baselines.get(key)
        if v is None:
            v = rules.rule_level(self.tt, t, idx, section, day_type)
        return v

    def predict(self, t: Train, idx: int, day_type: str, rain: bool = False,
                now: float | None = None, reports: list[dict] | None = None) -> dict:
        now = now or time.time()
        if reports is None:
            reports = self.live.recent(t.id, now)
        rain_bump = rules.RAIN_BUMP if rain else 0.0
        base = {s: self.baseline(t, idx, s, day_type) + rain_bump for s in SECTIONS}

        sections = {}
        total_n = 0
        for sec in SECTIONS:
            num = den = n_eff = 0.0
            n_direct = 0
            for r in reports:
                ridx = t.index.get(r["station_id"])
                if ridx is None:
                    continue
                general = rules.to_general(r["level"], r.get("coach_class", "general"))
                shift = base[sec] - (self.baseline(t, ridx, r["section"], day_type) + rain_bump)
                same = r["section"] == sec
                mult = 1.0 if same else OTHER_SECTION_WEIGHT
                recency = 0.5 ** (max(0.0, now - r["ts"]) / RECENCY_HALF_LIFE_SEC)
                wt = r.get("weight", 1.0) * recency * mult
                num += wt * rules.clamp(general + shift)
                den += wt
                n_eff += mult
                n_direct += same
            if den > 0:
                live = num / den
                w = n_eff / (n_eff + BLEND_K)
                level = w * live + (1 - w) * base[sec]
            else:
                live, w, level = None, 0.0, base[sec]
            level = rules.clamp(level)
            total_n += n_direct
            sections[sec] = {
                "level": round(level, 2),
                "general": round(level, 2),
                "ladies": round(rules.class_level(level, "ladies"), 2),
                "first": round(rules.class_level(level, "first"), 2),
                "baseline": round(rules.clamp(base[sec]), 2),
                "live": round(live, 2) if live is not None else None,
                "live_weight": round(w, 2),
                "reports": n_direct,
            }

        overall = sum(s["level"] for s in sections.values()) / 3
        base_overall = sum(s["baseline"] for s in sections.values()) / 3
        best = min(SECTIONS, key=lambda s: sections[s]["level"])
        if total_n >= 3:
            confidence = "live"
        elif total_n >= 1:
            confidence = "some reports"
        else:
            confidence = "estimate"
        return {
            "overall": round(overall, 2),
            "baseline_overall": round(base_overall, 2),
            "sections": sections,
            "best_section": best,
            "reports": total_n,
            "confidence": confidence,
            "source": self.baseline_source,
        }

    def journey(self, t: Train, a: int, b: int, day_type: str, rain: bool, now: float | None = None) -> list[dict]:
        """Overall level at each stop from boarding to the stop before getting off."""
        now = now or time.time()
        reports = self.live.recent(t.id, now)
        out = []
        for i in range(a, b):
            p = self.predict(t, i, day_type, rain, now, reports)
            st = self.tt.stations[t.stops[i].station_id]
            out.append({"station": st.name, "code": st.code, "minute": t.stops[i].minute, "level": p["overall"]})
        return out
