import { MessageFlags } from "discord.js";
import { beforeEach, describe, expect, it } from "vitest";
import { freezeTime } from "./helpers/time.js";
import command from "../src/commands/main/top-loggers.js";
import { logs } from "../src/db/schema.js";
import { createDatabase, logEntry, seedLogbook } from "./helpers/database.js";
import { createDiscord } from "./helpers/discord.js";

describe("/top-loggers", () => {
  beforeEach(() => freezeTime());
  it("ranks the ten most frequent loggers by entry count, within the current guild", async () => {
    const db = await createDatabase();
    const book = await seedLogbook(db);
    const other = await seedLogbook(db, "b");
    const entries = Array.from({ length: 12 }, (_, user) =>
      Array.from({ length: 12 - user }, (_, entry) =>
        logEntry(book, `${user}-${entry}`, {
          added_by: `user-${user}`,
          amount: user === 11 ? 1_000_000_000 : 1,
        }),
      ),
    ).flat();
    await db
      .insert(logs)
      .values([
        ...entries,
        ...Array.from({ length: 20 }, (_, i) =>
          logEntry(other, `foreign-${i}`, { added_by: "foreign-user" }),
        ),
      ]);
    const f = createDiscord(db);

    await command.execute(f.interaction);

    const description: string =
      f.reply.mock.calls[0]![0].embeds[0].toJSON().description;
    const lines = description.split("\n").filter((line) => /^\d+\./.test(line));
    expect(lines).toEqual([
      "1. <@user-0> 12 logs 🥇",
      "2. <@user-1> 11 logs 🥈",
      "3. <@user-2> 10 logs 🥉",
      "4. <@user-3> 9 logs",
      "5. <@user-4> 8 logs",
      "6. <@user-5> 7 logs",
      "7. <@user-6> 6 logs",
      "8. <@user-7> 5 logs",
      "9. <@user-8> 4 logs",
      "10. <@user-9> 3 logs",
    ]);
  });

  it("reports no logs when entries exist only in another guild", async () => {
    const db = await createDatabase();
    await seedLogbook(db);
    const other = await seedLogbook(db, "b");
    await db.insert(logs).values(logEntry(other, "foreign"));
    const f = createDiscord(db);

    await command.execute(f.interaction);

    expect(f.reply).toHaveBeenCalledExactlyOnceWith({
      content: "Er zijn dit jaar nog geen logs.",
      flags: MessageFlags.Ephemeral,
    });
  });
});
