import { eq } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import settings from "../src/commands/admin/mijlpalen.js";
import { deleteLogs } from "../src/util/delete-logs.js";
import { monthlySummary } from "../src/util/monthly-recap.js";
import { ApplicationCommandOptionType, MessageFlags } from "discord.js";
import log from "../src/commands/main/log.js";
import { announcements, logs, subcategories } from "../src/db/schema.js";
import { announceMilestone } from "../src/util/milestones.js";
import { createDatabase, logEntry, seedLogbook } from "./helpers/database.js";
import { createDiscord } from "./helpers/discord.js";
import { freezeTime } from "./helpers/time.js";

vi.mock("../src/logger.js", () => ({
  logger: { info: vi.fn(), error: vi.fn() },
}));

it("celebrates the highest crossed threshold and compares the first matching day in Amsterdam", async () => {
  freezeTime("2027-05-22T22:15:00Z");
  const db = await createDatabase();
  const book = await seedLogbook(db);
  const other = await seedLogbook(db, "b");
  await db
    .update(subcategories)
    .set({ name: "Circuitdagen" })
    .where(eq(subcategories.id, book.subcategory.id));
  await settings.execute(
    createDiscord(db, {
      strings: { zoeken: book.subcategory.id },
      interval: 25,
    }).interaction,
  );
  await db.insert(logs).values([
    logEntry(book, "previous", {
      amount: 49,
      created_at: "2026-01-02 12:00:00",
    }),
    logEntry(book, "previous-crossing", {
      amount: 1,
      created_at: "2026-06-12 22:00:00",
    }),
    logEntry(book, "later", {
      amount: 100,
      created_at: "2026-12-31 22:59:59",
    }),
    logEntry(book, "first", {
      amount: 20,
      created_at: "2026-12-31 23:00:00",
    }),
    logEntry(other, "other", {
      amount: 500,
      created_at: "2027-02-01 10:00:00",
    }),
  ]);
  const f = createDiscord(db, {
    strings: { zoeken: book.subcategory.id, bewijs: "Circuit" },
    amount: 32,
  });
  await log.execute(f.interaction);
  expect(f.send).toHaveBeenCalledTimes(2);
  expect(f.send.mock.calls[1]![0].embeds[0].toJSON()).toMatchObject({
    title: "50 Circuitdagen bereikt!",
    description:
      "Dit jaar hadden we daar **143 dagen** voor nodig.\nDat is **21 dagen sneller** dan vorig jaar.",
  });
  expect(await db.select().from(announcements)).toHaveLength(2);
  await deleteLogs(f.client, book.guild.id, ["new-message"]);
  expect(f.deleteAnnouncement).toHaveBeenCalledExactlyOnceWith("new-message");
  expect(await db.$count(announcements)).toBe(0);
  expect(
    (await monthlySummary(db, book.guild.id, 2027, 4))?.milestones ?? [],
  ).toEqual([]);
  await log.execute(f.interaction);
  expect(f.send).toHaveBeenCalledTimes(4);
  expect(f.send.mock.calls[3]![0].embeds[0].toJSON().title).toBe(
    "50 Circuitdagen bereikt!",
  );
  expect(
    (await monthlySummary(db, book.guild.id, 2027, 4))?.milestones,
  ).toEqual([
    { date: "23 mei", title: "25 Circuitdagen bereikt" },
    { date: "23 mei", title: "50 Circuitdagen bereikt" },
  ]);
});

it("claims a crossing once even for simultaneous deliveries in the same second", async () => {
  const db = await createDatabase();
  const book = await seedLogbook(db);
  const f = createDiscord(db);
  const [first, second] = await db
    .insert(logs)
    .values([logEntry(book, "one", { amount: 9 }), logEntry(book, "two")])
    .returning();
  const channel = f.interaction.channel;
  if (!channel?.isSendable()) throw new Error("Missing test channel");
  const notify = (row: typeof logs.$inferSelect) =>
    announceMilestone(db, channel, row, {
      ...book.subcategory,
      milestones: { interval: 10 },
    });
  await Promise.all([notify(first!), notify(second!), notify(second!)]);
  expect(f.send).toHaveBeenCalledTimes(1);
  expect(f.send.mock.calls[0]![0].embeds[0].toJSON().description).not.toContain(
    "vorig jaar",
  );
});

it("keeps the log and updates the board when the milestone send fails", async () => {
  freezeTime();
  const db = await createDatabase();
  const book = await seedLogbook(db);
  await db
    .update(subcategories)
    .set({ name: "AVB Behaald", milestones: { interval: 10 } });
  const f = createDiscord(db, {
    strings: { zoeken: book.subcategory.id, bewijs: "AVB" },
    amount: 10,
  });
  f.send
    .mockResolvedValueOnce({ id: "posted", react: f.react })
    .mockRejectedValueOnce(new Error("Discord unavailable"));
  await log.execute(f.interaction);
  expect(f.send).toHaveBeenCalledTimes(2);
  expect(await db.$count(logs)).toBe(1);
  expect(f.edit).toHaveBeenCalledTimes(1);
  expect(f.deleteMessage).not.toHaveBeenCalled();
});

it("starts disabled even for a previously hardcoded name", async () => {
  freezeTime();
  const db = await createDatabase();
  const book = await seedLogbook(db);
  await db.update(subcategories).set({ name: "Circuitdagen" });
  const f = createDiscord(db, {
    strings: { zoeken: book.subcategory.id, bewijs: "Circuit" },
    amount: 50,
  });
  await log.execute(f.interaction);
  expect(f.send).toHaveBeenCalledTimes(1);
  expect(await db.$count(announcements)).toBe(0);
  await settings.execute(
    createDiscord(db, {
      strings: { zoeken: book.subcategory.id },
      interval: 25,
    }).interaction,
  );
  expect(
    (await monthlySummary(db, book.guild.id, 2026, 11))?.milestones,
  ).toEqual([]);
});

it("lets admins inspect, set, replace and disable the interval on one subcategory", async () => {
  const db = await createDatabase();
  const book = await seedLogbook(db);
  const other = await seedLogbook(db, "b");
  const sibling = { ...book.subcategory, id: "same-name", value: "sibling" };
  await db.insert(subcategories).values(sibling);
  expect(
    settings.command.toJSON().options?.map((o) => [o.name, o.type]),
  ).toEqual([
    ["zoeken", ApplicationCommandOptionType.String],
    ["interval", ApplicationCommandOptionType.Integer],
    ["tekst", ApplicationCommandOptionType.String],
  ]);
  async function configure(options: {
    zoeken?: string;
    interval?: number;
    tekst?: string;
  }) {
    const f = createDiscord(db, {
      strings: {
        zoeken: options.zoeken ?? book.subcategory.id,
        ...(options.tekst ? { tekst: options.tekst } : {}),
      },
      interval: options.interval,
    });
    await settings.execute(f.interaction);
    expect(f.reply).toHaveBeenCalledExactlyOnceWith({
      flags: MessageFlags.Ephemeral,
      content: expect.any(String),
    });
    return f.reply.mock.calls[0]![0].content;
  }
  expect(await configure({})).toContain("staan uit");
  expect(
    await configure({
      interval: 7,
      tekst: "evenementen georganiseerd",
    }),
  ).toContain("veelvoud van **7**");
  expect(await configure({})).toContain("7 evenementen georganiseerd!");
  expect(await configure({ interval: 13 })).toContain(
    "13 evenementen georganiseerd!",
  );
  expect(await configure({ tekst: "meetings" })).toContain("13 meetings!");
  expect(
    await configure({ zoeken: other.subcategory.id, interval: 12 }),
  ).toContain("niet gevonden");
  const rows = await db.select().from(subcategories);
  expect(rows).toContainEqual({
    ...book.subcategory,
    milestones: { interval: 13, label: "meetings" },
  });
  expect(rows).toContainEqual(other.subcategory);
  expect(rows).toContainEqual(sibling);
  expect(await configure({ interval: 0 })).toContain("staan uit");
  expect(await db.select().from(subcategories)).toContainEqual(
    book.subcategory,
  );
  await db
    .update(subcategories)
    .set({ archived: true })
    .where(eq(subcategories.id, book.subcategory.id));
  expect(await configure({ interval: 20 })).toContain("niet gevonden");
});

it("rejects malformed or unsafe numbers without changing the saved interval", async () => {
  const db = await createDatabase();
  const book = await seedLogbook(db);
  await db.update(subcategories).set({ milestones: { interval: 17 } });
  for (const interval of [
    -1,
    1.5,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    const f = createDiscord(db, {
      strings: { zoeken: book.subcategory.id },
      interval,
    });
    await settings.execute(f.interaction);
    expect(f.reply.mock.calls[0]![0].content).toContain(
      "positief geheel getal",
    );
  }
  expect((await db.select().from(subcategories))[0]?.milestones).toEqual({
    interval: 17,
  });
});

it("uses the same custom intervals and wording for live announcements and recaps after a rename", async () => {
  freezeTime();
  const db = await createDatabase();
  const book = await seedLogbook(db);
  await settings.execute(
    createDiscord(db, {
      strings: {
        zoeken: book.subcategory.id,
        tekst: "ritten voltooid",
      },
      interval: 17,
    }).interaction,
  );
  await db.update(subcategories).set({ name: "Clubritten" });
  const f = createDiscord(db, {
    strings: { zoeken: book.subcategory.id, bewijs: "Clubrit" },
    amount: 19,
  });
  await log.execute(f.interaction);
  expect(f.send.mock.calls[1]![0].embeds[0].toJSON().title).toBe(
    "17 ritten voltooid!",
  );
  for (const interval of [5, 0]) {
    await settings.execute(
      createDiscord(db, { strings: { zoeken: book.subcategory.id }, interval })
        .interaction,
    );
    expect(
      (await monthlySummary(db, book.guild.id, 2026, 11))?.milestones,
    ).toEqual([{ date: "8 december", title: "17 ritten voltooid" }]);
  }
});

it("records the settings at save time even when they change during Discord interactions", async () => {
  freezeTime();
  const db = await createDatabase();
  const book = await seedLogbook(db);
  const f = createDiscord(db, {
    strings: { zoeken: book.subcategory.id, bewijs: "Rit" },
    amount: 9,
  });
  f.send.mockImplementationOnce(async () => {
    await db
      .update(subcategories)
      .set({ milestones: { interval: 8, label: "ritten" } });
    return { id: "posted", react: f.react };
  });
  f.editReply.mockImplementationOnce(async () => {
    await db
      .update(subcategories)
      .set({ milestones: { interval: 5, label: "nieuw" } });
  });
  await log.execute(f.interaction);
  expect(f.send.mock.calls[1]![0].embeds[0].toJSON().title).toBe("8 ritten!");
  expect(
    (await monthlySummary(db, book.guild.id, 2026, 11))?.milestones,
  ).toEqual([{ date: "8 december", title: "8 ritten" }]);
});

it("removes a milestone revoked during the Discord send", async () => {
  const db = await createDatabase();
  const book = await seedLogbook(db);
  const f = createDiscord(db);
  const channel = f.interaction.channel;
  if (!channel?.isSendable()) throw new Error("Missing test channel");
  const [entry] = await db
    .insert(logs)
    .values(logEntry(book, "crossing", { amount: 50 }))
    .returning();
  f.send.mockImplementationOnce(async () => {
    await deleteLogs(f.client, book.guild.id, [entry!.log_message]);
    return { id: "late", delete: f.deleteMessage };
  });
  await announceMilestone(db, channel, entry!, {
    ...book.subcategory,
    milestones: { interval: 50 },
  });
  expect(f.deleteMessage).toHaveBeenCalledTimes(1);
  expect(await db.$count(announcements)).toBe(0);
});

it("continues at every multiple beyond the original examples and skips intermediate totals", async () => {
  const db = await createDatabase();
  const book = await seedLogbook(db);
  const f = createDiscord(db);
  const channel = f.interaction.channel;
  if (!channel?.isSendable()) throw new Error("Missing test channel");
  await db.insert(logs).values(logEntry(book, "prior", { amount: 2499 }));
  const [first, second, third] = await db
    .insert(logs)
    .values([
      logEntry(book, "first"),
      logEntry(book, "second", { amount: 24 }),
      logEntry(book, "third"),
    ])
    .returning();
  const sub = { ...book.subcategory, milestones: { interval: 25 } };
  for (const row of [first!, second!, third!])
    await announceMilestone(db, channel, row, sub);
  expect(
    f.send.mock.calls.map(([payload]) => payload.embeds[0].toJSON().title),
  ).toEqual(["2.500 Events bereikt!", "2.525 Events bereikt!"]);
});

it("summarizes large jumps and keeps earned multiples after a correction", async () => {
  const db = await createDatabase();
  const book = await seedLogbook(db);
  const f = createDiscord(db);
  const channel = f.interaction.channel;
  if (!channel?.isSendable()) throw new Error("Missing test channel");
  const [jump] = await db
    .insert(logs)
    .values([
      logEntry(book, "jump", { amount: 1_000_000_000 }),
      logEntry(book, "later", { amount: 2 }),
      logEntry(book, "july", { amount: 15, created_at: "2026-07-01 10:00:00" }),
    ])
    .returning();
  await announceMilestone(db, channel, jump!, {
    ...book.subcategory,
    milestones: { interval: 1 },
  });
  expect(f.send.mock.calls[0]![0].embeds[0].toJSON().title).toBe(
    "1.000.000.000 Events bereikt!",
  );
  expect(
    (await monthlySummary(db, book.guild.id, 2026, 5))?.milestones,
  ).toEqual([
    { date: "15 juni", title: "1–1.000.000.000 (per 1) Events bereikt" },
  ]);
  await deleteLogs(f.client, book.guild.id, [jump!.log_message]);
  expect(
    (await monthlySummary(db, book.guild.id, 2026, 5))?.milestones.map(
      (m) => m.title,
    ),
  ).toEqual(["1 Events bereikt", "2 Events bereikt"]);
  expect(
    (await monthlySummary(db, book.guild.id, 2026, 6))?.milestones,
  ).toEqual([{ date: "1 juli", title: "3–17 (per 1) Events bereikt" }]);
});
