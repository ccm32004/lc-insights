/** Inspects submission(id) for one Accepted and one failed row; omits source. */
const { getClient, omitCode, printInventory } = require("./client");

async function main() {
  const lc = await getClient({ auth: true });
  const submissions = await lc.submissions({ limit: 20, offset: 0 });
  if (submissions.length === 0) {
    console.error("BLOCKER: no submissions returned; cannot inspect details.");
    process.exit(1);
  }

  const accepted = submissions.find((s) => s.statusDisplay === "Accepted");
  const unsuccessful = submissions.find((s) => s.statusDisplay !== "Accepted");
  const targets = [
    ["accepted", accepted],
    ["unsuccessful", unsuccessful],
  ].filter(([, s]) => s);

  const results = [];
  for (const [label, summary] of targets) {
    const detail = await lc.submission(summary.id);
    if (!detail) {
      results.push({
        label,
        statusDisplay: summary.statusDisplay,
        idPresent: true,
        detail: null,
        error: "submission() returned null/undefined",
      });
      continue;
    }
    const sanitized = omitCode(detail);
    results.push({
      label,
      listStatus: summary.statusDisplay,
      listId: summary.id,
      detailId: detail.id,
      hasCode: typeof detail.code === "string" && detail.code.length > 0,
      codeLength: typeof detail.code === "string" ? detail.code.length : null,
      runtimeError: detail.runtimeError,
      compileError: detail.compileError,
      lastTestcasePresent: Boolean(detail.lastTestcase),
      codeOutputPresent: detail.codeOutput != null && detail.codeOutput !== "",
      expectedOutputPresent: detail.expectedOutput != null && detail.expectedOutput !== "",
      totalCorrect: detail.totalCorrect,
      totalTestcases: detail.totalTestcases,
      runtimePercentile: detail.runtimePercentile,
      memoryPercentile: detail.memoryPercentile,
      keys: Object.keys(detail),
      sanitized,
    });
    printInventory(sanitized, `${label} submission details`);
  }

  console.log("\n## summary");
  console.log(
    JSON.stringify(
      results.map(({ sanitized, ...rest }) => rest),
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("BLOCKER:", err.message);
  process.exit(1);
});
