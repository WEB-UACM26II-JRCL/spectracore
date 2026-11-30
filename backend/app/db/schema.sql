CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    source_type TEXT NOT NULL DEFAULT 'synthetic_demo',
    demo_seed INTEGER,
    sample_rate INTEGER NOT NULL,
    channels INTEGER NOT NULL,
    duration_sec REAL NOT NULL,
    source_sha256 TEXT,
    eq_low_db REAL NOT NULL DEFAULT 0.0,
    eq_mid_db REAL NOT NULL DEFAULT 0.0,
    eq_high_db REAL NOT NULL DEFAULT 0.0,
    wiener_enabled INTEGER NOT NULL DEFAULT 0,
    wiener_alpha REAL NOT NULL DEFAULT 1.5,
    wiener_beta REAL NOT NULL DEFAULT 0.08,
    noise_region_json TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS spectral_edits (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    t_start REAL NOT NULL,
    t_end REAL NOT NULL,
    f_low_hz REAL NOT NULL,
    f_high_hz REAL NOT NULL,
    gain_db REAL NOT NULL,
    feather_bins INTEGER NOT NULL DEFAULT 3,
    enabled INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS forensic_reports (
    id TEXT PRIMARY KEY,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    filename TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    file_size_bytes INTEGER NOT NULL,
    sample_rate INTEGER NOT NULL,
    bit_depth INTEGER NOT NULL,
    channels INTEGER NOT NULL,
    duration_sec REAL NOT NULL,
    dc_offset REAL NOT NULL,
    peak_dbfs REAL NOT NULL,
    rms_dbfs REAL NOT NULL,
    clipping_events INTEGER NOT NULL,
    max_clip_run INTEGER NOT NULL,
    estimated_cutoff_hz REAL NOT NULL,
    verdict TEXT NOT NULL,
    findings_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS review_rooms (
    room_code TEXT PRIMARY KEY,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS room_annotations (
    id TEXT PRIMARY KEY,
    room_code TEXT NOT NULL REFERENCES review_rooms(room_code) ON DELETE CASCADE,
    author TEXT NOT NULL,
    t_sec REAL NOT NULL,
    f_hz REAL NOT NULL,
    comment TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_edits_project ON spectral_edits(project_id);
CREATE INDEX IF NOT EXISTS idx_annotations_room ON room_annotations(room_code);
