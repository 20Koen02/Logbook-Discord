import { MessageFlags } from "discord.js";
import scorebord from "../src/commands/main/scorebord.js";
import setChannel from "../src/commands/admin/set-channel.js";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { freezeTime } from "./helpers/time.js";
import { categories, guilds, logs, subcategories } from "../src/db/schema.js";
import {
  generateScoreboardEmbed,
  mutateScoreboard,
} from "../src/util/scoreboard-utils.js";
import { createDatabase, logEntry, seedLogbook } from "./helpers/database.js";
import { createDiscord } from "./helpers/discord.js";

describe("scoreboard", () => {
  beforeEach(() => freezeTime());
  it.each([
    { ephemeral: null, flags: MessageFlags.Ephemeral },
    { ephemeral: true, flags: MessageFlags.Ephemeral },
    { ephemeral: false, flags: undefined },
  ])(
    "sets /scorebord visibility with ephemeral=$ephemeral",
    async ({ ephemeral, flags }) => {
      const db = await createDatabase();
      const f = createDiscord(db, { ephemeral });
      await scorebord.execute(f.interaction);
      expect(f.reply.mock.calls[0]![0].flags).toBe(flags);
    },
  );

  it("sums amounts, includes unused subcategories, and separates categories and guilds", async () => {
    const db = await createDatabase();
    const book = await seedLogbook(db);
    const other = await seedLogbook(db, "b");
    await db.insert(categories).values([
      {
        ...book.category,
        id: "second",
        name: "Competitions",
        value: "competitions",
      },
      { ...book.category, id: "empty", name: "Empty", value: "empty" },
    ]);
    await db.insert(subcategories).values([
      { ...book.subcategory, id: "unused", name: "Unused", value: "unused" },
      { ...book.subcategory, id: "second-events", category: "second" },
    ]);
    await db.insert(logs).values([
      logEntry(book, "first", { amount: 4 }),
      logEntry(book, "second", { amount: 7 }),
      logEntry(book, "competition", {
        category: "second",
        subcategory: "second-events",
        amount: 3,
      }),
      logEntry(other, "foreign", { amount: 900 }),
    ]);
    const { client } = createDiscord(db);

    const embed = (
      await generateScoreboardEmbed(client, book.guild.id)
    ).toJSON();

    expect(embed.fields).toHaveLength(2);
    const fields = Object.fromEntries(
      embed.fields!.map(({ name, value }) => [name, value]),
    );
    expect(fields.Community).toMatch(/Events:\s+11\b/);
    expect(fields.Community).toMatch(/Unused:\s+0\b/);
    expect(fields.Competitions).toMatch(/Events:\s+3\b/);
  });

  it("produces a valid empty scoreboard for a guild with no categories", async () => {
    const db = await createDatabase();
    const { client } = createDiscord(db);

    const embed = (
      await generateScoreboardEmbed(client, "unknown-guild")
    ).toJSON();

    expect(embed.title).toBe("Stand Scoreboard Logboek 2026");
    expect(embed.fields ?? []).toEqual([]);
  });

  it.each(["missing guild", "missing channel", "missing message"])(
    "does not contact Discord with %s",
    async (missing) => {
      const db = await createDatabase();
      if (missing !== "missing guild") {
        await db.insert(guilds).values({
          id: "guild-a",
          log_channel: missing === "missing channel" ? null : "channel-a",
          scoreboard_message:
            missing === "missing message" ? null : "scoreboard-a",
        });
      }
      const f = createDiscord(db);

      await mutateScoreboard(f.client, "guild-a");

      expect(f.fetchChannel).not.toHaveBeenCalled();
    },
  );

  it.each([null, { isSendable: () => false }])(
    "ignores an unavailable or non-sendable channel (%#)",
    async (channel) => {
      const db = await createDatabase();
      await seedLogbook(db);
      const f = createDiscord(db);
      f.fetchChannel.mockResolvedValueOnce(channel);

      await mutateScoreboard(f.client, "guild-a");

      expect(f.fetchMessage).not.toHaveBeenCalled();
      expect(f.edit).not.toHaveBeenCalled();
    },
  );

  it("tolerates a deleted scoreboard message and preserves the log data", async () => {
    const db = await createDatabase();
    const book = await seedLogbook(db);
    const entry = logEntry(book, "existing");
    await db.insert(logs).values(entry);
    const f = createDiscord(db);
    f.fetchMessage.mockRejectedValueOnce(new Error("Unknown Message"));

    await mutateScoreboard(f.client, book.guild.id);

    expect(f.fetchMessage).toHaveBeenCalledWith(book.guild.scoreboard_message);
    expect(f.edit).not.toHaveBeenCalled();
    expect(await db.select().from(logs)).toEqual([entry]);
  });

  it("edits the configured message with current totals after a log is removed", async () => {
    const db = await createDatabase();
    const book = await seedLogbook(db);
    await db
      .insert(logs)
      .values([
        logEntry(book, "kept", { amount: 2 }),
        logEntry(book, "removed", { amount: 5 }),
      ]);
    await db.delete(logs).where(eq(logs.id, "removed"));
    const f = createDiscord(db);

    await mutateScoreboard(f.client, book.guild.id);

    expect(f.fetchChannel).toHaveBeenCalledWith(book.guild.log_channel);
    expect(f.fetchMessage).toHaveBeenCalledWith(book.guild.scoreboard_message);
    expect(f.edit).toHaveBeenCalledTimes(1);
    expect(f.edit.mock.calls[0]![0].embeds[0].toJSON().fields[0].value).toMatch(
      /Events:\s+2\b/,
    );
  });
});

it("replaces a tracked scoreboard only on a real channel change", async () => {
  freezeTime();
  const db = await createDatabase();
  const book = await seedLogbook(db);
  const f = createDiscord(db);
  await setChannel.execute(f.interaction);
  expect(f.send).not.toHaveBeenCalled();
  await db.update(guilds).set({ log_channel: "old-channel" });
  await setChannel.execute(f.interaction);
  expect(f.send).toHaveBeenCalledTimes(1);
  expect(f.send.mock.calls[0]![0].embeds[0].toJSON().title).toContain("2026");
  expect(await db.select().from(guilds)).toEqual([
    { ...book.guild, scoreboard_message: "new-message" },
  ]);
  await db
    .update(guilds)
    .set({ log_channel: "other-channel", scoreboard_message: null });
  await setChannel.execute(f.interaction);
  expect(f.send).toHaveBeenCalledTimes(1);
});
