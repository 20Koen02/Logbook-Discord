import { Collection, type Message } from "discord.js";
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { guilds, logs } from "../src/db/schema.js";
import { freezeTime } from "./helpers/time.js";
import messageDelete from "../src/events/messageDelete.js";
import messageBulkDelete from "../src/events/messageBulkDelete.js";
import { createDatabase, logEntry, seedLogbook } from "./helpers/database.js";
import { createDiscord } from "./helpers/discord.js";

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
});
