import { createCanvas, loadImage } from "canvas";
import { expect, it, vi } from "vitest";
import heatmap from "../src/commands/main/heatmap.js";
import { logs, subcategories } from "../src/db/schema.js";
import { dailyActivity, renderHeatmap } from "../src/util/heatmap.js";
import { createDatabase, logEntry, seedLogbook } from "./helpers/database.js";
import { createDiscord } from "./helpers/discord.js";
import { freezeTime } from "./helpers/time.js";

vi.mock("../src/logger.js", () => ({
  logger: { info: vi.fn(), error: vi.fn() },
}));

it.each([
  [false, false, "3 logs"],
  [true, false, "Totaal: 13"],
  [false, true, "2 logs"],
  [true, true, "Totaal: 5"],
] as const)(
  "counts current entries or amounts (subcategory %s, user %s)",
  async (search, user, total) => {
    freezeTime();
    const db = await createDatabase();
    const book = await seedLogbook(db);
    const other = await seedLogbook(db, "b");
    await db
      .insert(subcategories)
      .values({ ...book.subcategory, id: "other", value: "other" });
    await db.insert(logs).values([
      logEntry(book, "first", {
        amount: 5,
        created_at: "2025-12-31 23:00:00",
      }),
      logEntry(book, "second", { amount: 8, added_by: "other" }),
      logEntry(book, "third", { subcategory: "other", amount: 40 }),
      logEntry(book, "past", { created_at: "2025-12-31 22:59:59" }),
      logEntry(book, "future", { created_at: "2026-12-09 00:00:00" }),
      logEntry(other, "foreign"),
    ]);
    const f = createDiscord(db, {
      strings: search ? { zoeken: book.subcategory.id } : {},
      users: user
        ? {
            gebruiker: {
              id: "user-a",
              username: "Noor",
              displayAvatarURL: () => createCanvas(8, 8).toDataURL("image/png"),
            },
          }
        : {},
    });
    await heatmap.execute(f.interaction);
    const file = f.reply.mock.calls[0]![0].files[0];
    expect(file.name).toBe("heatmap.png");
    expect(file.description).toContain(total + "  •");
    if (user) expect(file.description).toContain("Noor");
    expect((await loadImage(file.attachment)).width).toBe(1360);
  },
);

it("groups the repeated Amsterdam hour together and separates midnight", () => {
  const data = [
    "2026-10-24 21:59:59",
    "2026-10-24 22:00:00",
    "2026-10-25 00:30:00",
    "2026-10-25 01:30:00",
  ].map((created_at) => ({ created_at, amount: 2 }));
  expect([...dailyActivity(data)]).toEqual([
    ["2026-10-24", 2],
    ["2026-10-25", 6],
  ]);
});

it("places leap day and both halves of a split week without filling future days", async () => {
  const data = ["2028-02-29", "2028-06-30", "2028-07-01"].map((day) => ({
    amount: 1,
    created_at: day + " 12:00:00",
  }));
  const { image } = await renderHeatmap(
    data,
    { subject: "Events", category: "Community", user: null },
    new Date("2028-07-01T20:00:00Z"),
  );
  const ctx = createCanvas(1360, 1192).getContext("2d");
  ctx.drawImage(await loadImage(image), 0, 0);
  const cell = (half: number, week: number, weekday: number) => [
    ...ctx.getImageData(
      (67 + week * 22) * 2,
      (142 + half * 202 + weekday * 22) * 2,
      1,
      1,
    ).data,
  ];
  const active = [248, 155, 41, 255];
  expect(cell(0, 9, 1)).toEqual(active);
  expect(cell(0, 26, 4)).toEqual(active);
  expect(cell(1, 0, 5)).toEqual(active);
  expect(cell(1, 0, 6)).toEqual([32, 34, 37, 255]);
  expect(cell(0, 26, 3)).toEqual([57, 60, 66, 255]);
});
