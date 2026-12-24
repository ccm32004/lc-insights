/** CLI: create or open a .db file and print its tables. npm run db:init -- [path] */
import path from "node:path";
import { createDatabase, listTables } from "./db";

// npm run db:init -- [path]   default: data/leetcode.db
const dbPath = process.argv[2] || path.join("data", "leetcode.db");
const db = createDatabase(dbPath);
const tables = listTables(db);
db.close();

console.log(`Initialized ${path.resolve(dbPath)}`);
console.log(`Tables: ${tables.join(", ")}`);
