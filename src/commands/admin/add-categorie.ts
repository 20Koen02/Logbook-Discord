import {
  ApplicationCommandType,
  InteractionContextType,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import type { SlashCommand } from "../../types.js";
import { capitalize, toKebabCase } from "../../util/util.js";
import { and, eq, gte, lte } from "drizzle-orm";
import { checkGuildOk } from "../../util/check-guild.js";
import { categoryAutocomplete } from "../../util/category-utils.js";
import {
  getReportingPeriod,
  toSqliteTimestamp,
} from "../../util/reporting-time.js";
import { categories, subcategories, logs } from "../../db/schema.js";
import { mutateScoreboard } from "../../util/scoreboard-utils.js";
import { reply } from "../../util/reply.js";
import { logger } from "../../logger.js";

const command: SlashCommand = {
  type: ApplicationCommandType.ChatInput,
  command: new SlashCommandBuilder()
    .setName("add-categorie")
    .setDescription("Voeg een categorie en subcategorie toe aan het logboek")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild)
    .addStringOption((option) =>
      option
        .setName("categorie")
        .setDescription("Categorie van de gebeurtenis")
        .setRequired(true)
        .setAutocomplete(true),
    )
    .addStringOption((option) =>
      option
        .setName("subcategorie")
        .setDescription("Subcategorie van de gebeurtenis")
        .setRequired(true),
    ),
  autocomplete: categoryAutocomplete,
  execute: async (interaction) => {
    if (!(await checkGuildOk(interaction))) {
      await reply(interaction, "Logboek kanaal is nog niet ingesteld!");
      return;
    }

    const category = interaction.options.getString("categorie", true);
    const categoryName = capitalize(category);
    const categoryValue = toKebabCase(category);

    const guild = interaction.guildId!;
    const db = interaction.client.db;
    const { startOfYear, now } = getReportingPeriod();
    const thisYear = and(
      eq(logs.guild, guild),
      gte(logs.created_at, toSqliteTimestamp(startOfYear)),
      lte(logs.created_at, toSqliteTimestamp(now)),
    );
    const [existing] = await db
      .select()
      .from(categories)
      .where(and(eq(categories.guild, guild), eq(categories.id, category)));
    if (existing?.archived) {
      await reply(interaction, "Deze categorie is gearchiveerd.");
      return;
    }
    const subcategory = interaction.options.getString("subcategorie", true);
    const subcategoryName = capitalize(subcategory);
    const subcategoryValue = toKebabCase(subcategory);
    const [inUse] = await db
      .select({ id: logs.id })
      .from(logs)
      .innerJoin(categories, eq(categories.id, logs.category))
      .innerJoin(subcategories, eq(subcategories.id, logs.subcategory))
      .where(
        and(
          thisYear,
          eq(categories.guild, guild),
          eq(subcategories.guild, guild),
          existing
            ? and(
                eq(categories.id, existing.id),
                eq(subcategories.value, subcategoryValue),
                eq(subcategories.archived, true),
              )
            : and(
                eq(categories.value, categoryValue),
                eq(categories.archived, true),
              ),
        ),
      )
      .limit(1);
    if (inUse) {
      await reply(
        interaction,
        "Deze naam staat nog op het scorebord. Je kunt hem volgend jaar opnieuw gebruiken.",
      );
      return;
    }
    let selectedCategory = existing;
    if (!selectedCategory) {
      try {
        [selectedCategory] = await db
          .insert(categories)
          .values({
            guild,
            value: categoryValue,
            name: categoryName,
          })
          .returning();
      } catch (e) {
        logger.error("Error adding category", e);
        await reply(
          interaction,
          "Er is een fout opgetreden bij het toevoegen van de categorie!",
        );
        return;
      }
    }

    if (!selectedCategory) return;

    try {
      await db
        .insert(subcategories)
        .values({
          guild,
          category: selectedCategory.id,
          value: subcategoryValue,
          name: subcategoryName,
        })
        .returning();
    } catch (e) {
      logger.error("Error adding subcategory", e);
      await reply(
        interaction,
        "Er is een fout opgetreden bij het toevoegen van de subcategorie!",
      );
      return;
    }

    let message = !existing
      ? `De categorie ${categoryName} (${categoryValue}) is toegevoegd\n`
      : "";
    message += `De subcategorie ${subcategoryName} (${subcategoryValue}) is toegevoegd aan de categorie ${selectedCategory.name} (${selectedCategory.value})`;

    await reply(interaction, message);
    await mutateScoreboard(interaction.client, interaction.guildId!);
  },
};

export default command;
