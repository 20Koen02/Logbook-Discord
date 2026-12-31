import {
  ApplicationCommandType,
  InteractionContextType,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import type { SlashCommand } from "../../types.js";
import { checkGuildOk } from "../../util/check-guild.js";
import { reply } from "../../util/reply.js";
import { confirmArchive } from "../../util/archive.js";
import {
  searchAutocomplete,
  executeGetCategoryAndSubcategory,
} from "../../util/category-utils.js";

const command: SlashCommand = {
  type: ApplicationCommandType.ChatInput,
  command: new SlashCommandBuilder()
    .setName("remove-subcategorie")
    .setDescription("Archiveer een subcategorie en behoud de bestaande logs")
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
    if (!(await checkGuildOk(interaction))) {
      await reply(interaction, "Logboek kanaal is nog niet ingesteld!");
      return;
    }
    const selection = await executeGetCategoryAndSubcategory(
      interaction,
      interaction.options.getString("zoeken"),
    );
    if (selection)
      await confirmArchive(
        interaction,
        selection.category,
        selection.subcategory,
      );
  },
};
export default command;
