-- sql/schema.sql — creates the four ingest tables. Safe to re-run (IF NOT EXISTS).
PRAGMA foreign_keys = ON;

-- One row per LeetCode problem. frontend_id is the number shown on the site (e.g. "1201").
CREATE TABLE IF NOT EXISTS problems (
    frontend_id TEXT PRIMARY KEY NOT NULL,
    title_slug TEXT NOT NULL UNIQUE, -- API lookup key, e.g. ugly-number-iii
    title TEXT NOT NULL,
    official_difficulty TEXT NOT NULL
        CHECK (official_difficulty IN ('Easy', 'Medium', 'Hard')),
    description TEXT -- Markdown; NULL if missing (e.g. premium-locked)
);

-- One row per attempt. personal_* and notes stay NULL during historical ingest.
CREATE TABLE IF NOT EXISTS submissions (
    submission_id INTEGER PRIMARY KEY NOT NULL, -- 64-bit LeetCode id
    frontend_id TEXT NOT NULL,
    timestamp INTEGER NOT NULL, -- UTC unix milliseconds from the list API
    status TEXT NOT NULL, -- e.g. Accepted, Runtime Error
    code TEXT, -- NULL until details are fetched (or if LeetCode sent none)
    language TEXT NOT NULL, -- slug, e.g. python3
    error_message TEXT, -- compile or runtime error; NULL if none
    personal_difficulty TEXT
        CHECK (
            personal_difficulty IS NULL
            OR personal_difficulty IN ('Easy', 'Medium', 'Hard')
        ),
    assistance_level TEXT
        CHECK (
            assistance_level IS NULL
            OR assistance_level IN ('None', 'Hints', 'Solution')
        ),
    notes TEXT, -- your notes, not LeetCode's
    FOREIGN KEY (frontend_id) REFERENCES problems (frontend_id)
);

CREATE INDEX IF NOT EXISTS submissions_frontend_id_idx
    ON submissions (frontend_id);

-- Official LeetCode tags (display names).
CREATE TABLE IF NOT EXISTS problem_tags (
    frontend_id TEXT NOT NULL,
    tag_name TEXT NOT NULL,
    PRIMARY KEY (frontend_id, tag_name),
    FOREIGN KEY (frontend_id) REFERENCES problems (frontend_id)
);

-- Your tags on accepted submissions. Empty during backfill.
CREATE TABLE IF NOT EXISTS personal_tags (
    submission_id INTEGER NOT NULL,
    tag_name TEXT NOT NULL,
    tag_type TEXT NOT NULL
        CHECK (tag_type IN ('used', 'review')), -- used = applied; review = practice later
    PRIMARY KEY (submission_id, tag_name, tag_type),
    FOREIGN KEY (submission_id) REFERENCES submissions (submission_id)
);
