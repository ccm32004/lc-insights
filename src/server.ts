/**
 * Local HTTP server. Reads the SQLite history file only.
 * Does not call LeetCode. Bind is 127.0.0.1 so nothing on the LAN can hit it.
 *
 * Routes so far:
 *   GET /health              — is the process up, which .db file is open
 *   GET /api/problems        — search/filter your attempted problems
 *   GET /api/analytics/topics — per-tag or per-category counts (coverage, recency, struggles)
 */
import path from "node:path";
import express from "express";
import type { RecordedStatus, TopicGrouping } from "./analytics";
import { getTopicAnalytics, listProblems } from "./analytics";
import { createDatabase, listTables } from "./db";

const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT) || 3000;
const dbPath = process.argv[2] || path.join("data", "leetcode.db");

const db = createDatabase(dbPath);
const app = express();

/** JSON: { ok, dbPath, tables }. Used to check the process is up. */
app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    dbPath: path.resolve(dbPath),
    tables: listTables(db),
  });
});

/**
 * Read one query param as an integer, e.g. ?limit=20 → 20.
 * Missing or blank → undefined (caller uses its default).
 * "abc" or "1.5" → throws, so the route can answer 400.
 */
function optionalInt(raw: unknown): number | undefined {
  if (raw == null || raw === "") {
    return undefined;
  }

  const n = Number(raw);

  if (!Number.isInteger(n)) {
    throw new Error("expected an integer");
  }

  return n;
}

/**
 * Turn GET /api/problems?search=&topic=&difficulty=&recordedStatus=&limit=&offset=
 * into the options object listProblems expects.
 *
 * difficulty can be one comma string (?difficulty=Easy,Medium) or the name twice
 * (?difficulty=Easy&difficulty=Medium). recordedStatus must be attempted or solved.
 * Throws if limit/offset are not integers or recordedStatus is some other word.
 */
function problemsQuery(q: express.Request["query"]): {
  search?: string;
  topic?: string;
  difficulty?: string[];
  recordedStatus?: RecordedStatus;
  limit?: number;
  offset?: number;
} {
  const search = typeof q.search === "string" ? q.search : undefined;
  const topic = typeof q.topic === "string" ? q.topic : undefined;

  let difficulty: string[] | undefined;

  if (typeof q.difficulty === "string" && q.difficulty.length > 0) {
    difficulty = q.difficulty
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  } else if (Array.isArray(q.difficulty)) {
    difficulty = q.difficulty.filter((x): x is string => typeof x === "string");
  }

  const statusRaw = q.recordedStatus;
  let recordedStatus: RecordedStatus | undefined;

  if (typeof statusRaw === "string" && statusRaw.length > 0) {
    if (statusRaw !== "attempted" && statusRaw !== "solved") {
      throw new Error("recordedStatus must be attempted or solved");
    }

    recordedStatus = statusRaw;
  }

  return {
    search,
    topic,
    difficulty,
    recordedStatus,
    limit: optionalInt(q.limit),
    offset: optionalInt(q.offset),
  };
}

/**
 * List problems you have submissions for. No source code in this response;
 * each item has a url to the LeetCode page, where your submissions live.
 * Example: /api/problems?limit=5&recordedStatus=solved
 * Body: { items, total, nextOffset }. Bad query → 400 { error }.
 */
app.get("/api/problems", (req, res) => {
  try {
    const opts = problemsQuery(req.query);
    res.json(listProblems(db, opts));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: message });
  }
});

/**
 * Turn a query param into a list of strings.
 *
 * One value with commas:  ?topics=Array,Hash Table
 *   Express gives the string "Array,Hash Table" → ["Array", "Hash Table"]
 *
 * Same name twice:        ?topics=Array&topics=Hash Table
 *   Express gives ["Array", "Hash Table"] already. That is a repeated query key.
 *
 * Missing or blank → undefined (means "do not filter").
 */
function optionalStringList(raw: unknown): string[] | undefined {
  if (raw == null || raw === "") {
    return undefined;
  }

  if (typeof raw === "string") {
    const parts = raw
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    return parts;
  }

  if (Array.isArray(raw)) {
    return raw.filter((x): x is string => typeof x === "string");
  }

  return undefined;
}

/**
 * Turn GET /api/analytics/topics?groupBy=&topics=&recentWindowDays=&reviewIntervalDays=&limit=&offset=
 * into the options getTopicAnalytics expects (evaluatedAt is added on the route).
 *
 * groupBy is "tag" (default, one row per LeetCode tag) or "category"
 * (one row per NeetCode-style group from src/topics.ts).
 * topics filters which tags/categories to return; omit it to get all of them.
 * recentWindowDays is the "recent struggles" window (default 30 if omitted).
 * reviewIntervalDays is how many days idle counts as overdue (default 30).
 * Throws if groupBy is some other word or any number is not an integer.
 */
function topicsQuery(q: express.Request["query"]): {
  groupBy?: TopicGrouping;
  topics?: string[];
  recentWindowDays?: number;
  reviewIntervalDays?: number;
  limit?: number;
  offset?: number;
} {
  let groupBy: TopicGrouping | undefined;

  if (typeof q.groupBy === "string" && q.groupBy.length > 0) {
    if (q.groupBy !== "tag" && q.groupBy !== "category") {
      throw new Error("groupBy must be tag or category");
    }

    groupBy = q.groupBy;
  }

  return {
    groupBy,
    topics: optionalStringList(q.topics),
    recentWindowDays: optionalInt(q.recentWindowDays),
    reviewIntervalDays: optionalInt(q.reviewIntervalDays),
    limit: optionalInt(q.limit),
    offset: optionalInt(q.offset),
  };
}

/**
 * One JSON object per LeetCode tag (Array, DP, …) or, with groupBy=category,
 * per NeetCode-style category (Trees, Graphs, …). Not a ranked "practice this"
 * list. Each object is counts: attempted/solved, clean latest solve rate,
 * last practice, recent failures, overdue, plus Easy/Medium/Hard mix
 * (LeetCode and yours) and assistance mix. Notes are not included.
 * Example: /api/analytics/topics?groupBy=category
 * Example: /api/analytics/topics?topics=Array,Hash%20Table&limit=5
 * Body: { evaluatedAt, items, total, nextOffset }. evaluatedAt is Date.now()
 * so daysSincePractice is "days before this request".
 */
app.get("/api/analytics/topics", (req, res) => {
  try {
    const opts = topicsQuery(req.query);
    const evaluatedAt = Date.now();
    const page = getTopicAnalytics(db, { evaluatedAt, ...opts });

    res.json({ evaluatedAt, ...page });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: message });
  }
});

const server = app.listen(PORT, HOST, () => {
  console.error(`listening http://${HOST}:${PORT} db=${path.resolve(dbPath)}`);
});

/** Stop accepting requests, close SQLite, then exit. Ctrl+C sends SIGINT. */
function shutdown(): void {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
