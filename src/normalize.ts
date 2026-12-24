/** Maps LeetCode payloads to DB fields. Empty strings become NULL; code is not trimmed. */
import TurndownService from "turndown";

const turndown = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced" });

const DIFFICULTIES = ["Easy", "Medium", "Hard"] as const;
export type OfficialDifficulty = (typeof DIFFICULTIES)[number];

/** Whitespace-only optional text → NULL. Do not use on source code. */
export function emptyToNull(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

/** Keep code exactly; only drop missing/empty. */
export function codeOrNull(code: unknown): string | null {
  if (typeof code !== "string" || code.length === 0) return null;
  return code;
}

export function errorMessage(detail: {
  compileError?: string | null;
  runtimeError?: string | null;
}): string | null {
  return emptyToNull(detail.compileError) || emptyToNull(detail.runtimeError);
}

export function htmlToMarkdown(html: string | null | undefined): string | null {
  const raw = emptyToNull(html);
  if (!raw) return null;
  return emptyToNull(turndown.turndown(raw));
}

export function officialDifficulty(value: string): OfficialDifficulty {
  if ((DIFFICULTIES as readonly string[]).includes(value)) {
    return value as OfficialDifficulty;
  }
  throw new Error(`Unexpected official_difficulty: ${JSON.stringify(value)}`);
}
