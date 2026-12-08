import {
  ActionRowBuilder,
  ApplicationCommandType,
  ButtonBuilder,
  type ButtonInteraction,
  ButtonStyle,
  ComponentType,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import type { SlashCommand } from "../../types.js";
import { checkGuildOk } from "../../util/check-guild.js";
import {
  searchAutocomplete,
  executeGetCategoryAndSubcategory,
} from "../../util/category-utils.js";
import { logs, subcategories } from "../../db/schema.js";
import { and, count, eq } from "drizzle-orm";
import { mutateScoreboard } from "../../util/scoreboard-utils.js";
import { reply } from "../../util/reply.js";
import { logger } from "../../logger.js";

const command: SlashCommand = {
  type: ApplicationCommandType.ChatInput,
  command: new SlashCommandBuilder()
    .setName("remove-subcategorie")
    .setDescription("Verwijdert een subcategorie met alle bijbehorende logs")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild)
    .addStringOption((option) =>
      option
        .setName("zoeken")
        .setDescription("Zoek de subcategorie van de gebeurtenis")
        .setAutocomplete(true),
    ),
  autocomplete: searchAutocomplete,
  execute: async (interaction) => {
    const logbookChannel = await checkGuildOk(interaction);

    if (!logbookChannel) {
      await reply(interaction, "Logboek kanaal is nog niet ingesteld!");
      return;
    }

    const search = interaction.options.getString("zoeken");

    const result = await executeGetCategoryAndSubcategory(interaction, search);

    if (!result) return;

    const [summary] = await interaction.client.db
      .select({ total: count() })
      .from(logs)
      .where(
        and(
          eq(logs.guild, interaction.guildId!),
          eq(logs.subcategory, result.subcategory.id),
        ),
      );

    const payload = {
      content: `Wil je subcategorie ${result.subcategory.name} en ${summary!.total} logboekvermeldingen (uit alle jaren) definitief verwijderen? Dit kan niet ongedaan worden gemaakt. Bestaande Discord-berichten blijven staan.`,
      flags: MessageFlags.Ephemeral as const,
      components: [
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId("subcategory_delete_confirm")
            .setLabel("Verwijderen")
            .setStyle(ButtonStyle.Danger),
          new ButtonBuilder()
            .setCustomId("subcategory_delete_cancel")
            .setLabel("Annuleren")
            .setStyle(ButtonStyle.Secondary),
        ),
      ],
    };
    const prompt =
      interaction.replied || interaction.deferred
        ? await interaction.followUp(payload)
        : await interaction.reply(payload);

    let confirmation: ButtonInteraction;
    try {
      confirmation = await prompt.awaitMessageComponent({
        componentType: ComponentType.Button,
        filter: (button) => button.user.id === interaction.user.id,
        time: 60_000,
      });
    } catch {
      await prompt.edit({
        content: "De bevestiging is verlopen. Er is niets verwijderd.",
        components: [],
      });
      return;
    }

    await confirmation.deferUpdate();
    if (confirmation.customId !== "subcategory_delete_confirm") {
      await prompt.edit({
        content: "Verwijderen geannuleerd. Er is niets verwijderd.",
        components: [],
      });
      return;
    }

    const deleted = await interaction.client.db
      .delete(subcategories)
      .where(
        and(
          eq(subcategories.guild, interaction.guildId!),
          eq(subcategories.id, result.subcategory.id),
        ),
      )
      .returning();

    await prompt.edit({
      content: deleted.length
        ? `Subcategorie ${result.subcategory.name} (${result.subcategory.value}) is succesvol verwijderd!`
        : "Subcategorie bestaat niet meer.",
      components: [],
    });

    if (deleted.length) {
      try {
        await mutateScoreboard(interaction.client, interaction.guildId!);
      } catch (error) {
        logger.error(
          "Error updating scoreboard after deleting subcategory",
          error,
        );
      }
    }
  },
};

export default command;
