/** Fetches public problem() metadata (default: two-sum). */
const { getClient, printInventory } = require("./client");

function sanitizeProblem(problem) {
  if (!problem) return problem;
  return {
    questionId: problem.questionId,
    questionFrontendId: problem.questionFrontendId,
    title: problem.title,
    titleSlug: problem.titleSlug,
    difficulty: problem.difficulty,
    isPaidOnly: problem.isPaidOnly,
    topicTags: (problem.topicTags || []).map((t) => ({
      name: t.name,
      slug: t.slug,
    })),
    contentLength: typeof problem.content === "string" ? problem.content.length : null,
    contentHasConstraints:
      typeof problem.content === "string" && /constraint/i.test(problem.content),
    sampleTestCasePresent: Boolean(problem.sampleTestCase),
    note: problem.note,
  };
}

async function main() {
  const slug = process.argv[2] || "two-sum";
  const lc = await getClient({ auth: false });
  const problem = await lc.problem(slug);
  if (!problem) {
    console.error(`BLOCKER: problem(${JSON.stringify(slug)}) returned ${problem}`);
    process.exit(1);
  }

  const sanitized = sanitizeProblem(problem);
  console.log(JSON.stringify(sanitized, null, 2));
  printInventory(
    {
      ...sanitized,
      topicTags: sanitized.topicTags,
    },
    "problem fields used for ingestion"
  );

  console.log("\n## identifier notes");
  console.log(
    JSON.stringify(
      {
        joinKeyFromSubmissions: "titleSlug",
        internalId: "questionId",
        displayedNumber: "questionFrontendId",
        sample: {
          questionId: problem.questionId,
          questionFrontendId: problem.questionFrontendId,
          titleSlug: problem.titleSlug,
        },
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
