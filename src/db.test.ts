/** Constraint tests for createDatabase (FKs, CHECKs, re-init). */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createDatabase, listTables } from "./db";

/** Fixture used by several tests (frontend_id 1201 / Ugly Number III). */
function insertProblem(db: ReturnType<typeof createDatabase>) {
  db.prepare(
    `INSERT INTO problems (frontend_id, title_slug, title, official_difficulty, description)
     VALUES (?, ?, ?, ?, ?)`
  ).run("1201", "ugly-number-iii", "Ugly Number III", "Medium", null);
}

test("createDatabase applies four tables on a file path", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "leetcode-db-"));
  const dbPath = path.join(dir, "scratch.db");
  const db = createDatabase(dbPath);
  try {
    assert.deepEqual(listTables(db), [
      "personal_tags",
      "problem_tags",
      "problems",
      "submissions",
    ]);
    assert.equal(fs.existsSync(dbPath), true);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("foreign keys reject a submission without a problem", () => {
  const db = createDatabase(":memory:");
  try {
    assert.throws(
      () =>
        db
          .prepare(
            `INSERT INTO submissions (
               submission_id, frontend_id, timestamp, status, language
             ) VALUES (?, ?, ?, ?, ?)`
          )
          .run(2208856395, "1201", 1796322291000, "Accepted", "python3"),
      /FOREIGN KEY/i
    );
  } finally {
    db.close();
  }
});

test("submission can reference an existing problem; tags enforce composite keys", () => {
  const db = createDatabase(":memory:");
  try {
    insertProblem(db);

    db.prepare(
      `INSERT INTO submissions (
         submission_id, frontend_id, timestamp, status, language, code, error_message
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      2208856395,
      "1201",
      1796322291000,
      "Accepted",
      "python3",
      "class Solution: pass",
      null
    );

    db.prepare(
      `INSERT INTO problem_tags (frontend_id, tag_name) VALUES (?, ?)`
    ).run("1201", "Math");

    assert.throws(
      () =>
        db
          .prepare(
            `INSERT INTO problem_tags (frontend_id, tag_name) VALUES (?, ?)`
          )
          .run("1201", "Math"),
      /UNIQUE|PRIMARY KEY/i
    );

    db.prepare(
      `INSERT INTO personal_tags (submission_id, tag_name, tag_type)
       VALUES (?, ?, ?)`
    ).run(2208856395, "binary search", "used");

    const personal = db
      .prepare(
        `SELECT personal_difficulty, assistance_level, notes FROM submissions`
      )
      .get() as {
      personal_difficulty: string | null;
      assistance_level: string | null;
      notes: string | null;
    };
    assert.equal(personal.personal_difficulty, null);
    assert.equal(personal.assistance_level, null);
    assert.equal(personal.notes, null);
  } finally {
    db.close();
  }
});

test("difficulty and assistance CHECKs reject invalid values", () => {
  const db = createDatabase(":memory:");
  try {
    assert.throws(
      () =>
        db
          .prepare(
            `INSERT INTO problems (frontend_id, title_slug, title, official_difficulty)
             VALUES (?, ?, ?, ?)`
          )
          .run("1", "two-sum", "Two Sum", "EASY"),
      /CHECK/i
    );

    insertProblem(db);
    assert.throws(
      () =>
        db
          .prepare(
            `INSERT INTO submissions (
               submission_id, frontend_id, timestamp, status, language, personal_difficulty
             ) VALUES (?, ?, ?, ?, ?, ?)`
          )
          .run(1, "1201", 1, "Accepted", "python3", "easy"),
      /CHECK/i
    );
  } finally {
    db.close();
  }
});

test("re-running schema on an existing database is a no-op", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "leetcode-db-"));
  const dbPath = path.join(dir, "scratch.db");
  const first = createDatabase(dbPath);
  insertProblem(first);
  first.close();

  const second = createDatabase(dbPath);
  try {
    const row = second
      .prepare(`SELECT title FROM problems WHERE frontend_id = ?`)
      .get("1201") as { title: string };
    assert.equal(row.title, "Ugly Number III");
  } finally {
    second.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
