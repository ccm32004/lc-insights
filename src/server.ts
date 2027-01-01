/**
 * Local HTTP server. Reads the SQLite history file only.
 * Does not call LeetCode. Bind is 127.0.0.1 so nothing on the LAN can hit it.
 *
 * Routes so far:
 *   GET /health                       — is the process up, which .db file is open
 *   GET /api/problems                 — search/filter your attempted problems
 *   GET /api/analytics/topics         — per-tag or per-category counts + priority
 *   GET /api/recommendations/review   — old problems to redo (maintenance / reinforcement)
 *   GET /api/settings                 — settings the server loaded at startup
 *
 * Settings come from data/settings.json if it exists (see src/settings.ts).
 * A bad settings file stops the server instead of starting with wrong numbers.
 */
import fs from "node:fs";
import path from "node:path";
import express from "express";
import type { RecordedStatus, TopicGrouping } from "./analytics";
import { getTopicAnalytics, listProblems } from "./analytics";
import { createDatabase, listTables } from "./db";
import { categoryPriorities, parseDifficultyParam, recommendReview } from "./recommend";
import type { RecommendMode } from "./recommend";
import { DEFAULT_SETTINGS_PATH, loadSettings } from "./settings";

const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT) || 3000;
const dbPath = process.argv[2] || path.join("data", "leetcode.db");

const settings = loadSettings();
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
 * reviewIntervalDays is how many days idle counts as overdue
 * (defaults to your settings, which default to 30).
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
 * per NeetCode-style category (Trees, Graphs, …). Category rows also get a
 * 0–1 `priority` from your recency/weakness/coverage weights. Each object is
 * counts: attempted/solved, weakness, last practice, recent failures, overdue,
 * plus Easy/Medium/Hard mix (LeetCode and yours) and assistance mix.
 * Example: /api/analytics/topics?groupBy=category
 * Example: /api/analytics/topics?topics=Array,Hash%20Table&limit=5
 * Body: { evaluatedAt, items, total, nextOffset }. evaluatedAt is Date.now()
 * so daysSincePractice is "days before this request".
 */
app.get("/api/analytics/topics", (req, res) => {
  try {
    const opts = topicsQuery(req.query);
    const evaluatedAt = Date.now();
    const page = getTopicAnalytics(db, {
      evaluatedAt,
      ...opts,
      reviewIntervalDays:
        opts.reviewIntervalDays ?? settings.reviewIntervalDays,
    });

    // Priority is only meaningful per category, not per raw tag.
    const items =
      opts.groupBy === "category"
        ? page.items.map((row) => ({
            ...row,
            priority: categoryPriorities([row], settings)[0].priority,
          }))
        : page.items;

    res.json({ evaluatedAt, ...page, items });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: message });
  }
});

/**
 * Turn GET /api/recommendations/review?mode=&category=&difficulty=&count=
 * into the options recommendReview expects.
 *
 * mode is required: maintenance (overdue categories) or reinforcement
 * (weak categories). difficulty is a comma list, e.g. Hard or Medium,Hard;
 * omit it to use your settings. count is 1–10; omit it for the default 3.
 * Throws if anything is missing or invalid.
 */
function reviewQuery(q: express.Request["query"]): {
  mode: RecommendMode;
  category?: string;
  difficulty?: string[];
  count?: number;
} {
  if (q.mode !== "maintenance" && q.mode !== "reinforcement") {
    throw new Error("mode must be maintenance or reinforcement");
  }

  const category =
    typeof q.category === "string" && q.category.trim() !== ""
      ? q.category
      : undefined;

  const difficulty =
    typeof q.difficulty === "string" && q.difficulty.length > 0
      ? parseDifficultyParam(q.difficulty)
      : undefined;

  return {
    mode: q.mode,
    category,
    difficulty,
    count: optionalInt(q.count),
  };
}

/**
 * Old problems to redo. Each item is { problem, category, reason };
 * problem is the same shape as a /api/problems row (title, url, …).
 * Empty items is a valid answer, e.g. nothing overdue.
 * Example: /api/recommendations/review?mode=maintenance
 * Example: /api/recommendations/review?mode=reinforcement&category=Graphs&count=5
 */
app.get("/api/recommendations/review", (req, res) => {
  try {
    const opts = reviewQuery(req.query);
    const result = recommendReview(db, {
      ...opts,
      evaluatedAt: Date.now(),
      settings,
    });

    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: message });
  }
});

/**
 * Settings the server loaded at startup, plus where the file lives and
 * whether it exists. Read-only: change data/settings.json and restart.
 */
app.get("/api/settings", (_req, res) => {
  res.json({
    settings,
    path: path.resolve(DEFAULT_SETTINGS_PATH),
    fileExists: fs.existsSync(DEFAULT_SETTINGS_PATH),
  });
});

const server = app.listen(PORT, HOST, () => {
  console.error(
    `listening http://${HOST}:${PORT} db=${path.resolve(dbPath)} settings=${path.resolve(DEFAULT_SETTINGS_PATH)}`
  );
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
