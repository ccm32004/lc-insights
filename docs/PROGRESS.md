# Progress

Phase 1B historical ingest. Steps match `docs/INGESTION_SPEC.md`. After each step, update this file, then wait for approval before the next one.

**Current:** step 1 done. Next is step 2 (five-submission sample ingest).

Related: `docs/API_DISCOVERY.md` (Phase 1A, complete), `docs/INGESTION_SPEC.md`.

## Agreed decisions

- SQLite via Node built-in `node:sqlite` (`DatabaseSync` on Node 24). Schema in `sql/schema.sql`. DB path is an argument so a new file can be created anytime.
- History is frozen during backfill; later attempts go through the Chrome extension. Offset resume is OK if nothing new is submitted on the site mid-run. A later full rerun still starts at offset 0 and skips rows that already have code.
- Save the list row even if code fetch fails; retry only when `code` is NULL. Empty strings → NULL.
- Never copy LeetCode’s `notes` into `submissions.notes`. `error_message` = compile error or runtime error.
- Use list timestamps (already milliseconds). Join problems via `titleSlug`, store `frontend_id` as PK.

## Steps

### 1. Database initialization — done (2026-12-06)

Empty SQLite schema, TypeScript setup, constraint tests. No LeetCode calls.

- Files: `sql/schema.sql`, `src/db.ts`, `src/init-db.ts`, `src/db.test.ts`, `tsconfig.json`
- Four tables: `problems`, `submissions`, `problem_tags`, `personal_tags`
- `data/*.db` gitignored
- Tests: 5 passed (`npm test`)
- Init: `npm run db:init` → `data/leetcode.db`
- DBeaver: open `/Users/ccm/Desktop/repos/leetcode-intelligence/data/leetcode.db` (tables empty)
- Note: `node:sqlite` prints an experimental warning on Node 24; harmless

### 2. Small-sample ingestion — not started

Retrieve five recent submissions, details, and problem metadata; normalize and insert.

### 3. Sample validation — not started

Inspect in DBeaver, check mappings/timestamps, rerun for dedup, confirm failures and code are kept.

### 4. Full collector — not started

Pagination, metadata cache, retries, safe recovery.

### 5. Historical backfill — not started

Import all accessible submissions; report progress and failures.

### 6. Final validation — not started

Counts, FKs, missing data, coverage limits (do not claim complete lifetime history).
