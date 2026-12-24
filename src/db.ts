/** Opens a SQLite database and applies sql/schema.sql. */
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const SCHEMA_PATH = path.resolve(__dirname, "../sql/schema.sql");

export type Database = DatabaseSync;

/** Open (or create) a SQLite file and apply sql/schema.sql. Use ":memory:" in tests. */
export function createDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ":memory:") {
    const dir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  // Must be set on every connection; SQLite defaults this off.
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(fs.readFileSync(SCHEMA_PATH, "utf8"));
  return db;
}

/** User tables only (skips sqlite_ internal tables). */
export function listTables(db: DatabaseSync): string[] {
  const rows = db
    .prepare(
      `SELECT name FROM sqlite_master
       WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
       ORDER BY name`
    )
    .all() as Array<{ name: string }>;
  return rows.map((row) => row.name);
}
