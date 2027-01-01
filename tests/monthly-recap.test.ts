import { createCanvas, loadImage } from "canvas";
import { expect, it, vi } from "vitest";
import { guilds, logs, subcategories } from "../src/db/schema.js";
import {
  monthlySummary,
  postRecap,
  recapSchedule,
} from "../src/util/monthly-recap.js";
import { announceMilestone } from "../src/util/milestones.js";
import { freezeTime } from "./helpers/time.js";
import { createDatabase, logEntry, seedLogbook } from "./helpers/database.js";
import { createDiscord } from "./helpers/discord.js";

vi.mock("../src/logger.js", () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

it.each([
  ["2026-12-31T12:00:00Z", null, "2027-01-01T08:00:00Z"],
  ["2027-01-01T07:59:59Z", null, "2027-01-01T08:00:00Z"],
  ["2027-01-01T08:00:00Z", { year: 2026, month: 11 }, "2027-02-01T08:00:00Z"],
  ["2027-01-01T22:59:59Z", { year: 2026, month: 11 }, "2027-02-01T08:00:00Z"],
  ["2027-01-01T23:00:00Z", null, "2027-02-01T08:00:00Z"],
  ["2027-03-31T23:00:00Z", null, "2027-04-01T07:00:00Z"],
  ["2027-04-01T07:00:00Z", { year: 2027, month: 2 }, "2027-05-01T07:00:00Z"],
  ["2027-04-01T22:00:00Z", null, "2027-05-01T07:00:00Z"],
] as const)(
  "only allows a recap on the first after 09:00 Amsterdam time at %s",
  (now, due, next) => {
    expect(recapSchedule(new Date(now))).toEqual({
      due,
      next: Date.parse(next),
    });
  },
);

it("compares January with December by entry count and resets annual milestones and records", async () => {
  const db = await createDatabase();
  const book = await seedLogbook(db);
  const other = await seedLogbook(db, "b");
  const [subcategory] = await db
    .update(subcategories)
    .set({
      name: "Circuitdagen",
      milestones: { interval: 25 },
    })
    .returning();
  const entries = await db
    .insert(logs)
    .values([
      logEntry(book, "prior", {
        amount: 200,
        created_at: "2026-12-31 22:59:59",
      }),
      logEntry(book, "first", {
        amount: 24,
        created_at: "2026-12-31 23:00:00",
      }),
      logEntry(book, "second", {
        amount: 2,
        created_at: "2027-01-01 12:00:00",
      }),
      logEntry(book, "next", {
        amount: 100,
        created_at: "2027-01-31 23:00:00",
      }),
      logEntry(other, "other", { created_at: "2027-01-03 14:00:00" }),
    ])
    .returning();
  const f = createDiscord(db);
  const channel = f.interaction.channel;
  if (!channel?.isSendable()) throw new Error("Missing test channel");
  for (const entry of entries) {
    if (entry.guild === book.guild.id)
      await announceMilestone(db, channel, entry, subcategory!);
  }
  await db.update(subcategories).set({ archived: true });
  const summary = await monthlySummary(db, book.guild.id, 2027, 0);
  expect(summary?.days[0]).toBe(2);
  expect(summary?.days).toHaveLength(31);
  expect(summary?.categories).toEqual([
    { id: book.subcategory.id, name: "Circuitdagen", count: 2, previous: 1 },
  ]);
  expect(summary?.previousMonth).toBe("december");
  expect(summary?.loggers).toHaveLength(1);
  expect(summary?.highlights).toEqual([
    { label: "Grootste groei", value: "Circuitdagen van 1 naar 2 logs (+1)" },
  ]);
  expect(summary?.milestones).toEqual([
    { date: "1 januari", title: "25 Circuitdagen bereikt" },
  ]);
  const february = await monthlySummary(db, book.guild.id, 2027, 1);
  expect(february?.highlights).toEqual([]);
  expect(february?.milestones).toEqual([
    { date: "1 februari", title: "50 Circuitdagen bereikt" },
    { date: "1 februari", title: "75 Circuitdagen bereikt" },
    { date: "1 februari", title: "100 Circuitdagen bereikt" },
    { date: "1 februari", title: "125 Circuitdagen bereikt" },
  ]);
});

it("finds the biggest increase outside the top three and a strict daily record", async () => {
  const db = await createDatabase();
  const book = await seedLogbook(db);
  const subs = Array.from({ length: 4 }, (_, i) => ({
    ...book.subcategory,
    id: "sub" + i,
    value: "sub" + i,
    name: "Sub " + i,
  }));
  await db.insert(subcategories).values(subs);
  const data = subs.flatMap((sub, i) =>
    Array.from({ length: i === 3 ? 4 : 6 }, (_, j) =>
      logEntry(book, sub.id + j, {
        subcategory: sub.id,
        added_by: "logger-" + i,
        created_at: "2027-05-15 10:00:00",
      }),
    ),
  );
  await db.insert(logs).values([
    ...data,
    ...subs.flatMap((sub, i) =>
      Array.from({ length: i === 3 ? 1 : 5 }, (_, j) =>
        logEntry(book, "prior" + sub.id + j, {
          subcategory: sub.id,
          added_by: "logger-" + i,
          created_at: "2027-04-16 12:00:00",
        }),
      ),
    ),
  ]);
  const summary = await monthlySummary(db, book.guild.id, 2027, 4);
  expect(summary?.categories.map((r) => r.name)).toEqual([
    "Sub 0",
    "Sub 1",
    "Sub 2",
  ]);
  expect(summary?.loggers).toHaveLength(3);
  expect(summary?.highlights).toEqual([
    { label: "Grootste groei", value: "Sub 3 van 1 naar 4 logs (+3)" },
    { label: "Dagrecord", value: "22 logs op 15 mei" },
  ]);
});

it("sends a single recap with circular avatars, retries failed sends and skips empty months", async () => {
  const db = await createDatabase();
  const book = await seedLogbook(db);
  const f = createDiscord(db);
  freezeTime("2027-01-01T10:00:00Z");
  await db.update(guilds).set({ recap_from: "2026-12" });
  await postRecap(f.client, book.guild.id);
  expect(f.send).not.toHaveBeenCalled();
  const avatar = createCanvas(32, 32);
  const ctx = avatar.getContext("2d");
  ctx.fillStyle = "#ff0000";
  ctx.fillRect(0, 0, 32, 32);
  f.fetchUser.mockResolvedValue({
    username: "Noor",
    displayAvatarURL: () => avatar.toDataURL("image/png"),
  });
  await db
    .insert(logs)
    .values(logEntry(book, "dec", { created_at: "2026-12-31 22:59:59" }));
  f.send.mockRejectedValueOnce(new Error("no permission"));
  await expect(postRecap(f.client, book.guild.id)).rejects.toThrow(
    "no permission",
  );
  await Promise.all([
    postRecap(f.client, book.guild.id),
    postRecap(f.client, book.guild.id),
  ]);
  await postRecap(f.client, book.guild.id);
  expect(f.send).toHaveBeenCalledTimes(2);
  const file = f.send.mock.calls[1]![0].files[0];
  expect(file.description).toContain("Noor: 1");
  const image = await loadImage(file.attachment);
  expect(image.width).toBe(1360);
  const canvas = createCanvas(image.width, image.height);
  const draw = canvas.getContext("2d");
  draw.drawImage(image, 0, 0);
  const pixel = (x: number, y: number) => [
    ...draw.getImageData(x * 2, y * 2, 1, 1).data,
  ];
  expect(pixel(81, 458)).toEqual([255, 0, 0, 255]);
  expect(pixel(66, 443)).not.toEqual([255, 0, 0, 255]);
});

it("lists every earned threshold in date order without comparing unrelated units or duplicating logs", async () => {
  freezeTime("2027-02-01T08:00:00Z");
  const db = await createDatabase();
  const book = await seedLogbook(db);
  const other = await seedLogbook(db, "b");
  await db.update(guilds).set({ recap_from: "2027-01" });
  const f = createDiscord(db);
  const channel = f.interaction.channel;
  if (!channel?.isSendable()) throw new Error("Missing test channel");
  await db.insert(subcategories).values({
    ...book.subcategory,
    id: "riders",
    value: "riders",
    name: "Rijbewijzen",
  });
  const entries = await db
    .insert(logs)
    .values([
      logEntry(book, "later", {
        subcategory: "riders",
        amount: 51,
        created_at: "2027-01-31 22:59:59",
      }),
      logEntry(book, "earlier", {
        amount: 505,
        created_at: "2027-01-02 23:00:00",
      }),
      logEntry(other, "foreign", {
        amount: 30,
        created_at: "2027-01-04 10:00:00",
      }),
    ])
    .returning();
  for (const entry of entries) {
    await announceMilestone(db, channel, entry, {
      name: "Events",
      unit: null,
      milestones:
        entry.subcategory === "riders"
          ? { interval: 25, label: "rijbewijzen behaald" }
          : { interval: 250, label: "euro gedoneerd" },
    });
  }
  const summary = await monthlySummary(db, book.guild.id, 2027, 0);
  expect(summary?.subtitle).toContain("2 logs");
  expect(summary?.milestones).toEqual([
    { date: "3 januari", title: "250 euro gedoneerd" },
    { date: "3 januari", title: "500 euro gedoneerd" },
    { date: "31 januari", title: "25 rijbewijzen behaald" },
    { date: "31 januari", title: "50 rijbewijzen behaald" },
  ]);
  await postRecap(f.client, book.guild.id);
  const file = f.send.mock.calls.at(-1)![0].files[0];
  for (const item of summary!.milestones)
    expect(file.description).toContain(item.title);
  expect((await loadImage(file.attachment)).height).toBeGreaterThan(1300);
});

it("does not send if a first-day restart finishes rendering on the second", async () => {
  freezeTime("2027-01-01T22:59:59Z");
  const db = await createDatabase();
  const book = await seedLogbook(db);
  await db.update(guilds).set({ recap_from: "2026-12" });
  await db
    .insert(logs)
    .values(logEntry(book, "dec", { created_at: "2026-12-03 00:00:00" }));
  const f = createDiscord(db);
  f.fetchUser.mockImplementationOnce(async () => {
    vi.setSystemTime(new Date("2027-01-01T23:00:00Z"));
    return null;
  });
  await postRecap(f.client, book.guild.id);
  expect(f.fetchUser).toHaveBeenCalledTimes(1);
  expect(f.send).not.toHaveBeenCalled();
});
