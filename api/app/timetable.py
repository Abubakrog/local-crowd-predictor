"""In-memory copy of the timetable: small enough to keep whole, and much faster to search."""
import bisect
import sqlite3
from collections import defaultdict, deque
from dataclasses import dataclass, field

from .line_data import COACH_LAYOUT_12, COACH_LAYOUT_15, LINE_SHORT, SHORT_NAME, WALK_LINKS, WEIGHTS, default_weights


@dataclass
class Station:
    id: int
    code: str
    name: str
    line: str
    lines: list[str]
    km: float  # distance from the nearest city terminus
    lat: float
    lng: float
    platforms: int | None
    interchange: bool
    fob: str
    res: float
    biz: float


@dataclass
class Stop:
    station_id: int
    minute: int
    platform: str | None
    seq: int


@dataclass
class Train:
    id: int
    ext_id: str
    number: str
    code: str | None
    line: str
    direction: str
    kind: str
    coaches: int
    ac: bool
    ac_weekdays_only: bool
    ladies_special: bool
    not_sun: bool
    not_sat: bool
    not_holiday: bool
    origin_id: int
    destination_id: int
    stops: list[Stop] = field(default_factory=list)
    index: dict[int, int] = field(default_factory=dict)  # station_id -> position in stops (first visit)
    load: list[float] = field(default_factory=list)       # filled by rules.compute_load

    @property
    def layout(self) -> list[str]:
        return COACH_LAYOUT_15 if self.coaches == 15 else COACH_LAYOUT_12

    def runs_on(self, weekday: int, holiday: bool) -> bool:
        if self.not_sun and weekday == 6:
            return False
        if self.not_sat and weekday == 5:
            return False
        if self.not_holiday and holiday:
            return False
        return True

    def is_ac_on(self, weekday: int, holiday: bool) -> bool:
        return self.ac and not (self.ac_weekdays_only and (weekday >= 5 or holiday))


class Timetable:
    def __init__(self, conn: sqlite3.Connection):
        self.stations: dict[int, Station] = {}
        self.by_code: dict[str, Station] = {}
        for r in conn.execute("SELECT * FROM stations ORDER BY km"):
            res, biz = WEIGHTS.get(r["code"]) or default_weights(r["km"])
            s = Station(r["id"], r["code"], r["name"], r["line"], [x for x in r["lines"].split("; ") if x],
                        r["km"], r["lat"], r["lng"], r["platforms"], bool(r["interchange"]), r["fob"], res, biz)
            self.stations[s.id] = s
            self.by_code[s.code] = s

        self.trains: dict[int, Train] = {}
        for r in conn.execute("SELECT * FROM trains"):
            self.trains[r["id"]] = Train(
                r["id"], r["ext_id"], r["number"], r["code"], r["line"], r["direction"], r["fast_or_slow"],
                r["coaches"], bool(r["ac"]), bool(r["ac_weekdays_only"]), bool(r["ladies_special"]),
                bool(r["not_sun"]), bool(r["not_sat"]), bool(r["not_holiday"]), r["origin_id"], r["destination_id"])

        self._at: dict[int, list[tuple[int, int]]] = {sid: [] for sid in self.stations}
        for r in conn.execute("SELECT * FROM stops ORDER BY train_id, sequence"):
            t = self.trains[r["train_id"]]
            t.index.setdefault(r["station_id"], len(t.stops))
            t.stops.append(Stop(r["station_id"], r["scheduled_min"], r["platform"], r["sequence"]))
            self._at[r["station_id"]].append((r["scheduled_min"], r["train_id"]))
        for lst in self._at.values():
            lst.sort()

        self._build_graph()
        self.walks: dict[int, list[tuple[int, int]]] = defaultdict(list)
        for a, b, mins in WALK_LINKS:
            if a in self.by_code and b in self.by_code:
                ia, ib = self.by_code[a].id, self.by_code[b].id
                self.walks[ia].append((ib, mins))
                self.walks[ib].append((ia, mins))

    # ---- network shape ----

    def _build_graph(self):
        """Track adjacency from all-stations trains, used to find which stations a fast train skips."""
        self.adj: dict[int, set[int]] = defaultdict(set)
        for t in self.trains.values():
            if t.kind != "slow":
                continue
            for a, b in zip(t.stops, t.stops[1:]):
                if a.station_id != b.station_id:
                    self.adj[a.station_id].add(b.station_id)
                    self.adj[b.station_id].add(a.station_id)
        # what you can reach without changing: station -> stations served later by some train
        self.reach: dict[int, set[int]] = defaultdict(set)
        for t in self.trains.values():
            ids = [s.station_id for s in t.stops]
            for i, a in enumerate(ids):
                self.reach[a].update(ids[i + 1:])
        self._between_cache: dict[tuple[int, int], list[int]] = {}

    def between(self, a: int, b: int) -> list[int]:
        """Stations a slow train would call at between a and b (empty if adjacent or unknown)."""
        key = (a, b)
        if key in self._between_cache:
            return self._between_cache[key]
        prev = {a: None}
        q = deque([a])
        while q:
            x = q.popleft()
            if x == b:
                break
            for y in self.adj.get(x, ()):
                if y not in prev:
                    prev[y] = x
                    q.append(y)
        path = []
        if b in prev:
            x = prev[b]
            while x is not None and x != a:
                path.append(x)
                x = prev[x]
        path.reverse()
        self._between_cache[key] = path
        return path

    def line_order(self, line: str, direction: str = "down") -> list[int]:
        """Stations of a line in running order: the longest slow train's route, plus any branch."""
        cands = sorted((t for t in self.trains.values() if t.line == line and t.direction == direction),
                       key=lambda t: (t.kind != "slow", -len(t.stops)))
        order: list[int] = []
        seen: set[int] = set()
        for t in cands:
            new = [s.station_id for s in t.stops if s.station_id not in seen]
            if not order:
                order, seen = new, set(new)
            elif len(new) >= 3:  # a branch (e.g. Kasara vs Khopoli)
                order += new
                seen.update(new)
        return order

    # ---- search ----

    def station(self, key: str | int) -> Station | None:
        if isinstance(key, int) or (isinstance(key, str) and key.isdigit()):
            return self.stations.get(int(key))
        key = key.strip()
        s = self.by_code.get(key.upper())
        if s:
            return s
        low = key.lower()
        for s in self.stations.values():
            if s.name.lower() == low:
                return s
        for s in self.stations.values():
            if s.name.lower().startswith(low):
                return s
        return None

    def departures(self, from_id: int, to_id: int, after: int, before: int | None = None,
                   kind: str = "all", limit: int = 10, weekday: int = 0, holiday: bool = False):
        """Trains calling at from_id then to_id, leaving at or after `after` (minutes), running that day."""
        out = []
        lst = self._at.get(from_id, [])
        i = bisect.bisect_left(lst, (after, -1))
        for minute, tid in lst[i:]:
            if before is not None and minute > before:
                break
            t = self.trains[tid]
            if kind != "all" and t.kind != kind:
                continue
            if not t.runs_on(weekday, holiday):
                continue
            a = next((k for k, s in enumerate(t.stops) if s.station_id == from_id and s.minute == minute), None)
            b = next((k for k in range(a + 1, len(t.stops)) if t.stops[k].station_id == to_id), None) \
                if a is not None else None
            if b is None:
                continue
            out.append((t, a, b))
            if len(out) >= limit:
                break
        return out

    def calls_at(self, station_id: int, start: int, end: int, weekday: int, holiday: bool):
        """Every (train, stop index) at a station between two times, for the live board."""
        lst = self._at.get(station_id, [])
        i = bisect.bisect_left(lst, (start, -1))
        out = []
        for minute, tid in lst[i:]:
            if minute > end:
                break
            t = self.trains[tid]
            if not t.runs_on(weekday, holiday):
                continue
            idx = next(k for k, s in enumerate(t.stops) if s.station_id == station_id and s.minute == minute)
            out.append((t, idx))
        return out

    def label(self, t: Train) -> dict:
        dest = self.stations[t.destination_id]
        origin = self.stations[t.origin_id]
        return {
            "id": t.id,
            "number": t.number,
            "code": t.code,
            "line": t.line,
            "line_short": LINE_SHORT.get(t.line, t.line),
            "direction": t.direction,
            "kind": t.kind,
            "coaches": t.coaches,
            "ac": t.ac,
            "ladies_special": t.ladies_special,
            "origin": origin.name,
            "destination": dest.name,
            "destination_code": SHORT_NAME.get(dest.code, dest.name.upper()),
        }
