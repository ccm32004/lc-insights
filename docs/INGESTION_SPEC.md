# Phase 1B — Historical Data Ingestion

## Objective

Import all accessible historical LeetCode submissions and problem metadata into SQLite for future pattern analytics, personal feedback and AI tutoring. Follow the verified findings in `docs/API_DISCOVERY.md`.

## Technology stack

- Node.js, TypeScript and `leetcode-query`.
- SQLite (`data/leetcode.db`) as the single source of truth: relational queries, integrity constraints and no database server.
- DBeaver for visual inspection and manual queries; not a runtime dependency.
- Select and justify a suitable SQLite library before implementation.

## Database schema

### `problems`

| Column | Type | Constraints |
|---|---|---|
| frontend_id | TEXT | PK, NOT NULL |
| title_slug | TEXT | UNIQUE, NOT NULL |
| title | TEXT | NOT NULL |
| official_difficulty | TEXT | NOT NULL; Easy, Medium, Hard |
| description | TEXT | Nullable |

Use the displayed problem ID as the primary key and the slug for API lookups. Keep the description, examples and constraints for future AI analysis.

### `submissions`

| Column | Type | Constraints |
|---|---|---|
| submission_id | INTEGER | PK (64-bit) |
| frontend_id | TEXT | FK → problems.frontend_id, NOT NULL |
| timestamp | INTEGER | UTC Unix milliseconds, NOT NULL |
| status | TEXT | NOT NULL |
| code | TEXT | Nullable |
| language | TEXT | NOT NULL |
| error_message | TEXT | Nullable |
| personal_difficulty | TEXT | Easy, Medium, Hard, or NULL |
| assistance_level | TEXT | None, Hints, Solution, or NULL |
| notes | TEXT | Nullable |

Retain successful and failed attempts. Personal feedback remains NULL during historical ingestion and will be collected after accepted submissions in a future phase. Derive review priority from personal difficulty and assistance level; derive attempt groups from submissions for the same problem between consecutive acceptances (including attempts before the first acceptance).

### `problem_tags`

| Column | Type | Constraints |
|---|---|---|
| frontend_id | TEXT | FK → problems.frontend_id, NOT NULL |
| tag_name | TEXT | NOT NULL |

Composite primary key: `(frontend_id, tag_name)`. Stores official LeetCode tags.

### `personal_tags`

| Column | Type | Constraints |
|---|---|---|
| submission_id | INTEGER | FK → submissions.submission_id, NOT NULL |
| tag_name | TEXT | NOT NULL |
| tag_type | TEXT | NOT NULL; used or review |

Composite primary key: `(submission_id, tag_name, tag_type)`.

- `used`: techniques, patterns or data structures actually applied.
- `review`: optional skills or concepts requiring further practice.
- Associate personal tags with accepted submissions; leave this table empty during backfill.
- Future autocomplete can use distinct names from both tag tables. Normalize tag names at the application level.

No separate practice sessions, central tags table, `needs_review` field or AI feedback column. Do not persist derived analytics.

## Collection and normalization

1. Authenticate using `LEETCODE_SESSION` and verify access with `whoami()`. Stop on invalid authentication; never log or commit credentials.
2. Retrieve authenticated history through `submissions()` with pagination until accessible history is exhausted. Include all statuses.
3. Retrieve source code and available runtime/compilation error messages through `submission(id)`.
4. Retrieve problem metadata and official tags through `problem(slug)`. Cache metadata by slug and resolve submissions to frontend IDs.
5. Use the submission-list timestamp as canonical (already milliseconds in the verified package version). Do not multiply it by 1000 again. Store frontend IDs as strings and submission IDs as 64-bit integers without precision loss.
6. Convert problem HTML to Markdown while preserving examples and constraints. Preserve source code exactly. Normalize unavailable optional values to NULL; never fabricate data.

Do not persist internal question IDs, failed test cases, expected/actual outputs, test counts, runtime/memory measurements, percentiles, relative time or submission URLs. Debugging details can be retrieved on demand later, subject to API availability.

## Reliability

- Enable SQLite foreign keys on every connection and enforce schema constraints.
- Make ingestion idempotent; reruns must not duplicate records or overwrite personal feedback/tags.
- Use transactions for related writes and respect the package rate limiter.
- Use bounded retries for transient failures; stop on authentication failures.
- Support safe resumption after interruption. Distinguish failed detail retrieval from genuinely unavailable fields; explain the minimal recovery mechanism before implementing it.
- Report progress, failed requests and incomplete records. Never silently discard submissions.

## Implementation steps

1. **Database initialization:** Select SQLite library, create four tables, verify constraints and open the database in DBeaver.
2. **Small-sample ingestion:** Retrieve five recent submissions, their details and problem metadata; normalize and insert them.
3. **Sample validation:** Inspect records in DBeaver, verify mappings and timestamps, and rerun ingestion to check deduplication. Verify failed submissions and available code are retained.
4. **Full collector:** Implement pagination, metadata caching, retries and safe recovery.
5. **Historical backfill:** Import all accessible submissions and report progress and failures.
6. **Final validation:** Check counts, relationships, integrity, missing data and historical coverage.

## Testing requirements

Test timestamp normalization, field mapping, duplicate prevention, foreign key enforcement, invalid authentication, pagination termination, interrupted ingestion recovery, preservation of personal feedback and unavailable optional fields. Do not intentionally trigger LeetCode rate limits.

## Acceptance criteria

- All accessible historical submissions, including failures, are imported with available code and errors.
- Timestamps, problem relationships and official tags are correct.
- Repeated imports are safe, resumable and preserve personal feedback.
- Records can be inspected in DBeaver.
- Missing data and historical coverage limitations are documented. Full account-history completeness has not yet been verified.
- Credentials are never exposed.

## Out of scope

Chrome extension, live tracking, automated synchronization, personal feedback collection, AI tutoring/feedback/tagging, analytics dashboard, review scoring, recommendations and JSONL export automation.

## Development guidelines

- First review this specification against `docs/API_DISCOVERY.md` and the existing repository. Identify inconsistencies, risks and unnecessary complexity. Propose a plan; do not implement until approved.
- Implement only one numbered step at a time.
- Before each step, explain what you will do, why, which files will change and relevant design trade-offs.
- After each step, explain the code, how to run it, how to verify it, test results and any unresolved issues.
- **Stop after each step and wait for my explicit approval before continuing.**
- Work at **file granularity**, not “the whole numbered step in one go.”
  - Before creating or editing a file, say **which file**, **what** you will change, and **why**.
  - After the change, point at the file and **wait for approval** before touching another file (or running live ingest).
  - Do not bundle unrelated edits, extra files, or the next sub-step into the same turn.
- Prioritize my understanding. Keep explanations concise and avoid unnecessary abstractions, dependencies or speculative features.
- Write explanations in readable sentences. Technical terms are fine. Do not stack shorthand or dump identifiers without saying what they do. Say what will happen, then which file, then why.
- Do not silently change agreed architectural decisions. Explain and justify proposed changes first.
