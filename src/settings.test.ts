/** Tests for settings loading. Uses temp files; never touches data/settings.json. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { DEFAULT_SETTINGS } from "./recommend";
import { loadSettings, parseSettings } from "./settings";

/** Write `contents` to a fresh temp file and return its path. */
function tempFile(contents: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "li-settings-"));
  const file = path.join(dir, "settings.json");
  fs.writeFileSync(file, contents);
  return file;
}

test("missing file → defaults (Medium + Hard, target 40, 0.45/0.45/0.10)", () => {
  const settings = loadSettings(path.join(os.tmpdir(), "does-not-exist-li.json"));

  assert.deepEqual(settings, DEFAULT_SETTINGS);
  assert.deepEqual(settings.difficulty, ["Medium", "Hard"]);
  assert.equal(settings.coverageTarget, 40);
});

test("partial file keeps defaults for everything it leaves out", () => {
  const settings = loadSettings(
    tempFile(JSON.stringify({ reviewIntervalDays: 21, weights: { coverage: 0 } }))
  );

  assert.equal(settings.reviewIntervalDays, 21);
  assert.equal(settings.coverageTarget, 40);
  assert.deepEqual(settings.weights, { recency: 0.45, weakness: 0.45, coverage: 0 });
  assert.deepEqual(settings.difficulty, ["Medium", "Hard"]);
});

test("bad values name the field", () => {
  assert.throws(() => parseSettings({ reviewIntervalDays: 0 }), /reviewIntervalDays must be/);
  assert.throws(() => parseSettings({ reviewIntervalDays: 1.5 }), /reviewIntervalDays must be/);
  assert.throws(() => parseSettings({ coverageTarget: "40" }), /coverageTarget must be/);
  assert.throws(() => parseSettings({ weights: { recency: -1 } }), /weights\.recency must be/);
  assert.throws(
    () => parseSettings({ weights: { recency: 0, weakness: 0, coverage: 0 } }),
    /can't all be 0/
  );
  assert.throws(() => parseSettings({ difficulty: [] }), /non-empty list/);
  assert.throws(() => parseSettings({ difficulty: ["Insane"] }), /Easy, Medium or Hard/);
  assert.throws(() => parseSettings([]), /JSON object/);
});

test("misspelled keys are rejected instead of ignored", () => {
  assert.throws(() => parseSettings({ reviewIntervalDay: 21 }), /unknown key "reviewIntervalDay"/);
  assert.throws(() => parseSettings({ weights: { recent: 1 } }), /unknown key "recent"/);
});

test("broken JSON reports the file path", () => {
  const file = tempFile("{ reviewIntervalDays: 21 ");

  assert.throws(() => loadSettings(file), (err: Error) => {
    assert.match(err.message, /is not valid JSON/);
    assert.ok(err.message.includes(file));
    return true;
  });
});
