import { mkdtemp, readdir, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/libsql";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it, onTestFinished } from "vitest";
import { migrateDatabase } from "../src/db/migrate.js";

const migrations = readMigrationFiles({ migrationsFolder: "drizzle" });

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "logbook-"));
  const url = "file:" + join(root, "test.db");
  const backups = join(root, "backups");
  const run = (folder?: string) => migrateDatabase(url, folder, backups);
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  return { root, url, run, backups };
}

it("creates a fresh database and skips migrated restarts", async () => {
  const { run, url, root } = await fixture();
  expect(await run()).toBeUndefined();
  expect(await run()).toBeUndefined();
  expect(await readdir(root)).not.toContain("backups");
  const db = drizzle(url);
  try {
    const history = await db.$client.execute(
      "select hash from __drizzle_migrations order by created_at",
    );
    expect(history.rows.map((r) => r.hash)).toEqual(
      migrations.map((file) => file.hash),
    );
    await db.$client.execute("update __drizzle_migrations set hash='changed'");
  } finally {
    db.$client.close();
  }
  await expect(run()).rejects.toThrow("history differs");
});

it.each([1, 2])(
  "adopts legacy schema %i, backs up first and preserves logs",
  async (version) => {
    const { run, url, backups } = await fixture();
    const db = drizzle(url);
    try {
      for (const file of migrations.slice(0, version))
        await db.$client.migrate(file.sql);
      await db.$client.batch([
        "insert into guilds(id) values ('g')",
        "insert into categories(id,guild,name,value) values ('c','g','Events','events')",
        "insert into subcategories(id,guild,category,name,value) values ('s','g','c','Rides','rides')",
        "insert into logs(id,guild,category,subcategory,amount,reason,log_message,added_by) values ('l','g','c','s',42,'test','m','u')",
      ]);
    } finally {
      db.$client.close();
    }
    const backup = await run();
    expect(backup).toBeTruthy();
    expect(await run()).toBeUndefined();
    expect(await readdir(backups)).toHaveLength(1);
    for (const path of [url, "file:" + backup]) {
      const connection = drizzle(path);
      try {
        const query = async (sql: string) =>
          (await connection.$client.execute(sql)).rows;
        expect((await query("select amount from logs"))[0]?.amount).toBe(42);
        expect(await query("pragma foreign_key_check")).toEqual([]);
        const columns = await query("pragma table_info(guilds)");
        expect(columns.some((c) => c.name === "recap_from")).toBe(
          path === url || version === 2,
        );
        const tracked = await query(
          "select name from sqlite_master where name='__drizzle_migrations'",
        );
        expect(tracked).toHaveLength(path === url ? 1 : 0);
      } finally {
        connection.$client.close();
      }
    }
  },
);

it("refuses an unknown schema without marking it as migrated", async () => {
  const { run, url } = await fixture();
  const db = drizzle(url);
  try {
    await db.$client.execute("create table guilds (id text)");
    await expect(run()).rejects.toThrow("Unrecognized database schema");
    expect(
      (await db.$client.execute("select name from sqlite_master")).rows.map(
        (row) => row.name,
      ),
    ).toEqual(["guilds"]);
  } finally {
    db.$client.close();
  }
});

it("backs up a tracked database and rolls back a failed migration", async () => {
  const { run, url, root } = await fixture();
  await mkdir(join(root, "meta"));
  const writeJournal = async (count: number) =>
    writeFile(
      join(root, "meta/_journal.json"),
      JSON.stringify({
        entries: Array.from({ length: count }, (_, i) => ({
          tag: String(i),
          when: i + 1,
          breakpoints: true,
        })),
      }),
    );
  await writeFile(join(root, "0.sql"), "create table test(id integer)");
  await writeJournal(1);
  await run(root);
  await writeFile(
    join(root, "1.sql"),
    "drop table test;--> statement-breakpoint\ninvalid sql",
  );
  await writeJournal(2);
  await expect(run(root)).rejects.toThrow();
  const db = drizzle(url);
  try {
    await db.$client.execute("select * from test");
    expect(
      (await db.$client.execute("select * from __drizzle_migrations")).rows,
    ).toHaveLength(1);
  } finally {
    db.$client.close();
  }
  expect(await readdir(join(root, "backups"))).toHaveLength(1);
});

it("stops before changing an existing database if the snapshot cannot be created", async () => {
  const { run, url, backups } = await fixture();
  const db = drizzle(url);
  try {
    await db.$client.migrate(migrations[0]!.sql);
    await writeFile(backups, "not a directory");
    await expect(run()).rejects.toMatchObject({ code: "EEXIST" });
    const tables = await db.$client.execute(
      "select name from sqlite_master where name in ('announcements','__drizzle_migrations')",
    );
    expect(tables.rows).toHaveLength(0);
  } finally {
    db.$client.close();
  }
});

it("clears existing milestone threshold lists", async () => {
  const { url, run } = await fixture();
  const db = drizzle(url);
  try {
    for (const file of migrations.slice(0, 2))
      await db.$client.migrate(file.sql);
    await db.$client.batch([
      "insert into guilds(id) values ('g')",
      "insert into categories(id,guild,name,value) values ('c','g','Events','events')",
      ...[[25, 50, 75], [10, 25, 50], [7]].map((thresholds, i) => ({
        sql: "insert into subcategories(id,guild,category,name,value,milestones) values (?, 'g', 'c','Item',?,?)",
        args: [
          String(i),
          String(i),
          JSON.stringify({ thresholds, label: "ritten" }),
        ],
      })),
    ]);
    await run();
    const result = await db.$client.execute(
      "select milestones from subcategories order by id",
    );
    expect(result.rows.map((row) => row.milestones)).toEqual([
      null,
      null,
      null,
    ]);
  } finally {
    db.$client.close();
  }
});
