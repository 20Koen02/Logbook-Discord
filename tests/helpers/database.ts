import {
  generateSQLiteDrizzleJson,
  generateSQLiteMigration,
} from "drizzle-kit/api";
import { drizzle } from "drizzle-orm/libsql";
import { onTestFinished } from "vitest";
import * as schema from "../../src/db/schema.js";

// Derive the test database from the production schema so constraints cannot drift.
const schemaStatements = Promise.all([
  generateSQLiteDrizzleJson({}),
  generateSQLiteDrizzleJson(schema),
]).then(([empty, current]) => generateSQLiteMigration(empty, current));

export async function createDatabase() {
  const db = drizzle(":memory:");
  onTestFinished(() => db.$client.close());
  await db.$client.execute("PRAGMA foreign_keys = ON");
  for (const statement of await schemaStatements) {
    await db.$client.execute(statement);
  }
  return db;
}

export async function seedLogbook(
  db: ReturnType<typeof drizzle>,
  suffix = "a",
) {
  const guild = {
    id: `guild-${suffix}`,
    log_channel: `channel-${suffix}`,
    scoreboard_message: `scoreboard-${suffix}`,
    recap_from: null,
  };
  const category = {
    id: `category-${suffix}`,
    guild: guild.id,
    archived: false,
    name: "Community",
    value: "community",
  };
  const subcategory = {
    id: `subcategory-${suffix}`,
    guild: guild.id,
    category: category.id,
    archived: false,
    name: "Events",
    value: "events",
    unit: null,
    milestones: null,
  };
  await db.insert(schema.guilds).values(guild);
  await db.insert(schema.categories).values(category);
  await db.insert(schema.subcategories).values(subcategory);
  return { guild, category, subcategory };
}

export function logEntry(
  book: Awaited<ReturnType<typeof seedLogbook>>,
  id: string,
  overrides: Partial<typeof schema.logs.$inferInsert> = {},
): typeof schema.logs.$inferInsert {
  return {
    id,
    guild: book.guild.id,
    category: book.category.id,
    subcategory: book.subcategory.id,
    amount: 1,
    reason: "Community event",
    log_channel: book.guild.log_channel,
    log_message: `message-${id}`,
    added_by: "user-a",
    created_at: "2026-06-15 12:00:00",
    ...overrides,
  };
}
