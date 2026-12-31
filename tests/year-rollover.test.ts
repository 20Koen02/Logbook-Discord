import { Collection } from "discord.js";
import { afterEach, expect, it, vi } from "vitest";
import ready from "../src/events/ready.js";
import { guilds, logs } from "../src/db/schema.js";
import { createDatabase, logEntry, seedLogbook } from "./helpers/database.js";
import { createDiscord } from "./helpers/discord.js";

vi.mock("../src/logger.js", () => ({
  logger: { info: vi.fn(), error: vi.fn() },
}));

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

it.each(["2026-01-01T00:00:00Z", "2026-12-31T22:59:59Z"])(
  "refreshes persistent scoreboards at Amsterdam New Year without activity (started %s)",
  async (now) => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date(now));
    const db = await createDatabase();
    const book = await seedLogbook(db);
    await db
      .insert(logs)
      .values([
        logEntry(book, "old", { amount: 5, created_at: "2025-12-31 23:00:00" }),
        logEntry(book, "new", { amount: 2, created_at: "2026-12-31 23:00:00" }),
      ]);
    const f = createDiscord(db);
    const client = Object.assign(f.client, {
      user: { tag: "Test bot", setActivity: vi.fn() },
      guilds: {
        fetch: vi.fn().mockResolvedValue(new Collection([[book.guild.id, {}]])),
      },
    });

    await ready.execute(client as Parameters<typeof ready.execute>[0]);
    expect(f.edit.mock.calls[0]![0].embeds[0].toJSON().title).toContain("2026");
    expect(f.edit.mock.calls[0]![0].embeds[0].toJSON().fields[0].value).toMatch(
      /Events:\s+5\b/,
    );

    await vi.advanceTimersByTimeAsync(
      Date.parse("2026-12-31T23:00:00Z") - Date.now(),
    );

    expect(f.edit).toHaveBeenCalledTimes(2);
    const embed = f.edit.mock.calls[1]![0].embeds[0].toJSON();
    expect(embed.title).toContain("2027");
    expect(embed.fields[0].value).toMatch(/Events:\s+2\b/);
    expect(await db.select().from(logs)).toHaveLength(2);
  },
);

it("posts December in the currently configured channel at 09:00 Amsterdam time without activity", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2027-01-01T07:59:59Z"));
  const db = await createDatabase();
  const book = await seedLogbook(db);
  await db
    .insert(logs)
    .values(logEntry(book, "dec", { created_at: "2026-12-31 22:59:59" }));
  const f = createDiscord(db);
  const client = Object.assign(f.client, {
    user: { tag: "Bot", setActivity: vi.fn() },
    guilds: {
      fetch: vi.fn().mockResolvedValue(new Collection([[book.guild.id, {}]])),
    },
  });
  await ready.execute(client as Parameters<typeof ready.execute>[0]);
  expect(f.send).not.toHaveBeenCalled();
  await db
    .update(guilds)
    .set({ log_channel: "new-channel", recap_from: "2026-12" });
  await vi.advanceTimersByTimeAsync(1000);
  await vi.waitFor(() => expect(f.send).toHaveBeenCalledTimes(1));
  expect(f.fetchChannel).toHaveBeenLastCalledWith("new-channel");
  expect(f.send.mock.calls[0]![0].files[0].name).toBe(
    "maandoverzicht-2026-12.png",
  );
});

it("does not post outstanding recaps on a mid-month deployment", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2026-12-31T12:00:00Z"));
  const db = await createDatabase();
  const book = await seedLogbook(db);
  await db.update(guilds).set({ recap_from: "2026-11" });
  await db
    .insert(logs)
    .values(logEntry(book, "nov", { created_at: "2026-11-18 12:00:00" }));
  const f = createDiscord(db);
  const client = Object.assign(f.client, {
    user: { tag: "Bot", setActivity: vi.fn() },
    guilds: {
      fetch: vi.fn().mockResolvedValue(new Collection([[book.guild.id, {}]])),
    },
  });
  await ready.execute(client as Parameters<typeof ready.execute>[0]);
  expect(f.send).not.toHaveBeenCalled();
  expect(f.edit).toHaveBeenCalledTimes(1);
});
