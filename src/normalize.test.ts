/** Unit tests for field mapping (no LeetCode network). */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  codeOrNull,
  emptyToNull,
  errorMessage,
  htmlToMarkdown,
  officialDifficulty,
} from "./normalize";

test("emptyToNull treats blank as NULL and keeps text", () => {
  assert.equal(emptyToNull(""), null);
  assert.equal(emptyToNull("  "), null);
  assert.equal(emptyToNull(null), null);
  assert.equal(emptyToNull("Runtime Error"), "Runtime Error");
});

test("codeOrNull keeps exact source including leading newline; empty is NULL", () => {
  assert.equal(codeOrNull(""), null);
  assert.equal(codeOrNull(null), null);
  assert.equal(codeOrNull("\nclass Solution:\n    pass\n"), "\nclass Solution:\n    pass\n");
});

test("errorMessage prefers compileError then runtimeError", () => {
  assert.equal(errorMessage({ compileError: "syntax", runtimeError: "boom" }), "syntax");
  assert.equal(errorMessage({ compileError: "", runtimeError: "boom" }), "boom");
  assert.equal(errorMessage({ compileError: null, runtimeError: "" }), null);
});

test("htmlToMarkdown keeps constraints-ish text and nulls empty HTML", () => {
  assert.equal(htmlToMarkdown(""), null);
  const md = htmlToMarkdown(
    "<p>Two Sum</p><p><strong>Constraints:</strong></p><ul><li>2 <= nums.length</li></ul>"
  );
  assert.ok(md && /Two Sum/.test(md));
  assert.ok(md && /Constraints/i.test(md));
  assert.ok(md && /nums.length/.test(md));
});

test("officialDifficulty accepts API casing only", () => {
  assert.equal(officialDifficulty("Medium"), "Medium");
  assert.throws(() => officialDifficulty("MEDIUM"));
});
