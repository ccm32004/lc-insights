/** Insert/upsert tests using an in-memory DB (no LeetCode network). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createDatabase } from "./db";
import { upsertProblem, upsertSubmission } from "./ingest";

const problem = {
  frontendId: "1",
  titleSlug: "two-sum",
  title: "Two Sum",
  officialDifficulty: "Easy",
  description: "Given an array of integers…",
  tags: ["Array", "Hash Table"],
};

test("upsert writes problem, tags, and submission; personal columns stay NULL", () => {
  const db = createDatabase(":memory:");
  try {
    upsertProblem(db, problem);
    upsertSubmission(db, {
      submissionId: 2208856395,
      frontendId: "1",
      timestamp: 1796322291000,
      status: "Accepted",
      language: "python3",
      code: "class Solution: pass",
      errorMessage: null,
    });

    const sub = db
      .prepare(
        `SELECT submission_id, frontend_id, timestamp, status, language, code,
                error_message, personal_difficulty, assistance_level, notes
         FROM submissions`
      )
      .get() as Record<string, unknown>;
    assert.equal(sub.submission_id, 2208856395);
    assert.equal(sub.frontend_id, "1");
    assert.equal(sub.timestamp, 1796322291000);
    assert.equal(sub.code, "class Solution: pass");
    assert.equal(sub.personal_difficulty, null);
    assert.equal(sub.notes, null);

    const tags = db
      .prepare(`SELECT tag_name FROM problem_tags ORDER BY tag_name`)
      .all() as Array<{ tag_name: string }>;
    assert.deepEqual(
      tags.map((t) => t.tag_name),
      ["Array", "Hash Table"]
    );
  } finally {
    db.close();
  }
});

test("rerun fills NULL code and does not overwrite notes", () => {
  const db = createDatabase(":memory:");
  try {
    upsertProblem(db, problem);
    upsertSubmission(db, {
      submissionId: 1,
      frontendId: "1",
      timestamp: 1000,
      status: "Runtime Error",
      language: "python3",
      code: null,
      errorMessage: null,
    });
    db.prepare(`UPDATE submissions SET notes = ? WHERE submission_id = 1`).run(
      "keep me"
    );

    upsertSubmission(db, {
      submissionId: 1,
      frontendId: "1",
      timestamp: 1000,
      status: "Runtime Error",
      language: "python3",
      code: "print(1)",
      errorMessage: "IndentationError",
    });

    const sub = db
      .prepare(`SELECT code, error_message, notes FROM submissions WHERE submission_id = 1`)
      .get() as { code: string; error_message: string; notes: string };
    assert.equal(sub.code, "print(1)");
    assert.equal(sub.error_message, "IndentationError");
    assert.equal(sub.notes, "keep me");
  } finally {
    db.close();
  }
});
