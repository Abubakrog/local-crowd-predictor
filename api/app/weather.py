"""Is it raining in Mumbai right now? From Open-Meteo (free, no key), cached for 15 minutes.

Only the city's fixed coordinates are sent, never anything about the user.
"""
import os
import time

import httpx

LAT, LNG = 19.076, 72.8777  # central Mumbai
URL = os.environ.get("WEATHER_URL", "https://api.open-meteo.com/v1/forecast")
ENABLED = os.environ.get("AUTO_RAIN", "1") == "1"
CACHE_SEC = 15 * 60
RAIN_MM = 0.3  # mm in the last hour that counts as "raining" for crowd purposes


class Weather:
    def __init__(self):
        self._at = 0.0
        self._value: dict | None = None

    def current(self) -> dict | None:
        if not ENABLED:
            return None
        if self._value is not None and time.time() - self._at < CACHE_SEC:
            return self._value
        try:
            r = httpx.get(URL, params={"latitude": LAT, "longitude": LNG, "current": "precipitation,rain",
                                       "timezone": "Asia/Kolkata"}, timeout=4)
            r.raise_for_status()
            cur = r.json().get("current", {})
            mm = float(cur.get("precipitation") or cur.get("rain") or 0.0)
            self._value = {"raining": mm >= RAIN_MM, "precipitation_mm": mm, "observed": cur.get("time"),
                           "source": "Open-Meteo"}
        except (httpx.HTTPError, ValueError, TypeError):
            # Keep the last good answer for a while rather than flip-flopping.
            if self._value is None or time.time() - self._at > 3 * CACHE_SEC:
                self._value = None
        self._at = time.time()
        return self._value

    def raining(self) -> bool:
        v = self.current()
        return bool(v and v["raining"])
