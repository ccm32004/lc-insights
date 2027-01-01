/** Fixture tests for analytics. In-memory SQLite only; no LeetCode. */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import {
  DEFAULT_PAGE_LIMIT,
  MS_PER_DAY,
  getTopicAnalytics,
  listProblems,
} from "./analytics";
import { createDatabase } from "./db";
import { upsertProblem, upsertSubmission } from "./ingest";
import { CATEGORY_NAMES, categoriesForTags } from "./topics";

const T = 1_720_800_000_000;

/** Insert a problem, tags, and attempts. */
function seed(
  db: DatabaseSync,
  problem: {
    id: string;
    slug: string;
    title: string;
    difficulty: string;
    tags: string[];
  },
  attempts: Array<{ id: number; at: number; status: string }>
): void {
  upsertProblem(db, {
    frontendId: problem.id,
    titleSlug: problem.slug,
    title: problem.title,
    officialDifficulty: problem.difficulty,
    description: null,
    tags: problem.tags,
  });
  for (const a of attempts) {
    upsertSubmission(db, {
      submissionId: a.id,
      frontendId: problem.id,
      timestamp: a.at,
      status: a.status,
      language: "python3",
      code: "x",
      errorMessage: null,
    });
  }
}

test("multi-tag solved problem and attempted-only problem", () => {
  const db = createDatabase(":memory:");
  try {
    seed(
      db,
      { id: "1", slug: "two-sum", title: "Two Sum", difficulty: "Easy", tags: ["Array", "Hash Table"] },
      [
        { id: 10, at: T - 2 * MS_PER_DAY, status: "Wrong Answer" },
        { id: 11, at: T - MS_PER_DAY, status: "Accepted" },
      ]
    );
    seed(
      db,
      { id: "2", slug: "foo", title: "Foo", difficulty: "Medium", tags: ["Array"] },
      [{ id: 20, at: T - 3 * MS_PER_DAY, status: "Wrong Answer" }]
    );

    const page = listProblems(db);
    assert.equal(page.total, 2);
    const twoSum = page.items.find((p) => p.frontendId === "1");
    const foo = page.items.find((p) => p.frontendId === "2");
    assert.ok(twoSum && foo);
    assert.equal(twoSum.url, "https://leetcode.com/problems/two-sum/");
    assert.equal(twoSum.recordedStatus, "solved");
    assert.deepEqual(twoSum.tags, ["Array", "Hash Table"]);
    assert.equal(twoSum.submissionCount, 2);
    assert.equal(twoSum.failureCount, 1);
    assert.equal(foo.recordedStatus, "attempted");
    assert.equal(foo.lastAcceptedAt, null);

    const topics = getTopicAnalytics(db, { evaluatedAt: T, topics: ["Array", "Hash Table"] });
    const array = topics.items.find((t) => t.topic === "Array");
    const hash = topics.items.find((t) => t.topic === "Hash Table");
    assert.ok(array && hash);
    assert.equal(array.attemptedCount, 2);
    assert.equal(array.solvedCount, 1);
    assert.deepEqual(array.officialDifficulty, { easy: 1, medium: 1, hard: 0 });
    assert.deepEqual(array.personalDifficulty, {
      easy: 0,
      medium: 0,
      hard: 0,
      unset: 2,
    });
    assert.equal(hash.attemptedCount, 1);
    assert.equal(hash.solvedCount, 1);
  } finally {
    db.close();
  }
});

test("unknown topic is no-data, not overdue", () => {
  const db = createDatabase(":memory:");
  try {
    seed(
      db,
      { id: "1", slug: "two-sum", title: "Two Sum", difficulty: "Easy", tags: ["Array"] },
      [{ id: 1, at: T, status: "Accepted" }]
    );
    const page = getTopicAnalytics(db, { evaluatedAt: T, topics: ["NotARealTag"] });
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0].attemptedCount, 0);
    assert.equal(page.items[0].overdue, false);
    assert.equal(page.items[0].weakness, null);
    assert.equal(page.items[0].ratedCount, 0);
    assert.deepEqual(page.items[0].officialDifficulty, {
      easy: 0,
      medium: 0,
      hard: 0,
    });
  } finally {
    db.close();
  }
});

test("30-day overdue boundary: exactly 30 days is overdue, 29 is not", () => {
  const db = createDatabase(":memory:");
  try {
    seed(
      db,
      { id: "30", slug: "old", title: "Old", difficulty: "Easy", tags: ["Math"] },
      [{ id: 30, at: T - 30 * MS_PER_DAY, status: "Accepted" }]
    );
    seed(
      db,
      { id: "29", slug: "newer", title: "Newer", difficulty: "Easy", tags: ["Greedy"] },
      [{ id: 29, at: T - 29 * MS_PER_DAY, status: "Accepted" }]
    );
    const topics = getTopicAnalytics(db, { evaluatedAt: T, limit: 50 });
    const math = topics.items.find((t) => t.topic === "Math");
    const greedy = topics.items.find((t) => t.topic === "Greedy");
    assert.ok(math && greedy);
    assert.equal(math.daysSincePractice, 30);
    assert.equal(math.overdue, true);
    assert.equal(greedy.daysSincePractice, 29);
    assert.equal(greedy.overdue, false);
  } finally {
    db.close();
  }
});

test("attemptsOnLatestAcceptedDay counts the UTC day of the latest AC, not an earlier day", () => {
  const db = createDatabase(":memory:");
  try {
    const ac = T;
    const dayStart = ac - (ac % MS_PER_DAY);
    seed(
      db,
      { id: "5", slug: "day", title: "Day", difficulty: "Easy", tags: ["Array"] },
      [
        { id: 1, at: dayStart - 1000, status: "Wrong Answer" },
        { id: 2, at: dayStart + 1000, status: "Wrong Answer" },
        { id: 3, at: dayStart + 2000, status: "Accepted" },
        { id: 4, at: dayStart + 3000, status: "Accepted" },
      ]
    );
    const page = listProblems(db, { search: "day" });
    assert.equal(page.items[0].attemptsOnLatestAcceptedDay, 3);
  } finally {
    db.close();
  }
});

test("personal fields: null by default; latest Accepted values when set", () => {
  const db = createDatabase(":memory:");
  try {
    seed(
      db,
      { id: "7", slug: "bar", title: "Bar", difficulty: "Hard", tags: ["DP"] },
      [{ id: 70, at: T, status: "Accepted" }]
    );
    const before = listProblems(db).items[0];
    assert.equal(before.personalDifficulty, null);
    assert.equal(before.assistanceLevel, null);

    db.prepare(
      `UPDATE submissions SET personal_difficulty = ?, assistance_level = ? WHERE submission_id = ?`
    ).run("Hard", "Solution", 70);

    const after = listProblems(db).items[0];
    assert.equal(after.personalDifficulty, "Hard");
    assert.equal(after.assistanceLevel, "Solution");
  } finally {
    db.close();
  }
});

test("unrated weakness uses the latest solve day, so a clean redo beats a messy first solve", () => {
  const db = createDatabase(":memory:");
  try {
    const today = T - (T % MS_PER_DAY);
    const longAgo = today - 300 * MS_PER_DAY;

    // Messy in the past, clean redo today → score 0.
    seed(
      db,
      { id: "1", slug: "redo", title: "Redo", difficulty: "Easy", tags: ["Array"] },
      [
        { id: 10, at: longAgo, status: "Wrong Answer" },
        { id: 11, at: longAgo + 1000, status: "Wrong Answer" },
        { id: 12, at: longAgo + 2000, status: "Accepted" },
        { id: 13, at: today + 1000, status: "Accepted" },
      ]
    );

    // Latest solve took 3 submits that day → score 0.5.
    seed(
      db,
      { id: "2", slug: "messy", title: "Messy", difficulty: "Medium", tags: ["Array"] },
      [
        { id: 20, at: today + 1000, status: "Wrong Answer" },
        { id: 21, at: today + 2000, status: "Runtime Error" },
        { id: 22, at: today + 3000, status: "Accepted" },
      ]
    );

    // Never solved → score 1.
    seed(
      db,
      { id: "3", slug: "stuck", title: "Stuck", difficulty: "Hard", tags: ["Array"] },
      [{ id: 30, at: today + 1000, status: "Wrong Answer" }]
    );

    const array = getTopicAnalytics(db, {
      evaluatedAt: today + MS_PER_DAY,
      topics: ["Array"],
    }).items[0];

    assert.equal(array.attemptedCount, 3);
    assert.equal(array.solvedCount, 2);
    assert.equal(array.unresolvedCount, 1);
    assert.equal(array.weakness, 0.5);
    assert.equal(array.ratedCount, 0);
  } finally {
    db.close();
  }
});

test("your rating beats submit counts in both directions", () => {
  const db = createDatabase(":memory:");
  try {
    // One clean submit, but you needed the Solution → 1.
    seed(
      db,
      { id: "1", slug: "looked-it-up", title: "Looked It Up", difficulty: "Easy", tags: ["Graph Theory"] },
      [{ id: 10, at: T, status: "Accepted" }]
    );

    // Messy submits, but you rated it Easy with no help (typos) → 0.
    seed(
      db,
      { id: "2", slug: "typos", title: "Typos", difficulty: "Medium", tags: ["Graph Theory"] },
      [
        { id: 20, at: T, status: "Wrong Answer" },
        { id: 21, at: T + 1000, status: "Wrong Answer" },
        { id: 22, at: T + 2000, status: "Accepted" },
      ]
    );

    const rate = db.prepare(
      `UPDATE submissions SET personal_difficulty = ?, assistance_level = ? WHERE submission_id = ?`
    );
    rate.run("Easy", "Solution", 10);
    rate.run("Easy", "None", 22);

    const problems = listProblems(db).items;
    const lookedUp = problems.find((p) => p.frontendId === "1");
    const typos = problems.find((p) => p.frontendId === "2");
    assert.ok(lookedUp && typos);
    assert.equal(lookedUp.struggleScore, 1);
    assert.equal(lookedUp.struggleSource, "rating");
    assert.equal(typos.struggleScore, 0);
    assert.equal(typos.struggleSource, "rating");

    const graphs = getTopicAnalytics(db, {
      evaluatedAt: T + MS_PER_DAY,
      topics: ["Graph Theory"],
    }).items[0];
    assert.equal(graphs.weakness, 0.5);
    assert.equal(graphs.ratedCount, 2);
  } finally {
    db.close();
  }
});

test("topic row counts official mix, personal difficulty, and assistance", () => {
  const db = createDatabase(":memory:");
  try {
    seed(
      db,
      { id: "1", slug: "easy-one", title: "Easy One", difficulty: "Easy", tags: ["Array"] },
      [{ id: 10, at: T, status: "Accepted" }]
    );
    seed(
      db,
      { id: "2", slug: "hard-one", title: "Hard One", difficulty: "Hard", tags: ["Array"] },
      [{ id: 20, at: T, status: "Accepted" }]
    );

    db.prepare(
      `UPDATE submissions SET personal_difficulty = ?, assistance_level = ? WHERE submission_id = ?`
    ).run("Easy", "None", 10);

    db.prepare(
      `UPDATE submissions SET personal_difficulty = ?, assistance_level = ? WHERE submission_id = ?`
    ).run("Hard", "Solution", 20);

    const topics = getTopicAnalytics(db, { evaluatedAt: T, topics: ["Array"] });
    const array = topics.items[0];

    assert.deepEqual(array.officialDifficulty, { easy: 1, medium: 0, hard: 1 });
    assert.deepEqual(array.personalDifficulty, {
      easy: 1,
      medium: 0,
      hard: 1,
      unset: 0,
    });
    assert.deepEqual(array.assistance, {
      none: 1,
      hints: 0,
      solution: 1,
      unset: 0,
    });
  } finally {
    db.close();
  }
});

test("categoriesForTags: specific groups win; Arrays & Hashing only as fallback", () => {
  assert.deepEqual(categoriesForTags(["Array", "Sliding Window", "String"]), [
    "Sliding Window",
  ]);
  assert.deepEqual(categoriesForTags(["Array", "Hash Table"]), ["Arrays & Hashing"]);
  assert.deepEqual(categoriesForTags(["Array", "Matrix", "Simulation"]), ["Matrix"]);
  assert.deepEqual(categoriesForTags(["Tree", "Depth-First Search", "Graph Theory"]), [
    "Trees",
    "Graphs",
  ]);
  assert.deepEqual(categoriesForTags(["Manacher"]), []);
});

test("groupBy category: one row per category, problems counted once per category", () => {
  const db = createDatabase(":memory:");
  try {
    // Three matching tags, still one problem in Trees.
    seed(
      db,
      {
        id: "1",
        slug: "tree",
        title: "Tree",
        difficulty: "Easy",
        tags: ["Tree", "Binary Tree", "Depth-First Search"],
      },
      [{ id: 10, at: T, status: "Accepted" }]
    );

    // Sliding Window, not Arrays & Hashing.
    seed(
      db,
      {
        id: "2",
        slug: "window",
        title: "Window",
        difficulty: "Medium",
        tags: ["Array", "Sliding Window"],
      },
      [{ id: 20, at: T, status: "Accepted" }]
    );

    // Only generic tags → Arrays & Hashing.
    seed(
      db,
      { id: "3", slug: "hash", title: "Hash", difficulty: "Easy", tags: ["Array", "Hash Table"] },
      [{ id: 30, at: T, status: "Accepted" }]
    );

    // Rare tag only → no category at all.
    seed(
      db,
      { id: "4", slug: "rare", title: "Rare", difficulty: "Hard", tags: ["Manacher"] },
      [{ id: 40, at: T, status: "Accepted" }]
    );

    const page = getTopicAnalytics(db, {
      evaluatedAt: T,
      groupBy: "category",
      limit: 50,
    });
    const row = (name: string) => page.items.find((t) => t.topic === name);

    assert.equal(page.total, CATEGORY_NAMES.length);
    assert.equal(page.items[0].topic, "Arrays & Hashing");
    assert.equal(row("Trees")?.attemptedCount, 1);
    assert.equal(row("Sliding Window")?.attemptedCount, 1);
    assert.equal(row("Arrays & Hashing")?.attemptedCount, 1);
    assert.equal(row("Manacher"), undefined);

    // A category with no problems is an empty row, not overdue.
    assert.equal(row("Tries")?.attemptedCount, 0);
    assert.equal(row("Tries")?.overdue, false);
  } finally {
    db.close();
  }
});

test("listProblems paginates and default page size is 20", () => {
  const db = createDatabase(":memory:");
  try {
    for (let i = 0; i < 3; i++) {
      seed(
        db,
        {
          id: String(i),
          slug: `p-${i}`,
          title: `P ${i}`,
          difficulty: "Easy",
          tags: ["Array"],
        },
        [{ id: 100 + i, at: T - i * MS_PER_DAY, status: "Accepted" }]
      );
    }
    const page = listProblems(db, { limit: 2, offset: 0 });
    assert.equal(page.total, 3);
    assert.equal(page.items.length, 2);
    assert.equal(page.nextOffset, 2);
    assert.equal(DEFAULT_PAGE_LIMIT, 20);
  } finally {
    db.close();
  }
});
