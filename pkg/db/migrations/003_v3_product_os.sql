CREATE TABLE feature_flags (
    site_id         TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
    key             TEXT NOT NULL,
    name            TEXT NOT NULL DEFAULT '',
    description     TEXT NOT NULL DEFAULT '',
    enabled         INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
    rollout_percent INTEGER NOT NULL DEFAULT 100 CHECK (rollout_percent BETWEEN 0 AND 100),
    rules_json      TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(rules_json)),
    created_at_us   INTEGER NOT NULL,
    updated_at_us   INTEGER NOT NULL,
    PRIMARY KEY (site_id, key)
);

CREATE TABLE annotations (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id         TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
    label           TEXT NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    category        TEXT NOT NULL DEFAULT 'deploy',
    occurred_at_us  INTEGER NOT NULL,
    created_at_us   INTEGER NOT NULL
);

CREATE INDEX idx_annotations_site_time
    ON annotations(site_id, occurred_at_us);

CREATE TABLE saved_funnels (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id         TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    steps_json      TEXT NOT NULL CHECK (json_valid(steps_json)),
    window_minutes  INTEGER NOT NULL DEFAULT 30 CHECK (window_minutes > 0),
    created_at_us   INTEGER NOT NULL,
    updated_at_us   INTEGER NOT NULL
);

CREATE INDEX idx_saved_funnels_site
    ON saved_funnels(site_id);

CREATE INDEX idx_events_custom_site_time
    ON events(site_id, occurred_at_us, event_name)
    WHERE event_name NOT LIKE '$%';

CREATE INDEX idx_events_vitals_site_time
    ON events(site_id, occurred_at_us)
    WHERE event_name = '$web_vital';

CREATE INDEX idx_events_errors_site_time
    ON events(site_id, occurred_at_us)
    WHERE event_name = '$exception';
