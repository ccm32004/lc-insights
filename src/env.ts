/** Loads .env into process.env. Never logs secret values. */
import fs from "node:fs";
import path from "node:path";

const ENV_PATH = path.resolve(__dirname, "../.env");

export function loadDotEnv(): void {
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

export function requireSession(): string {
  loadDotEnv();
  const session = process.env.LEETCODE_SESSION?.trim();
  if (!session) {
    throw new Error(
      "LEETCODE_SESSION is not set. Copy .env.example to .env and paste the cookie value."
    );
  }
  return session;
}
