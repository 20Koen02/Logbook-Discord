import {
  ApplicationCommandType,
  InteractionContextType,
  SlashCommandBuilder,
} from "discord.js";
import { logbookAdmin } from "../../util/logbook-admin.js";
import { confirmArchive } from "../../util/archive.js";
import {
  searchAutocomplete,
  executeGetCategoryAndSubcategory,
} from "../../util/category-utils.js";

const command = logbookAdmin({
  type: ApplicationCommandType.ChatInput,
  command: new SlashCommandBuilder()
    .setName("remove-subcategorie")
    .setDescription("Archiveer een subcategorie en behoud de bestaande logs")
    .setContexts(InteractionContextType.Guild)
    .addStringOption((option) =>
      option
        .setName("zoeken")
        .setDescription("Zoek de subcategorie van de gebeurtenis")
        .setAutocomplete(true),
    ),
  autocomplete: searchAutocomplete,
  execute: async (interaction) => {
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
});
export default command;
