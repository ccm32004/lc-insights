# LeetCode API Discovery

Status: **complete for Phase 1A**. Public and authenticated `leetcode-query` calls succeed from this machine.

Discovery dates: 2026-12-03 (public), 2026-12-05 (authenticated)  
Package: `leetcode-query@2.0.1`  
Site under test: `https://leetcode.com` (not `leetcode.cn`)

How to reproduce:

```bash
# .env must contain LEETCODE_SESSION=<cookie value>
npm run discovery
```

Scripts live in `scripts/discovery/`. They never print the session cookie or submitted source code.

---

## 1. Package investigation

### Verified

| Item | Value |
|---|---|
| Installed version | 2.0.1 |
| npm publish | 2025-07-11 |
| License | MIT |
| Repo | https://github.com/JacobLinCool/LeetCode-Query |
| Docs | https://jacoblincool.github.io/LeetCode-Query/ |
| Maintained? | Yes, as of July 2025 (v2.0.0–2.0.1). Not abandoned, but not a weekly-release project. |
| Official LeetCode API? | No. All traffic is unofficial GraphQL. |

Global client methods on `LeetCode`: `user`, `user_contest_info`, `recent_submissions`, `submissions`, `submission`, `user_progress_questions`, `problems`, `problem`, `daily`, `whoami`, `graphql`.

CN client (`LeetCodeCN`) is a separate class with a different schema (`problem_submissions` requires a slug; `recent_submissions` maps to `recentACSubmissions`). **Not exercised.**

Relevant method signatures:

| Method | Auth | Parameters | Notes |
|---|---|---|---|
| `whoami()` | cookie optional | none | `isSignedIn` is the login probe |
| `submissions({ limit, offset, slug })` | required | defaults `limit=20`, `offset=0` | personal history; unsuccessful attempts included |
| `submission(id)` | required | numeric submission id | includes source code |
| `problem(slug)` | public | title slug | full problem payload; `status`/`note` fill in when authed |
| `recent_submissions(username, limit=20)` | public | username | hard-capped at 20; no id |
| `user(username)` | public | username | profile, calendar, last 20, stats |
| `user_progress_questions(filters)` | required | skip/limit/status/difficulty | per-problem rollup |
| `graphql(query)` | depends | raw GraphQL | escape hatch |

Default rate limiter (source): **20 requests / 10 seconds**, concurrency **2**. Discovery did not attempt to trip it.

HTTP details (source of `LeetCode.graphql`):

- `POST https://leetcode.com/graphql`
- Headers: `content-type`, `origin`, `referer`, `cookie` (`csrftoken` + `LEETCODE_SESSION`), `x-csrftoken`, `user-agent: Mozilla/5.0 LeetCode API`

This environment was not blocked by Cloudflare for either public or authenticated calls.

### Assumptions

- Future LeetCode GraphQL schema changes can break this package without a SemVer bump on LeetCode's side.
- `leetcode.cn` behaviour was not verified.

---

## 2. Authentication

### Mechanism (verified from source + live)

There is no OAuth and no API key. `Credential.init(session)`:

1. GETs `https://leetcode.com/graphql/` to obtain `csrftoken` from `Set-Cookie`.
2. Stores the caller-supplied `LEETCODE_SESSION` cookie value.

Scripts read that value from `.env` / the environment. `.env` is gitignored. Cookie values are never logged.

### Unauthenticated behaviour (verified live)

`whoami()` without a session:

```json
{
  "isSignedIn": false,
  "userId": null,
  "username": "",
  "avatar": null,
  "isMockUser": false,
  "isPremium": null,
  "isAdmin": false,
  "isSuperuser": false,
  "isTranslator": false,
  "permissions": []
}
```

`submissions({ limit: 2 })` without a session **throws**:

```
TypeError: data.submissionList.submissions is not iterable
```

The library does not treat a null `submissionList` as “not signed in”.

### Authenticated access (verified live)

`whoami()` with a valid session:

```json
{
  "isSignedIn": true,
  "isMockUser": false,
  "isPremium": false,
  "userIdType": "number",
  "usernamePresent": true,
  "permissionCount": 0
}
```

`userId` is a number. Username is present (length omitted here). `isPremium` was false for this account; do not assume that field is always boolean for every cookie.

### Session expiration

**Not expired in this run**; lifetime was not measured.

Still unverified live, from source + community reports:

- Session cookies last on the order of weeks (`_session_expiry` in the JWT is 1209600 seconds = 14 days — **this claim is from decoding the cookie locally during discovery, not from an expiry test**).
- Expired session often still returns HTTP 200 with `submissionList: null` (same crash path as logged-out).
- CSRF mismatch has been reported as HTTP 499.

Treat an expired cookie as a first-class ingest error: call `whoami()` before `submissions()`, and guard null `submissionList`.

---

## 3. Submission history

### Personal history (`submissions()`) — verified live

`submissions({ limit: 10, offset: 0 })` returned 10 rows. Status mix in that window:

| statusDisplay | count |
|---|---|
| Accepted | 7 |
| Runtime Error | 2 |
| Time Limit Exceeded | 1 |

Unsuccessful submissions **are included**. All 10 ids were unique; 6 distinct `titleSlug`s.

Live fields on each list row:

| Field | Live type | Sample | Notes |
|---|---|---|---|
| `id` | number | `2208856395` | Unique submission id. **Larger than 32-bit signed int** (`2^31-1`). Store as 64-bit integer or string. |
| `lang` | string | `"python3"` | Language slug, not display name |
| `time` | string | `"2 days"` | Relative, locale-ish, **not a timestamp** |
| `timestamp` | number | `1796322291000` | **Milliseconds** after library transform. `new Date(ts)` → `2026-12-03T18:24:51.000Z` |
| `statusDisplay` | string | `"Accepted"` | Also `"Runtime Error"`, `"Time Limit Exceeded"` in this sample |
| `runtime` | number | `0` | Milliseconds; `parseInt`, so `"N/A"` becomes `0` |
| `url` | string | `"/submissions/detail/2208856395/"` | Path only |
| `isPending` | boolean | `false` | Library maps `"Not Pending"` → `false` |
| `title` | string | `"Ugly Number III"` | |
| `memory` | number | `19.3` | **Megabytes** (`parseFloat` of a display string) |
| `titleSlug` | string | `"ugly-number-iii"` | Join key to `problem()` |

Library post-processing (confirmed against live values):

| Wire field | After `leetcode-query` |
|---|---|
| `id` (string) | `parseInt` → **number** |
| `timestamp` (unix seconds) | `parseInt * 1000` → **milliseconds** |
| `isPending` | **boolean** |
| `runtime` | `parseInt` or `0` |
| `memory` | `parseFloat` or `0` (MB) |

The TypeScript comment that list `timestamp` is “Unix Time in Seconds” is **wrong after the transform**.

Slug filter is real: `submissions({ limit: 5, slug: "ugly-number-iii" })` returned 1 row, all matching that slug.

### Public recent list (verified live, not a substitute)

`recent_submissions("lee215", 5)` returned 5 rows. `user("lee215").recentSubmissionList` returned 20 (the public cap). Fields: `title`, `titleSlug`, `timestamp` (**string** of unix **seconds**), `statusDisplay`, `lang`. **No submission id.**

Some public profiles return zero recent rows even when `matchedUser` exists.

`submissionCalendar` is a JSON string of `{ "<unix-day-seconds>": count }`. `submitStats` is aggregate AC/total by difficulty.

### Historical retrieval limits

| Path | Limit | Verified? |
|---|---|---|
| Public recent list | 20 | Yes |
| Authenticated `submissionList` | paginated; wrapper fetches ≤20 per GraphQL call until `hasNext` is false or `limit` is met | Yes for small pages (see §6). Full-history completeness **not** verified (out of scope). |
| Another user's full history on `.com` | not available | Prior research; not re-tested |

---

## 4. Submission details

`submission(id)` returned a payload for both an Accepted row and a Runtime Error row. Source code was present in both (omitted here). List `id` matched detail `id`.

### Identifier / join fields

| Field | Accepted sample | Notes |
|---|---|---|
| `id` | `2208856395` (number) | Same as list id |
| `question.questionId` | `"1307"` (string) | Internal id; **not** the displayed number |
| `question.titleSlug` | `"ugly-number-iii"` | Matches list `titleSlug` |
| `lang.name` | `"python3"` | Matches list `lang` |
| `lang.verboseName` | `"Python3"` | Display name |
| `timestamp` | `1796322292` (number) | **Unix seconds**, not milliseconds. One second off the list value (`…291000` ms vs `…292` s) |
| `statusCode` | `10` Accepted; `15` Runtime Error; `14` TLE | Integer status; `statusDisplay` is only on the list endpoint |

`topicTags` on details was an **empty array** even though `problem("ugly-number-iii")` has tags. Do not take tags from `submission()`.

### Units that differ from the list endpoint

| Concept | List (`submissions()`) | Detail (`submission()`) |
|---|---|---|
| timestamp | ms number | seconds number |
| memory | MB float (`19.3`) | bytes number (`19312000`) |
| runtime | parsed int ms; `"N/A"` → `0` | `runtime` number plus `runtimeDisplay` (`"0 ms"` / `"N/A"`) |
| percentiles | absent | `runtimePercentile` / `memoryPercentile` (null on failures) |

### Fields by status (verified live)

| Field | Accepted | Runtime Error | Time Limit Exceeded |
|---|---|---|---|
| `code` | present (812 chars) | present (1762 chars) | present |
| `runtimeError` | `null` | string (e.g. IndentationError) | absent/false |
| `compileError` | `null` | `null` | `null` (no Compile Error in this window) |
| `lastTestcase` | `""` | present | present |
| `codeOutput` | `""` | `""` | empty |
| `expectedOutput` | `""` | present (`"bacd"`) | present |
| `totalCorrect` / `totalTestcases` | `53` / `53` | `0` / `36` | `868` / `876` |
| `runtimePercentile` | `100` | `null` | `null` |
| `memoryPercentile` | `~30.02` | `null` | `null` |
| `runtimeDisplay` | `"0 ms"` | `"N/A"` | `"N/A"` |
| `notes` | `""` | `""` | not separately logged |
| `stdOutput` | `""` | `""` | |
| `fullCodeOutput` / `testDescriptions` / `testBodies` / `testInfo` | `null` | `null` | |

Sanitized Accepted shape (code and user omitted):

```json
{
  "id": 2208856395,
  "runtime": 0,
  "runtimeDisplay": "0 ms",
  "runtimePercentile": 100,
  "memory": 19312000,
  "memoryDisplay": "19.3 MB",
  "memoryPercentile": 30.02089999999999,
  "code": "<omitted length=812>",
  "timestamp": 1796322292,
  "statusCode": 10,
  "lang": { "name": "python3", "verboseName": "Python3" },
  "question": { "questionId": "1307", "titleSlug": "ugly-number-iii" },
  "runtimeError": null,
  "compileError": null,
  "lastTestcase": "",
  "codeOutput": "",
  "expectedOutput": "",
  "totalCorrect": 53,
  "totalTestcases": 53
}
```

### Consistently available vs status-dependent

**Consistently available** (present on AC and RE in this run): `id`, `code`, `timestamp`, `statusCode`, `lang`, `question.questionId`, `question.titleSlug`, `runtime`, `memory`, `totalCorrect`, `totalTestcases`, `flagType`.

**Status-dependent:** `runtimeError`, `lastTestcase`, `expectedOutput`, `runtimePercentile`, `memoryPercentile`, `runtimeDisplay` (`"N/A"` on failures).

**Unverified:** Compile Error payload; Wrong Answer `codeOutput`; whether `notes` is ever non-empty.

---

## 5. Problem metadata

### Verified live — `problem("two-sum")` (public)

```json
{
  "questionId": "1",
  "questionFrontendId": "1",
  "title": "Two Sum",
  "titleSlug": "two-sum",
  "difficulty": "Easy",
  "isPaidOnly": false,
  "topicTags": [
    { "name": "Array", "slug": "array" },
    { "name": "Hash Table", "slug": "hash-table" }
  ],
  "contentLength": 2034,
  "contentHasConstraints": true,
  "sampleTestCasePresent": true,
  "note": null
}
```

Live field types for `two-sum` (content omitted): `questionId` string, `questionFrontendId` string, `title` string, `titleSlug` string, `difficulty` string (`Easy`/`Medium`/`Hard`), `content` HTML string, `topicTags[]`, `sampleTestCase` string, `codeSnippets` array (19 langs), `hints` array, `stats`/`similarQuestions` encoded strings, `note`/`status` null when logged out.

### Internal vs frontend id (verified live)

`problem("ugly-number-iii")`:

| Field | Value |
|---|---|
| `questionId` | `"1307"` |
| `questionFrontendId` | `"1201"` |
| `titleSlug` | `"ugly-number-iii"` |

They **are not the same**. Both are strings. Submission details expose `questionId` + `titleSlug` but **not** `questionFrontendId`. Progress exposes `frontendId` (`"1201"`) + `titleSlug`.

Logged-in `problem()` additionally set `status: "ac"` and `note: ""` (empty string, not null). Logged-out `status`/`note` were `null`.

`daily()` on 2026-12-03: slug `sort-items-by-groups-respecting-dependencies`, difficulty Hard.

### Per-problem rollup (verified live)

`user_progress_questions({ skip: 0, limit: 5, questionStatus: "SOLVED" })`:

- `totalNum`: 297
- Sample fields: `titleSlug`, `frontendId`, `difficulty` (`"MEDIUM"` uppercase, unlike `problem().difficulty` `"Medium"`), `questionStatus` (`"SOLVED"`), `lastResult` (`"AC"`), `numSubmitted`, `lastSubmittedAt` (ISO-8601 with offset, e.g. `2026-12-03T18:24:52+00:00`)

This is **not** attempt history. It is one row per problem.

### Identifier to use for joins

1. **`titleSlug`** is the only identifier on every surface (list, details, problem, progress, public recent). Use it as the problem join key.
2. Store `questionId` (internal, from `problem()` / `submission().question`) and `questionFrontendId` (displayed number, from `problem()` / progress `frontendId`) as attributes. Never assume they are equal; never parse them as 32-bit ints without care (they are strings).
3. **`submission.id`** is the attempt primary key. It does not exist on the public recent list.

---

## 6. Pagination and reliability

### Verified live

`06-pagination.js` requested two 5-row pages and a combined 10-row fetch:

| Check | Result |
|---|---|
| `page0` / `page1` counts | 5 / 5 |
| Combined `limit: 10` count | 10 |
| Overlap between pages | **none** |
| `page0.concat(page1)` vs combined | **identical ids** |
| Ordering | **newest first** (timestamps strictly decreasing across pages) |

Library behaviour (source, consistent with live): each GraphQL call caps `limit` at 20; `offset` steps by 20; stop on `!hasNext` or collected length.

Public GraphQL and authenticated GraphQL both succeeded from Node in this environment (no Cloudflare 403).

Unauthenticated `submissions()` crashes instead of returning an empty list.

### Unverified

- Maximum accepted raw GraphQL `limit` (wrapper caps at 20)
- Rate-limit HTTP status (not probed, per spec)
- Whether very old submissions are truncated by LeetCode
- `hasNext` at the true end of a full account history

---

## Confirmed capabilities

- Unofficial GraphQL via `leetcode-query@2.0.1` works here for public **and** authenticated data.
- Cookie auth via `Credential.init(LEETCODE_SESSION)` + `whoami().isSignedIn`.
- Personal `submissions()` returns mixed statuses, numeric ids, slugs, and millisecond timestamps.
- `submission(id)` returns source code, error strings, testcase I/O, and percentiles; available for Accepted and failed runs.
- `problem(slug)` returns ids, title, difficulty, tags, HTML statement, constraints.
- `user_progress_questions` returns per-problem solved/attempted rollup.
- Pagination with `limit`/`offset` is newest-first, disjoint, and stable for small pages.
- Slug filter on `submissions()` works.

## Confirmed limitations

- No official API or bulk export.
- Public recent list is not a history API (cap 20, no id).
- Logged-out `submissions()` throws a TypeError.
- Timestamp **units differ by method**: list ms vs detail seconds vs progress ISO string vs public recent string-seconds.
- Memory **units differ**: list MB vs detail bytes.
- `questionId` ≠ `questionFrontendId` for some problems.
- Submission detail `topicTags` was empty; take tags from `problem()`.
- Submission ids exceed 32-bit signed integers.
- Relative `time` (`"2 days"`) is not usable as a stored timestamp.

## Unverified assumptions

- `submissionList` is complete for the entire account lifetime (only a small prefix was fetched).
- Compile Error / Wrong Answer field shapes match Runtime Error (TLE and RE were sampled; CE/WA were not).
- Session cookies last ~14 days (JWT claim, not an observed expiry).
- Cloudflare will not later block this User-Agent.
- `titleSlug` is stable for the lifetime of a problem.

## Blockers

None remaining for Phase 1A.

## Recommendations for the ingestion pipeline

Do not implement the pipeline yet (out of scope). When designing it:

1. Ingest the cookie owner's `submissions()` list, not public `recent_submissions`.
2. Join problems on `titleSlug`. Cache `problem(slug)` for `questionId`, `questionFrontendId`, difficulty, tags, statement.
3. Use `submission.id` as the attempt primary key; store it as a 64-bit int or string.
4. Normalize timestamps to UTC. If the value is `> 1e12`, it is milliseconds from `submissions()`. Detail `timestamp` is seconds. Progress uses ISO-8601.
5. Persist list `memory` as MB and detail `memory` as bytes, or convert explicitly. Do not mix.
6. Fetch `submission(id)` lazily; one request per attempt; it is the only source of code and error text.
7. Call `whoami()` first. Catch null `submissionList` / TypeError as expired session.
8. Stay inside the package limiter (20/10s). Sync incrementally by submission `id`.
9. Keep the session cookie out of logs, git, and client bundles. Save `.env` to disk before running scripts (an unsaved editor tab is not visible to Node).

## Script map

| Script | Purpose | Ran? |
|---|---|---|
| `01-package.js` | version, methods | yes |
| `02-auth.js` | `whoami()` | yes — `isSignedIn: true` |
| `03-submissions.js` | 10-row history sample | yes |
| `04-details.js` | one AC + one failure detail | yes |
| `05-problem.js` | problem metadata | yes |
| `06-pagination.js` | two small pages | yes |
| `run.js` | runs all of the above | yes, all succeeded |
| extra probe | slug filter, progress, TLE, id mismatch | yes |
