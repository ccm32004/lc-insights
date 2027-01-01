/**
 * One review list: a title, one line on what the queue is, then up to 3
 * problems. Each row is a LeetCode link plus the backend's reason.
 *
 * Does not fetch; Dashboard loads the two queues and passes the items in.
 */
import type { Recommendation } from "./api";

type ReviewQueueProps = {
  title: string;
  blurb: string;
  items: Recommendation[];
  emptyText: string;
};

export function ReviewQueue({
  title,
  blurb,
  items,
  emptyText,
}: ReviewQueueProps) {
  return (
    <section className="headline">
      <h2>{title}</h2>
      <p className="blurb">{blurb}</p>

      {items.length === 0 ? (
        <p className="empty">{emptyText}</p>
      ) : (
        <ol className="review-list">
          {items.map((item) => (
            <li key={`${item.category}-${item.problem.frontendId}`}>
              <a
                href={item.problem.url}
                target="_blank"
                rel="noreferrer"
              >
                {item.problem.frontendId}. {item.problem.title}
              </a>
              <span className="review-meta">
                <span className={`diff-${item.problem.difficulty}`}>
                  {item.problem.difficulty}
                </span>
                {" · "}
                {item.category}
              </span>
              <p className="review-reason">{item.reason}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
