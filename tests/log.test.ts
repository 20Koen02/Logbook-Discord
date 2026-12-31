import { MessageFlags } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import command from "../src/commands/main/log.js";
import { logs, subcategories } from "../src/db/schema.js";
import { createDatabase, logEntry, seedLogbook } from "./helpers/database.js";
import { freezeTime } from "./helpers/time.js";
import { createDiscord } from "./helpers/discord.js";

vi.mock("../src/logger.js", () => ({
  logger: { info: vi.fn(), error: vi.fn() },
}));

describe("/log", () => {
  let db: Awaited<ReturnType<typeof createDatabase>>;
  let book: Awaited<ReturnType<typeof seedLogbook>>;

  beforeEach(async () => {
    freezeTime();
    db = await createDatabase();
    book = await seedLogbook(db);
  });

  function discord(
    amount = 1,
    reason = "Community event",
    search = book.subcategory.id,
  ) {
    return createDiscord(db, {
      amount,
      strings: { bewijs: reason, zoeken: search },
    });
  }

  it.each([
    [1, 1],
    [1_000_000_000, 1_000_000_000],
  ])(
    "records %s as %s and refreshes the scoreboard",
    async (input, expected) => {
      const f = discord(input);

      await command.execute(f.interaction);

      expect(await db.select().from(logs)).toEqual([
        expect.objectContaining({
          guild: book.guild.id,
          category: book.category.id,
          subcategory: book.subcategory.id,
          amount: expected,
          reason: "Community event",
          added_by: "user-a",
          log_message: "new-message",
        }),
      ]);
      const embed = f.send.mock.calls[0]![0].embeds[0].toJSON();
      expect(embed.title).toBe(`+${expected} Events`);
      expect(embed.description).toContain("Community event");
      expect(embed.description).toContain("<@user-a>");
      const scoreboard = f.edit.mock.calls[0]![0].embeds[0].toJSON();
      expect(scoreboard.fields[0].value).toMatch(
        new RegExp(`Events:\\s+${expected}\\b`),
      );
      expect(f.editReply).toHaveBeenCalledWith({
        content: "Gebeurtenis toegevoegd in <#channel-a>!",
      });
    },
  );

  it("warns privately about an exact match by another user and leaves scores alone on cancellation", async () => {
    const existing = logEntry(book, "original", {
      added_by: "user-b",
      log_channel: "previous-channel",
    });
    await db.insert(logs).values(existing);
    const f = discord();
    const update = vi.fn();
    f.editReply.mockResolvedValueOnce({
      awaitMessageComponent: vi
        .fn()
        .mockResolvedValue({ customId: "log_cancel", update }),
    });

    await command.execute(f.interaction);

    expect(f.deferReply).toHaveBeenCalledWith({
      flags: MessageFlags.Ephemeral,
    });
    expect(f.editReply).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.stringContaining(
          "https://discord.com/channels/guild-a/previous-channel/message-original",
        ),
      }),
    );
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ components: [] }),
    );
    expect(f.send).not.toHaveBeenCalled();
    expect(f.edit).not.toHaveBeenCalled();
    expect(await db.select().from(logs)).toEqual([existing]);
  });

  it("allows explicit confirmation after interactive category selection", async () => {
    await db.insert(logs).values(logEntry(book, "original"));
    const f = discord();
    f.interaction.replied = true;
    f.followUp.mockResolvedValueOnce({
      awaitMessageComponent: vi
        .fn()
        .mockResolvedValue({ customId: "log_confirm", update: vi.fn() }),
    });

    await command.execute(f.interaction);

    expect(f.followUp).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        flags: MessageFlags.Ephemeral,
        content: expect.stringContaining(
          "https://discord.com/channels/guild-a/channel-a/message-original",
        ),
      }),
    );
    expect(await db.select().from(logs)).toHaveLength(2);
    expect(f.edit).toHaveBeenCalledTimes(1);
  });

  it.each([
    { created_at: "2025-12-31 22:59:59" },
    { amount: 2 },
    { reason: "community event" },
    { category: "category-b" },
    { subcategory: "subcategory-b" },
    { guild: "guild-b" },
  ])("skips the warning when only %o differs", async (change) => {
    await seedLogbook(db, "b");
    await db.insert(logs).values(logEntry(book, "original", change));
    const f = discord();

    await command.execute(f.interaction);

    expect(f.editReply).toHaveBeenCalledExactlyOnceWith({
      content: "Gebeurtenis toegevoegd in <#channel-a>!",
    });
    expect(await db.select().from(logs)).toHaveLength(2);
  });

  it.each([
    NaN,
    Infinity,
    -Infinity,
    -1,
    0,
    0.99,
    1.5,
    3.9,
    1_000_000_000.1,
    1_000_000_001,
  ])(
    "rejects an invalid amount (%s) before posting or persisting",
    async (amount) => {
      const f = discord(amount);

      await command.execute(f.interaction);

      expect(f.reply).toHaveBeenCalledWith({
        content: "Geef een geldig aantal op",
        flags: MessageFlags.Ephemeral,
      });
      expect(f.send).not.toHaveBeenCalled();
      expect(f.edit).not.toHaveBeenCalled();
      expect(await db.select().from(logs)).toEqual([]);
    },
  );

  it.each([
    "[object Object]",
    "undefined",
    "null",
    "NaN",
    "",
    "x".repeat(1001),
  ])("rejects invalid reason %# without creating an entry", async (reason) => {
    const f = discord(1, reason);

    await command.execute(f.interaction);

    expect(f.reply).toHaveBeenCalledWith({
      content: expect.stringContaining("Geef een geldige reden op"),
      flags: MessageFlags.Ephemeral,
    });
    expect(f.send).not.toHaveBeenCalled();
    expect(await db.select().from(logs)).toEqual([]);
  });

  it("accepts a reason at the 1000-character boundary without truncation", async () => {
    const reason = "x".repeat(1000);
    const f = discord(1, reason);

    await command.execute(f.interaction);

    expect(await db.select({ reason: logs.reason }).from(logs)).toEqual([
      { reason },
    ]);
  });

  it("does not log when the selected subcategory no longer exists", async () => {
    const f = discord(1, "Community event", "deleted-subcategory");

    await command.execute(f.interaction);

    expect(f.reply).toHaveBeenCalledWith({
      content: "Subcategorie niet gevonden!",
      flags: MessageFlags.Ephemeral,
    });
    expect(f.send).not.toHaveBeenCalled();
    expect(await db.select().from(logs)).toEqual([]);
  });

  it("rejects a subcategory from another guild without posting or changing scores", async () => {
    const other = await seedLogbook(db, "b");
    const f = discord(5, "Community event", other.subcategory.id);

    await command.execute(f.interaction);

    expect(await db.select().from(logs)).toEqual([]);
    expect(f.send).not.toHaveBeenCalled();
    expect(f.edit).not.toHaveBeenCalled();
    expect(f.reply).toHaveBeenCalledWith({
      content: "Subcategorie niet gevonden!",
      flags: MessageFlags.Ephemeral,
    });
  });

  it("cleans up an in-flight message if the subcategory is archived before the save", async () => {
    const f = discord();
    f.send.mockImplementationOnce(async () => {
      await db.update(subcategories).set({ archived: true });
      return { id: "in-flight", delete: f.deleteMessage, react: f.react };
    });
    await command.execute(f.interaction);
    expect(await db.$count(logs)).toBe(0);
    expect(f.deleteMessage).toHaveBeenCalledTimes(1);
    expect(f.edit).not.toHaveBeenCalled();
  });

  it("reports a failed Discord send without saving a log or updating the scoreboard", async () => {
    const f = discord();
    f.send.mockRejectedValueOnce(new Error("Missing permissions"));

    await command.execute(f.interaction);

    expect(await db.select().from(logs)).toEqual([]);
    expect(f.edit).not.toHaveBeenCalled();
    expect(f.editReply).toHaveBeenCalledExactlyOnceWith({
      content:
        "Er is een fout opgetreden bij het toevoegen van de gebeurtenis!",
    });
    expect(f.deleteMessage).not.toHaveBeenCalled();
  });

  it("reports a database constraint failure without claiming success or changing existing logs", async () => {
    const existing = logEntry(book, "existing", { amount: 2 });
    await db.insert(logs).values(existing);
    await db.$client.execute(
      "CREATE TRIGGER reject_log BEFORE INSERT ON logs BEGIN SELECT RAISE(FAIL, 'write failed'); END",
    );
    const f = discord();
    f.interaction.replied = true;

    await command.execute(f.interaction);

    expect(await db.select().from(logs)).toEqual([existing]);
    expect(f.edit).not.toHaveBeenCalled();
    expect(f.deleteMessage).toHaveBeenCalledTimes(1);
    expect(f.react).not.toHaveBeenCalled();
    expect(f.reply).not.toHaveBeenCalled();
    expect(f.followUp).toHaveBeenCalledExactlyOnceWith({
      content:
        "Er is een fout opgetreden bij het toevoegen van de gebeurtenis!",
      flags: MessageFlags.Ephemeral,
    });
  });

  it("keeps a saved event successful when adding reactions fails", async () => {
    const f = discord();
    f.react.mockImplementation(async () => {
      expect(await db.select().from(logs)).toHaveLength(1);
      throw new Error("Missing Add Reactions permission");
    });

    await command.execute(f.interaction);

    expect(await db.select().from(logs)).toHaveLength(1);
    expect(f.edit).toHaveBeenCalledTimes(1);
    expect(f.deleteMessage).not.toHaveBeenCalled();
    expect(f.editReply).toHaveBeenCalledExactlyOnceWith({
      content: "Gebeurtenis toegevoegd in <#channel-a>!",
    });
  });

  it("keeps a saved event successful when the scoreboard update fails", async () => {
    const f = discord();
    f.edit.mockRejectedValueOnce(new Error("Missing permissions"));

    await command.execute(f.interaction);

    expect(await db.select().from(logs)).toHaveLength(1);
    expect(f.deleteMessage).not.toHaveBeenCalled();
    expect(f.editReply).toHaveBeenCalledExactlyOnceWith({
      content: "Gebeurtenis toegevoegd in <#channel-a>!",
    });
  });

  it("still reports a failed save if cleaning up the posted message also fails", async () => {
    await db.$client.execute(
      "CREATE TRIGGER reject_log BEFORE INSERT ON logs BEGIN SELECT RAISE(FAIL, 'write failed'); END",
    );
    const f = discord();
    f.deleteMessage.mockRejectedValueOnce(new Error("Discord unavailable"));

    await command.execute(f.interaction);

    expect(await db.select().from(logs)).toEqual([]);
    expect(f.deleteMessage).toHaveBeenCalledTimes(1);
    expect(f.editReply).toHaveBeenCalledExactlyOnceWith({
      content: expect.stringContaining(
        "Het geplaatste bericht is niet opgeslagen en kon niet worden verwijderd.",
      ),
    });
  });

  it("keeps processing a saved event if sending its acknowledgement fails", async () => {
    const f = discord();
    f.editReply.mockRejectedValueOnce(new Error("Interaction token expired"));

    await command.execute(f.interaction);

    expect(await db.select().from(logs)).toHaveLength(1);
    expect(f.edit).toHaveBeenCalledTimes(1);
    expect(f.deleteMessage).not.toHaveBeenCalled();
    expect(f.followUp).not.toHaveBeenCalled();
  });
});
