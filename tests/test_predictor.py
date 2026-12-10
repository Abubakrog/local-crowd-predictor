"""Run from the project root: python -m pytest tests -q"""
import os
import tempfile
import time
from pathlib import Path

import pytest

TMP = Path(tempfile.mkdtemp()) / "test.sqlite3"
os.environ["CROWD_DB"] = str(TMP)
os.environ["RAILRADAR_API_KEY"] = ""  # never spend real API calls in tests
os.environ["AUTO_RAIN"] = "0"  # no weather calls in tests

from api.app import rules  # noqa: E402
from api.app.live_store import MemoryLiveStore  # noqa: E402
from api.app.predictor import Predictor  # noqa: E402
from api.app.timetable import Timetable  # noqa: E402
from db.build_db import build  # noqa: E402


@pytest.fixture(scope="module")
def setup():
    build(fresh=True)
    from api.app.db import connect

    tt = Timetable(connect(TMP))
    return tt, Predictor(tt, MemoryLiveStore())


def first_train(tt, frm, to, minute):
    t, a, _ = tt.departures(tt.station(frm).id, tt.station(to).id, minute, limit=1)[0]
    return t, a


def avg_level(tt, p, frm, to, minute, day="weekday"):
    found = tt.departures(tt.station(frm).id, tt.station(to).id, minute, limit=6, weekday=2)
    return sum(p.predict(t, a, day)["overall"] for t, a, _ in found) / len(found)


def test_peak_is_busier_than_midday(setup):
    tt, p = setup
    peak = avg_level(tt, p, "Andheri", "Churchgate", 8 * 60 + 30)
    midday = avg_level(tt, p, "Andheri", "Churchgate", 14 * 60)
    assert peak > midday + 0.8


def test_weekend_quieter(setup):
    tt, p = setup
    t, a = first_train(tt, "Borivali", "Churchgate", 9 * 60)
    assert p.predict(t, a, "weekend")["overall"] < p.predict(t, a, "weekday")["overall"]


def test_blend_weight_follows_formula(setup):
    tt, p = setup
    t, a = first_train(tt, "Andheri", "Churchgate", 13 * 60)
    now = time.time()
    reports = [{"user_id": f"u{i}", "train_id": t.id, "station_id": t.stops[a].station_id, "section": "middle",
                "coach_class": "general", "level": 5, "ts": now, "weight": 1.0} for i in range(3)]
    sec = p.predict(t, a, "weekday", now=now, reports=reports)["sections"]["middle"]
    n_eff = 3 + 0  # three same-section reports
    w = n_eff / (n_eff + 3)
    assert sec["live"] == pytest.approx(5.0)
    assert sec["level"] == pytest.approx(w * 5 + (1 - w) * sec["baseline"], abs=0.01)


def test_class_conversion_roundtrip():
    for lv in (1.0, 2.5, 4.0, 5.0):
        assert rules.to_general(rules.class_level(lv, "first"), "first") == pytest.approx(lv, abs=0.35)
    assert rules.class_level(4, "first") < rules.class_level(4, "ladies") < 4


def test_api_report_rules(setup):
    from fastapi.testclient import TestClient

    from api.app.main import app

    with TestClient(app) as c:
        trip = c.get("/trips", params={"from": "Andheri", "to": "Churchgate", "time": "08:30"}).json()["trips"][0]
        body = {"device_id": "tester-1", "train_id": trip["train"]["id"], "station_id": trip["station_id"],
                "section": "back", "level": 4}
        assert c.post("/reports", json=body).json()["accepted"]
        again = c.post("/reports", json=body)
        assert again.status_code == 429  # rate limit
        far = c.post("/reports", json={**body, "device_id": "tester-2", "lat": 18.5, "lng": 73.8})
        assert far.status_code == 422  # not near a station
        sug = c.get("/suggest", params={"from": "Andheri", "to": "Churchgate", "time": "08:30"}).json()
        assert sug["message"]


def test_real_timetable_loaded(setup):
    tt, _ = setup
    lines = {t.line for t in tt.trains.values()}
    assert lines == {"Western", "Central Main", "Harbour", "Trans-Harbour", "Port Line"}
    assert len(tt.trains) > 3000


def test_sunday_service_rules(setup):
    tt, _ = setup
    t = next(t for t in tt.trains.values() if t.not_sun)
    assert t.runs_on(2, False) and not t.runs_on(6, False)


def test_journey_with_change_and_board(setup):
    from fastapi.testclient import TestClient

    from api.app.main import app

    with TestClient(app) as c:
        d = c.get("/trips", params={"from": "Andheri", "to": "Thane", "time": "08:30"}).json()
        assert d["journeys"], "Andheri to Thane needs a change"
        j = d["journeys"][0]
        assert j["legs"][1]["depart_min"] >= j["legs"][0]["arrive_min"] + 3
        board = c.get("/stations/Dadar (CR)/board").json()
        assert board["rows"] and {"status", "crowd", "expected"} <= set(board["rows"][0])
        msg = c.get("/suggest", params={"from": "Thane", "to": "CSMT", "time": "08:40"}).json()["message"]
        assert "." not in msg.split("about")[-1].split("level")[0]  # whole levels only


def test_future_searches_skip_live_data(setup):
    from fastapi.testclient import TestClient

    from api.app.main import app

    with TestClient(app) as c:
        d = c.get("/trips", params={"from": "Borivali", "to": "Churchgate", "time": "08:30",
                                    "date": "2030-01-08"}).json()
        assert d["live"] is False and all(t["live"] is None for t in d["trips"])


def test_seat_fare_tips_disruptions_and_stats(setup):
    from fastapi.testclient import TestClient

    from api.app.main import app

    with TestClient(app) as c:
        q = {"from": "Borivali", "to": "Churchgate", "time": "08:30", "date": "2030-01-08", "rain": "false"}
        trip = c.get("/trips", params=q).json()["trips"][0]
        assert trip["seat"]["when"] in {"boarding", "after", "none"}
        assert 30 < trip["fare"]["km"] < 45 and trip["fare"]["uts_url"].startswith("https://")

        # Station tips: one vote per device, shown on trips ending there.
        r = c.post("/stations/Churchgate/tips", json={"device_id": "tester-tip", "key": "exit:up", "value": "front"})
        assert r.json()["summary"]["value"] == "front"
        assert c.post("/stations/Churchgate/tips", json={"device_id": "tester-tip", "key": "lift", "value": "maybe"}
                      ).status_code == 422
        trip = c.get("/trips", params=q).json()["trips"][0]
        assert trip["exit_tip"]["value"] == "front"

        # A block between Bandra and Andheri shows on that route and on the Andheri board.
        d = c.post("/admin/disruptions", json={"line": "Western", "from_station": "Bandra", "to_station": "Andheri",
                                               "starts_at": "2030-01-08T00:00", "ends_at": "2030-01-08T23:00",
                                               "message": "Test block"}).json()
        res = c.get("/trips", params=q).json()
        assert [x["id"] for x in res["disruptions"]] == [d["id"]]
        far = c.get("/trips", params={**q, "from": "Virar", "to": "Borivali"}).json()
        assert far["disruptions"] == []
        c.delete(f"/admin/disruptions/{d['id']}")

        stats = c.get("/users/tester/stats").json()
        assert {"streak_days", "week_reports", "helped_week", "month_rank"} <= set(stats)
        assert c.get("/leaderboard", params={"line": "Western"}).json()["line"] == "Western"
        pat = c.get("/pattern", params={"from": "Borivali", "to": "Churchgate"}).json()
        assert len(pat["rows"]) == 3 and len(pat["rows"][0]["levels"]) == len(pat["hours"])
        pos = c.get("/lines/Western/positions").json()
        assert pos["stations"] and all(0 <= t["x"] <= len(pos["stations"]) for t in pos["trains"])
