# Progress

Phase 1B ingest is done. Phase 2 steps match `docs/PHASE_2_SPEC.md`. After each step, update this file, then wait for approval before the next one.

**Current:** Phase 2 step 1 (queries/analytics) done. Next is step 2 (read-only REST and frontend). Do not claim complete lifetime history. NULL `code` is allowed and is not retried.

Related: `docs/API_DISCOVERY.md` (Phase 1A), `docs/INGESTION_SPEC.md` (Phase 1B), `docs/PHASE_2_SPEC.md`.

## Agreed decisions

- SQLite via Node built-in `node:sqlite` (`DatabaseSync` on Node 24). Schema in `sql/schema.sql`. DB path is an argument so a new file can be created anytime.
- History is frozen during backfill; later attempts go through the Chrome extension. Offset resume is OK if nothing new is submitted on the site mid-run.
- List pages are 20 rows (LeetCode GraphQL cap). Resume offset = `floor(COUNT(submissions) / 20) * 20`. Skip any `submission_id` already in SQLite, including rows with NULL `code`.
- NULL `code` can be a real submit or an empty `submission(id)` payload. Do not refetch those rows. Empty strings → NULL except source kept exact when present.
- Thrown `problem()` / `submission(id)` errors retry up to 3 times; auth failures stop the run.
- Never copy LeetCode’s `notes` into `submissions.notes`. `error_message` = compile error or runtime error only (not WA/TLE). Log flag is `error_message=`, not `error=`.
- Use list timestamps (already milliseconds). Join problems via `titleSlug`, store `frontend_id` as PK.
- Official tag frequency is a later `COUNT`, not a stored column. Tags live on problems (`problem_tags`), not on submissions.
- Agent-run commands do not appear in View → Terminal. Live ingest stdout is from a terminal the user opens (`npm run ingest:sample -- data/leetcode.db`).
- Analytics load problems/tags/submissions with short SELECTs and compute metrics in TypeScript (data is small). Status is `attempted` | `solved` only (ingest always has attempts). Barometer is `attemptsOnLatestAcceptedDay` (UTC day of latest AC), not first-solve forever. Topic weakness = average per-problem struggle score (0/0.5/1): your `personal_difficulty` / `assistance_level` decide it when set (max of the two); unrated problems fall back to submits (unsolved 1, 1 submit on latest AC day 0, else 0.5). Replaced first-attempt acceptance rate, then clean latest solve rate (submit counts alone say little about how hard a problem felt). No per-topic average of latest-day attempts. Unknown requested topics are no-data, not overdue.

## Steps

### 1. Database initialization — done (2026-12-06)

Empty SQLite schema, TypeScript setup, constraint tests. No LeetCode calls.

- Files: `sql/schema.sql`, `src/db.ts`, `src/init-db.ts`, `src/db.test.ts`, `tsconfig.json`
- Four tables: `problems`, `submissions`, `problem_tags`, `personal_tags`
- `data/*.db` gitignored
- Tests: 5 passed (`npm test`)
- Init: `npm run db:init` → `data/leetcode.db`
- DBeaver: open `/Users/ccm/Desktop/repos/leetcode-intelligence/data/leetcode.db` (reconnect after ingest; it does not auto-refresh)
- Note: `node:sqlite` prints an experimental warning on Node 24; harmless

### 2. Small-sample ingestion — done (2026-12-24)

Five newest submissions: `whoami` → list → `problem(slug)` (cached) → `submission(id)` → upsert. HTML→Markdown via turndown. List timestamps (ms). Empty strings → NULL. Personal columns untouched. Loop export is `ingestRecent`; per-row failures go through `failureJson(stage, message)`.

- Files: `src/env.ts`, `src/leetcode.ts`, `src/normalize.ts`, `src/ingest.ts`, `src/ingest-sample.ts`, `src/normalize.test.ts`, `src/ingest.test.ts`
- Run: `npm run ingest:sample -- [dbPath] [limit] [maxPages]` (omit limit/maxPages to walk until a short/empty list page)
- Tests: 12 passed (`npm test`) — no LeetCode calls
- Live sample: `listed=5 inserted=5 problems=4 failures=0`. Do not commit `.env`.

### 3. Sample validation — done (2026-12-24)

Inspected in DBeaver. Reran sample: no duplicate ids; personal_* and notes still NULL. Later pages included Wrong Answer, TLE, Runtime Error, and some `error_message` rows. Dedup via skip-if-already-stored.

### 4. Full collector — done (2026-12-24)

Pagination (`LIST_PAGE_SIZE` 20), in-memory problem cache by slug, resume offset, skip stored ids, bounded retries on thrown API errors only.

- Files: `src/ingest.ts`, `src/ingest-sample.ts`
- `maxPages` / `limit` omitted on the CLI means unbounded (until LeetCode returns a short/empty page)

### 5. Historical backfill — live run done (2026-12-24)

User-terminal unbounded ingest. Snapshot after that run (reconnect DBeaver to refresh):

- problems: 305
- submissions: 945 (705 with `code`, 240 NULL `code`)
- problem_tags: 1129
- personal_tags: 0
- `data/ingest-failures.jsonl`: 240 `details` lines from empty `submission(id)` (kept as NULL `code` on purpose)

Do not claim this is complete lifetime account history.

### 6. Final validation — done (2026-12-24)

Checked `data/leetcode.db` with `PRAGMA integrity_check` / `foreign_key_check` and count queries. Reconnect DBeaver if the UI looks stale.

- Integrity: `ok`. Foreign-key check: 0 violations. No duplicate `submission_id` or `title_slug`. No orphan submissions/tags. Every problem has ≥1 submission and ≥1 official tag.
- Counts: 305 problems, 945 submissions, 1129 `problem_tags`, 0 `personal_tags`.
- Personal columns all NULL (`personal_difficulty`, `assistance_level`, `notes`).
- Status mix includes failures: Accepted 691, Wrong Answer 171, Runtime Error 47, TLE 29, plus a few MLE / Internal Error / Restrictions Failed.
- `error_message` set on 38 rows (compile/runtime text). 222 submission ids are larger than 32-bit; stored as INTEGER (64-bit).
- Timestamps are milliseconds (none in the seconds range). Span **2024-07-22 → 2026-12-24 UTC**. This is accessible list history, not a verified full account lifetime.
- Missing data: **240 / 945** submissions have NULL `code` (including 158 Accepted). Treated as valid empty source or unavailable `submission(id)` payload; not retried. Empty-string `code` count is 0.

## Phase 2

### 1. Queries/analytics — done (2026-12-26)

Read-only `listProblems` and `getTopicAnalytics` in `src/analytics.ts`. Fixture tests in `src/analytics.test.ts` (6 passed). `npm test` includes them.

- Files: `src/analytics.ts`, `src/analytics.test.ts`, `package.json`
- No schema change, no LeetCode, no `data/leetcode.db` in tests
- Not done: REST, UI, ranking/weights, MCP

### 2. Read-only REST and dashboard — done (2026-12-26)

- `src/server.ts`: Express on 127.0.0.1:3000. `GET /health`, `GET /api/problems` (each item has a LeetCode `url`), `GET /api/analytics/topics` (`groupBy=tag|category`). Run with `npm run server`.
- `src/topics.ts`: official tag → NeetCode-style category mapping (17 categories; Arrays & Hashing is fallback only).
- Topic weakness metric is `weakness` (average struggle score, see decisions above). Weakest on the dashboard needs 3+ problems and shows how many are rated.
- Later phase (not Phase 2): browser extension writes rating/assistance/notes right after a solve. No rating input in the app until then.
- `web/`: Vite + React, `npm run web`, open http://127.0.0.1:5173. Vite proxies `/api` to port 3000. Dashboard shows Overdue / Struggling recently / Weakest (min 3 solved) by category.
- Dropped by decision: problem detail and submission routes (LeetCode shows those when logged in), problem explorer/filter page, notes count on topics, per-topic average attempts.
- Dashboard also has a full category table (`web/src/TopicTable.tsx`): click a header to sort, overdue days in red, LeetCode E/M/H mix. Styles in `web/src/styles.css`.
- Tests: 23 passing. Web code typechecks with `npx tsc -p web/tsconfig.json`.
### 3. Local recommendations/settings — done (2026-12-31)

- `src/recommend.ts`: maintenance / reinforcement queues, category priority (weights 0.45 / 0.45 / 0.10, coverage target 40). Default difficulty Medium + Hard.
- `src/settings.ts`: optional `data/settings.json` (gitignored). Missing file → defaults. Bad values or misspelled keys stop the server.
- `src/server.ts`: `GET /api/recommendations/review`, `GET /api/settings`. Category topic rows include `priority`. Overdue uses `reviewIntervalDays` from settings.
- Dashboard: Review next section (LeetCode links + reasons) and Priority column on the category table.
- Tests: 35 passing.
- Next: Step 4 (read-only MCP adapter).

