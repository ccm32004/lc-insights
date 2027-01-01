/** Fixture tests for review recommendations. In-memory SQLite only; no LeetCode. */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { MS_PER_DAY } from "./analytics";
import type { TopicAnalytics } from "./analytics";
import { createDatabase } from "./db";
import { upsertProblem, upsertSubmission } from "./ingest";
import {
  DEFAULT_SETTINGS,
  categoryPriorities,
  parseDifficultyParam,
  recommendReview,
} from "./recommend";

const NOW = 1_800_000_000_000;
const daysAgo = (n: number) => NOW - n * MS_PER_DAY;

/** Insert a problem with official tags and its submits. */
function seed(
  db: DatabaseSync,
  id: string,
  difficulty: string,
  tags: string[],
  attempts: Array<{ id: number; at: number; status: string }>
): void {
  upsertProblem(db, {
    frontendId: id,
    titleSlug: `p-${id}`,
    title: `P ${id}`,
    officialDifficulty: difficulty,
    description: null,
    tags,
  });

  for (const a of attempts) {
    upsertSubmission(db, {
      submissionId: a.id,
      frontendId: id,
      timestamp: a.at,
      status: a.status,
      language: "python3",
      code: "x",
      errorMessage: null,
    });
  }
}

/**
 * Linked List — overdue (last touched 60 days ago)
 *   LL0  Easy, clean solve 300 days ago    hidden by the default difficulty
 *   LL1  clean solve 200 days ago          struggle 0
 *   LL2  WA, WA, AC 60 days ago (Hard)     struggle 0.5
 * Trees — overdue (40 days)
 *   T1   clean solve 40 days ago           struggle 0
 * Stack — practised 2 days ago, not overdue
 *   S1   never solved                      struggle 1
 *   S2   clean solve 5 days ago            struggle 0
 * Everything not marked is Medium.
 */
function fixture(): DatabaseSync {
  const db = createDatabase(":memory:");

  seed(db, "10", "Easy", ["Linked List"], [
    { id: 100, at: daysAgo(300), status: "Accepted" },
  ]);
  seed(db, "11", "Medium", ["Linked List"], [
    { id: 110, at: daysAgo(200), status: "Accepted" },
  ]);
  seed(db, "12", "Hard", ["Linked List"], [
    { id: 120, at: daysAgo(60) - 3000, status: "Wrong Answer" },
    { id: 121, at: daysAgo(60) - 2000, status: "Wrong Answer" },
    { id: 122, at: daysAgo(60) - 1000, status: "Accepted" },
  ]);
  seed(db, "21", "Medium", ["Tree", "Binary Tree"], [
    { id: 210, at: daysAgo(40), status: "Accepted" },
  ]);
  seed(db, "31", "Medium", ["Stack"], [
    { id: 310, at: daysAgo(2), status: "Wrong Answer" },
  ]);
  seed(db, "32", "Medium", ["Stack"], [
    { id: 320, at: daysAgo(5), status: "Accepted" },
  ]);

  return db;
}

const ids = (r: { items: Array<{ problem: { frontendId: string } }> }) =>
  r.items.map((i) => i.problem.frontendId);

test("maintenance: overdue categories longest-idle first, oldest problem first, round robin", () => {
  const db = fixture();
  try {
    const r = recommendReview(db, { mode: "maintenance", evaluatedAt: NOW });

    // Linked List (60 days) before Trees (40); Stack is not overdue.
    assert.deepEqual(ids(r), ["11", "21", "12"]);
    assert.equal(r.items[0].category, "Linked List");
    assert.match(r.items[0].reason, /Linked List: last practised 60 days ago/);
    assert.match(r.items[0].reason, /200 days ago/);
    assert.ok(r.items.every((i) => i.category !== "Stack"));
  } finally {
    db.close();
  }
});

test("reinforcement: weakest category first, unsolved first, struggle-0 problems never returned", () => {
  const db = fixture();
  try {
    const r = recommendReview(db, { mode: "reinforcement", evaluatedAt: NOW });

    // Stack weakness 0.5 > Linked List 0.25 > Trees 0 (nothing to reinforce).
    assert.deepEqual(ids(r), ["31", "12"]);
    assert.match(r.items[0].reason, /Stack: 50% struggle\. Never solved/);
    assert.match(r.items[1].reason, /Took 3 submits/);
    assert.ok(r.items.every((i) => i.problem.struggleScore > 0));
  } finally {
    db.close();
  }
});

test("your rating reorders reinforcement; category filter is case-insensitive", () => {
  const db = fixture();
  try {
    // LL1 was a clean solve, but you rated it Hard → struggle 1, now first.
    db.prepare(
      `UPDATE submissions SET personal_difficulty = 'Hard' WHERE submission_id = 110`
    ).run();

    const r = recommendReview(db, {
      mode: "reinforcement",
      evaluatedAt: NOW,
      category: "linked list",
    });

    assert.deepEqual(ids(r), ["11", "12"]);
    assert.match(r.items[0].reason, /You rated it Hard\./);
  } finally {
    db.close();
  }
});

test("difficulty: Easy is off by default; explicit filter and count", () => {
  const db = fixture();
  try {
    // LL0 is the oldest Linked List problem but Easy, so the default skips it.
    const withEasy = recommendReview(db, {
      mode: "maintenance",
      evaluatedAt: NOW,
      difficulty: ["Easy", "Medium", "Hard"],
      count: 1,
    });
    assert.deepEqual(ids(withEasy), ["10"]);

    const hard = recommendReview(db, {
      mode: "maintenance",
      evaluatedAt: NOW,
      difficulty: ["Hard"],
    });
    assert.deepEqual(ids(hard), ["12"]);

    const one = recommendReview(db, { mode: "maintenance", evaluatedAt: NOW, count: 1 });
    assert.deepEqual(ids(one), ["11"]);
  } finally {
    db.close();
  }
});

test("a problem in two categories is recommended once", () => {
  const db = createDatabase(":memory:");
  try {
    // X is in Graphs and Trees; Graphs is idler, so X goes to Graphs.
    seed(db, "1", "Medium", ["Tree", "Graph Theory"], [
      { id: 10, at: daysAgo(100), status: "Accepted" },
    ]);
    seed(db, "2", "Medium", ["Tree"], [
      { id: 20, at: daysAgo(90), status: "Accepted" },
    ]);

    const r = recommendReview(db, { mode: "maintenance", evaluatedAt: NOW, count: 5 });

    assert.deepEqual(ids(r), ["1", "2"]);
    assert.deepEqual(
      r.items.map((i) => i.category),
      ["Graphs", "Trees"]
    );
  } finally {
    db.close();
  }
});

test("categoryPriorities: weighted recency/weakness/coverage; empty category is null", () => {
  const base = {
    solvedCount: 0,
    ratedCount: 0,
    lastAttemptAt: null,
    lastAcceptedAt: null,
    recentFailureCount: 0,
    recentUnresolvedCount: 0,
    unresolvedCount: 0,
    overdue: false,
    officialDifficulty: { easy: 0, medium: 0, hard: 0 },
    personalDifficulty: { easy: 0, medium: 0, hard: 0, unset: 0 },
    assistance: { none: 0, hints: 0, solution: 0, unset: 0 },
  };
  const tries: TopicAnalytics = {
    ...base,
    topic: "Tries",
    attemptedCount: 6,
    weakness: 0.25,
    daysSincePractice: 47,
  };
  const empty: TopicAnalytics = {
    ...base,
    topic: "Intervals",
    attemptedCount: 0,
    weakness: null,
    daysSincePractice: null,
  };

  const [t, e] = categoryPriorities([tries, empty], DEFAULT_SETTINGS);

  // recency 1 (47/30 capped), weakness 0.25, gap 1 - 6/40 = 0.85
  assert.equal(t.recency, 1);
  assert.equal(t.coverageGap, 0.85);
  assert.ok(Math.abs((t.priority ?? 0) - 0.6475) < 1e-9);
  assert.equal(e.priority, null);
});

test("bad inputs throw clear errors", () => {
  const db = fixture();
  try {
    const run = (extra: object) =>
      recommendReview(db, { mode: "maintenance", evaluatedAt: NOW, ...extra });

    assert.throws(() => run({ count: 0 }), /count must be/);
    assert.throws(() => run({ count: 11 }), /count must be/);
    assert.throws(() => run({ difficulty: ["Insane"] }), /difficulty must be/);
    assert.deepEqual(parseDifficultyParam(" Medium, Hard "), ["Medium", "Hard"]);
    assert.throws(() => parseDifficultyParam("Insane"), /difficulty must be/);
    assert.throws(() => parseDifficultyParam(""), /at least one/);
    assert.throws(() => run({ difficulty: [] }), /at least one/);
    assert.throws(() => run({ category: "Nope" }), /unknown category/);
    assert.throws(
      () => recommendReview(db, { mode: "bogus" as never, evaluatedAt: NOW }),
      /mode must be/
    );
  } finally {
    db.close();
  }
});
