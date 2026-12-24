/** Runs all discovery scripts in order (npm run discovery). */
const { spawnSync } = require("child_process");
const path = require("path");

const scripts = [
  "01-package.js",
  "02-auth.js",
  "03-submissions.js",
  "04-details.js",
  "05-problem.js",
  "06-pagination.js",
];

let failed = 0;
for (const script of scripts) {
  console.log(`\n========== ${script} ==========`);
  const result = spawnSync(process.execPath, [path.join(__dirname, script)], {
    stdio: "inherit",
    env: process.env,
  });
  if (result.status !== 0) {
    failed += 1;
    console.error(`${script} exited ${result.status}`);
  }
}

if (failed) {
  console.error(`\n${failed} discovery script(s) failed.`);
  process.exit(1);
}
console.log("\nAll discovery scripts succeeded.");
