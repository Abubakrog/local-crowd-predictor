-- Local Train Crowd Predictor schema.
-- Written for SQLite (local dev / offline demo) but kept close to Postgres so it
-- can move to Supabase unchanged apart from types (INTEGER PRIMARY KEY -> serial, REAL -> double precision).

CREATE TABLE IF NOT EXISTS stations (
    id           INTEGER PRIMARY KEY,
    code         TEXT UNIQUE NOT NULL,
    name         TEXT NOT NULL,
    line         TEXT NOT NULL,
    km           REAL NOT NULL,          -- straight-line distance from the nearest city terminus (CSMT/Churchgate)
    lines        TEXT NOT NULL DEFAULT '',  -- corridors served, '; '-separated
    platforms    INTEGER,
    lat          REAL,
    lng          REAL,
    interchange  INTEGER NOT NULL DEFAULT 0,
    fob          TEXT NOT NULL DEFAULT 'middle'  -- where the main exit / foot-over-bridge is: city | middle | far
);

CREATE TABLE IF NOT EXISTS trains (
    id              INTEGER PRIMARY KEY,
    ext_id          TEXT UNIQUE NOT NULL,  -- id in the source timetable
    number          TEXT NOT NULL,
    code            TEXT,                  -- CR train code printed in the timetable, e.g. 'A 1'
    line            TEXT NOT NULL,         -- Western | Central Main | Harbour | Trans-Harbour | Port Line
    direction       TEXT NOT NULL CHECK (direction IN ('up', 'down')),  -- up = towards the city end
    fast_or_slow    TEXT NOT NULL CHECK (fast_or_slow IN ('fast', 'slow')),
    coaches         INTEGER NOT NULL CHECK (coaches IN (12, 15)),
    ac              INTEGER NOT NULL DEFAULT 0,
    ac_weekdays_only INTEGER NOT NULL DEFAULT 0,  -- runs non-AC on weekends/holidays
    ladies_special  INTEGER NOT NULL DEFAULT 0,
    not_sun         INTEGER NOT NULL DEFAULT 0,
    not_sat         INTEGER NOT NULL DEFAULT 0,
    not_holiday     INTEGER NOT NULL DEFAULT 0,
    origin_id       INTEGER NOT NULL REFERENCES stations(id),
    destination_id  INTEGER NOT NULL REFERENCES stations(id)
);

CREATE TABLE IF NOT EXISTS stops (
    train_id        INTEGER NOT NULL REFERENCES trains(id),
    station_id      INTEGER NOT NULL REFERENCES stations(id),
    scheduled_min   INTEGER NOT NULL,     -- minutes after midnight (can pass 1440 for late trains)
    platform        TEXT,
    sequence        INTEGER NOT NULL,
    PRIMARY KEY (train_id, sequence)
);
CREATE INDEX IF NOT EXISTS idx_stops_station_time ON stops (station_id, scheduled_min);

CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,       -- anonymous device id
    trust_score   REAL NOT NULL DEFAULT 0.6,
    report_count  INTEGER NOT NULL DEFAULT 0,
    created_at    REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS reports (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      TEXT NOT NULL REFERENCES users(id),
    train_id     INTEGER NOT NULL REFERENCES trains(id),
    station_id   INTEGER NOT NULL REFERENCES stations(id),
    section      TEXT NOT NULL CHECK (section IN ('front', 'middle', 'back')),
    coach_class  TEXT NOT NULL DEFAULT 'general' CHECK (coach_class IN ('general', 'ladies', 'first')),
    level        INTEGER NOT NULL CHECK (level BETWEEN 1 AND 5),
    created_at   REAL NOT NULL,           -- unix seconds
    day_type     TEXT NOT NULL,
    rain         INTEGER NOT NULL DEFAULT 0,
    lat          REAL,
    lng          REAL,
    weight       REAL NOT NULL DEFAULT 1.0,  -- trust weight at the time it was submitted
    delay_min    INTEGER,                 -- optional: how late the reporter says the train is
    source       TEXT NOT NULL DEFAULT 'app' -- app | seed
);
CREATE INDEX IF NOT EXISTS idx_reports_train_time ON reports (train_id, created_at);
CREATE INDEX IF NOT EXISTS idx_reports_user_time ON reports (user_id, created_at);

CREATE TABLE IF NOT EXISTS baselines (
    train_id      INTEGER NOT NULL,
    station_id    INTEGER NOT NULL,
    section       TEXT NOT NULL,
    day_type      TEXT NOT NULL,          -- weekday | weekend | holiday
    avg_level     REAL NOT NULL,
    sample_count  INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (train_id, station_id, section, day_type)
);

CREATE TABLE IF NOT EXISTS model_runs (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at   REAL NOT NULL,
    model        TEXT NOT NULL,
    train_rows   INTEGER NOT NULL,
    mae_model    REAL,
    mae_rules    REAL,
    notes        TEXT
);

CREATE TABLE IF NOT EXISTS api_usage (
    provider  TEXT NOT NULL,
    month     TEXT NOT NULL,              -- YYYY-MM
    calls     INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (provider, month)
);

-- Commuter-sourced station tips: which part of the train is nearest the exit, lifts, escalators,
-- and where the coach for people with disabilities usually is. One vote per device per question.
CREATE TABLE IF NOT EXISTS station_tips (
    station_id  INTEGER NOT NULL,         -- 0 for line-wide tips (key then carries the line)
    key         TEXT NOT NULL,            -- exit:up | exit:down | lift | escalator | pwd_coach:<line>
    value       TEXT NOT NULL,
    user_id     TEXT NOT NULL,
    created_at  REAL NOT NULL,
    PRIMARY KEY (station_id, key, user_id)
);

-- Mega blocks, cancellations, waterlogging: entered by an admin from official announcements.
CREATE TABLE IF NOT EXISTS disruptions (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    line             TEXT NOT NULL,
    from_station_id  INTEGER,             -- NULL = the whole line
    to_station_id    INTEGER,
    starts_at        REAL NOT NULL,       -- unix seconds
    ends_at          REAL NOT NULL,
    kind             TEXT NOT NULL CHECK (kind IN ('block', 'cancellation', 'waterlogging', 'other')),
    message          TEXT NOT NULL,
    source_url       TEXT,
    created_at       REAL NOT NULL
);

-- How many trip searches a reporter's live reports fed into, per ISO week (e.g. 2026-W50).
CREATE TABLE IF NOT EXISTS reporter_helped (
    user_id  TEXT NOT NULL,
    week     TEXT NOT NULL,
    helped   INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, week)
);
