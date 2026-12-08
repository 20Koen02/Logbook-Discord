import { MessageFlags } from "discord.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import command from "../src/commands/main/graph.js";
import { logs, subcategories } from "../src/db/schema.js";
import { renderGraph } from "../src/util/graph-utils.js";
import type * as graphUtils from "../src/util/graph-utils.js";
import { createDatabase, logEntry, seedLogbook } from "./helpers/database.js";
import { createDiscord } from "./helpers/discord.js";

vi.mock("../src/logger.js", () => ({
  logger: { info: vi.fn(), error: vi.fn() },
}));
vi.mock("../src/util/graph-utils.js", async (importOriginal) => ({
  ...(await importOriginal<typeof graphUtils>()),
  renderGraph: vi.fn(),
}));

const image = Buffer.from("rendered graph");

describe("/graph", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-15T12:00:00Z"));
    vi.mocked(renderGraph).mockReset().mockResolvedValue(image);
  });

  afterEach(() => vi.useRealTimers());

  it.each([
    {
      now: "2026-06-15T12:00:00.999Z",
      start: "2025-12-31 23:00:00",
      before: "2025-12-31 22:59:59",
      end: "2026-06-15 12:00:00",
      after: "2026-06-15 12:00:01",
    },
    {
      now: "2026-01-01T00:30:00+01:00",
      start: "2025-12-31 23:00:00",
      before: "2025-12-31 22:59:59",
      end: "2025-12-31 23:30:00",
      after: "2025-12-31 23:30:01",
    },
  ])(
    "includes Amsterdam year-to-date boundaries in chronological order at $now",
    async ({ now, start, before, end, after }) => {
      vi.setSystemTime(new Date(now));
      const db = await createDatabase();
      const book = await seedLogbook(db);
      const other = await seedLogbook(db, "b");
      await db.insert(subcategories).values({
        ...book.subcategory,
        id: "other-subcategory",
        value: "other",
      });
      await db.insert(logs).values([
        logEntry(book, "last", { amount: 3, created_at: end }),
        logEntry(book, "old", { amount: 100, created_at: before }),
        logEntry(book, "future", { amount: 200, created_at: after }),
        logEntry(book, "other-subcategory", {
          amount: 300,
          subcategory: "other-subcategory",
          created_at: start,
        }),
        logEntry(book, "other-guild", {
          amount: 400,
          guild: other.guild.id,
          created_at: start,
        }),
        logEntry(book, "first", { amount: 2, created_at: start }),
      ]);
      const f = createDiscord(db, { strings: { zoeken: book.subcategory.id } });

      await command.execute(f.interaction);

      expect(renderGraph).toHaveBeenCalledExactlyOnceWith(
        [
          { amount: 2, created_at: start },
          { amount: 3, created_at: end },
        ],
        "Community",
        "Events",
        new Date(`${start.replace(" ", "T")}Z`),
        new Date(now),
      );
      const attachment = f.reply.mock.calls[0]![0].files[0];
      expect(attachment.name).toBe("graph.png");
      expect(attachment.attachment).toEqual(image);
      expect(f.followUp).not.toHaveBeenCalled();
    },
  );

  it("reports no data when all entries belong to an earlier year", async () => {
    const db = await createDatabase();
    const book = await seedLogbook(db);
    await db
      .insert(logs)
      .values(logEntry(book, "old", { created_at: "2025-12-31 22:59:59" }));
    const f = createDiscord(db, { strings: { zoeken: book.subcategory.id } });

    await command.execute(f.interaction);

    expect(renderGraph).not.toHaveBeenCalled();
    expect(f.reply).toHaveBeenCalledExactlyOnceWith({
      content: "Er zijn dit jaar nog geen gegevens voor Events.",
      flags: MessageFlags.Ephemeral,
    });
  });

  it.each(["replied", "deferred"] as const)(
    "sends the attachment as a follow-up when already %s",
    async (state) => {
      const db = await createDatabase();
      const book = await seedLogbook(db);
      await db.insert(logs).values(logEntry(book, "existing"));
      const f = createDiscord(db, { strings: { zoeken: book.subcategory.id } });
      f.interaction[state] = true;

      await command.execute(f.interaction);

      expect(f.reply).not.toHaveBeenCalled();
      expect(f.followUp).toHaveBeenCalledTimes(1);
      expect(f.followUp.mock.calls[0]![0].files[0].attachment).toEqual(image);
    },
  );

  it("reports a rendering failure without changing the saved data", async () => {
    const db = await createDatabase();
    const book = await seedLogbook(db);
    const entry = logEntry(book, "existing");
    await db.insert(logs).values(entry);
    const f = createDiscord(db, { strings: { zoeken: book.subcategory.id } });
    vi.mocked(renderGraph).mockRejectedValueOnce(new Error("Canvas failed"));

    await command.execute(f.interaction);

    expect(f.reply).toHaveBeenCalledExactlyOnceWith({
      content: "Er is een fout opgetreden bij het renderen van de grafiek!",
      flags: MessageFlags.Ephemeral,
    });
    expect(await db.select().from(logs)).toEqual([entry]);
  });
});
