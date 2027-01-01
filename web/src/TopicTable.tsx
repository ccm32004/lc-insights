/**
 * Full table of categories under the dashboard lists: one row per category.
 *
 * Click a column header to sort by it; click again to flip the direction.
 * Starts in the order the server sent (NeetCode roadmap order).
 * Missing values ("—", e.g. days since practice with no history) always sort
 * to the bottom, whichever direction you pick.
 *
 * Does not fetch; Dashboard passes in the rows it already loaded.
 */
import { useState } from "react";
import type { TopicAnalytics } from "./api";

type SortValue = number | string | null;

type Column = {
  key: string;
  label: string;
  /** What to sort by. null = no data, always sorted last. */
  value: (t: TopicAnalytics) => SortValue;
  /** What to show in the cell. */
  render: (t: TopicAnalytics) => string;
  /** Which way the first click sorts: numbers where "more" matters go high→low. */
  firstDirection: "asc" | "desc";
};

/** Empty categories have no data; show a dash instead of 0%. */
function percent(rate: number | null): string {
  return rate == null ? "—" : `${Math.round(rate * 100)}%`;
}

const COLUMNS: Column[] = [
  {
    key: "topic",
    label: "Category",
    value: (t) => t.topic,
    render: (t) => t.topic,
    firstDirection: "asc",
  },
  {
    key: "attempted",
    label: "Problems",
    value: (t) => t.attemptedCount,
    render: (t) => String(t.attemptedCount),
    firstDirection: "desc",
  },
  {
    key: "solved",
    label: "Solved",
    value: (t) => t.solvedCount,
    render: (t) => String(t.solvedCount),
    firstDirection: "desc",
  },
  {
    key: "unsolved",
    label: "Unsolved",
    value: (t) => t.unresolvedCount,
    render: (t) => String(t.unresolvedCount),
    firstDirection: "desc",
  },
  {
    key: "weakness",
    label: "Weakness",
    value: (t) => t.weakness,
    render: (t) => percent(t.weakness),
    firstDirection: "desc",
  },
  {
    key: "priority",
    label: "Priority",
    value: (t) => t.priority ?? null,
    render: (t) =>
      t.priority == null ? "—" : t.priority.toFixed(2),
    firstDirection: "desc",
  },
  {
    key: "rated",
    label: "Rated",
    value: (t) => t.ratedCount,
    render: (t) => `${t.ratedCount} / ${t.attemptedCount}`,
    firstDirection: "desc",
  },
  {
    key: "days",
    label: "Days since",
    value: (t) => t.daysSincePractice,
    render: (t) =>
      t.daysSincePractice == null ? "—" : String(t.daysSincePractice),
    firstDirection: "desc",
  },
  {
    key: "recentFails",
    label: "Recent fails",
    value: (t) => t.recentFailureCount,
    render: (t) => String(t.recentFailureCount),
    firstDirection: "desc",
  },
  {
    key: "mix",
    label: "LeetCode E / M / H",
    // Sorts by how many Hards, then Mediums.
    value: (t) => t.officialDifficulty.hard * 10_000 + t.officialDifficulty.medium,
    render: (t) => {
      const d = t.officialDifficulty;
      return `${d.easy} / ${d.medium} / ${d.hard}`;
    },
    firstDirection: "desc",
  },
];

type Sort = { key: string; direction: "asc" | "desc" } | null;

/**
 * Compare two values for sorting. null always goes last, so "—" rows stay at
 * the bottom in both directions.
 */
function compare(a: SortValue, b: SortValue, direction: "asc" | "desc"): number {
  if (a == null && b == null) {
    return 0;
  }

  if (a == null) {
    return 1;
  }

  if (b == null) {
    return -1;
  }

  const order =
    typeof a === "string" && typeof b === "string"
      ? a.localeCompare(b)
      : Number(a) - Number(b);

  return direction === "asc" ? order : -order;
}

type TopicTableProps = {
  topics: TopicAnalytics[];
};

export function TopicTable({ topics }: TopicTableProps) {
  const [sort, setSort] = useState<Sort>(null);

  /**
   * Header click: first click on a column uses its firstDirection,
   * clicking the same column again flips it.
   */
  function clickHeader(column: Column): void {
    if (sort != null && sort.key === column.key) {
      setSort({
        key: column.key,
        direction: sort.direction === "asc" ? "desc" : "asc",
      });
      return;
    }

    setSort({ key: column.key, direction: column.firstDirection });
  }

  const sortColumn = COLUMNS.find((c) => c.key === sort?.key);
  const rows =
    sort == null || sortColumn == null
      ? topics
      : [...topics].sort(
          (a, b) =>
            compare(sortColumn.value(a), sortColumn.value(b), sort.direction) ||
            a.topic.localeCompare(b.topic)
        );

  return (
    <table className="topic-table">
      <thead>
        <tr>
          {COLUMNS.map((column) => {
            const active = sort?.key === column.key;
            const arrow = active ? (sort?.direction === "asc" ? " ▲" : " ▼") : "";

            return (
              <th key={column.key} onClick={() => clickHeader(column)}>
                {column.label}
                {arrow}
              </th>
            );
          })}
        </tr>
      </thead>

      <tbody>
        {rows.map((t) => (
          <tr key={t.topic} className={t.attemptedCount === 0 ? "empty-row" : ""}>
            {COLUMNS.map((column) => (
              <td
                key={column.key}
                className={column.key === "days" && t.overdue ? "overdue" : ""}
              >
                {column.render(t)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
