# RailEase: Local Train Crowd Predictor

How packed is your next Mumbai local? Enter where you're starting, where you're going and when. RailEase lists the next trains with a crowd level from 1 to 5 (1 = empty, 5 = can't board) for the front, middle and back of each train, and for the general, ladies and first-class coaches. Live reports from commuters keep the predictions up to date.

Covers the whole suburban network on the **real timetable**: Western (Churchgate to Dahanu Road), Central Main (CSMT to Kasara and Khopoli), Harbour, Trans-Harbour and the Port line. That's 3,120 trains and 124 stations.

Crowd levels are always shown as whole numbers from 1 to 5. The model works with decimals internally, so "2" means "rounds to 2".

## Run it

Needs Python 3.10+ and Node 20+.

```powershell
.\setup.ps1    # once: packages, timetable, seeded history, trained model
.\start.ps1    # API on :8000, app on :3000
```

Open http://localhost:3000. To try it on a phone, connect it to the same Wi-Fi and open `http://<laptop-ip>:3000`. The app proxies `/api/*` to FastAPI, so the phone only needs that one address. The API docs are at http://localhost:8000/docs.

## Features

From the plan:

1. **Trip search.** From/to station and a time. Shows fast or slow, platform, journey time and a crowd badge for each train.
2. **Coach-section prediction.** Levels for the front, middle and back, plus general, ladies and first class.
3. **5-second crowd report.** Pick your section and coach, then tap a level from 1 to 5.
4. **Best time to leave.** For example: "Leave 13 min later on the 8:46 slow: about 1.5 levels less crowded." There is also an **Arrive by** mode that finds the least crowded train that still gets you there on time.
5. **Trust and anti-spam.** Reports only count within 1.5 km of a station on that train's route. Each device can report a train once every 3 minutes and send at most 12 reports an hour. Reports that agree with other commuters raise the reporter's trust score and weight, and reports that disagree lower it.

Added on top:

- **Real timetable for all lines.** Weekday, Sunday and holiday services are filtered correctly, and AC locals that run as non-AC at weekends are marked.
- **Journeys with one change.** For example, Andheri to Thane changes at Dadar, including the 6-minute walk from the WR to the CR platforms. Other changes happen at Kurla, Thane, Vashi or Bandra.
- **Live board.** For each station it shows what's due, at the platform, or just gone ("Due in 3 min · Near Jogeshwari"), with the crowd level for every train. Delays come from RailRadar when a key is set, and otherwise from commuters who tap "Running late?" when reporting.
- **Heatmaps for every line.**

- **Live updates.** When anyone reports, open screens refresh within a second over server-sent events, and the affected train card flashes. If the stream drops, the app falls back to polling.
- **Coach map.** Shows the whole rake coach by coach, coloured by crowd, with ladies and first-class coaches marked, so you know where to stand on the platform.
- **Journey profile.** Shows the crowd at each stop until you get off, and where it peaks.
- **Reports carry over.** A report at Borivali also updates the same train's prediction at Andheri, adjusted by the difference in usual crowding between the two stations. A report about one section also nudges the other two, at a lower weight.
- **Your usual train.** Star a train. If it's unusually packed today, you get a banner and a browser notification.
- **Rain toggle.** Monsoon days add crowding.
- **Line heatmap.** Every station by every hour, in either direction, for weekdays, weekends or holidays.
- **AC locals and 15-car rakes** are modelled: AC trains are emptier and 15-car trains have more room.
- **Installable PWA** that works offline: the app shell and your last results are cached. Long-press the home-screen icon for shortcuts: **Report crowd on my usual train** (opens the report sheet straight away), Live board and Line map.
- **Seat finder.** For each trip: "Seats usually free up at Mumbai Central, about 37 min in · try the back", worked out from the crowd level at each stop.
- **Exit tips.** Which part of the train (front, middle or back) stops nearest the exit at your destination. These are commuter votes, one per device, added under **Station tips** on the Live tab. They start empty: nothing is made up.
- **Accessibility info.** Commuters can also say whether a station has a lift or an escalator, and where the coach for people with disabilities stops on each line.
- **Mega blocks and alerts.** Admins add blocks, cancellations or waterlogging for a stretch of line. They show as banners on trips and boards that pass through it. Trains RailRadar reports as cancelled are hidden, with a note saying how many.
- **Automatic rain mode.** If you don't set rain yourself, searches about "now" check current rainfall in Mumbai from Open-Meteo (cached 15 minutes; 0.3 mm or more counts as rain). Only Mumbai's fixed coordinates are sent.
- **Saved trips and reminders.** Save a trip ("Home to office, 8:30"), run it in one tap, and turn on a reminder that fires 10 minutes before on weekdays with the best train to take.
- **Best times grid.** For any station pair: the usual crowd by departure hour on weekdays, Saturdays and Sundays, and the calmest morning slot.
- **How accurate were we?** Expanded trips show the last day with enough reports: "we expected 2, 4 commuters reported 3. 1 level busier than expected."
- **Reporter rewards.** A daily streak, reports this week, how many searches your reports helped this week, and a monthly top-reporters list per line with anonymous names.
- **Line map.** Every train running on a line now, placed between stations from the timetable, shifted by delays already known from RailRadar boards and commuter reports. It makes no extra RailRadar calls.
- **Fares.** Distance for every trip and a link to book on UTS. Fares appear once the official slabs are entered in `db/fares.json` (see below).
- **Marathi and Hindi.** Menus, buttons and crowd levels switch language on the You tab. Suggestions and live statuses written by the server are still in English.

### Admin: mega blocks

Set `ADMIN_TOKEN` in `.env` to protect admin endpoints. Without it they are open, which is only fine for a local demo.

```powershell
curl.exe -X POST http://localhost:8000/admin/disruptions -H "content-type: application/json" -H "X-Admin-Token: $env:ADMIN_TOKEN" -d '{\"line\":\"Western\",\"from_station\":\"Bandra\",\"to_station\":\"Andheri\",\"starts_at\":\"2026-12-13T23:30\",\"ends_at\":\"2026-12-14T04:30\",\"kind\":\"block\",\"message\":\"Slow line block, slow trains run on the fast line\"}'
```

Times are in IST. Kinds are `block`, `cancellation`, `waterlogging` and `other`. Remove one with `DELETE /admin/disruptions/{id}`.

### Fares

`db/fares.json` ships with empty slabs because no verified, current second-class table was available. Fill each class with `[max_km, fare]` pairs from the official Indian Railways suburban fare table, set `source` and `effective_from`, and restart the API. Until then the app shows distance and a UTS link only.

## How the prediction works

```
crowd = w × live + (1 − w) × baseline        w = n / (n + 3)
```

- **baseline** is the usual level for that train, station, section and day type (weekday, weekend or holiday). It comes from the nightly ML table. If there is no table yet, it comes from rules ([api/app/rules.py](api/app/rules.py)). The rules walk the train along its route: people board at home stations heading towards the city in the morning, and away from it in the evening. That load is then scaled by time-of-day demand. Fast trains pick up riders from the stations they skip, and the section nearest each station's footbridge fills up first.
- **live** is the average of the last 20 minutes of reports. Each report is weighted by the reporter's trust score and by its age (half weight after 10 minutes).
- **n** is the number of live reports. With 3 reports, the live data already counts for half.

**Version 2 (ML).** [ml/train.py](ml/train.py) trains LightGBM on hour, weekday, station, direction, fast/slow, section, rain, holiday and train attributes. It holds out the last 7 days and compares the error with the rules. [worker/nightly.py](worker/nightly.py) then writes baselines for every train, stop and section. Each baseline blends the model with the real average of past reports wherever enough reports exist. After writing, the job tells the API to reload.

## Data sources

- **Timetable:** [Mumbai Data Atlas](https://github.com/naijilnj/mumbai-data-atlas) by Urbionic, CC BY-SA 4.0. It was extracted from the official Western Railway timetable (SWTT-78, from 1 May 2026) and the Central Railway public timetables: Main 2024-10-05, Harbour 2026-05-01, Trans-Harbour 2024-01-13, Port 2025-12-15. The files are in `db/data/`. The source doesn't mark trains as fast or slow, so a train that skips 3 or more stations counts as fast. It has no platform numbers, so platforms appear only when RailRadar supplies them.
- **Station weights:** [api/app/line_data.py](api/app/line_data.py) weights how many people start or end trips at each station. They are informed by published footfall (Thane ~6.5 lakh/day and Andheri ~6 lakh/day in an MRVC survey, Borivali ~2.9 lakh/day, and Indian Railways' annual footfall rankings).
- **Holidays:** [db/holidays.json](db/holidays.json) has the Maharashtra 2026 government list and a provisional 2027 list. Replace 2027 when the official notice is out.
- **Live running (optional):** [RailRadar](https://railradar.in) API. See below.

## Live train data with RailRadar

There's no official open API for Mumbai local positions. [RailRadar](https://railradar.in) is a third-party API built from passengers' phone GPS. Put the key in a `.env` file in the project root (git-ignored); the API reads it at startup:

```
RAILRADAR_API_KEY=your_key
```

What's confirmed (checked against Andheri on 9 Dec 2026):
- RailRadar covers Mumbai locals, with live delays, "departed at" times and **platform numbers**.
- About 80% of its trains match our timetable by train number. The rest are shown on the board as well, marked "no crowd data".
- It sometimes marks future runs as "departed" without a departure time. The app ignores that flag unless the train is actually due.

The free plan is 500 calls a month and 30 a minute. Each station board costs one call and is cached for 3 minutes (`RAILRADAR_CACHE_SEC`). The app reads RailRadar's own remaining-calls counter and stops when 50 calls are left (`RAILRADAR_RESERVE`), so a long session can use the month up quickly. After that, and whenever a call fails, the board falls back to the timetable plus commuter delay reports. Trip search uses it too when you search for around now (from 15 minutes ago to 90 minutes ahead, today): cards show the live departure time, delay and platform, trains that are cancelled or already gone are dropped, and a change is flagged as tight when the first train is running late. A search for later reuses the cached data, so it costs at most one call for the starting station and one for the change station.

## Layout

```
api/app/        FastAPI: main.py (routes), predictor.py (blend), rules.py (cold start),
                reports.py (location, rate limit, trust), live_store.py (memory or Redis), timetable.py
db/             schema.sql, build_db.py (timetable generator), crowd.sqlite3
ml/             features.py, train.py, models/
worker/         nightly.py (retrain and rewrite baselines)
scripts/        seed_history.py (cold-start data), simulate_reports.py (the "second phone")
web/            Next.js 16 + Tailwind 4 PWA
tests/          python -m pytest tests -q
```

## API

| | |
|---|---|
| `GET /trips?from=&to=&time=&date=&rain=&kind=` | next direct trains, plus journeys with one change when needed |
| `GET /stations/{station}/board` | live board: due / at platform / left, where the train is, delay, crowd |
| `GET /lines` | the five lines and their stations in order |
| `POST /reports` | submit a report (checks location, rate limit and trust) |
| `GET /trains/{id}/live?station_id=` | current levels, recent reports, "unusually packed" flag |
| `GET /suggest?from=&to=&time=` or `&arrive_by=` | least crowded option, with a message |
| `GET /heatmap?line=&direction=&day=&kind=` | station × hour grid for one line |
| `GET /events` | server-sent events stream of reports |
| `GET /stations/{station}/tips`, `POST /stations/{station}/tips` | commuter tips: exit by direction, lift, escalator, disabled-persons coach |
| `GET /disruptions?line=`, `POST /admin/disruptions`, `DELETE /admin/disruptions/{id}` | mega blocks and alerts |
| `GET /users/{device_id}/stats`, `GET /leaderboard?line=` | streaks, people helped, monthly top reporters |
| `GET /trains/{id}/accuracy` | last reported day: expected vs reported |
| `GET /pattern?from=&to=` | best days and times grid |
| `GET /lines/{line}/positions` | trains on the line map |
| `GET /weather` | current Mumbai rainfall (Open-Meteo) |
| `GET /users/{device_id}`, `GET /meta`, `POST /admin/reload`, `POST /admin/reset-live` | |

## 2-minute demo

1. Search **Andheri → Churchgate**, set the time to **08:30**, and show the crowd badges. Open the 8:33 to show the coach map and journey profile.
2. In a terminal, act as "a second phone":
   ```powershell
   python -m scripts.simulate_reports --time 08:30 --level 5 --section all --count 3
   ```
   The card flashes and climbs, for example from 3.7 to 4.2, with "3 live reports". You can also report from a real phone.
3. Finish on the black **Best time to leave** banner.
4. Use **You → Reset live reports** between runs.

## What's real and what's not (read before the judges do)

- **Timetable.** Real, from the official timetables (see Data sources). The Central Main timetable is dated October 2024, so a few CR services may have changed since. Fast/slow is inferred, and per-train platforms aren't in the source.
- **Live positions.** Without a RailRadar key, "where the train is" and "due in" come from the timetable plus commuter delay reports, not GPS.
- **History.** `scripts/seed_history.py` creates 126,000 synthetic past reports, including a few spammers. This is the "seed realistic demo reports" fallback from the plan. The model is fed the rule estimate as an input and learns corrections on top of it. Its error on the last 7 days is 0.495 against 0.498 for the rules alone: no real difference, because the synthetic data is built mostly from those same rules. The model only adds value once real reports exist.
- **Lenient mode.** `STRICT_CHECKS=0` is the default so the demo works at any hour and from a laptop. It accepts reports without a location (at half weight) and for trains that aren't due right now. Set `STRICT_CHECKS=1` for real use.
- **Tips, fares and the line map.** Exit, lift, escalator and accessible-coach tips are commuter votes and start empty. Fares are empty until official slabs are entered. Line map positions are timetable-based estimates, not GPS.
- **Notifications** (usual-train alerts and saved-trip reminders) are local browser notifications that show while the app is open. Real Web Push when the app is closed needs VAPID keys and `pywebpush`, which isn't built yet.

## Moving to the hosted stack

- **Database.** Run `db/schema.sql` on Supabase. It is plain SQL; change `INTEGER PRIMARY KEY` to `serial` and `REAL` to `double precision`. Then replace `sqlite3` in `api/app/db.py` with `psycopg`.
- **Live store.** Set `REDIS_URL` to Upstash. The Redis store is already implemented.
- **Hosting.** Deploy `web/` to Vercel with `API_URL` pointing at the API. Deploy the API to Render or Railway, and run `python -m worker.nightly` as a nightly cron job.
