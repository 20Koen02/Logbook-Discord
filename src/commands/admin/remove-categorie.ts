import {
  ApplicationCommandType,
  InteractionContextType,
  SlashCommandBuilder,
} from "discord.js";
import { logbookAdmin } from "../../util/logbook-admin.js";
import { reply } from "../../util/reply.js";
import { confirmArchive } from "../../util/archive.js";
import {
  categoryAutocomplete,
  getCategoryById,
} from "../../util/category-utils.js";

const command = logbookAdmin({
  type: ApplicationCommandType.ChatInput,
  command: new SlashCommandBuilder()
    .setName("remove-categorie")
    .setDescription("Archiveer een categorie inclusief alle subcategorieën")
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
});
export default command;
