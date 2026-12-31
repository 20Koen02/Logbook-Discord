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
  categoryAutocomplete,
  getCategoryById,
} from "../../util/category-utils.js";

const command: SlashCommand = {
  type: ApplicationCommandType.ChatInput,
  command: new SlashCommandBuilder()
    .setName("remove-categorie")
    .setDescription("Archiveer een categorie inclusief alle subcategorieën")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild)
    .addStringOption((option) =>
      option
        .setName("categorie")
        .setDescription("Categorie van de gebeurtenis")
        .setRequired(true)
        .setAutocomplete(true),
    ),
  autocomplete: categoryAutocomplete,
  execute: async (interaction) => {
    if (!(await checkGuildOk(interaction))) {
      await reply(interaction, "Logboek kanaal is nog niet ingesteld!");
      return;
    }
    const [category] = await getCategoryById(
      interaction,
      interaction.options.getString("categorie", true),
    );
    if (!category) {
      await reply(interaction, "Categorie bestaat niet!");
      return;
    }
    await confirmArchive(interaction, category);
  },
};
export default command;
