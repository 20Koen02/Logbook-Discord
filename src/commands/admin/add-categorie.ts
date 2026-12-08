import {
  ApplicationCommandType,
  InteractionContextType,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import type { SlashCommand } from "../../types.js";
import { capitalize, toKebabCase } from "../../util/util.js";
import { and, eq } from "drizzle-orm";
import { checkGuildOk } from "../../util/check-guild.js";
import { categories, subcategories } from "../../db/schema.js";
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
  autocomplete: async (interaction) => {
    const focusedValue = interaction.options.getFocused();

    const choices = await interaction.client.db
      .select()
      .from(categories)
      .where(eq(categories.guild, interaction.guildId!));

    const filtered = choices.filter((choice) =>
      choice.name.startsWith(focusedValue),
    );
    await interaction.respond(
      filtered.map((choice) => ({ name: choice.name, value: choice.id })),
    );
  },
  execute: async (interaction) => {
    if (!(await checkGuildOk(interaction))) {
      await reply(interaction, "Logboek kanaal is nog niet ingesteld!");
      return;
    }

    let addedCategory = false;

    const category = interaction.options.getString("categorie", true);
    const categoryName = capitalize(category);
    const categoryValue = toKebabCase(category);

    let categoriesResult = await interaction.client.db
      .select()
      .from(categories)
      .where(
        and(
          eq(categories.guild, interaction.guildId!),
          eq(categories.id, category),
        ),
      );

    if (categoriesResult.length === 0) {
      try {
        categoriesResult = await interaction.client.db
          .insert(categories)
          .values({
            guild: interaction.guildId!,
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

      addedCategory = true;
    }

    const [selectedCategory] = categoriesResult;
    if (!selectedCategory) return;

    const subcategory = interaction.options.getString("subcategorie", true);
    const subcategoryName = capitalize(subcategory);
    const subcategoryValue = toKebabCase(subcategory);

    try {
      await interaction.client.db
        .insert(subcategories)
        .values({
          guild: interaction.guildId!,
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

    let message = addedCategory
      ? `De categorie ${categoryName} (${categoryValue}) is toegevoegd\n`
      : "";
    message += `De subcategorie ${subcategoryName} (${subcategoryValue}) is toegevoegd aan de categorie ${selectedCategory.name} (${selectedCategory.value})`;

    await reply(interaction, message);
    await mutateScoreboard(interaction.client, interaction.guildId!);
  },
};

export default command;
