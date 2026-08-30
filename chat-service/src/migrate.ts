import { readFile, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPool } from "./db.js";
import { selectMigrationFiles } from "./migration-files.js";

const here = dirname(fileURLToPath(import.meta.url));
const migrationsDirectory = join(here, "../migrations");
const migrationFiles = selectMigrationFiles(await readdir(migrationsDirectory));
const pool = createPool();

try {
  for (const migrationFile of migrationFiles) {
    const sql = await readFile(join(migrationsDirectory, migrationFile), "utf8");
    await pool.query(sql);
    console.log(`Applied migration ${migrationFile}`);
  }
} finally {
  await pool.end();
}
