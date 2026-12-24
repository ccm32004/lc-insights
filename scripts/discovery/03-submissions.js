/** Fetches 10 personal submissions and prints field types (no code). */
const { getClient, printInventory } = require("./client");

async function main() {
  const lc = await getClient({ auth: true });
  const submissions = await lc.submissions({ limit: 10, offset: 0 });

  const statuses = {};
  for (const s of submissions) {
    statuses[s.statusDisplay] = (statuses[s.statusDisplay] || 0) + 1;
  }

  const timestamps = submissions.map((s) => s.timestamp).filter((n) => typeof n === "number");
  const looksLikeMs = timestamps.some((n) => n > 1e12);
  const looksLikeSeconds = timestamps.every((n) => n < 1e12);

  console.log(
    JSON.stringify(
      {
        count: submissions.length,
        requested: { limit: 10, offset: 0 },
        statuses,
        uniqueIds: new Set(submissions.map((s) => s.id)).size,
        uniqueSlugs: new Set(submissions.map((s) => s.titleSlug)).size,
        timestampGuess: looksLikeMs ? "milliseconds" : looksLikeSeconds ? "seconds" : "unknown",
        timestampSample: timestamps[0] || null,
        isoSample: timestamps[0] ? new Date(timestamps[0]).toISOString() : null,
        hasUnsuccessful: submissions.some((s) => s.statusDisplay !== "Accepted"),
        fields: submissions[0] ? Object.keys(submissions[0]) : [],
      },
      null,
      2
    )
  );

  if (submissions[0]) {
    const sample = { ...submissions[0] };
    printInventory(sample, "first submission fields");
  }
}

main().catch((err) => {
  console.error("BLOCKER:", err.message);
  process.exit(1);
});
