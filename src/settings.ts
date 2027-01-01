/**
 * Your recommendation settings, read from data/settings.json.
 *
 * The file is optional. Any field you leave out keeps its default
 * (see DEFAULT_SETTINGS in src/recommend.ts). Example file:
 *
 *   {
 *     "reviewIntervalDays": 21,
 *     "weights": { "coverage": 0 },
 *     "difficulty": ["Hard"]
 *   }
 *
 * Read-only: nothing in the app writes this file. Edit it and restart the
 * server. A bad value or misspelled key stops startup with a message naming
 * the field, instead of being silently ignored.
 */
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_SETTINGS } from "./recommend";
import type { RecommendSettings } from "./recommend";

export const DEFAULT_SETTINGS_PATH = path.join("data", "settings.json");

const TOP_LEVEL_KEYS = ["reviewIntervalDays", "coverageTarget", "weights", "difficulty"];
const WEIGHT_KEYS = ["recency", "weakness", "coverage"];
const DIFFICULTIES = ["Easy", "Medium", "Hard"];

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value != null && !Array.isArray(value);
}

/** Throw if the object has a key not in `allowed` (catches typos). */
function rejectUnknownKeys(obj: Json, allowed: string[], where: string): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) {
      throw new Error(
        `${where}: unknown key "${key}" (expected one of ${allowed.join(", ")})`
      );
    }
  }
}

/** A whole number >= 1, or the fallback if the field is missing. */
function positiveInt(obj: Json, key: string, fallback: number): number {
  if (!(key in obj)) {
    return fallback;
  }

  const value = obj[key];

  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    throw new Error(`settings: ${key} must be a whole number >= 1`);
  }

  return value;
}

/**
 * Merge `weights` over the defaults. Each must be a finite number >= 0,
 * and they can't all be 0 (then nothing would rank).
 */
function readWeights(raw: unknown): RecommendSettings["weights"] {
  const weights = { ...DEFAULT_SETTINGS.weights };

  if (raw === undefined) {
    return weights;
  }

  if (!isObject(raw)) {
    throw new Error("settings: weights must be an object like { \"recency\": 0.5 }");
  }

  rejectUnknownKeys(raw, WEIGHT_KEYS, "settings.weights");

  for (const key of WEIGHT_KEYS as Array<keyof typeof weights>) {
    if (!(key in raw)) {
      continue;
    }

    const value = raw[key];

    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      throw new Error(`settings: weights.${key} must be a number >= 0`);
    }

    weights[key] = value;
  }

  if (weights.recency + weights.weakness + weights.coverage === 0) {
    throw new Error("settings: weights can't all be 0");
  }

  return weights;
}

/** A non-empty list of Easy / Medium / Hard, or the default if missing. */
function readDifficulty(raw: unknown): string[] {
  if (raw === undefined) {
    return [...DEFAULT_SETTINGS.difficulty];
  }

  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error("settings: difficulty must be a non-empty list, e.g. [\"Medium\", \"Hard\"]");
  }

  for (const d of raw) {
    if (typeof d !== "string" || !DIFFICULTIES.includes(d)) {
      throw new Error(`settings: difficulty entries must be Easy, Medium or Hard (got ${JSON.stringify(d)})`);
    }
  }

  return [...new Set(raw as string[])];
}

/**
 * Validate parsed JSON and fill in defaults. Exported for tests and for
 * anything that already has the object in hand.
 */
export function parseSettings(raw: unknown): RecommendSettings {
  if (!isObject(raw)) {
    throw new Error("settings: file must contain a JSON object { ... }");
  }

  rejectUnknownKeys(raw, TOP_LEVEL_KEYS, "settings");

  return {
    reviewIntervalDays: positiveInt(
      raw,
      "reviewIntervalDays",
      DEFAULT_SETTINGS.reviewIntervalDays
    ),
    coverageTarget: positiveInt(raw, "coverageTarget", DEFAULT_SETTINGS.coverageTarget),
    weights: readWeights(raw.weights),
    difficulty: readDifficulty(raw.difficulty),
  };
}

/**
 * Read settings from disk. No file → defaults. Broken JSON or a bad value →
 * throws, with the file path in the message.
 */
export function loadSettings(filePath: string = DEFAULT_SETTINGS_PATH): RecommendSettings {
  if (!fs.existsSync(filePath)) {
    return parseSettings({});
  }

  const text = fs.readFileSync(filePath, "utf8");
  let raw: unknown;

  try {
    raw = JSON.parse(text);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`${filePath} is not valid JSON: ${message}`);
  }

  try {
    return parseSettings(raw);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`${filePath}: ${message}`);
  }
}
