/**
 * Read-only practice analytics. Does not call LeetCode or write to SQLite.
 *
 * Two public functions:
 *   listProblems       — one summary per problem you have submissions for
 *   getTopicAnalytics  — one summary per official LeetCode tag (Array, DP, …)
 *
 * Both load the same three tables (problems, problem_tags, submissions),
 * then compute counts in TypeScript. Source code and error text are not loaded.
 * Personal difficulty and assistance, when set, decide a problem's struggle
 * score (and so its topic's weakness); unrated problems fall back to submit
 * counts. Notes are stored on submissions but are not part of analytics
 * (a note is not a hardness signal).
 */
import type { DatabaseSync } from "node:sqlite";
import { CATEGORY_NAMES, categoriesForTags } from "./topics";

export const MS_PER_DAY = 86_400_000;
export const DEFAULT_REVIEW_INTERVAL_DAYS = 30;
export const DEFAULT_RECENT_WINDOW_DAYS = 30;
export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 50;

export type RecordedStatus = "attempted" | "solved";

/** A slice of a list: this page, how many exist, where to start the next page. */
export type Page<T> = {
  items: T[];
  total: number;
  nextOffset: number | null;
};

/**
 * One attempted problem. difficulty is LeetCode's Easy/Medium/Hard.
 * url opens the problem on LeetCode; your submissions and code are there
 * when you are logged in, so this app does not serve them.
 * personalDifficulty / assistanceLevel come from your latest rated submit
 * (prefer an Accepted one). Both are null until something writes them
 * (planned: a browser extension right after you solve).
 */
export type ProblemSummary = {
  frontendId: string;
  slug: string;
  url: string;
  title: string;
  difficulty: string;
  tags: string[];
  recordedStatus: RecordedStatus;
  firstAttemptAt: number | null;
  lastAttemptAt: number | null;
  lastAcceptedAt: number | null;
  submissionCount: number;
  failureCount: number;
  /**
   * How many submits sit on the UTC day of your latest Accepted, up through
   * that Accepted. Null if you never solved it. A same-day redo does not
   * pretend the first-ever solve was easy.
   */
  attemptsOnLatestAcceptedDay: number | null;
  personalDifficulty: string | null;
  assistanceLevel: string | null;
  /** 0, 0.5 or 1. How much you struggled; see struggleScore(). */
  struggleScore: number;
  /** "rating" if your rating/assistance decided the score, else "submits". */
  struggleSource: StruggleSource;
};

export type StruggleSource = "rating" | "submits";

/** How many problems in a topic are LeetCode Easy / Medium / Hard. */
export type OfficialDifficultyMix = {
  easy: number;
  medium: number;
  hard: number;
};

/**
 * How many problems in a topic you personally marked Easy / Medium / Hard.
 * unset = you have not rated that problem yet (true for the whole backfill).
 */
export type PersonalDifficultyMix = {
  easy: number;
  medium: number;
  hard: number;
  unset: number;
};

/**
 * How much help you recorded on problems in a topic.
 * None / Hints / Solution match the DB check. unset = never filled in.
 */
export type AssistanceMix = {
  none: number;
  hints: number;
  solution: number;
  unset: number;
};

/**
 * Stats for one official tag. Not a "practice this next" ranking.
 * overdue = last submit on any problem with this tag was >= reviewIntervalDays ago.
 *
 * weakness is the average struggleScore of every problem in the topic,
 * unsolved ones included. ratedCount says how many of those scores came from
 * your own rating rather than submit counts. Null when the topic is empty.
 */
export type TopicAnalytics = {
  topic: string;
  attemptedCount: number;
  solvedCount: number;
  /** Average struggle score, 0 (no trouble) to 1 (struggled on everything). */
  weakness: number | null;
  /** Problems whose score came from your rating/assistance. */
  ratedCount: number;
  lastAttemptAt: number | null;
  lastAcceptedAt: number | null;
  daysSincePractice: number | null;
  recentFailureCount: number;
  recentUnresolvedCount: number;
  unresolvedCount: number;
  overdue: boolean;
  officialDifficulty: OfficialDifficultyMix;
  personalDifficulty: PersonalDifficultyMix;
  assistance: AssistanceMix;
};

export type ListProblemsOptions = {
  search?: string;
  topic?: string;
  difficulty?: string[];
  recordedStatus?: RecordedStatus;
  limit?: number;
  offset?: number;
};

/**
 * tag      — one row per LeetCode tag (Array, Union-Find, Manacher, …)
 * category — one row per NeetCode-style group from src/topics.ts
 */
export type TopicGrouping = "tag" | "category";

export type TopicAnalyticsOptions = {
  evaluatedAt: number;
  /** Defaults to "tag". */
  groupBy?: TopicGrouping;
  topics?: string[];
  recentWindowDays?: number;
  reviewIntervalDays?: number;
  limit?: number;
  offset?: number;
};

type ProblemRow = {
  frontend_id: string;
  title_slug: string;
  title: string;
  official_difficulty: string;
};

type SubRow = {
  submission_id: number;
  frontend_id: string;
  timestamp: number;
  status: string;
  personal_difficulty: string | null;
  assistance_level: string | null;
};

type Loaded = {
  problems: ProblemRow[];
  tagsByProblem: Map<string, string[]>;
  subsByProblem: Map<string, SubRow[]>;
};

/**
 * Clamp list size. ?limit=20 is the default; anything above 50 is capped at 50.
 * offset 0 means the first page. Throws if limit < 1 or offset < 0.
 */
function pageBounds(
  limit?: number,
  offset?: number
): { limit: number; offset: number } {
  const rawLimit = limit ?? DEFAULT_PAGE_LIMIT;
  const rawOffset = offset ?? 0;

  if (!Number.isInteger(rawLimit) || rawLimit < 1) {
    throw new Error("limit must be a positive integer");
  }

  if (!Number.isInteger(rawOffset) || rawOffset < 0) {
    throw new Error("offset must be a non-negative integer");
  }

  return {
    limit: Math.min(rawLimit, MAX_PAGE_LIMIT),
    offset: rawOffset,
  };
}

/**
 * Require a whole number >= 1. Used for recentWindowDays and reviewIntervalDays
 * so "0 days" or "1.5 days" cannot sneak into the date math.
 */
function positiveInt(name: string, value: number): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }

  return value;
}

/**
 * Return items[offset .. offset+limit) plus total and nextOffset.
 * nextOffset is null when this page already includes the last item.
 */
function paginate<T>(items: T[], limit: number, offset: number): Page<T> {
  const total = items.length;
  const page = items.slice(offset, offset + limit);
  const nextOffset =
    offset + page.length >= total ? null : offset + page.length;

  return { items: page, total, nextOffset };
}

/**
 * Which of two submissions happened first.
 * Same millisecond → lower LeetCode submission_id wins (it was created first).
 */
function earlier(a: SubRow, b: SubRow): boolean {
  if (a.timestamp !== b.timestamp) {
    return a.timestamp < b.timestamp;
  }

  return a.submission_id < b.submission_id;
}

/** LeetCode problem page, e.g. "two-sum" → https://leetcode.com/problems/two-sum/ */
export function problemUrl(slug: string): string {
  return `https://leetcode.com/problems/${slug}/`;
}

/** UTC calendar day of this timestamp, as midnight in milliseconds. */
function utcDayStart(timestamp: number): number {
  return timestamp - (timestamp % MS_PER_DAY);
}

/**
 * Whole days between lastAttemptAt and evaluatedAt.
 * Example: last submit 30 days before evaluatedAt → 30.
 * Never practised → null (so we do not call that overdue).
 */
function daysSince(
  evaluatedAt: number,
  lastAttemptAt: number | null
): number | null {
  if (lastAttemptAt == null) {
    return null;
  }

  return Math.floor((evaluatedAt - lastAttemptAt) / MS_PER_DAY);
}

function emptyOfficialDifficulty(): OfficialDifficultyMix {
  return { easy: 0, medium: 0, hard: 0 };
}

function emptyPersonalDifficulty(): PersonalDifficultyMix {
  return { easy: 0, medium: 0, hard: 0, unset: 0 };
}

function emptyAssistance(): AssistanceMix {
  return { none: 0, hints: 0, solution: 0, unset: 0 };
}

/**
 * Placeholder row when the caller asked for a tag that is not on any
 * recorded problem (e.g. ?topics=NotARealTag). overdue is false on purpose:
 * unknown is not the same as "you haven't practised in 30 days".
 */
function emptyTopic(topic: string): TopicAnalytics {
  return {
    topic,
    attemptedCount: 0,
    solvedCount: 0,
    weakness: null,
    ratedCount: 0,
    lastAttemptAt: null,
    lastAcceptedAt: null,
    daysSincePractice: null,
    recentFailureCount: 0,
    recentUnresolvedCount: 0,
    unresolvedCount: 0,
    overdue: false,
    officialDifficulty: emptyOfficialDifficulty(),
    personalDifficulty: emptyPersonalDifficulty(),
    assistance: emptyAssistance(),
  };
}

/**
 * Pull problems, their official tags, and every submission's status/ratings.
 * Does not SELECT code, error_message, or notes (those belong on the detail route).
 * Submissions are grouped by problem and sorted oldest → newest.
 */
function loadHistory(db: DatabaseSync): Loaded {
  const problems = db
    .prepare(
      `SELECT frontend_id, title_slug, title, official_difficulty FROM problems`
    )
    .all() as ProblemRow[];

  const tagRows = db
    .prepare(`SELECT frontend_id, tag_name FROM problem_tags ORDER BY tag_name`)
    .all() as Array<{ frontend_id: string; tag_name: string }>;

  const subRows = db
    .prepare(
      `SELECT submission_id, frontend_id, timestamp, status,
              personal_difficulty, assistance_level
       FROM submissions`
    )
    .all() as SubRow[];

  const tagsByProblem = new Map<string, string[]>();

  for (const row of tagRows) {
    const list = tagsByProblem.get(row.frontend_id) ?? [];
    list.push(row.tag_name);
    tagsByProblem.set(row.frontend_id, list);
  }

  const subsByProblem = new Map<string, SubRow[]>();

  for (const row of subRows) {
    const list = subsByProblem.get(row.frontend_id) ?? [];
    list.push(row);
    subsByProblem.set(row.frontend_id, list);
  }

  for (const list of subsByProblem.values()) {
    list.sort((a, b) => {
      if (earlier(a, b)) {
        return -1;
      }

      if (earlier(b, a)) {
        return 1;
      }

      return 0;
    });
  }

  return { problems, tagsByProblem, subsByProblem };
}

/**
 * Your rating for a problem: personal_difficulty and assistance_level.
 *
 * Prefer the latest Accepted submit that has either field set. If you only
 * rated a failed submit, use the latest of those. Both null if you never
 * filled them in (the historical ingest leaves them null).
 */
function personalFields(subs: SubRow[]): {
  personalDifficulty: string | null;
  assistanceLevel: string | null;
} {
  const withFields = subs.filter(
    (s) => s.personal_difficulty != null || s.assistance_level != null
  );

  if (withFields.length === 0) {
    return { personalDifficulty: null, assistanceLevel: null };
  }

  const accepted = withFields.filter((s) => s.status === "Accepted");
  const pool = accepted.length > 0 ? accepted : withFields;
  const pick = pool.reduce((best, s) => (earlier(best, s) ? s : best));

  return {
    personalDifficulty: pick.personal_difficulty,
    assistanceLevel: pick.assistance_level,
  };
}

/**
 * How many submits sit on the UTC day of the latest Accepted, up through
 * that Accepted. Earlier days are ignored. Null if there is no Accepted.
 *
 * Example: WA yesterday, WA+AC today → 2, not 3.
 */
function attemptsOnLatestAcceptedDay(subs: SubRow[]): number | null {
  const accepted = subs.filter((s) => s.status === "Accepted");

  if (accepted.length === 0) {
    return null;
  }

  const latest = accepted.reduce((best, s) => (earlier(best, s) ? s : best));
  const dayStart = utcDayStart(latest.timestamp);
  let count = 0;

  for (const s of subs) {
    const onThatDay = s.timestamp >= dayStart;
    const atOrBeforeAc =
      s.timestamp < latest.timestamp ||
      (s.timestamp === latest.timestamp &&
        s.submission_id <= latest.submission_id);

    if (onThatDay && atOrBeforeAc) {
      count += 1;
    }
  }

  return count;
}

const DIFFICULTY_SCORE: Record<string, number> = {
  Easy: 0,
  Medium: 0.5,
  Hard: 1,
};

const ASSISTANCE_SCORE: Record<string, number> = {
  None: 0,
  Hints: 0.5,
  Solution: 1,
};

/**
 * How much you struggled on one problem: 0, 0.5 or 1.
 *
 * If you rated it (personal difficulty and/or assistance), your rating wins:
 *   the higher of difficulty (Easy 0, Medium 0.5, Hard 1) and
 *   help (None 0, Hints 0.5, Solution 1).
 *   Example: rated Easy but needed the Solution → 1.
 *
 * Otherwise fall back to submits:
 *   never solved → 1
 *   latest solve took 1 submit that day → 0
 *   latest solve took 2+ submits that day → 0.5
 */
function struggleScore(
  personalDifficulty: string | null,
  assistanceLevel: string | null,
  attemptsOnLatestDay: number | null
): { score: number; source: StruggleSource } {
  if (personalDifficulty != null || assistanceLevel != null) {
    const difficulty =
      personalDifficulty == null ? 0 : DIFFICULTY_SCORE[personalDifficulty] ?? 0;
    const help =
      assistanceLevel == null ? 0 : ASSISTANCE_SCORE[assistanceLevel] ?? 0;

    return { score: Math.max(difficulty, help), source: "rating" };
  }

  if (attemptsOnLatestDay == null) {
    return { score: 1, source: "submits" };
  }

  return { score: attemptsOnLatestDay === 1 ? 0 : 0.5, source: "submits" };
}

/**
 * One explorer row. Returns null if this problem has no submissions
 * (ingest always stores at least one, but we still guard).
 * recordedStatus is solved if any submit is Accepted, else attempted.
 */
function summarizeProblem(
  problem: ProblemRow,
  tags: string[],
  subs: SubRow[]
): ProblemSummary | null {
  if (subs.length === 0) {
    return null;
  }

  const first = subs[0];
  const last = subs[subs.length - 1];
  const accepted = subs.filter((s) => s.status === "Accepted");
  const personal = personalFields(subs);
  const latestAccepted =
    accepted.length === 0
      ? null
      : accepted.reduce((best, s) => (earlier(best, s) ? s : best));
  const latestDay = attemptsOnLatestAcceptedDay(subs);
  const struggle = struggleScore(
    personal.personalDifficulty,
    personal.assistanceLevel,
    latestDay
  );

  return {
    frontendId: problem.frontend_id,
    slug: problem.title_slug,
    url: problemUrl(problem.title_slug),
    title: problem.title,
    difficulty: problem.official_difficulty,
    tags,
    recordedStatus: accepted.length > 0 ? "solved" : "attempted",
    firstAttemptAt: first.timestamp,
    lastAttemptAt: last.timestamp,
    lastAcceptedAt: latestAccepted == null ? null : latestAccepted.timestamp,
    submissionCount: subs.length,
    failureCount: subs.filter((s) => s.status !== "Accepted").length,
    attemptsOnLatestAcceptedDay: latestDay,
    personalDifficulty: personal.personalDifficulty,
    assistanceLevel: personal.assistanceLevel,
    struggleScore: struggle.score,
    struggleSource: struggle.source,
  };
}

/**
 * Explorer filters. search matches displayed id, title, or slug (substring).
 * topic matches an official tag name, case-insensitive.
 * difficulty is LeetCode Easy/Medium/Hard, exact.
 * recordedStatus is attempted (never Accepted) or solved (at least one Accepted).
 */
function matchesProblem(
  p: ProblemSummary,
  opts: ListProblemsOptions
): boolean {
  if (opts.search != null && opts.search.trim() !== "") {
    const q = opts.search.trim().toLowerCase();
    const hit =
      p.frontendId.toLowerCase().includes(q) ||
      p.title.toLowerCase().includes(q) ||
      p.slug.toLowerCase().includes(q);

    if (!hit) {
      return false;
    }
  }

  if (opts.topic != null && opts.topic.trim() !== "") {
    const want = opts.topic.trim().toLowerCase();

    if (!p.tags.some((t) => t.toLowerCase() === want)) {
      return false;
    }
  }

  if (opts.difficulty != null && opts.difficulty.length > 0) {
    if (!opts.difficulty.includes(p.difficulty)) {
      return false;
    }
  }

  if (opts.recordedStatus != null && p.recordedStatus !== opts.recordedStatus) {
    return false;
  }

  return true;
}

/** Count members by LeetCode Easy / Medium / Hard. */
function officialDifficultyMix(
  members: ProblemSummary[]
): OfficialDifficultyMix {
  const mix = emptyOfficialDifficulty();

  for (const p of members) {
    if (p.difficulty === "Easy") {
      mix.easy += 1;
    } else if (p.difficulty === "Medium") {
      mix.medium += 1;
    } else if (p.difficulty === "Hard") {
      mix.hard += 1;
    }
  }

  return mix;
}

/**
 * Count members by your personal Easy / Medium / Hard.
 * Uses the same pick as listProblems (latest rated Accepted, else latest rated).
 */
function personalDifficultyMix(
  members: ProblemSummary[]
): PersonalDifficultyMix {
  const mix = emptyPersonalDifficulty();

  for (const p of members) {
    if (p.personalDifficulty === "Easy") {
      mix.easy += 1;
    } else if (p.personalDifficulty === "Medium") {
      mix.medium += 1;
    } else if (p.personalDifficulty === "Hard") {
      mix.hard += 1;
    } else {
      mix.unset += 1;
    }
  }

  return mix;
}

/** Count members by None / Hints / Solution / never filled in. */
function assistanceMix(members: ProblemSummary[]): AssistanceMix {
  const mix = emptyAssistance();

  for (const p of members) {
    if (p.assistanceLevel === "None") {
      mix.none += 1;
    } else if (p.assistanceLevel === "Hints") {
      mix.hints += 1;
    } else if (p.assistanceLevel === "Solution") {
      mix.solution += 1;
    } else {
      mix.unset += 1;
    }
  }

  return mix;
}

/**
 * Roll one official tag into a TopicAnalytics row.
 * members = every problem that has this tag and at least one submission.
 *
 * weakness = average struggleScore over members. Example: 0, 0.5, 1 → 0.5.
 * recentFailureCount = non-Accepted submits inside [windowStart, evaluatedAt).
 * recentUnresolvedCount = still-unsolved problems that you touched in that window.
 * Does not decide what to practise next.
 */
function summarizeTopic(
  topic: string,
  members: ProblemSummary[],
  subsByProblem: Map<string, SubRow[]>,
  evaluatedAt: number,
  windowStart: number,
  reviewIntervalDays: number
): TopicAnalytics {
  if (members.length === 0) {
    return emptyTopic(topic);
  }

  let solvedCount = 0;
  let struggleTotal = 0;
  let ratedCount = 0;
  let lastAttemptAt: number | null = null;
  let lastAcceptedAt: number | null = null;
  let recentFailureCount = 0;
  let recentUnresolvedCount = 0;
  let unresolvedCount = 0;

  for (const p of members) {
    const subs = subsByProblem.get(p.frontendId) ?? [];

    if (subs.length === 0) {
      continue;
    }

    if (p.recordedStatus === "solved") {
      solvedCount += 1;
    }

    struggleTotal += p.struggleScore;

    if (p.struggleSource === "rating") {
      ratedCount += 1;
    }

    if (
      p.lastAttemptAt != null &&
      (lastAttemptAt == null || p.lastAttemptAt > lastAttemptAt)
    ) {
      lastAttemptAt = p.lastAttemptAt;
    }

    if (
      p.lastAcceptedAt != null &&
      (lastAcceptedAt == null || p.lastAcceptedAt > lastAcceptedAt)
    ) {
      lastAcceptedAt = p.lastAcceptedAt;
    }

    const unresolved = p.recordedStatus === "attempted";

    if (unresolved) {
      unresolvedCount += 1;
    }

    let attemptedInWindow = false;

    for (const s of subs) {
      if (s.timestamp >= windowStart && s.timestamp < evaluatedAt) {
        attemptedInWindow = true;

        if (s.status !== "Accepted") {
          recentFailureCount += 1;
        }
      }
    }

    if (unresolved && attemptedInWindow) {
      recentUnresolvedCount += 1;
    }
  }

  const days = daysSince(evaluatedAt, lastAttemptAt);

  return {
    topic,
    attemptedCount: members.length,
    solvedCount,
    weakness: struggleTotal / members.length,
    ratedCount,
    lastAttemptAt,
    lastAcceptedAt,
    daysSincePractice: days,
    recentFailureCount,
    recentUnresolvedCount,
    unresolvedCount,
    overdue: days != null && days >= reviewIntervalDays,
    officialDifficulty: officialDifficultyMix(members),
    personalDifficulty: personalDifficultyMix(members),
    assistance: assistanceMix(members),
  };
}

/**
 * Every attempted problem's summary, unpaginated and unsorted.
 * For callers that rank across all problems (recommendations); the HTTP
 * list should use listProblems, which pages and filters.
 */
export function listAllProblemSummaries(db: DatabaseSync): ProblemSummary[] {
  const { problems, tagsByProblem, subsByProblem } = loadHistory(db);
  const summaries: ProblemSummary[] = [];

  for (const problem of problems) {
    const summary = summarizeProblem(
      problem,
      tagsByProblem.get(problem.frontend_id) ?? [],
      subsByProblem.get(problem.frontend_id) ?? []
    );

    if (summary != null) {
      summaries.push(summary);
    }
  }

  return summaries;
}

/**
 * Paginated explorer list. Newest lastAttemptAt first; frontendId tie-break.
 * Omits source code. Does not call LeetCode.
 */
export function listProblems(
  db: DatabaseSync,
  opts: ListProblemsOptions = {}
): Page<ProblemSummary> {
  const { limit, offset } = pageBounds(opts.limit, opts.offset);
  const summaries = listAllProblemSummaries(db).filter((p) =>
    matchesProblem(p, opts)
  );

  summaries.sort((a, b) => {
    const ta = a.lastAttemptAt ?? 0;
    const tb = b.lastAttemptAt ?? 0;

    if (tb !== ta) {
      return tb - ta;
    }

    if (a.frontendId < b.frontendId) {
      return -1;
    }

    if (a.frontendId > b.frontendId) {
      return 1;
    }

    return 0;
  });

  return paginate(summaries, limit, offset);
}

/**
 * One row per tag (groupBy "tag", the default) or per category
 * (groupBy "category", see src/topics.ts).
 *
 * Omit opts.topics → every tag sorted by name, or every category in
 *   roadmap order. Categories you have no problems in still appear, as
 *   empty rows (no data, not overdue).
 * Pass opts.topics → those names in that order (unknown names = empty rows).
 * evaluatedAt is the clock for daysSincePractice and the recent window
 * (the HTTP route passes Date.now()).
 */
export function getTopicAnalytics(
  db: DatabaseSync,
  opts: TopicAnalyticsOptions
): Page<TopicAnalytics> {
  const { limit, offset } = pageBounds(opts.limit, opts.offset);
  const windowDays = positiveInt(
    "recentWindowDays",
    opts.recentWindowDays ?? DEFAULT_RECENT_WINDOW_DAYS
  );
  const reviewIntervalDays = positiveInt(
    "reviewIntervalDays",
    opts.reviewIntervalDays ?? DEFAULT_REVIEW_INTERVAL_DAYS
  );
  const groupBy = opts.groupBy ?? "tag";

  if (groupBy !== "tag" && groupBy !== "category") {
    throw new Error("groupBy must be tag or category");
  }

  const windowStart = opts.evaluatedAt - windowDays * MS_PER_DAY;
  const { problems, tagsByProblem, subsByProblem } = loadHistory(db);

  // Keyed by tag name or category name, depending on groupBy.
  const byTag = new Map<string, ProblemSummary[]>();

  for (const problem of problems) {
    const summary = summarizeProblem(
      problem,
      tagsByProblem.get(problem.frontend_id) ?? [],
      subsByProblem.get(problem.frontend_id) ?? []
    );

    if (summary == null) {
      continue;
    }

    const groups =
      groupBy === "category" ? categoriesForTags(summary.tags) : summary.tags;

    for (const group of groups) {
      const list = byTag.get(group) ?? [];
      list.push(summary);
      byTag.set(group, list);
    }
  }

  const requested =
    opts.topics != null
      ? opts.topics.map((t) => t.trim()).filter((t) => t.length > 0)
      : null;

  if (requested != null && requested.length === 0) {
    return { items: [], total: 0, nextOffset: null };
  }

  let items: TopicAnalytics[];

  if (requested != null) {
    const known = groupBy === "category" ? CATEGORY_NAMES : [...byTag.keys()];

    items = requested.map((name) => {
      const canonical = known.find(
        (t) => t.toLowerCase() === name.toLowerCase()
      );

      if (canonical == null) {
        return emptyTopic(name);
      }

      return summarizeTopic(
        canonical,
        byTag.get(canonical) ?? [],
        subsByProblem,
        opts.evaluatedAt,
        windowStart,
        reviewIntervalDays
      );
    });
  } else {
    const names =
      groupBy === "category"
        ? CATEGORY_NAMES
        : [...byTag.keys()].sort((a, b) =>
            a.localeCompare(b, undefined, { sensitivity: "accent" })
          );

    items = names.map((tag) =>
        summarizeTopic(
          tag,
          byTag.get(tag) ?? [],
          subsByProblem,
          opts.evaluatedAt,
          windowStart,
          reviewIntervalDays
        )
      );
  }

  return paginate(items, limit, offset);
}
