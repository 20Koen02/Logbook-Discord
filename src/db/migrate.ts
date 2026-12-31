import { mkdir } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { readMigrationFiles, type MigrationMeta } from "drizzle-orm/migrator";

type Database = ReturnType<typeof drizzle>;
const migrationsFolder = fileURLToPath(
  new URL("../../drizzle/", import.meta.url),
);

async function schema(db: Database) {
  const { rows } = await db.$client.execute(
    "SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*' ORDER BY name",
  );
  return rows;
}

// Only these two schemas were deployed before Drizzle tracked migrations.
async function baseline(
  existing: Awaited<ReturnType<typeof schema>>,
  files: MigrationMeta[],
) {
  const reference = drizzle(":memory:");
  try {
    for (const [index, file] of files.slice(0, 2).entries()) {
      await reference.$client.migrate(file.sql);
      if (JSON.stringify(await schema(reference)) === JSON.stringify(existing))
        return files.slice(0, index + 1);
    }
    throw new Error(
      "Unrecognized database schema. Refusing to mark migrations as applied.",
    );
  } finally {
    reference.$client.close();
  }
}

export async function migrateDatabase(
  url: string,
  folder = migrationsFolder,
  backups = resolve("backups"),
) {
  const config = { migrationsFolder: folder };
  const files = readMigrationFiles(config);
  if (
    !files.length ||
    files.some(
      (file, i) => i > 0 && file.folderMillis <= files[i - 1]!.folderMillis,
    )
  )
    throw new Error("Missing or unordered Drizzle migrations");
  const db = drizzle(url);
  try {
    const existing = await schema(db);
    const tracked = existing.some((row) => row.name === "__drizzle_migrations");
    if (tracked) {
      const { rows } = await db.$client.execute(
        "SELECT hash, created_at FROM __drizzle_migrations ORDER BY created_at",
      );
      if (
        rows.some(
          (row, i) =>
            row.hash !== files[i]?.hash ||
            row.created_at !== files[i]?.folderMillis,
        )
      )
        throw new Error("Database migration history differs from this release");
      if (rows.length === files.length) return;
    }
    const adopted =
      !tracked && existing.length ? await baseline(existing, files) : [];
    let backup: string | undefined;
    if (existing.length) {
      if (!url.startsWith("file:"))
        throw new Error("Automatic backups require a local SQLite file");
      await mkdir(backups, { recursive: true, mode: 0o700 });
      backup = resolve(backups, `${basename(url.slice(5))}-${Date.now()}.db`);
      await db.$client.execute({ sql: "VACUUM INTO ?", args: [backup] });
    }
    if (adopted.length) {
      // Match the history table used by drizzle-orm/libsql/migrator.
      await db.$client.batch([
        "CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)",
        ...adopted.map((file) => ({
          sql: "INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)",
          args: [file.hash, file.folderMillis],
        })),
      ]);
    }
    await migrate(db, config);
    return backup;
  } finally {
    db.$client.close();
  }
}
