/**
 * Which old problems to redo. Deterministic, no AI, no LeetCode, no writes.
 *
 * Two separate queues, so a weak category can never push overdue ones out:
 *   maintenance   — categories with no practice in reviewIntervalDays+ days;
 *                   inside each, the problem you did longest ago first
 *   reinforcement — categories ordered by weakness (struggle score); inside
 *                   each, unsolved first, then the problems you struggled on most
 *
 * Only problems you have already attempted are ever returned. New problems
 * are a later step (the AI suggests, the backend validates).
 *
 * Also computes a 0–1 priority per category (recency, weakness, coverage gap)
 * for display; the queues above do not depend on it except as a tie-break.
 */
import type { DatabaseSync } from "node:sqlite";
import {
  MS_PER_DAY,
  getTopicAnalytics,
  listAllProblemSummaries,
} from "./analytics";
import type { ProblemSummary, TopicAnalytics } from "./analytics";
import { CATEGORY_NAMES, categoriesForTags } from "./topics";

export type RecommendMode = "maintenance" | "reinforcement";

/**
 * Knobs for ranking. Chunk 2 loads these from data/settings.json.
 *
 * reviewIntervalDays — idle this many days → category is overdue
 * coverageTarget     — this many problems in a category counts as "enough"
 * weights            — how much each signal counts in the category priority;
 *                      they are normalized, so only their ratio matters
 * difficulty         — LeetCode difficulties to recommend from; Easy is off by
 *                      default so old warm-up problems don't fill the queues
 */
export type RecommendSettings = {
  reviewIntervalDays: number;
  coverageTarget: number;
  weights: { recency: number; weakness: number; coverage: number };
  difficulty: string[];
};

export const DEFAULT_SETTINGS: RecommendSettings = {
  reviewIntervalDays: 30,
  coverageTarget: 40,
  weights: { recency: 0.45, weakness: 0.45, coverage: 0.1 },
  difficulty: ["Medium", "Hard"],
};

export const DEFAULT_COUNT = 3;
export const MAX_COUNT = 10;

const DIFFICULTIES = ["Easy", "Medium", "Hard"];

/**
 * One category's priority and the three signals behind it, each 0–1.
 * All null for a category with no problems ("no data", not overdue).
 */
export type CategoryPriority = {
  category: string;
  priority: number | null;
  recency: number | null;
  weakness: number | null;
  coverageGap: number | null;
};

/** One recommended problem, the category it was picked for, and why. */
export type Recommendation = {
  problem: ProblemSummary;
  category: string;
  reason: string;
};

export type ReviewOptions = {
  mode: RecommendMode;
  /** Clock for "days ago"; the HTTP route passes Date.now(). */
  evaluatedAt: number;
  /** Only this category (case-insensitive). Omit for all categories. */
  category?: string;
  /** LeetCode difficulties; defaults to settings.difficulty. */
  difficulty?: string[];
  /** How many problems; default 3, max 10. */
  count?: number;
  settings?: RecommendSettings;
};

export type ReviewResult = {
  mode: RecommendMode;
  evaluatedAt: number;
  items: Recommendation[];
};

/**
 * Priority for each category: a weighted average of
 *   recency      = min(days since practice / reviewIntervalDays, 1)
 *   weakness     = the category's average struggle score
 *   coverageGap  = max(0, 1 - problems / coverageTarget)
 *
 * Example with default weights (0.45 / 0.45 / 0.10): 47 days idle (recency 1),
 * weakness 0.25, 6 problems (gap 0.85) → 0.45 + 0.1125 + 0.085 = 0.65.
 */
export function categoryPriorities(
  topics: TopicAnalytics[],
  settings: RecommendSettings
): CategoryPriority[] {
  return topics.map((t) => {
    if (t.attemptedCount === 0) {
      return {
        category: t.topic,
        priority: null,
        recency: null,
        weakness: null,
        coverageGap: null,
      };
    }

    const recency =
      t.daysSincePractice == null
        ? null
        : Math.min(t.daysSincePractice / settings.reviewIntervalDays, 1);
    const weakness = t.weakness;
    const coverageGap = Math.max(
      0,
      1 - t.attemptedCount / settings.coverageTarget
    );

    const w = settings.weights;
    const parts: Array<[number | null, number]> = [
      [recency, w.recency],
      [weakness, w.weakness],
      [coverageGap, w.coverage],
    ];

    // Unknown signals drop out of both the sum and the weight total.
    let sum = 0;
    let weightTotal = 0;

    for (const [value, weight] of parts) {
      if (value != null) {
        sum += value * weight;
        weightTotal += weight;
      }
    }

    return {
      category: t.topic,
      priority: weightTotal === 0 ? null : sum / weightTotal,
      recency,
      weakness,
      coverageGap,
    };
  });
}

/** Whole days from timestamp to evaluatedAt. */
function daysAgo(evaluatedAt: number, timestamp: number | null): number | null {
  if (timestamp == null) {
    return null;
  }

  return Math.floor((evaluatedAt - timestamp) / MS_PER_DAY);
}

/** Throw unless count is a whole number from 1 to MAX_COUNT. */
function checkCount(count: number): number {
  if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) {
    throw new Error(`count must be an integer from 1 to ${MAX_COUNT}`);
  }

  return count;
}

/** Throw unless difficulty is a non-empty list of Easy/Medium/Hard. */
function checkDifficulty(difficulty: string[]): string[] {
  if (difficulty.length === 0) {
    throw new Error("difficulty must include at least one of Easy, Medium, Hard");
  }

  for (const d of difficulty) {
    if (!DIFFICULTIES.includes(d)) {
      throw new Error(`difficulty must be Easy, Medium or Hard (got "${d}")`);
    }
  }

  return difficulty;
}

/**
 * Split a ?difficulty= query into a list.
 *   "Medium,Hard" → ["Medium", "Hard"]
 *   " Hard "      → ["Hard"]
 * Throws on the same bad values checkDifficulty does, and also on
 * unknown names, so an HTTP 400 can reuse the same message.
 */
export function parseDifficultyParam(raw: string): string[] {
  const parts = raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  return checkDifficulty(parts);
}

/** Exact category name for a case-insensitive input; throws if unknown. */
function canonicalCategory(name: string): string {
  const match = CATEGORY_NAMES.find(
    (c) => c.toLowerCase() === name.trim().toLowerCase()
  );

  if (match == null) {
    throw new Error(`unknown category "${name}"`);
  }

  return match;
}

/** "0.34" → "34%". */
function percent(rate: number | null): string {
  return rate == null ? "—" : `${Math.round(rate * 100)}%`;
}

/**
 * Why this problem looks like a struggle, in words.
 * Uses your rating when the score came from it, else submit history.
 */
function struggleReason(p: ProblemSummary): string {
  if (p.struggleSource === "rating") {
    const parts: string[] = [];

    if (p.personalDifficulty != null) {
      parts.push(`you rated it ${p.personalDifficulty}`);
    }

    if (p.assistanceLevel === "Solution") {
      parts.push("you needed the solution");
    } else if (p.assistanceLevel === "Hints") {
      parts.push("you needed hints");
    }

    return parts.length > 0 ? capitalize(parts.join(" and ")) + "." : "Rated.";
  }

  if (p.recordedStatus === "attempted") {
    return `Never solved (${p.failureCount} failed submits).`;
  }

  return `Took ${p.attemptsOnLatestAcceptedDay} submits on your last solve.`;
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Take one problem from each category in turn until count is reached:
 * best of category 1, best of category 2, …, then second-best of category 1.
 * A problem in two categories is only used once, for the first one that
 * reaches it.
 */
function roundRobin(
  queues: Array<{ category: string; problems: ProblemSummary[] }>,
  count: number,
  reasonFor: (category: string, p: ProblemSummary) => string
): Recommendation[] {
  const picked: Recommendation[] = [];
  const used = new Set<string>();
  const cursors = queues.map(() => 0);
  let progressed = true;

  while (picked.length < count && progressed) {
    progressed = false;

    for (let i = 0; i < queues.length && picked.length < count; i++) {
      const { category, problems } = queues[i];

      while (cursors[i] < problems.length && used.has(problems[cursors[i]].frontendId)) {
        cursors[i] += 1;
      }

      if (cursors[i] >= problems.length) {
        continue;
      }

      const p = problems[cursors[i]];
      cursors[i] += 1;
      used.add(p.frontendId);
      picked.push({ problem: p, category, reason: reasonFor(category, p) });
      progressed = true;
    }
  }

  return picked;
}

function byFrontendId(a: ProblemSummary, b: ProblemSummary): number {
  return a.frontendId.localeCompare(b.frontendId, undefined, { numeric: true });
}

/**
 * Pick old problems to redo. See the file header for how each mode orders
 * categories and problems.
 *
 * Example: { mode: "maintenance", evaluatedAt: Date.now() } → up to 3
 * problems, one each from the three longest-idle overdue categories.
 * An empty list is a valid answer (e.g. nothing overdue).
 */
export function recommendReview(
  db: DatabaseSync,
  opts: ReviewOptions
): ReviewResult {
  const settings = opts.settings ?? DEFAULT_SETTINGS;
  const count = checkCount(opts.count ?? DEFAULT_COUNT);
  const difficulty = checkDifficulty(opts.difficulty ?? settings.difficulty);
  const only = opts.category == null ? null : canonicalCategory(opts.category);

  if (opts.mode !== "maintenance" && opts.mode !== "reinforcement") {
    throw new Error("mode must be maintenance or reinforcement");
  }

  const topics = getTopicAnalytics(db, {
    evaluatedAt: opts.evaluatedAt,
    groupBy: "category",
    reviewIntervalDays: settings.reviewIntervalDays,
    limit: 50,
  }).items;
  const priorityOf = new Map(
    categoryPriorities(topics, settings).map((c) => [c.category, c.priority ?? 0])
  );

  // Every problem, grouped by category, already filtered by difficulty.
  const problemsByCategory = new Map<string, ProblemSummary[]>();

  for (const p of listAllProblemSummaries(db)) {
    if (!difficulty.includes(p.difficulty)) {
      continue;
    }

    for (const c of categoriesForTags(p.tags)) {
      const list = problemsByCategory.get(c) ?? [];
      list.push(p);
      problemsByCategory.set(c, list);
    }
  }

  const inScope = topics.filter((t) => only == null || t.topic === only);
  let queues: Array<{ category: string; problems: ProblemSummary[] }>;
  let reasonFor: (category: string, p: ProblemSummary) => string;

  if (opts.mode === "maintenance") {
    // Overdue categories, longest idle first.
    const categories = inScope
      .filter((t) => t.overdue)
      .sort(
        (a, b) =>
          (b.daysSincePractice ?? 0) - (a.daysSincePractice ?? 0) ||
          a.topic.localeCompare(b.topic)
      );

    // Inside a category: did it longest ago first, then struggled more.
    queues = categories.map((t) => ({
      category: t.topic,
      problems: [...(problemsByCategory.get(t.topic) ?? [])].sort(
        (a, b) =>
          (a.lastAttemptAt ?? 0) - (b.lastAttemptAt ?? 0) ||
          b.struggleScore - a.struggleScore ||
          byFrontendId(a, b)
      ),
    }));

    const daysByCategory = new Map(
      categories.map((t) => [t.topic, t.daysSincePractice])
    );

    reasonFor = (category, p) =>
      `${category}: last practised ${daysByCategory.get(category)} days ago. ` +
      `You last did this one ${daysAgo(opts.evaluatedAt, p.lastAttemptAt)} days ago.`;
  } else {
    // Categories by weakness, then priority.
    const categories = inScope
      .filter((t) => t.weakness != null)
      .sort(
        (a, b) =>
          (b.weakness ?? 0) - (a.weakness ?? 0) ||
          (priorityOf.get(b.topic) ?? 0) - (priorityOf.get(a.topic) ?? 0) ||
          a.topic.localeCompare(b.topic)
      );

    // Only problems you struggled on; unsolved first, then worst first.
    queues = categories.map((t) => ({
      category: t.topic,
      problems: (problemsByCategory.get(t.topic) ?? [])
        .filter((p) => p.struggleScore > 0)
        .sort(
          (a, b) =>
            Number(b.recordedStatus === "attempted") -
              Number(a.recordedStatus === "attempted") ||
            b.struggleScore - a.struggleScore ||
            b.failureCount - a.failureCount ||
            (a.lastAttemptAt ?? 0) - (b.lastAttemptAt ?? 0) ||
            byFrontendId(a, b)
        ),
    }));

    const weaknessByCategory = new Map(
      categories.map((t) => [t.topic, t.weakness])
    );

    reasonFor = (category, p) =>
      `${category}: ${percent(weaknessByCategory.get(category) ?? null)} struggle. ` +
      struggleReason(p);
  }

  return {
    mode: opts.mode,
    evaluatedAt: opts.evaluatedAt,
    items: roundRobin(queues, count, reasonFor),
  };
}
