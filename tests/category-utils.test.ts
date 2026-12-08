import { describe, expect, it } from "vitest";
import {
  getCategoryById,
  getSubcategoryById,
} from "../src/util/category-utils.js";
import { createDatabase, seedLogbook } from "./helpers/database.js";
import { createDiscord } from "./helpers/discord.js";

describe("category lookup isolation", () => {
  it.each([
    { type: "category", lookup: getCategoryById },
    { type: "subcategory", lookup: getSubcategoryById },
  ] as const)(
    "only returns a $type belonging to the caller's guild",
    async ({ type, lookup }) => {
      const db = await createDatabase();
      const book = await seedLogbook(db);
      const other = await seedLogbook(db, "b");
      const { interaction } = createDiscord(db);

      expect(await lookup(interaction, book[type].id)).toEqual([book[type]]);
      expect(await lookup(interaction, other[type].id)).toEqual([]);
    },
  );
});
