import type { AutocompleteInteraction } from "discord.js";
import { freezeTime } from "./helpers/time.js";
import { generateScoreboardEmbed } from "../src/util/scoreboard-utils.js";
import {
  getSubcategoryById,
  searchAutocomplete,
} from "../src/util/category-utils.js";
import addCategory from "../src/commands/admin/add-categorie.js";
import { DiscordjsError, DiscordjsErrorCodes, MessageFlags } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import removeCategory from "../src/commands/admin/remove-categorie.js";
import removeSubcategory from "../src/commands/admin/remove-subcategorie.js";
import { categories, logs, subcategories } from "../src/db/schema.js";
import { createDatabase, logEntry, seedLogbook } from "./helpers/database.js";
import { createDiscord } from "./helpers/discord.js";

vi.mock("../src/logger.js", () => ({
  logger: { info: vi.fn(), error: vi.fn() },
}));

describe("category removal", () => {
  function confirmation(
    f: ReturnType<typeof createDiscord>,
    action = "confirm",
  ) {
    const button = {
      customId: `archive_${action}`,
      user: { id: f.interaction.user.id },
      deferUpdate: vi.fn().mockResolvedValue(undefined),
    };
    const prompt = {
      awaitMessageComponent: vi.fn().mockResolvedValue(button),
      edit: vi.fn().mockResolvedValue(undefined),
    };
    f.reply.mockResolvedValue(prompt);
    f.followUp.mockResolvedValue(prompt);
    return { prompt, button };
  }
  it("archives a category and its children together and preserves its logs", async () => {
    const db = await createDatabase();
    const book = await seedLogbook(db);
    const entry = logEntry(book, "existing");
    await db.insert(logs).values(entry);
    const f = createDiscord(db, { strings: { categorie: book.category.id } });

    confirmation(f);
    await removeCategory.execute(f.interaction);

    expect(await db.select().from(categories)).toEqual([
      { ...book.category, archived: true },
    ]);
    expect(await db.select().from(subcategories)).toEqual([
      { ...book.subcategory, archived: true },
    ]);
    expect(await db.select().from(logs)).toEqual([entry]);
    expect(f.reply).toHaveBeenCalledWith({
      content: expect.stringContaining("1 actieve subcategorie archiveren"),
      components: expect.any(Array),
      flags: MessageFlags.Ephemeral,
    });
    expect(f.edit).toHaveBeenCalledTimes(1);
  });

  it("archives an empty category while preserving the other categories", async () => {
    const db = await createDatabase();
    const book = await seedLogbook(db);
    await db
      .insert(categories)
      .values({ ...book.category, id: "empty", name: "Empty", value: "empty" });
    const f = createDiscord(db, { strings: { categorie: "empty" } });

    confirmation(f);
    await removeCategory.execute(f.interaction);

    expect(await db.select().from(categories)).toEqual([
      book.category,
      {
        ...book.category,
        id: "empty",
        name: "Empty",
        value: "empty",
        archived: true,
      },
    ]);
    expect(await db.select().from(subcategories)).toEqual([book.subcategory]);
    expect(f.edit).toHaveBeenCalledTimes(1);
  });

  it("cannot remove an empty category belonging to another guild", async () => {
    const db = await createDatabase();
    await seedLogbook(db);
    const other = await seedLogbook(db, "b");
    const foreign = { ...other.category, id: "foreign-empty", value: "empty" };
    await db.insert(categories).values(foreign);
    const f = createDiscord(db, { strings: { categorie: foreign.id } });

    await removeCategory.execute(f.interaction);

    expect(await db.select().from(categories)).toContainEqual(foreign);
    expect(f.reply).toHaveBeenCalledWith({
      content: expect.stringContaining("bestaat niet!"),
      flags: MessageFlags.Ephemeral,
    });
    expect(f.edit).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "confirms archival without losing any logs (already replied: %s)",
    async (replied) => {
      const db = await createDatabase();
      const book = await seedLogbook(db);
      const other = await seedLogbook(db, "b");
      const sibling = { ...book.subcategory, id: "sibling", value: "sibling" };
      await db.insert(subcategories).values(sibling);
      const kept = logEntry(book, "kept", { subcategory: sibling.id });
      const foreign = logEntry(other, "foreign");
      const removed = logEntry(book, "removed");
      const old = logEntry(book, "old", { created_at: "2020-01-01 00:00:00" });
      await db.insert(logs).values([removed, old, kept, foreign]);
      const f = createDiscord(db, { strings: { zoeken: book.subcategory.id } });
      f.interaction.replied = replied;
      const { prompt, button } = confirmation(f);
      let beforeConfirmation: (typeof logs.$inferSelect)[] | undefined;
      prompt.awaitMessageComponent.mockImplementation(async () => {
        beforeConfirmation = await db.select().from(logs);
        return button;
      });

      await removeSubcategory.execute(f.interaction);

      expect(beforeConfirmation).toHaveLength(4);
      const response = replied ? f.followUp : f.reply;
      expect(response.mock.calls[0]![0]).toMatchObject({
        content: expect.stringMatching(/Events archiveren/),
        flags: MessageFlags.Ephemeral,
      });
      const collector = prompt.awaitMessageComponent.mock.calls[0]![0];
      expect(collector.filter(button)).toBe(true);
      expect(
        collector.filter({ ...button, user: { id: "another-admin" } }),
      ).toBe(false);
      expect(button.deferUpdate).toHaveBeenCalledTimes(1);
      expect(prompt.edit).toHaveBeenCalledWith({
        content: expect.stringContaining("is gearchiveerd"),
        components: [],
      });

      const remainingSubcategories = await db.select().from(subcategories);
      expect(remainingSubcategories).toHaveLength(3);
      expect(remainingSubcategories).toEqual(
        expect.arrayContaining([
          sibling,
          other.subcategory,
          { ...book.subcategory, archived: true },
        ]),
      );
      const remainingLogs = await db.select().from(logs);
      expect(remainingLogs).toHaveLength(4);
      expect(remainingLogs).toEqual(
        expect.arrayContaining([kept, foreign, removed, old]),
      );
      expect(await db.select().from(categories)).toContainEqual(book.category);
      expect(f.edit).toHaveBeenCalledTimes(1);
    },
  );

  it.each(["cancel", "timeout"])(
    "keeps the subcategory and its history on %s",
    async (action) => {
      const db = await createDatabase();
      const book = await seedLogbook(db);
      const entry = logEntry(book, "existing");
      await db.insert(logs).values(entry);
      const f = createDiscord(db, { strings: { zoeken: book.subcategory.id } });
      const { prompt } = confirmation(f, "cancel");
      if (action === "timeout")
        prompt.awaitMessageComponent.mockRejectedValueOnce(
          Object.assign(Object.create(DiscordjsError.prototype), {
            code: DiscordjsErrorCodes.InteractionCollectorError,
          }),
        );

      await removeSubcategory.execute(f.interaction);

      expect(await db.select().from(subcategories)).toEqual([book.subcategory]);
      expect(await db.select().from(logs)).toEqual([entry]);
      expect(f.edit).not.toHaveBeenCalled();
      expect(prompt.edit).toHaveBeenCalledWith({
        content: expect.stringMatching(/geannuleerd|verlopen/),
        components: [],
      });
    },
  );
});

it("hides archived choices, blocks stale IDs and allows fresh names after New Year", async () => {
  freezeTime("2026-12-31T22:59:59Z");
  const db = await createDatabase();
  const book = await seedLogbook(db);
  await db.insert(logs).values(logEntry(book, "old"));
  await db.update(subcategories).set({ archived: true });
  const f = createDiscord(db, {
    strings: {
      categorie: book.category.id,
      subcategorie: "Events",
      zoeken: book.subcategory.id,
    },
  });
  expect(await getSubcategoryById(f.interaction, book.subcategory.id)).toEqual(
    [],
  );
  const respond = vi.fn();
  await searchAutocomplete({
    client: f.client,
    guildId: book.guild.id,
    options: { getFocused: () => "" },
    respond,
  } as unknown as AutocompleteInteraction);
  expect(respond).toHaveBeenCalledWith([]);
  const board = async () =>
    (await generateScoreboardEmbed(f.client, book.guild.id)).toJSON().fields;
  expect((await board())?.[0]?.value).toMatch(/Events:\s+1/);
  await addCategory.execute(f.interaction);
  expect(await db.$count(subcategories)).toBe(1);
  vi.setSystemTime(new Date("2026-12-31T23:00:00Z"));
  expect((await board()) ?? []).toEqual([]);
  await addCategory.execute(f.interaction);
  expect(await db.$count(subcategories)).toBe(2);
  expect((await board())?.[0]?.value).toMatch(/Events:\s+0/);
  expect(await db.$count(logs)).toBe(1);
});
