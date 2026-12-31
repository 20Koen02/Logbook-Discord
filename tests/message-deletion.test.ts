import { Collection, type Message } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { announcements, guilds, logs } from "../src/db/schema.js";
import { announceMilestone } from "../src/util/milestones.js";
import { monthlySummary } from "../src/util/monthly-recap.js";
import { freezeTime } from "./helpers/time.js";
import messageDelete from "../src/events/messageDelete.js";
import messageBulkDelete from "../src/events/messageBulkDelete.js";
import { createDatabase, logEntry, seedLogbook } from "./helpers/database.js";
import { createDiscord } from "./helpers/discord.js";

vi.mock("../src/logger.js", () => ({ logger: { error: vi.fn() } }));

describe.each(["single", "bulk"] as const)("%s message deletion", (mode) => {
  beforeEach(() => freezeTime());
  async function deleteMessages(
    f: ReturnType<typeof createDiscord>,
    ids: string[],
    channelId = "channel-a",
  ) {
    const messages = ids.map(
      (id) =>
        ({
          id,
          client: f.client,
          guildId: "guild-a",
          channel: { id: channelId },
        }) as Message<true>,
    );
    if (mode === "single") {
      for (const message of messages) await messageDelete.execute(message);
    } else {
      await messageBulkDelete.execute(
        new Collection(messages.map((message) => [message.id, message])),
        { id: channelId, guildId: "guild-a", client: f.client } as Parameters<
          typeof messageBulkDelete.execute
        >[1],
      );
    }
  }

  it("removes only matching logs and updates totals once, even on repeated delivery", async () => {
    const db = await createDatabase();
    const book = await seedLogbook(db);
    const other = await seedLogbook(db, "b");
    const kept = logEntry(book, "kept", { amount: 2 });
    const foreign = logEntry(other, "foreign", { amount: 100 });
    await db
      .insert(logs)
      .values([
        kept,
        foreign,
        logEntry(book, "removed", { amount: 5 }),
        ...(mode === "bulk"
          ? [logEntry(book, "also-removed", { amount: 7 })]
          : []),
      ]);
    const f = createDiscord(db);
    const ids = [
      "message-removed",
      "unrelated-message",
      ...(mode === "bulk" ? ["message-also-removed"] : []),
    ];

    await deleteMessages(f, ids);
    await deleteMessages(f, ids);

    const remaining = await db.select().from(logs);
    expect(remaining).toHaveLength(2);
    expect(remaining).toEqual(expect.arrayContaining([kept, foreign]));
    expect(f.edit).toHaveBeenCalledTimes(1);
    expect(f.edit.mock.calls[0]![0].embeds[0].toJSON().fields[0].value).toMatch(
      /Events:\s+2\b/,
    );
  });

  it("cancels a recorded event even after the configured log channel changes", async () => {
    const db = await createDatabase();
    const book = await seedLogbook(db);
    const entry = logEntry(book, "existing");
    await db.insert(logs).values(entry);
    await db
      .update(guilds)
      .set({ log_channel: "new-channel" })
      .where(eq(guilds.id, book.guild.id));
    const f = createDiscord(db);
    f.fetchChannel.mockResolvedValue({ ...f.channel, id: "new-channel" });

    await deleteMessages(f, [entry.log_message]);

    expect(await db.select().from(logs)).toEqual([]);
    expect(f.edit).toHaveBeenCalledTimes(1);
  });

  it("does not cancel entries belonging to another guild", async () => {
    const db = await createDatabase();
    await seedLogbook(db);
    const other = await seedLogbook(db, "b");
    const foreign = logEntry(other, "foreign");
    await db.insert(logs).values(foreign);
    const f = createDiscord(db);

    await deleteMessages(f, [foreign.log_message]);

    expect(await db.select().from(logs)).toEqual([foreign]);
    expect(f.edit).not.toHaveBeenCalled();
  });

  it("does not refresh the scoreboard for messages that have no log entry", async () => {
    const db = await createDatabase();
    await seedLogbook(db);
    const f = createDiscord(db);

    await deleteMessages(f, ["ordinary-message", "scoreboard-a"]);

    expect(f.fetchMessage).not.toHaveBeenCalled();
    expect(f.edit).not.toHaveBeenCalled();
  });

  it("revokes only lost thresholds, including when an earlier log was removed in an old channel", async () => {
    const db = await createDatabase();
    const book = await seedLogbook(db);
    const f = createDiscord(db);
    const channel = f.interaction.channel;
    if (!channel?.isSendable()) throw new Error("Missing test channel");
    const rows = await db
      .insert(logs)
      .values([
        logEntry(book, "previous", {
          amount: 50,
          created_at: "2025-12-31 22:59:59",
        }),
        logEntry(book, "early", {
          amount: 20,
          created_at: "2025-12-31 23:00:00",
        }),
        logEntry(book, "trigger", {
          amount: 30,
          created_at: "2026-02-01 11:00:00",
        }),
        logEntry(book, "extra", {
          amount: 5,
          created_at: "2026-03-01 11:00:00",
        }),
      ])
      .returning();
    for (const row of [rows[0]!, rows[2]!]) {
      f.send.mockResolvedValueOnce({ id: "announcement-" + row.id });
      await announceMilestone(db, channel, row, {
        ...book.subcategory,
        milestones: { thresholds: [25, 50] },
      });
    }
    await db.update(guilds).set({ log_channel: "new-channel" });
    await deleteMessages(f, [
      "message-early",
      ...(mode === "bulk" ? ["message-extra"] : []),
    ]);
    expect(f.fetchChannel).toHaveBeenCalledWith("channel-a");
    expect(f.deleteAnnouncement).toHaveBeenCalledExactlyOnceWith(
      "announcement-trigger",
    );
    expect(
      (await db.select().from(announcements)).map((row) => row.key).sort(),
    ).toEqual([
      "milestone:2025:subcategory-a:25",
      "milestone:2025:subcategory-a:50",
      "milestone:2026:subcategory-a:25",
    ]);
    expect(
      (await monthlySummary(db, book.guild.id, 2026, 1))?.milestones,
    ).toEqual([{ date: "1 februari", title: "25 Events bereikt" }]);
  });

  it("keeps an earned milestone at the exact threshold and dates it to the surviving crossing", async () => {
    const db = await createDatabase();
    const book = await seedLogbook(db);
    const f = createDiscord(db);
    const channel = f.interaction.channel;
    if (!channel?.isSendable()) throw new Error("Missing test channel");
    const [first] = await db
      .insert(logs)
      .values([
        logEntry(book, "first", {
          amount: 50,
          created_at: "2026-04-02 12:00:00",
        }),
        logEntry(book, "later", {
          amount: 50,
          created_at: "2026-05-04 12:00:00",
        }),
      ])
      .returning();
    await announceMilestone(db, channel, first!, {
      ...book.subcategory,
      milestones: { thresholds: [50] },
    });
    await deleteMessages(f, ["message-first"]);
    expect(f.deleteAnnouncement).not.toHaveBeenCalled();
    expect(
      (await monthlySummary(db, book.guild.id, 2026, 4))?.milestones,
    ).toEqual([{ date: "4 mei", title: "50 Events bereikt" }]);
    f.deleteAnnouncement.mockRejectedValueOnce(
      new Error("Missing permissions"),
    );
    await deleteMessages(f, ["message-later"]);
    expect(f.deleteAnnouncement).toHaveBeenCalledTimes(1);
    expect(await db.$count(announcements)).toBe(0);
    expect(f.edit).toHaveBeenCalledTimes(2);
  });
});
