/** Checks that two small submission pages are newest-first and disjoint. */
const { getClient } = require("./client");

async function main() {
  const lc = await getClient({ auth: true });
  const pageSize = 5;

  const page0 = await lc.submissions({ limit: pageSize, offset: 0 });
  const page1 = await lc.submissions({ limit: pageSize, offset: pageSize });
  const combined = await lc.submissions({ limit: pageSize * 2, offset: 0 });

  const ids0 = page0.map((s) => s.id);
  const ids1 = page1.map((s) => s.id);
  const overlap = ids0.filter((id) => ids1.includes(id));
  const combinedIds = combined.map((s) => s.id);
  const concatIds = [...ids0, ...ids1];

  const orderedNewestFirst =
    page0.length < 2 || page0[0].timestamp >= page0[page0.length - 1].timestamp;

  console.log(
    JSON.stringify(
      {
        pageSize,
        page0Count: page0.length,
        page1Count: page1.length,
        combinedCount: combined.length,
        overlapCount: overlap.length,
        overlapIds: overlap,
        concatMatchesCombined: JSON.stringify(concatIds) === JSON.stringify(combinedIds),
        orderedNewestFirst,
        firstTimestamps: {
          page0: page0.map((s) => s.timestamp),
          page1: page1.map((s) => s.timestamp),
        },
        libraryPageCap:
          "leetcode-query requests at most 20 rows per GraphQL call and loops until limit or hasNext=false",
        didNotProbeRateLimit: true,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("BLOCKER:", err.message);
  process.exit(1);
});
