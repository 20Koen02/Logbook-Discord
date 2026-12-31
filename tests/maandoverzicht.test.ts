import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { expect, it, vi } from "vitest";
import command from "../src/commands/admin/maandoverzicht.js";
import { guilds, logs } from "../src/db/schema.js";
import { postRecap } from "../src/util/monthly-recap.js";
import { createDatabase, logEntry, seedLogbook } from "./helpers/database.js";
import { createDiscord } from "./helpers/discord.js";
import { freezeTime } from "./helpers/time.js";

vi.mock("../src/logger.js", () => ({ logger: { warn: vi.fn() } }));

it("requires a configured log channel without creating guild settings", async () => {
  const db = await createDatabase();
  const f = createDiscord(db, { strings: { status: "aan" } });
  await command.execute(f.interaction);
  expect(f.reply).toHaveBeenCalledWith({
    flags: MessageFlags.Ephemeral,
    content: expect.stringContaining("/set-channel"),
  });
  expect(await db.$count(guilds)).toBe(0);
});

it("starts off, opts in by Amsterdam month and never backfills earlier months", async () => {
  freezeTime("2026-12-31T23:15:00Z");
  const db = await createDatabase();
  const book = await seedLogbook(db);
  const other = await seedLogbook(db, "b");
  const f = createDiscord(db);
  const configure = async (status?: string) => {
    const admin = createDiscord(db, { strings: status ? { status } : {} });
    await command.execute(admin.interaction);
    expect(admin.reply).toHaveBeenCalledWith({
      flags: MessageFlags.Ephemeral,
      content: expect.any(String),
    });
    return admin.reply.mock.calls[0]![0].content;
  };
  expect(command.command.toJSON().default_member_permissions).toBe(
    String(PermissionFlagsBits.ManageGuild),
  );
  await db
    .insert(logs)
    .values([
      logEntry(book, "dec", { created_at: "2026-12-31 22:59:59" }),
      logEntry(book, "jan", { created_at: "2026-12-31 23:00:00" }),
      logEntry(other, "foreign", { created_at: "2027-01-03 15:00:00" }),
      logEntry(book, "feb", { created_at: "2027-02-02 10:00:00" }),
    ]);
  expect(await configure()).toContain("staat uit");
  expect(await configure("aan")).toContain("januari 2027");
  vi.setSystemTime(new Date("2027-01-01T08:00:00Z"));
  await postRecap(f.client, book.guild.id);
  expect(f.send).not.toHaveBeenCalled();
  vi.setSystemTime(new Date("2027-02-01T08:00:00Z"));
  expect(await configure("aan")).toContain("januari 2027");
  await postRecap(f.client, other.guild.id);
  expect(f.send).not.toHaveBeenCalled();
  await postRecap(f.client, book.guild.id);
  expect(f.send).toHaveBeenCalledTimes(1);
  expect(f.send.mock.calls[0]![0].files[0].name).toBe(
    "maandoverzicht-2027-1.png",
  );
  expect(await configure("uit")).toContain("staat uit");
  vi.setSystemTime(new Date("2027-03-01T08:00:00Z"));
  await postRecap(f.client, book.guild.id);
  expect(await configure("aan")).toContain("maart 2027");
  await postRecap(f.client, book.guild.id);
  expect(f.send).toHaveBeenCalledTimes(1);
});
