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
const bob = {
  id: "user-b",
  username: "bob",
  displayAvatarURL: vi.fn(() => "https://cdn.discordapp.com/avatars/bob.png"),
};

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
        { category: "Community", subject: "Events", user: null },
        new Date(`${start.replace(" ", "T")}Z`),
        new Date(now),
      );
      const attachment = f.reply.mock.calls[0]![0].files[0];
      expect(attachment.name).toBe("graph.png");
      expect(attachment.attachment).toEqual(image);
      expect(f.followUp).not.toHaveBeenCalled();
    },
  );

  it.each([
    {
      withSubcategory: false,
      category: undefined,
      subject: "Logactiviteit",
      rows: [
        { amount: 1, created_at: "2026-02-01 10:00:00" },
        { amount: 1, created_at: "2026-06-15 12:00:00" },
      ],
    },
    {
      withSubcategory: true,
      category: "Community",
      subject: "Events",
      rows: [{ amount: 5, created_at: "2026-06-15 12:00:00" }],
    },
  ])(
    "graphs the selected user's activity with subcategory filter = $withSubcategory",
    async ({ withSubcategory, category, subject, rows }) => {
      const db = await createDatabase();
      const book = await seedLogbook(db);
      const other = await seedLogbook(db, "b");
      await db.insert(subcategories).values({
        ...book.subcategory,
        id: "other-subcategory",
        value: "other",
      });
      await db.insert(logs).values([
        logEntry(book, "events", { added_by: bob.id, amount: 5 }),
        logEntry(book, "other", {
          added_by: bob.id,
          subcategory: "other-subcategory",
          amount: 10,
          created_at: "2026-02-01 10:00:00",
        }),
        logEntry(book, "alice"),
        logEntry(other, "other-guild", { added_by: bob.id }),
        logEntry(book, "old", {
          added_by: bob.id,
          created_at: "2025-12-31 22:59:59",
        }),
      ]);
      const f = createDiscord(db, {
        users: { gebruiker: bob },
        strings: withSubcategory ? { zoeken: book.subcategory.id } : {},
      });

      await command.execute(f.interaction);

      expect(renderGraph).toHaveBeenCalledExactlyOnceWith(
        rows,
        {
          category,
          subject,
          user: {
            username: "bob",
            avatarURL: "https://cdn.discordapp.com/avatars/bob.png",
          },
        },
        new Date("2025-12-31T23:00:00Z"),
        new Date("2026-06-15T12:00:00Z"),
      );
      expect(f.reply.mock.calls[0]![0].files[0].attachment).toEqual(image);
    },
  );

  it("does not fall back to all user logs for an invalid subcategory", async () => {
    const db = await createDatabase();
    const book = await seedLogbook(db);
    await db
      .insert(logs)
      .values(logEntry(book, "existing", { added_by: bob.id }));
    const f = createDiscord(db, {
      users: { gebruiker: bob },
      strings: { zoeken: "missing" },
    });

    await command.execute(f.interaction);

    expect(renderGraph).not.toHaveBeenCalled();
    expect(f.reply).toHaveBeenCalledExactlyOnceWith({
      content: "Subcategorie niet gevonden!",
      flags: MessageFlags.Ephemeral,
    });
  });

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
