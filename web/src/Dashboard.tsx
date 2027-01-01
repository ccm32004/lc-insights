/**
 * Category dashboard. Loads every NeetCode-style category once (see
 * src/topics.ts for which LeetCode tags go where), then shows:
 *   Review next          — old problems to redo, in two queues
 *   Overdue              — no submit in 30+ days, longest gap first
 *   Struggling recently  — most failed submits in the last 30 days
 *   Weakest              — highest average struggle score (min 3 problems)
 *   All categories       — sortable table including the 0–1 priority score
 */
import { useEffect, useState } from "react";
import { fetchAllTopics, fetchReview } from "./api";
import type { AllTopics, ReviewResult, TopicAnalytics } from "./api";
import { ReviewQueue } from "./ReviewQueue";
import { TopicTable } from "./TopicTable";

/** How many categories each headline list shows. */
const TOP_N = 5;

/** A category needs this many problems before its weakness is trusted. */
const MIN_PROBLEMS_FOR_WEAKEST = 3;

type DashboardData = AllTopics & {
  maintenance: ReviewResult;
  reinforcement: ReviewResult;
};

type LoadState =
  | { kind: "loading" }
  | { kind: "ready"; data: DashboardData }
  | { kind: "error"; message: string };

/** Overdue topics, longest since practice first. Ties by name. */
function overdueTopics(topics: TopicAnalytics[]): TopicAnalytics[] {
  return topics
    .filter((t) => t.overdue)
    .sort(
      (a, b) =>
        (b.daysSincePractice ?? 0) - (a.daysSincePractice ?? 0) ||
        a.topic.localeCompare(b.topic)
    );
}

/**
 * Topics with at least one failed submit in the last 30 days, most failures
 * first. Ties go to the topic with more still-unsolved problems from that window.
 */
function strugglingTopics(topics: TopicAnalytics[]): TopicAnalytics[] {
  return topics
    .filter((t) => t.recentFailureCount > 0)
    .sort(
      (a, b) =>
        b.recentFailureCount - a.recentFailureCount ||
        b.recentUnresolvedCount - a.recentUnresolvedCount ||
        a.topic.localeCompare(b.topic)
    );
}

/**
 * Highest weakness (average struggle score) first. Categories with fewer than
 * MIN_PROBLEMS_FOR_WEAKEST problems are left out, so one bad problem can't
 * top the list. Ties go to the category with more problems.
 */
function weakestTopics(topics: TopicAnalytics[]): TopicAnalytics[] {
  return topics
    .filter(
      (t) =>
        t.weakness != null && t.attemptedCount >= MIN_PROBLEMS_FOR_WEAKEST
    )
    .sort(
      (a, b) =>
        (b.weakness ?? 0) - (a.weakness ?? 0) ||
        b.attemptedCount - a.attemptedCount ||
        a.topic.localeCompare(b.topic)
    );
}

/** 0.483 → "48%". */
function percent(rate: number | null): string {
  return rate == null ? "—" : `${Math.round(rate * 100)}%`;
}

type HeadlineProps = {
  title: string;
  blurb: string;
  topics: TopicAnalytics[];
  detail: (t: TopicAnalytics) => string;
  emptyText: string;
};

/**
 * One headline card: a title, one line on what it means, then up to TOP_N
 * topics with a short detail each, e.g. "Matrix — 47 days".
 */
function Headline({ title, blurb, topics, detail, emptyText }: HeadlineProps) {
  const shown = topics.slice(0, TOP_N);

  return (
    <section className="headline">
      <h2>{title}</h2>
      <p className="blurb">{blurb}</p>

      {shown.length === 0 ? (
        <p className="empty">{emptyText}</p>
      ) : (
        <ol>
          {shown.map((t) => (
            <li key={t.topic}>
              <strong>{t.topic}</strong> — {detail(t)}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function Dashboard() {
  const [state, setState] = useState<LoadState>({ kind: "loading" });

  useEffect(() => {
    Promise.all([
      fetchAllTopics(),
      fetchReview("maintenance"),
      fetchReview("reinforcement"),
    ])
      .then(([topics, maintenance, reinforcement]) => {
        setState({
          kind: "ready",
          data: { ...topics, maintenance, reinforcement },
        });
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        setState({ kind: "error", message });
      });
  }, []);

  if (state.kind === "loading") {
    return <p>Loading categories…</p>;
  }

  if (state.kind === "error") {
    return (
      <p className="error">
        Could not load categories ({state.message}). Is `npm run server` running?
      </p>
    );
  }

  const { topics, evaluatedAt, maintenance, reinforcement } = state.data;

  return (
    <>
      <p className="as-of">
        {topics.length} categories · as of {new Date(evaluatedAt).toLocaleString()}
      </p>

      <h2>Review next</h2>
      <p className="blurb review-intro">
        Old Medium/Hard problems to redo. Opens on LeetCode. Maintenance is
        overdue categories; reinforcement is categories where you struggled.
      </p>
      <div className="headlines">
        <ReviewQueue
          title="Maintenance"
          blurb="Overdue categories, longest idle first."
          items={maintenance.items}
          emptyText="Nothing overdue."
        />
        <ReviewQueue
          title="Reinforcement"
          blurb="Weakest categories, problems you struggled on first."
          items={reinforcement.items}
          emptyText="No struggled problems in the current difficulty filter."
        />
      </div>

      <div className="headlines">
        <Headline
          title="Overdue"
          blurb="No submit on any problem in this category in 30+ days."
          topics={overdueTopics(topics)}
          detail={(t) => `${t.daysSincePractice} days`}
          emptyText="Nothing overdue."
        />

        <Headline
          title="Struggling recently"
          blurb="Most failed submits in the last 30 days."
          topics={strugglingTopics(topics)}
          detail={(t) =>
            `${t.recentFailureCount} failed, ${t.recentUnresolvedCount} still unsolved`
          }
          emptyText="No failed submits in the last 30 days."
        />

        <Headline
          title="Weakest"
          blurb={`Highest average struggle: your rating/assistance when set, otherwise submits and unsolved problems (min ${MIN_PROBLEMS_FOR_WEAKEST} problems).`}
          topics={weakestTopics(topics)}
          detail={(t) =>
            `${percent(t.weakness)} struggle (${t.ratedCount} of ${t.attemptedCount} rated)`
          }
          emptyText="Not enough problems yet."
        />
      </div>

      <h2>All categories</h2>
      <TopicTable topics={topics} />
    </>
  );
}
