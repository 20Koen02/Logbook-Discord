import {
  ApplicationCommandType,
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
} from "discord.js";
import type { SlashCommand } from "../../types.js";
import { generateScoreboardEmbed } from "../../util/scoreboard-utils.js";
import {
  autocompleteReportYear,
  reportYearOption,
} from "../../util/report-year.js";

const command: SlashCommand = {
  type: ApplicationCommandType.ChatInput,
  command: new SlashCommandBuilder()
    .setName("scorebord")
    .setDescription("Lijst van categorieën met de totale score")
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption(reportYearOption)
    .addBooleanOption((option) =>
      option
        .setName("ephemeral")
        .setDescription("Toon het scorebord alleen aan jezelf (standaard aan)"),
    ),

  autocomplete: autocompleteReportYear,

  execute: async (interaction) => {
    const embed = await generateScoreboardEmbed(
      interaction.client,
      interaction.guildId!,
      interaction.options.getInteger("jaar"),
    );
    const ephemeral = interaction.options.getBoolean("ephemeral") ?? true;
    await interaction.reply({
      embeds: [embed],
      flags: ephemeral ? MessageFlags.Ephemeral : undefined,
    });
  },
};

export default command;
