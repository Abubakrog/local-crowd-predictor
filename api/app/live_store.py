"""Holds the last 20 minutes of reports per train.

In-memory by default. Set REDIS_URL (e.g. Upstash) to share it between API instances.
"""
import json
import threading
import time
from collections import defaultdict

from .config import LIVE_WINDOW_SEC, REDIS_URL


class MemoryLiveStore:
    def __init__(self):
        self._data: dict[int, list[dict]] = defaultdict(list)
        self._lock = threading.Lock()

    def add(self, report: dict) -> None:
        with self._lock:
            self._data[report["train_id"]].append(report)

    def recent(self, train_id: int, now: float | None = None) -> list[dict]:
        now = now or time.time()
        cutoff = now - LIVE_WINDOW_SEC
        with self._lock:
            lst = [r for r in self._data.get(train_id, []) if r["ts"] >= cutoff]
            self._data[train_id] = lst
            return list(lst)

    def active_trains(self, now: float | None = None) -> dict[int, int]:
        now = now or time.time()
        cutoff = now - LIVE_WINDOW_SEC
        with self._lock:
            return {tid: n for tid, lst in self._data.items()
                    if (n := sum(1 for r in lst if r["ts"] >= cutoff))}

    def clear(self) -> None:
        with self._lock:
            self._data.clear()


class RedisLiveStore:
    def __init__(self, url: str):
        import redis  # optional dependency

        self.r = redis.Redis.from_url(url, decode_responses=True)

    def add(self, report: dict) -> None:
        key = f"live:{report['train_id']}"
        pipe = self.r.pipeline()
        pipe.zadd(key, {json.dumps(report): report["ts"]})
        pipe.zremrangebyscore(key, 0, report["ts"] - LIVE_WINDOW_SEC)
        pipe.expire(key, LIVE_WINDOW_SEC + 60)
        pipe.zadd("live:active", {str(report["train_id"]): report["ts"]})
        pipe.execute()

    def recent(self, train_id: int, now: float | None = None) -> list[dict]:
        now = now or time.time()
        raw = self.r.zrangebyscore(f"live:{train_id}", now - LIVE_WINDOW_SEC, "+inf")
        return [json.loads(x) for x in raw]

    def active_trains(self, now: float | None = None) -> dict[int, int]:
        now = now or time.time()
        ids = self.r.zrangebyscore("live:active", now - LIVE_WINDOW_SEC, "+inf")
        return {int(i): len(self.recent(int(i), now)) for i in ids}

    def clear(self) -> None:
        for key in self.r.scan_iter("live:*"):
            self.r.delete(key)


def make_store():
    if REDIS_URL:
        try:
            store = RedisLiveStore(REDIS_URL)
            store.r.ping()
            return store
        except Exception as e:  # fall back so the demo never dies on a network blip
            print(f"Redis unavailable ({e}); using in-memory live store")
    return MemoryLiveStore()
