# Phase 2 — Analytics, Practice Recommendations and Local MCP

Status: **proposed, awaiting approval**.
Related: `docs/API_DISCOVERY.md`, `docs/INGESTION_SPEC.md`, `docs/PROGRESS.md`.

## 1. Scope and completed work

Build LC Insights into a local-first practice planner that answers:

- Have I attempted or solved a problem? How did I solve it?
- What topics have I practised recently, neglected or struggled with?
- Which problems should I review, and which new ones should I try?
- Can I configure review priorities and ask an AI tutor about my history?

**Phase 1 is complete.** The December 24 snapshot contains 305 attempted problems, 945 submissions (691 Accepted), 1,129 official tag associations and 705 submissions with source code. The other 240 have intentional NULL code; do not refetch them. This is accessible history, not verified lifetime history.

Reuse `leetcode-query@2.0.1`, cookie authentication, verified `whoami()`, paginated `submissions()`, `submission(id)`, `problem(slug)`, normalization, caching, schema, collector and tests. The existing limiter is 20 requests/10 seconds, concurrency 2. **Do not repeat API discovery, rate-limit experiments, schema initialization on the existing DB, or historical backfill.** Use fixtures unless a live test is approved.

## 2. Architecture

```text
React + Vite                 Existing AI client
    |                              |
Express REST API             Local MCP (stdio)
    |                              |
    +------ Shared services -------+
              |          |
           SQLite    Existing LeetCode client
```

One modular TypeScript backend, two thin entry points. Both interfaces reuse the same queries, analytics, recommendation rules and validation; neither duplicates business logic.

| Choice | Benefits / trade-offs |
|---|---|
| SQLite + Node 24 `node:sqlite` | Reuse existing storage; no DB server. Local-first, not a hosted multi-user service. |
| React + Vite, Express | Familiar interactive UI and REST API; explicit input validation required. |
| SQL + pure TypeScript ranking | Explainable, deterministic and testable; heuristic weights need calibration. |
| Local MCP via stdio | Existing agent can retrieve context and choose tools without a custom chatbot or model API key. Depends on client/tool support and usage limits. |

**Alternatives deferred:** Direct LLM calls (fixed workflow/key), custom agent (orchestration), full catalog (maintenance/technique mapping), RAG (unnecessary indexing).

A compatible local client (e.g., ChatGPT desktop/Codex) launches MCP on the user's machine; model reasoning may run remotely. Verify client support in testing. No cloud hosting, public endpoints, paid API fallback, model SDK or embedded chatbot. Bind REST to loopback.

**Complexity:** moderate. Build the core first; MCP is a thin adapter, not a second backend or agent runtime.

## 3. Data model

Retain `problems`, `submissions`, `problem_tags` and `personal_tags`. Use `frontend_id` as problem PK and `title_slug` for API lookup. Preserve source, personal fields and richer metadata. Do not persist derived analytics.

No schema migration, recommendation-history table or catalog import is needed. New recommendations are transient: verify metadata using the existing `problem(slug)` mapping, cache and limiter without persisting candidates or fabricating submissions. Only actual recorded attempts affect practice history.

## 4. Analytics and query layer

Use parameterized SQL, bounded pagination and stable ordering. Fetch only data for the current page; aggregate on demand, load details lazily, and add indexes for measured query needs. Dashboard reloads must not call LeetCode or rerun ingestion.

**Problem explorer:** search by displayed ID, title or slug; filter by topic, difficulty and status. Status comes from submissions: no recorded attempts, attempted (no Accepted), solved (at least one Accepted). Display first/last attempt, latest acceptance, counts, chronological submissions and stored code/errors (including unavailable-source states).

| Metric | Definition |
|---|---|
| Last practice / success | Latest submission / Accepted submission for a tag; no history = unknown. |
| Days since practice | Whole elapsed days since last attempt. |
| Coverage | Distinct attempted and solved problems per tag. |
| Attempts on latest Accepted day (per problem) | Submits on the UTC day of the latest Accepted, through that Accepted; null if never solved. Replaces attempts to first acceptance, which a later clean redo could not improve. |
| Struggle score (per problem) | 0, 0.5 or 1. If rated: max of personal difficulty (Easy 0, Medium 0.5, Hard 1) and assistance (None 0, Hints 0.5, Solution 1). If unrated: never solved 1; latest Accepted day took 1 submit 0; otherwise 0.5. `struggleSource` says which. |
| Weakness (per topic) | Average struggle score over the topic's problems, unsolved included, with `ratedCount`. Replaces first-attempt acceptance rate and clean latest solve rate. |
| Recent struggles | Failed attempts and unresolved problems in a labeled recent window (default 30 days), plus historical context. |

**Categories.** Topic metrics can be grouped by official tag or by NeetCode-style category (`groupBy=category`). `src/topics.ts` maps official tags to 17 categories in roadmap order. A problem joins every specific category it matches; Arrays & Hashing only receives problems that match no specific category. Tags in no list (rare algorithms, DFS/BFS) do not form categories. Intervals and 1-D vs 2-D DP cannot be derived from tags. The dashboard uses categories; recommendations should schedule by category.

Use UTC milliseconds and distinct problem IDs. Official tags indicate possible techniques, not necessarily techniques actually used. Missing recorded attempts do not prove a problem is unseen. Acceptances are not independent mastery, and timestamps do not establish solving time.

## 5. Deterministic recommendations (no AI)

Separate topic scheduling from problem selection.

- **Maintenance:** topics with no attempt for >= configured interval (default 30 days); dedicated queue ordered by longest inactivity.
- **Reinforcement:** weak topics and historically difficult or unresolved problems.
- **Exploration:** optionally include known or manually specified topics with no recorded history; mark unknown, not rusty.

Topic priority is a weighted average of normalized signals:

- Recency = min(days since practice / review interval, 1).
- Weakness = average struggle score (already 0–1).
- Coverage gap = max(0, 1 - distinct attempted problems / coverage target). Default target 40 (not 5) and weight 0.10 so recency and weakness still dominate. Categories already past 40 contribute 0.

Defaults that differ from the original proposal: `coverageTarget` 40; `weights` recency 0.45, weakness 0.45, coverage 0.10; `difficulty` Medium + Hard (Easy off so old warm-up problems do not fill the queues). Settings are read from optional `data/settings.json`; there is no PUT route or dashboard form yet.

Ignore unknown signals in the denominator, expose sample size, and label completely unknown scores. Use a fixed evaluation time and stable ties for tests. Maintenance must not be starved by weighted ranking.

For a selected topic, filter attempted problems by tag and difficulty:

- Maintenance: oldest last attempt first, then more historical failures.
- Reinforcement: unresolved first, then more failures, then oldest attempt.
- Break ties by problem ID; return evidence for each recommendation.

Only recorded practice resets recency. Recent practice makes a topic ineligible for maintenance until its interval passes, but recent struggles may warrant earlier reinforcement. Old-problem reviews may intentionally repeat.

Proposed settings (local per-user JSON):

```json
{
  "topicReviewIntervalDays": 30,
  "includeUnpractisedTopics": true,
  "coverageTarget": 5,
  "weights": {"recency": 0.5, "weakness": 0.3, "coverage": 0.2},
  "difficulty": ["Easy", "Medium", "Hard"]
}
```

Validate positive integer intervals/targets, finite nonnegative weights (not all zero) and difficulty/topic filters. Normalize weights. Defaults are adjustable heuristics, not established mastery thresholds. Users can request a mix of new and review problems in their AI prompt. Defer adaptive problem-level spaced repetition until feedback semantics are agreed.

## 6. Local MCP: tool contracts and agent workflow

Expose five read-only tools via the MCP TypeScript SDK over stdio; open SQLite in read-only mode for MCP. Share typed services with REST; reserve stdout for protocol messages, logs on stderr. No arbitrary SQL, file access, writes, cookies, raw DB or private source code. Validate input/output schemas and bound tool results.

### Shared contract conventions

- `ProblemSummary`: `frontendId` (string), `slug`, `title`, `difficulty`, `tags`, `url` (https://leetcode.com/problems/{slug}/). Use canonical metadata/IDs, not internal question IDs.
- Responses include `evaluatedAt` and, for history-based results, `latestRecordedAttemptAt`. Use UTC milliseconds, nullable when unknown. All practice claims describe recorded history.
- List pagination: `limit` defaults to 20 (max 50), `offset` defaults to 0; return `items`, `total` and `nextOffset` (null when done). Recommendation `count` defaults to 3 (max 10). Candidate batches accept 1–10 trimmed, normalized valid slugs; Tool 4 checks distinct slugs and Tool 5 rejects duplicates. Reject malformed inputs before external calls.
- Difficulty defaults to settings for recommendations; official tag filters match case-insensitive names. Label untracked techniques unknown.

### Tool 1 — `get_topic_analytics`

Use for recent/neglected/weak topics and selecting a practice target.

- **Input:** `{ topics?: string[], recentWindowDays?: number, sort?: "priority" | "recent" | "overdue", limit?: number, offset?: number }`. Default window 30 days (positive integer); priority descending, recent newest first, overdue filters due topics oldest first. Unknown scores last; tie by tag.
- **Output per topic:** `topic`, `attemptedCount`, `solvedCount`, `weakness`, `ratedCount`, `lastAttemptAt`, `lastAcceptedAt`, `daysSincePractice`, `recentFailureCount`, `recentUnresolvedCount`, `unresolvedCount`, `overdue`, `priorityScore`.
- Compute §4–5 metrics across all recorded attempts; recent unresolved counts only unresolved problems attempted in the window. Unknown requested topics return no-data, not overdue or rusty. Example: Matrix, 47 days since practice, weakness 0.4 with 0 of 28 rated (illustrative).

### Tool 2 — `get_practice_history`

Use for individual problem/attempt evidence behind analytics.

- **Input:** `{ frontendId?: string, slug?: string, topic?: string, from?: number, to?: number, includeAttempts?: boolean, limit?: number, offset?: number }`. ID/slug mutually exclusive; UTC range [from,to); require exact problem filter for includeAttempts. Sort problems by latest attempt, ID ties.
- **Output:** paginated `ProblemSummary` plus `recordedStatus`, `firstAttemptAt`, `lastAttemptAt`, `lastAcceptedAt`, `submissionCount`, `failureCount`, `attemptsOnLatestAcceptedDay`. Aggregates cover all history; date filters select problems attempted within range.
- For exact problem with `includeAttempts: true`, paginate chronological attempts (string submission ID, timestamp, status, language) instead, with overall problem summary. No source code or external API calls. Return explicit no-recorded-history if missing.
- Example: `{slug:"diagonal-traverse",includeAttempts:true}`.

### Tool 3 — `get_review_recommendations`

Use for old problems. Backend sorts; AI relays the order.

- **Input:** `{ mode: "maintenance" | "reinforcement", topic?: string, difficulty?: string[], count?: number }`.
- **Output:** ranked `ProblemSummary` plus `topic`, `recordedStatus`, `lastAttemptAt`, `daysSincePractice`, `failureCount`, backend-generated `reason`.
- Apply §5. Without topic, order maintenance topics by inactivity or reinforcement topics by weakness (then priority), then rank within each topic (topic ties by name). Deduplicate by canonical ID. Maintenance requires a due topic; reinforcement requires unresolved or failed attempts. Empty queue allowed; never return unattempted problems.
- Example: maintenance reason “Last practised 65 days ago”; reinforcement may include a recent failure.

### Tool 4 — `check_problems_attempted`

Use for candidate screening or “Have I done this?”

- **Input:** `{ slugs: string[] }`.
- **Output per slug:** `slug`, `frontendId` (nullable), `attempted` (boolean), `recordedStatus`, `submissionCount`, `lastAttemptAt`.
- SQLite-only lookup by slug and existing problem ID; any submission, including failure, means attempted. A missing match is not proof of eligibility; Tool 5 rechecks canonical identity. Never consult recommendation history.
- Example: `{slugs:["diagonal-traverse","diagonal-traverse-ii"]}`.

### Tool 5 — `validate_new_problems`

Mandatory final gate for new recommendations, independent of Tool 4.

- **Input:** `{ slugs: string[], difficulty?: string[], officialTag?: string }`. Supply official tag only if targeting that known tag; omit for a free-text technique (e.g., diagonal traversal).
- Resolve via existing `problem(slug)`, normalization, in-memory cache and limiter. Require canonical ID/slug/title, valid difficulty, verified `isPaidOnly: false` and requested filters. Independently check actual submissions by canonical frontend ID/slug; reject attempts even when the agent skipped Tool 4 or supplied an alias. Deduplicate canonical IDs.
- **Output per input:** `inputSlug`, `status: "valid" | "rejected" | "unverified"`, `reasonCode`, and `ProblemSummary` for valid entries. Reason codes: `attempted`, `duplicate`, `premium`, `difficulty_mismatch`, `tag_mismatch`, `not_found`, `missing_metadata`, `network_or_quota` (null for valid). Unknown access/failed verification = unverified. No DB writes.
- Example: `{slugs:["diagonal-traverse-ii"],difficulty:["Medium"]}` returns verified metadata and URL only if eligible.

### Agent instructions (server instructions + reusable client prompt)

1. Topic questions → Tool 1; detailed history → Tool 2; old review → Tool 3 (maintenance by default, reinforcement for struggles). Relay backend evidence/order rather than replacing ranking.
2. New problems → respect target technique/difficulty or select a neglected topic via Tool 1; use Tool 2 for supporting context if needed. Generate a small candidate batch, check with Tool 4, then validate with Tool 5.
3. Present **only valid Tool 5 results**, with verified title, difficulty, direct URL and a short AI reason. Fine-grained technique relevance is inferred. Previously suggested but unattempted problems may recur. Never claim complete history or silently relax filters.
4. If insufficient results, try at most one additional batch, then explain the shortfall. Mixed requests use Tool 3 for old problems and Tools 4–5 for new ones.

Validation enforces eligibility server-side even for an unreliable agent. Instructions cannot guarantee tool use or final-answer compliance; test both. Use existing compatible AI client/subscription, not a model SDK or key; client setup and model quality remain unverified. Test via local MCP inspector/test client before agent smoke tests.

## 7. Frontend, REST and onboarding

| Page | Features |
|---|---|
| Dashboard | Recent/neglected topics, struggles, coverage and review priorities. |
| Problem Explorer | Search, filters, recorded status, attempts and code. |
| Practice | Deterministic old-problem reviews; optional blind practice (hide tags/reasons). |
| Settings | Review interval, weights and topic/difficulty filters. |

Display canonical clickable LeetCode links for both review recommendations and validated new recommendations. New problems are generated and displayed in the AI client only, not via a dashboard Generate button or saved backlog. Show latest recorded attempt time, loading, empty, unavailable-code and error states.

Proposed REST routes: `GET /api/problems`, `GET /api/problems/:frontendId`, `GET /api/problems/:frontendId/submissions`, `GET /api/submissions/:submissionId`, `GET /api/analytics/topics`, `GET /api/analytics/overview`, `GET /api/recommendations/review`, `GET/PUT /api/settings`. Validate pagination/filters and preserve ID precision; omit source code from list responses.

Standardize setup with proposed `npm run setup`, `npm run backfill -- data/leetcode.db` and `npm run dev` wrappers over existing initialization/collector (`npm run db:init`, `npm run ingest:sample -- [dbPath] [limit] [maxPages]`). Document Node 24, blank `.env.example`, per-user DB path, session config and account verification, failure logs and local MCP launch configuration. No AI account required for the dashboard.

Existing COUNT-based offset resume assumes frozen history. Before sharing, approve a safe full rescan with submission-ID deduplication or verified checkpoint strategy. Test fresh setup/recovery without refetching NULL source or altering feedback. Never repeat the existing personal backfill without approval.

## 8. Implementation sequence and acceptance checks

1. **Queries/analytics:** fixture tests for multiple tags, repeated submissions, missing history, all three practice states and the 30-day boundary.
2. **Read-only REST and frontend:** pagination/validation, problem explorer and topic dashboard.
3. **Local recommendations/settings:** stable ranking, configurable thresholds, maintenance and reinforcement queues; test without AI.
4. **Read-only MCP adapter:** test each contract (filters, pagination, missing data, stable ordering and service parity); tool discovery and calls in a local test client. No live API calls without approval.
5. **New recommendations:** test hallucinated slugs, canonical duplicates, failed-only attempts, aliases, premium, missing metadata, filters, failures and URL construction. Tool 5 must reject attempted problems even if Tool 4 was skipped. Verify no DB writes and repeat suggestions permitted when unattempted. Approved live client smoke tests: old review uses Tool 3; new requests use Tools 4–5 and final output contains only validated candidates. Report client deviations rather than assuming instructions guarantee compliance.
6. **Onboarding:** document and test setup, recovery, account isolation and local MCP configuration with a fresh DB.

Reuse Phase 1 tests; ensure existing data and foreign-key integrity are preserved. All core functionality works without the AI client.

**Out of scope:** saved recommendation backlog/history, bulk catalog, hosted accounts/sync, custom model integration, embeddings, code execution, automatic live ingestion, granular technique classification, adaptive proficiency models. A browser extension that records rating/assistance/notes right after a solve is planned for a later phase, not Phase 2; analytics already read those fields when present.

## 9. Development workflow

- Review the spec against the repository; flag inconsistencies before coding.
- Implement one numbered step and **one file at a time**. Explain each file, purpose, choices and trade-offs before modifying it.
- After each change, explain code, verification and test results; wait for explicit approval before continuing or running live requests.
- Update `docs/PROGRESS.md` after approved completed steps. No silent schema or architecture changes.
