"""Demo helper: act as "a second phone" and send crowd reports to the running API.

    python -m scripts.simulate_reports --from Andheri --to Churchgate --time 08:30 --level 5 --count 3
    python -m scripts.simulate_reports --from Andheri --to Churchgate --time 08:30 --pick 2 --section back --level 1

Picks the Nth train from the trip search, then posts `count` reports from different devices standing
at the boarding station.
"""
import argparse
import random
import uuid

import httpx


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--api", default="http://127.0.0.1:8000")
    p.add_argument("--from", dest="frm", default="Andheri")
    p.add_argument("--to", default="Churchgate")
    p.add_argument("--time", default=None, help="HH:MM, default now")
    p.add_argument("--pick", type=int, default=1, help="which train in the list (1 = first)")
    p.add_argument("--section", default="middle", choices=["front", "middle", "back", "all"])
    p.add_argument("--level", type=int, default=5)
    p.add_argument("--count", type=int, default=3)
    a = p.parse_args()

    params = {"from": a.frm, "to": a.to, "limit": max(a.pick, 3)}
    if a.time:
        params["time"] = a.time
    trips = httpx.get(f"{a.api}/trips", params=params, timeout=10).json()["trips"]
    trip = trips[a.pick - 1]
    station = next(s for s in httpx.get(f"{a.api}/stations").json() if s["name"] == trip["from"])
    t = trip["train"]
    print(f"Reporting the {trip['depart']} {t['destination']} {t['kind']} at {trip['from']}: "
          f"now {trip['prediction']['overall']}")
    sections = ["front", "middle", "back"] if a.section == "all" else [a.section]
    for i in range(a.count):
        body = {
            "device_id": f"demo-{uuid.uuid4().hex[:10]}",
            "train_id": t["id"],
            "station_id": trip["station_id"],
            "section": sections[i % len(sections)],
            "level": a.level,
            "lat": station["lat"] + random.uniform(-0.002, 0.002),
            "lng": station["lng"] + random.uniform(-0.002, 0.002),
        }
        r = httpx.post(f"{a.api}/reports", json=body, timeout=10).json()
        if r.get("accepted"):
            print(f"  report {i + 1}: {body['section']} = {a.level} -> overall now {r['prediction']['overall']}")
        else:
            print(f"  report {i + 1} rejected: {r.get('detail')}")


if __name__ == "__main__":
    main()
