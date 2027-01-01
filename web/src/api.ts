/**
 * Browser-side calls to the local API. Every request goes to /api/...,
 * which Vite forwards to Express on port 3000.
 *
 * The types below mirror src/analytics.ts by hand: that file imports Node's
 * SQLite types, which the browser build cannot load. Keep the two in sync.
 */

/** A slice of a list: this page, how many exist, where the next page starts. */
export type Page<T> = {
  items: T[];
  total: number;
  nextOffset: number | null;
};

/**
 * Stats for one category (or tag). Same fields as TopicAnalytics on the server;
 * `topic` holds the category name, e.g. "Trees".
 * Timestamps are UTC milliseconds. Rates are 0–1.
 * personalDifficulty / assistance stay all "unset" until you rate problems.
 */
export type TopicAnalytics = {
  topic: string;
  attemptedCount: number;
  solvedCount: number;
  /** Average struggle score 0–1; your rating when set, else submit-based. */
  weakness: number | null;
  /** How many problems' scores came from your rating/assistance. */
  ratedCount: number;
  lastAttemptAt: number | null;
  lastAcceptedAt: number | null;
  daysSincePractice: number | null;
  recentFailureCount: number;
  recentUnresolvedCount: number;
  unresolvedCount: number;
  overdue: boolean;
  officialDifficulty: { easy: number; medium: number; hard: number };
  personalDifficulty: { easy: number; medium: number; hard: number; unset: number };
  assistance: { none: number; hints: number; solution: number; unset: number };
  /** 0–1 from recency/weakness/coverage. Only present on category rows. */
  priority?: number | null;
};

/**
 * Enough of a problem for a review card. Matches ProblemSummary on the server;
 * unused fields are ignored so this file doesn't have to copy every metric.
 */
export type ReviewProblem = {
  frontendId: string;
  title: string;
  difficulty: string;
  url: string;
};

/** One recommended redo: which problem, which category it was picked for, why. */
export type Recommendation = {
  problem: ReviewProblem;
  category: string;
  reason: string;
};

export type ReviewMode = "maintenance" | "reinforcement";

export type ReviewResult = {
  mode: ReviewMode;
  evaluatedAt: number;
  items: Recommendation[];
};

/**
 * One response from /api/analytics/topics.
 * evaluatedAt is the server clock used for daysSincePractice and overdue.
 */
type TopicsPage = Page<TopicAnalytics> & { evaluatedAt: number };

/** Every topic plus the server time they were computed at. */
export type AllTopics = {
  evaluatedAt: number;
  topics: TopicAnalytics[];
};

/**
 * GET a URL and parse the JSON body.
 * Non-200 answers throw. A 400 carries { error }, so that text is used
 * as the message when present (e.g. "limit must be a positive integer").
 */
async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);

  if (!res.ok) {
    let message = `HTTP ${res.status}`;

    try {
      const body = (await res.json()) as { error?: string };

      if (body.error) {
        message = body.error;
      }
    } catch {
      // Body was not JSON (e.g. the proxy's own error page); keep HTTP status.
    }

    throw new Error(message);
  }

  return (await res.json()) as T;
}

/**
 * Every NeetCode-style category (src/topics.ts), in roadmap order.
 * Categories with no problems come back as empty rows.
 *
 * There are 17 today, so one call is enough; the loop keeps working if the
 * list ever grows past the server's 50-per-call cap.
 * evaluatedAt comes from the first page; any later pages are fetched back to
 * back, so they differ by milliseconds at most.
 */
export async function fetchAllTopics(): Promise<AllTopics> {
  const topics: TopicAnalytics[] = [];
  let evaluatedAt: number | null = null;
  let offset: number | null = 0;

  while (offset != null) {
    const page: TopicsPage = await getJson(
      `/api/analytics/topics?groupBy=category&limit=50&offset=${offset}`
    );

    if (evaluatedAt == null) {
      evaluatedAt = page.evaluatedAt;
    }

    topics.push(...page.items);
    offset = page.nextOffset;
  }

  return { evaluatedAt: evaluatedAt ?? Date.now(), topics };
}

/**
 * Up to 3 old problems to redo.
 *   maintenance   — overdue categories, longest idle first
 *   reinforcement — weak categories, worst problems first
 * Empty items is a valid answer (e.g. nothing overdue).
 */
export function fetchReview(mode: ReviewMode): Promise<ReviewResult> {
  return getJson<ReviewResult>(
    `/api/recommendations/review?mode=${mode}`
  );
}
