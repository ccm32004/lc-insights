/** Prints installed leetcode-query version and public methods. */
const fs = require("fs");
const path = require("path");
const { ROOT } = require("./client");

const pkgPath = path.join(ROOT, "node_modules/leetcode-query/package.json");
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
const { LeetCode, LeetCodeCN, Credential } = require("leetcode-query");

const methods = (ctor) =>
  Object.getOwnPropertyNames(ctor.prototype).filter(
    (name) => name !== "constructor" && typeof ctor.prototype[name] === "function"
  );

console.log(
  JSON.stringify(
    {
      installedVersion: pkg.version,
      homepage: pkg.homepage,
      repository: pkg.repository && pkg.repository.url,
      license: pkg.license,
      lastKnownPublish: "2025-07-11 (npm 2.0.1)",
      unofficial: true,
      endpoints: {
        global: "https://leetcode.com/graphql",
        cn: "https://leetcode.cn/graphql",
      },
      constructors: ["LeetCode", "LeetCodeCN", "Credential"],
      credentialInit: "Credential.init(session?: string) fetches csrftoken, stores LEETCODE_SESSION",
      leetCodeMethods: methods(LeetCode),
      leetCodeCNMethods: methods(LeetCodeCN),
      relevantGlobal: {
        whoami: "auth check",
        submissions: "{ limit?, offset?, slug? }",
        submission: "id: number",
        problem: "slug: string",
        user: "username: string (public)",
        recent_submissions: "username, limit<=20 (public)",
        user_progress_questions: "filters (auth)",
        graphql: "raw GraphQL escape hatch",
      },
      defaultRateLimit: "20 requests / 10 seconds, concurrency 2",
    },
    null,
    2
  )
);
