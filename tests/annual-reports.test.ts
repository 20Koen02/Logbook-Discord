import type { AutocompleteInteraction } from "discord.js";
import scorebord from "../src/commands/main/scorebord.js";
import { expect, it, vi } from "vitest";
import topLoggers from "../src/commands/main/top-loggers.js";
import { categories, logs, subcategories } from "../src/db/schema.js";
import { generateScoreboardEmbed } from "../src/util/scoreboard-utils.js";
import { createDatabase, logEntry, seedLogbook } from "./helpers/database.js";
import { createDiscord } from "./helpers/discord.js";
import { freezeTime } from "./helpers/time.js";

it.each([
  {
    now: "2025-12-31T22:30:00Z",
    year: 2025,
    start: "2024-12-31 23:00:00",
    before: "2024-12-31 22:59:59",
    end: "2025-12-31 22:30:00",
    future: "2025-12-31 22:30:01",
  },
  {
    now: "2025-12-31T23:30:00Z",
    year: 2026,
    start: "2025-12-31 23:00:00",
    before: "2025-12-31 22:59:59",
    end: "2025-12-31 23:30:00",
    future: "2025-12-31 23:30:01",
  },
  {
    now: "2026-06-15T12:00:00Z",
    year: 2026,
    start: "2025-12-31 23:00:00",
    before: "2025-12-31 22:59:59",
    end: "2026-06-15 12:00:00",
    future: "2026-06-15 12:00:01",
  },
])(
  "scoreboard and rankings include only the Amsterdam year to date at $now",
  async ({ now, year, start, before, end, future }) => {
    freezeTime(now);
    const db = await createDatabase();
    const book = await seedLogbook(db);
    await db.insert(subcategories).values({
      ...book.subcategory,
      id: "old-only",
      name: "Previous years",
      value: "previous-years",
    });
    const entries = [
      logEntry(book, "start", { amount: 2, created_at: start }),
      logEntry(book, "end", { amount: 3, created_at: end }),
      logEntry(book, "old", {
        amount: 100,
        added_by: "old-user",
        created_at: before,
      }),
      logEntry(book, "old-only", {
        subcategory: "old-only",
        added_by: "old-user",
        created_at: before,
      }),
      logEntry(book, "future", {
        amount: 100,
        added_by: "future-user",
        created_at: future,
      }),
    ];
    await db.insert(logs).values(entries);
    const f = createDiscord(db);

    const scoreboard = (
      await generateScoreboardEmbed(f.client, book.guild.id)
    ).toJSON();
    await topLoggers.execute(f.interaction);

    expect(scoreboard.title).toContain(String(year));
    expect(scoreboard.fields![0]!.value).toMatch(/Events:\s+5\b/);
    expect(scoreboard.fields![0]!.value).toMatch(/Previous years:\s+0\b/);
    const ranking = f.reply.mock.calls[0]![0].embeds[0].toJSON();
    expect(ranking.title).toContain(String(year));
    expect(ranking.description).toContain("1. <@user-a> 2 logs");
    expect(ranking.description).not.toContain("old-user");
    expect(ranking.description).not.toContain("future-user");
    expect(await db.select().from(logs)).toHaveLength(entries.length);
  },
);

it.each([scorebord, topLoggers])(
  "suggests only logged Amsterdam years in this guild (%#)",
  async (command) => {
    freezeTime();
    const db = await createDatabase();
    const book = await seedLogbook(db);
    const other = await seedLogbook(db, "b");
    await db
      .insert(logs)
      .values([
        logEntry(book, "old", { created_at: "2023-12-31 23:00:00" }),
        logEntry(book, "current", { created_at: "2025-12-31 23:00:00" }),
        logEntry(book, "duplicate"),
        logEntry(other, "foreign", { created_at: "2025-04-01 00:00:00" }),
        logEntry(book, "future", { created_at: "2026-12-31 23:00:00" }),
      ]);
    const { client } = createDiscord(db);
    const respond = vi.fn();
    const suggest = (prefix: string) =>
      command.autocomplete!({
        client,
        guildId: book.guild.id,
        options: { getFocused: () => prefix },
        respond,
      } as unknown as AutocompleteInteraction);
    await suggest("");
    expect(respond).toHaveBeenCalledWith([
      { name: "2026", value: 2026 },
      { name: "2024", value: 2024 },
    ]);
    await suggest("2024");
    expect(respond).toHaveBeenLastCalledWith([{ name: "2024", value: 2024 }]);
  },
);

it("reports archived logs across the selected Amsterdam year only", async () => {
  freezeTime();
  const db = await createDatabase();
  const book = await seedLogbook(db);
  await db
    .insert(logs)
    .values([
      logEntry(book, "before", { created_at: "2024-12-31 22:59:59" }),
      logEntry(book, "start", { created_at: "2024-12-31 23:00:00", amount: 4 }),
      logEntry(book, "end", { created_at: "2025-12-31 22:59:59" }),
      logEntry(book, "after", { created_at: "2025-12-31 23:00:00" }),
    ]);
  await db.update(categories).set({ archived: true });
  await db.update(subcategories).set({ archived: true });
  await db
    .insert(categories)
    .values({ ...book.category, id: "new", name: "New", value: "new" });
  await db
    .insert(subcategories)
    .values({ ...book.subcategory, id: "unused", category: "new" });
  const f = createDiscord(db, { year: 2025 });
  const current = await generateScoreboardEmbed(f.client, book.guild.id, 2026);
  expect(current.toJSON().fields?.map((field) => field.name)).toEqual(["New"]);
  await scorebord.execute(f.interaction);
  await topLoggers.execute(f.interaction);
  const board = f.reply.mock.calls[0]![0].embeds[0].toJSON();
  expect(board.fields).toHaveLength(1);
  expect(board.title).toContain("2025");
  expect(board.fields[0].value).toMatch(/Events:\s+5\b/);
  const ranking = f.reply.mock.calls[1]![0].embeds[0].toJSON();
  expect(ranking.title).toContain("2025");
  expect(ranking.description).toContain("1. <@user-a> 2 logs");
});
