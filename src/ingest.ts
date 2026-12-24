/** Fetch newest submissions in list pages and upsert problems, tags, and attempts. */
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { LeetCode } from "leetcode-query";
import {
  codeOrNull,
  emptyToNull,
  errorMessage,
  htmlToMarkdown,
  officialDifficulty,
} from "./normalize";

export type IngestFailure = {
  submissionId: number | null;
  slug: string | null;
  stage: "problem" | "details" | "insert";
  message: string;
};

export type IngestSummary = {
  listed: number;
  inserted: number;
  problems: number;
  failures: IngestFailure[];
};

type ProblemRow = {
  frontendId: string;
  titleSlug: string;
  title: string;
  officialDifficulty: string;
  description: string | null;
  tags: string[];
};

/** Append this run's failures to data/ingest-failures.jsonl (gitignored). */
function appendFailureLog(failures: IngestFailure[]): void {
  if (failures.length === 0) return;
  const dir = path.resolve(__dirname, "../data");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "ingest-failures.jsonl");
  const lines = failures.map((f) => JSON.stringify(f)).join("\n") + "\n";
  fs.appendFileSync(file, lines);
}

/** Insert or update a problem and add any new official tags. */
function upsertProblem(db: DatabaseSync, problem: ProblemRow): void {
  db.prepare(
    `INSERT INTO problems (frontend_id, title_slug, title, official_difficulty, description)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(frontend_id) DO UPDATE SET
       title_slug = excluded.title_slug,
       title = excluded.title,
       official_difficulty = excluded.official_difficulty,
       description = excluded.description`
  ).run(
    problem.frontendId,
    problem.titleSlug,
    problem.title,
    problem.officialDifficulty,
    problem.description
  );

  const insertTag = db.prepare(
    `INSERT OR IGNORE INTO problem_tags (frontend_id, tag_name) VALUES (?, ?)`
  );
  for (const tag of problem.tags) {
    insertTag.run(problem.frontendId, tag);
  }
}

/** Insert a submission, or fill NULL code/error on retry. Does not touch personal_* or notes. */
function upsertSubmission(
  db: DatabaseSync,
  row: {
    submissionId: number;
    frontendId: string;
    timestamp: number;
    status: string;
    language: string;
    code: string | null;
    errorMessage: string | null;
  }
): void {
  db.prepare(
    `INSERT INTO submissions (
       submission_id, frontend_id, timestamp, status, code, language, error_message
     ) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(submission_id) DO UPDATE SET
       frontend_id = excluded.frontend_id,
       timestamp = excluded.timestamp,
       status = excluded.status,
       language = excluded.language,
       code = COALESCE(submissions.code, excluded.code),
       error_message = CASE
         WHEN submissions.code IS NOT NULL THEN submissions.error_message
         ELSE excluded.error_message
       END`
  ).run(
    row.submissionId,
    row.frontendId,
    row.timestamp,
    row.status,
    row.code,
    row.language,
    row.errorMessage
  );
}

function isAuthError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /isSignedIn|unauthorized|401|not signed in|session cookie/i.test(msg);
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/** Retry a LeetCode call up to 3 times. Auth failures are not retried. */
async function withRetry<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const attempts = 3;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      if (isAuthError(err) || i === attempts) throw err;
      console.log(
        `retry ${i}/${attempts} ${label}: ${err instanceof Error ? err.message : String(err)}`
      );
      await sleep(400 * i);
    }
  }
  throw new Error(`withRetry exhausted: ${label}`);
}

/** One submission(id) call. Empty payload is valid (no source). Throws are retried. */
async function fetchSubmissionDetail(
  lc: LeetCode,
  submissionId: number
): Promise<{ code: string | null; errorMessage: string | null } | null> {
  const detail = await withRetry(`submission(${submissionId})`, () =>
    lc.submission(submissionId)
  );
  if (!detail) return null;
  return {
    code: codeOrNull(detail.code),
    errorMessage: errorMessage(detail),
  };
}

/** True when this submission_id is already in SQLite (code may be NULL). */
function hasStoredSubmission(db: DatabaseSync, submissionId: number): boolean {
  const row = db
    .prepare(`SELECT 1 AS ok FROM submissions WHERE submission_id = ?`)
    .get(submissionId) as { ok: number } | undefined;
  return row != null;
}

/** Fetch problem metadata by slug; reuse cache so the same slug is only requested once. */
async function loadProblem(
  lc: LeetCode,
  cache: Map<string, ProblemRow>,
  slug: string
): Promise<ProblemRow> {
  const hit = cache.get(slug);
  if (hit) return hit;
  const problem = await withRetry(`problem(${slug})`, () => lc.problem(slug));
  if (!problem) {
    throw new Error(`problem(${slug}) returned empty`);
  }
  const row: ProblemRow = {
    frontendId: String(problem.questionFrontendId),
    titleSlug: problem.titleSlug,
    title: problem.title,
    officialDifficulty: officialDifficulty(problem.difficulty),
    description: htmlToMarkdown(problem.content),
    tags: (problem.topicTags || [])
      .map((t) => emptyToNull(t.name))
      .filter((name): name is string => name != null),
  };
  cache.set(slug, row);
  return row;
}

const LIST_PAGE_SIZE = 20;

/** Next list offset: last complete page of 20. Partial last page is fetched again. */
function resumeListOffset(db: DatabaseSync): number {
  const row = db.prepare(`SELECT COUNT(*) AS n FROM submissions`).get() as { n: number };
  return Math.floor(row.n / LIST_PAGE_SIZE) * LIST_PAGE_SIZE;
}

/**
 * Fetches recent LeetCode submissions in list pages, enriches them with
 * problem metadata and submission details, and upserts them into SQLite.
 *
 * LeetCode returns at most 20 list rows per request. `limit` is how many
 * rows to process this run. `maxPages` defaults to 1 so a run cannot walk
 * the rest of history until we raise it.
 *
 * Starts at `startOffset` if given; otherwise at the last complete page
 * already stored (COUNT rounded down to 20). That avoids re-calling
 * submissions() for pages we already ingested.
 *
 * Skips list rows already in SQLite, including those with NULL code.
 * NULL code is kept as-is (empty source is valid). We do not refetch it.
 * Skips the rest of a row when problem metadata cannot be retrieved.
 * Each problem-submission pair is written atomically.
 *
 * Returns a summary of stored submissions, unique problems,
 * and ingestion failures.
 */
export async function ingestRecent(
  lc: LeetCode,
  db: DatabaseSync,
  limit = 5,
  maxPages = 1,
  startOffset?: number
): Promise<IngestSummary> {
  const cache = new Map<string, ProblemRow>();
  const failures: IngestFailure[] = [];
  let inserted = 0;
  let listed = 0;
  const problemIds = new Set<string>();
  let offset = startOffset ?? resumeListOffset(db);
  let pages = 0;
  console.log(`resume list offset=${offset}`);

  while (listed < limit && pages < maxPages) {
    const pageLimit = Math.min(LIST_PAGE_SIZE, limit - listed);
    const page = await lc.submissions({ limit: pageLimit, offset });
    pages += 1;
    console.log(`list page ${pages} offset=${offset} got=${page.length}`);
    if (page.length === 0) break;

    for (const item of page) {
      /** Failure JSON for this list row. `message` may be an Error or a string. */
      function failureJson(stage: IngestFailure["stage"], message: unknown): IngestFailure {
        return {
          submissionId: item.id,
          slug: item.titleSlug,
          stage,
          message: message instanceof Error ? message.message : String(message),
        };
      }

      if (hasStoredSubmission(db, item.id)) {
        console.log(`${item.id}  skip  ${item.titleSlug}  already stored`);
        continue;
      }

      let problem: ProblemRow;
      try {
        problem = await loadProblem(lc, cache, item.titleSlug);
      } catch (err) {
        failures.push(failureJson("problem", err));
        continue;
      }

      let code: string | null = null;
      let errText: string | null = null;
      try {
        const detail = await fetchSubmissionDetail(lc, item.id);
        if (detail) {
          code = detail.code;
          errText = detail.errorMessage;
        }
      } catch (err) {
        if (isAuthError(err)) throw err;
        failures.push(failureJson("details", err));
      }

      try {
        db.exec("BEGIN");
        upsertProblem(db, problem);
        upsertSubmission(db, {
          submissionId: item.id,
          frontendId: problem.frontendId,
          timestamp: item.timestamp,
          status: item.statusDisplay,
          language: item.lang,
          code,
          errorMessage: errText,
        });
        db.exec("COMMIT");
        inserted += 1;
        problemIds.add(problem.frontendId);
        console.log(
          `${item.id}  ${item.statusDisplay}  ${item.titleSlug}  code=${code != null}  error_message=${errText != null}`
        );
      } catch (err) {
        db.exec("ROLLBACK");
        failures.push(failureJson("insert", err));
      }
    }

    listed += page.length;
    if (page.length < pageLimit) break;
    offset += page.length;
  }

  appendFailureLog(failures);
  return {
    listed,
    inserted,
    problems: problemIds.size,
    failures,
  };
}

export { upsertProblem, upsertSubmission };
