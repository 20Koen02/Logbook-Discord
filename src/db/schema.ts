import { sql } from "drizzle-orm";
import {
  text,
  integer,
  sqliteTable,
  uniqueIndex,
  primaryKey,
  index,
} from "drizzle-orm/sqlite-core";
import { createId } from "../util/util.js";

export const guilds = sqliteTable("guilds", {
  id: text().primaryKey(), // discord guild id
  log_channel: text(), // discord channel id
  scoreboard_message: text(), // discord message id
  recap_from: text(), // first eligible Amsterdam month (YYYY-MM), null when disabled
});

export type Guilds = typeof guilds.$inferSelect;

// Totale hoeveelheid van een subcategorie kan opgehaald worden met SUM()
export const logs = sqliteTable(
  "logs",
  {
    id: text()
      .primaryKey()
      .$defaultFn(() => createId()),
    guild: text()
      .notNull()
      .references(() => guilds.id), // discord guild id

    category: text()
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    subcategory: text()
      .notNull()
      .references(() => subcategories.id, { onDelete: "cascade" }),

    amount: integer().notNull(), // subcategory.unit is de eenheid
    reason: text().notNull(), // reason (bijv. met message link)

    log_channel: text(),
    log_message: text().notNull().unique(), // discord message id

    added_by: text().notNull(), // discord user id

    created_at: text("timestamp")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [index("guild_added_by_idx").on(table.guild, table.added_by)],
);

export type Logs = typeof logs.$inferSelect;

export const categories = sqliteTable(
  "categories",
  {
    id: text()
      .primaryKey()
      .$defaultFn(() => createId()),

    guild: text()
      .notNull()
      .references(() => guilds.id), // discord guild id
    archived: integer({ mode: "boolean" }).notNull().default(false),
    name: text().notNull(),
    value: text().notNull(), // kebab-case of label
  },
  (table) => [
    uniqueIndex("active_category")
      .on(table.guild, table.value)
      .where(sql`${table.archived} = 0`),
  ],
);

export type Categories = typeof categories.$inferSelect;

export const subcategories = sqliteTable(
  "subcategories",
  {
    id: text()
      .primaryKey()
      .$defaultFn(() => createId()),

    guild: text()
      .notNull()
      .references(() => guilds.id), // discord guild id

    category: text()
      .notNull()
      .references(() => categories.id),

    archived: integer({ mode: "boolean" }).notNull().default(false),
    name: text().notNull(),
    value: text().notNull(), // kebab-case of label
    unit: text(), // bijv. euro of maanden
    milestones: text({ mode: "json" }).$type<{
      interval: number;
      label?: string;
    }>(),
  },
  (table) => [
    uniqueIndex("active_subcategory")
      .on(table.guild, table.category, table.value)
      .where(sql`${table.archived} = 0`),
  ],
);

export type Subcategories = typeof subcategories.$inferSelect;

export const announcements = sqliteTable(
  "announcements",
  {
    guild: text()
      .notNull()
      .references(() => guilds.id),
    key: text().notNull(),
    milestone_title: text(),
    milestone_range: text({ mode: "json" }).$type<{
      first: number;
      interval: number;
      label: string;
    }>(),
    channel_id: text(),
    message_id: text(),
    log_id: text().references(() => logs.id, { onDelete: "set null" }),
  },
  (table) => [primaryKey({ columns: [table.guild, table.key] })],
);
