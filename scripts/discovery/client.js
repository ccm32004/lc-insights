/** Shared helper: load .env, build a leetcode-query client, sanitize output. */
const fs = require("fs");
const path = require("path");
const { LeetCode, Credential } = require("leetcode-query");

const ROOT = path.resolve(__dirname, "../..");
const ENV_PATH = path.join(ROOT, ".env");

function loadDotEnv() {
  if (!fs.existsSync(ENV_PATH)) return;
  for (const raw of fs.readFileSync(ENV_PATH, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function sessionPresent() {
  loadDotEnv();
  const session = process.env.LEETCODE_SESSION;
  return Boolean(session && session.trim());
}

async function getClient({ auth = false } = {}) {
  loadDotEnv();
  if (!auth) {
    return new LeetCode();
  }
  const session = process.env.LEETCODE_SESSION && process.env.LEETCODE_SESSION.trim();
  if (!session) {
    throw new Error(
      "LEETCODE_SESSION is not set. Copy .env.example to .env and paste the cookie value."
    );
  }
  const credential = new Credential();
  await credential.init(session);
  return new LeetCode(credential);
}

function omitCode(detail) {
  if (!detail || typeof detail !== "object") return detail;
  const code = detail.code;
  const user = detail.user;
  return {
    ...detail,
    code:
      typeof code === "string"
        ? `<omitted length=${code.length}>`
        : code,
    user: user
      ? {
          username: user.username ? `<omitted length=${user.username.length}>` : user.username,
          profile: user.profile
            ? {
                realName: user.profile.realName
                  ? `<omitted length=${String(user.profile.realName).length}>`
                  : user.profile.realName,
                userAvatar: user.profile.userAvatar ? "<omitted>" : user.profile.userAvatar,
              }
            : user.profile,
        }
      : user,
  };
}

function fieldInventory(value, prefix = "") {
  if (value === null) return [[prefix || "(root)", "null", "null"]];
  if (Array.isArray(value)) {
    const type = `array(len=${value.length})`;
    if (value.length === 0) return [[prefix, type, "empty"]];
    return fieldInventory(value[0], `${prefix}[]`);
  }
  if (typeof value === "object") {
    return Object.entries(value).flatMap(([key, child]) =>
      fieldInventory(child, prefix ? `${prefix}.${key}` : key)
    );
  }
  return [[prefix, typeof value, summarizeScalar(value)]];
}

function summarizeScalar(value) {
  if (typeof value === "string") {
    if (value.length > 80) return `string(len=${value.length})`;
    return JSON.stringify(value);
  }
  return JSON.stringify(value);
}

function printInventory(value, title) {
  console.log(`\n## ${title}`);
  const rows = fieldInventory(value);
  for (const [name, type, sample] of rows) {
    console.log(`${name}\t${type}\t${sample}`);
  }
}

module.exports = {
  ENV_PATH,
  ROOT,
  getClient,
  loadDotEnv,
  omitCode,
  printInventory,
  sessionPresent,
};
