-- Smart Garden schema (PostgreSQL 14+). Chạy lại nhiều lần không sao (IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS users (
    id            SERIAL PRIMARY KEY,
    username      TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS device (
    id          TEXT PRIMARY KEY,
    online      BOOLEAN NOT NULL DEFAULT false,
    last_seen   TIMESTAMPTZ,
    armed       BOOLEAN NOT NULL DEFAULT false,
    water_ok    BOOLEAN NOT NULL DEFAULT true,
    water_raw   INT,
    temperature REAL,
    humidity    REAL,
    pressure    REAL,
    lux         REAL,
    light       REAL,
    fw          TEXT
);

CREATE TABLE IF NOT EXISTS zones (
    id            INT PRIMARY KEY,
    name          TEXT NOT NULL,
    plant         TEXT NOT NULL,
    location      TEXT NOT NULL DEFAULT '',
    threshold     INT NOT NULL DEFAULT 35,
    mode          TEXT NOT NULL DEFAULT 'manual' CHECK (mode IN ('auto', 'manual')),
    pulse_seconds INT NOT NULL DEFAULT 3,
    soak_seconds  INT NOT NULL DEFAULT 60,
    max_pulses    INT NOT NULL DEFAULT 3,
    moisture      INT,
    moisture_raw  INT,
    pump          TEXT NOT NULL DEFAULT 'idle' CHECK (pump IN ('idle', 'running')),
    last_watered  TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS readings (
    ts          TIMESTAMPTZ NOT NULL,
    zone_id     INT NOT NULL,
    moisture    INT,
    temperature REAL,
    humidity    REAL,
    light       REAL,
    PRIMARY KEY (ts, zone_id)
);
CREATE INDEX IF NOT EXISTS readings_zone_ts ON readings (zone_id, ts);

CREATE TABLE IF NOT EXISTS commands (
    id          TEXT PRIMARY KEY,
    request_id  TEXT UNIQUE NOT NULL,
    zone_id     INT NOT NULL,
    action      TEXT NOT NULL CHECK (action IN ('water', 'stop')),
    status      TEXT NOT NULL CHECK (status IN ('pending', 'running', 'completed', 'failed')),
    message     TEXT,
    expires_at  TIMESTAMPTZ NOT NULL,
    started_at  TIMESTAMPTZ,
    finished_at TIMESTAMPTZ,
    seconds     INT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS activities (
    id      TEXT PRIMARY KEY,
    ts      TIMESTAMPTZ NOT NULL DEFAULT now(),
    zone_id INT,
    message TEXT NOT NULL,
    status  TEXT NOT NULL CHECK (status IN ('success', 'failed', 'info'))
);
CREATE INDEX IF NOT EXISTS activities_ts ON activities (ts DESC);

CREATE TABLE IF NOT EXISTS alerts (
    id           TEXT PRIMARY KEY,
    condition    TEXT NOT NULL,
    severity     TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
    title        TEXT NOT NULL,
    description  TEXT NOT NULL,
    started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    resolved_at  TIMESTAMPTZ,
    acknowledged BOOLEAN NOT NULL DEFAULT false
);
-- Mỗi điều kiện chỉ có tối đa một cảnh báo đang mở.
CREATE UNIQUE INDEX IF NOT EXISTS alerts_open_condition ON alerts (condition) WHERE resolved_at IS NULL;
CREATE INDEX IF NOT EXISTS alerts_started ON alerts (started_at DESC);
