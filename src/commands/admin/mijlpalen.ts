import {
  ApplicationCommandType,
  InteractionContextType,
  SlashCommandBuilder,
} from "discord.js";
import { and, eq } from "drizzle-orm";
import { subcategories, type Subcategories } from "../../db/schema.js";
import { logbookAdmin } from "../../util/logbook-admin.js";
import {
  executeGetCategoryAndSubcategory,
  searchAutocomplete,
} from "../../util/category-utils.js";
import { milestoneLabel } from "../../util/milestones.js";
import { reply } from "../../util/reply.js";

function describe(subcategory: Subcategories) {
  const { milestones, name } = subcategory;
  if (!milestones) return `Mijlpalen voor **${name}** staan uit.`;
  const interval = milestones.interval.toLocaleString("nl-NL");
  return `Mijlpalen voor **${name}** bij elk veelvoud van **${interval}**.\nVoorbeeld: **${interval} ${milestoneLabel(subcategory)}!**`;
}

const command = logbookAdmin({
  type: ApplicationCommandType.ChatInput,
  command: new SlashCommandBuilder()
    .setName("mijlpalen")
    .setDescription(
      "Bekijk of wijzig de jaarlijkse mijlpalen voor een subcategorie",
    )
    .setContexts(InteractionContextType.Guild)
    .addStringOption((option) =>
      option
        .setName("zoeken")
        .setDescription("Kies een subcategorie")
        .setRequired(true)
        .setAutocomplete(true),
    )
    .addIntegerOption((option) =>
      option
        .setName("interval")
        .setDescription(
          "Vier elk veelvoud van dit aantal. Vul 0 in om mijlpalen uit te zetten.",
        )
        .setMinValue(0),
    )
    .addStringOption((option) =>
      option
        .setName("tekst")
        .setDescription(
          "Tekst na het aantal, bijvoorbeeld ‘keer geslaagd voor het AVB’",
        )
        .setMaxLength(100),
    ),
  autocomplete: searchAutocomplete,
  execute: async (interaction) => {
    const selection = await executeGetCategoryAndSubcategory(
      interaction,
      interaction.options.getString("zoeken", true),
    );
    if (!selection) return;
    const { subcategory } = selection;
    const input = interaction.options.getInteger("interval");
    const label = interaction.options.getString("tekst")?.trim();
    if (input === null && label === undefined) {
      await reply(interaction, describe(subcategory));
      return;
    }
    let milestones: Subcategories["milestones"] = null;
    if (input === 0) {
      if (label !== undefined) {
        await reply(
          interaction,
          "Laat de tekst weg om de mijlpalen uit te zetten.",
        );
        return;
      }
    } else {
      const interval = input ?? subcategory.milestones?.interval;
      if (
        interval === undefined ||
        !Number.isSafeInteger(interval) ||
        interval < 1
      ) {
        await reply(
          interaction,
          "Vul een positief geheel getal in als interval.",
        );
        return;
      }
      if (label === "") {
        await reply(interaction, "De tekst mag niet leeg zijn.");
        return;
      }
      milestones = {
        interval,
        label: label ?? subcategory.milestones?.label,
      };
    }
    const [updated] = await interaction.client.db
      .update(subcategories)
      .set({ milestones })
      .where(
        and(
          eq(subcategories.guild, interaction.guildId!),
          eq(subcategories.id, subcategory.id),
          eq(subcategories.archived, false),
        ),
      )
      .returning();
    await reply(
      interaction,
      updated ? describe(updated) : "Subcategorie niet gevonden!",
    );
  },
});

export default command;
