"""Optional live data from RailRadar (railradar.in), a third-party API built on passengers' GPS.

Off unless RAILRADAR_API_KEY is set. The free plan allows only a few hundred calls a month, so:
  - one call fetches a whole station board (GET /v1/stations/{code}/live),
  - answers are cached per station (RAILRADAR_CACHE_SEC, default 120 s),
  - calls are counted per month in the api_usage table and stop at RAILRADAR_MONTHLY_LIMIT (default 450).
If anything fails, the app quietly falls back to the timetable and commuter delay reports.

RailRadar's docs don't show sample data for Mumbai locals, so check its coverage with your key
(GET /admin/railradar/test?station=ADH) before relying on it.
"""
import os
import threading
import time
from datetime import datetime

from .clock import now_ist
from .db import get_conn

BASE = os.environ.get("RAILRADAR_BASE", "https://api.railradar.in")
CODE_MAP: dict[str, str] = {}  # our station code -> RailRadar's, where they differ


def _minute(iso: str | None) -> int | None:
    if not iso:
        return None
    try:
        t = datetime.fromisoformat(iso)
        return t.hour * 60 + t.minute
    except ValueError:
        return None


class RailRadar:
    def __init__(self):
        self.key = os.environ.get("RAILRADAR_API_KEY", "").strip()
        self.limit = int(os.environ.get("RAILRADAR_MONTHLY_LIMIT", "450"))
        self.cache_sec = int(os.environ.get("RAILRADAR_CACHE_SEC", "180"))
        self._cache: dict[str, tuple[float, dict | None]] = {}
        self._lock = threading.Lock()
        self.last_error: str | None = None
        self.remaining: int | None = None   # from RailRadar's own X-RateLimit-Remaining-Month header
        self.reserve = int(os.environ.get("RAILRADAR_RESERVE", "50"))

    @property
    def enabled(self) -> bool:
        return bool(self.key)

    def _month(self) -> str:
        return now_ist().strftime("%Y-%m")

    def calls_this_month(self) -> int:
        row = get_conn().execute("SELECT calls FROM api_usage WHERE provider='railradar' AND month=?",
                                 (self._month(),)).fetchone()
        return row[0] if row else 0

    def _count_call(self) -> None:
        conn = get_conn()
        conn.execute("INSERT INTO api_usage (provider, month, calls) VALUES ('railradar', ?, 1) "
                      "ON CONFLICT(provider, month) DO UPDATE SET calls = calls + 1", (self._month(),))
        conn.commit()

    def station_board(self, code: str) -> dict[str, list[dict]] | None:
        """train number -> list of {sched, expected_min, delay, status, platform}. None if unavailable."""
        if not self.enabled:
            return None
        with self._lock:
            hit = self._cache.get(code)
            if hit and time.time() - hit[0] < self.cache_sec:
                return hit[1]
            if self.calls_this_month() >= self.limit or (self.remaining is not None and self.remaining <= self.reserve):
                self.last_error = "Monthly call budget used up; showing the timetable until it resets"
                return hit[1] if hit else None
            data = self._fetch(code)
            self._cache[code] = (time.time(), data)
            return data

    def _fetch(self, code: str) -> dict[str, list[dict]] | None:
        import httpx

        rr_code = CODE_MAP.get(code, code)
        try:
            self._count_call()
            r = httpx.get(f"{BASE}/v1/stations/{rr_code}/live", params={"hours": 2},
                          headers={"Authorization": f"Bearer {self.key}"}, timeout=6)
            rem = r.headers.get("x-ratelimit-remaining-month")
            if rem is not None and rem.isdigit():
                self.remaining = int(rem)
            if r.status_code != 200:
                self.last_error = f"HTTP {r.status_code}: {r.text[:120]}"
                return None
            body = r.json()
        except Exception as e:  # network, JSON, anything: fall back to the timetable
            self.last_error = f"{e.__class__.__name__}: {e}"
            return None
        self.last_error = None
        out: dict[str, list[dict]] = {}
        for item in (body.get("data") or {}).get("trains") or []:
            train, stop, live = item.get("train") or {}, item.get("stop") or {}, item.get("live") or {}
            number = str(train.get("number", "")).strip()
            sched = stop.get("departure") or stop.get("arrival")
            if not number or not sched:
                continue
            h, m = sched.split(":")[:2]
            out.setdefault(number, []).append({
                "number": number,
                "name": train.get("name"),
                "source_code": train.get("source"),
                "destination_code": train.get("destination"),
                "sched_min": int(h) * 60 + int(m),
                "expected_min": _minute(live.get("expectedDepartureTime") or live.get("expectedArrivalTime")),
                "departed_min": _minute(live.get("departedAt")),
                "delay": live.get("delayMinutes"),
                "status": live.get("type"),  # scheduled | not-started | upcoming | at-station | departed | cancelled
                "platform": stop.get("platform"),
                "terminates": stop.get("departure") is None,
            })
        return out

    def cached_delays(self) -> dict[str, int]:
        """Delays by train number from boards already fetched and still fresh. Never calls the API."""
        out: dict[str, int] = {}
        for ts, data in list(self._cache.values()):
            if not data or time.time() - ts > self.cache_sec:
                continue
            for number, items in data.items():
                for x in items:
                    if x.get("delay") is not None and x.get("status") not in ("departed", "scheduled"):
                        out[number] = int(x["delay"])
        return out

    def status(self) -> dict:
        return {"enabled": self.enabled, "calls_this_month": self.calls_this_month() if self.enabled else 0,
                "monthly_limit": self.limit, "remaining_at_railradar": self.remaining,
                "cache_seconds": self.cache_sec, "last_error": self.last_error}
