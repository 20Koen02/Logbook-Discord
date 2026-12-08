import { expect, it } from "vitest";
import topLoggers from "../src/commands/main/top-loggers.js";
import { logs, subcategories } from "../src/db/schema.js";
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
