/** CLI: ingest submissions into SQLite. npm run ingest:sample -- [dbPath] [limit] [maxPages]
 * Omit limit/maxPages to walk list pages until LeetCode returns a short/empty page. */
import path from "node:path";
import { createDatabase } from "./db";
import { ingestRecent } from "./ingest";
import { getAuthedClient } from "./leetcode";

async function main(): Promise<void> {
  const dbPath = process.argv[2] || path.join("data", "leetcode.db");
  const limit = process.argv[3] != null ? Number(process.argv[3]) : Number.MAX_SAFE_INTEGER;
  const maxPages = process.argv[4] != null ? Number(process.argv[4]) : Number.MAX_SAFE_INTEGER;
  if (!Number.isInteger(limit) || limit < 1 || !Number.isInteger(maxPages) || maxPages < 1) {
    throw new Error("limit and maxPages must be positive integers");
  }
  const limitLabel = process.argv[3] != null ? String(limit) : "unbounded";
  const pagesLabel = process.argv[4] != null ? String(maxPages) : "unbounded";
  console.log(`ingest limit=${limitLabel} maxPages=${pagesLabel} (list page size 20)`);
  const lc = await getAuthedClient();
  const db = createDatabase(dbPath);
  try {
    const summary = await ingestRecent(lc, db, limit, maxPages);
    console.log(
      `listed=${summary.listed} inserted=${summary.inserted} problems=${summary.problems} failures=${summary.failures.length}`
    );
    for (const f of summary.failures) {
      console.error(`FAIL ${f.stage} id=${f.submissionId} slug=${f.slug}: ${f.message}`);
    }
    if (summary.failures.some((f) => f.stage === "problem" || f.stage === "insert")) {
      process.exitCode = 1;
    }
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
