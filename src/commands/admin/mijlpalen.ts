import {
  ApplicationCommandType,
  InteractionContextType,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { and, eq } from "drizzle-orm";
import { subcategories, type Subcategories } from "../../db/schema.js";
import type { SlashCommand } from "../../types.js";
import {
  executeGetCategoryAndSubcategory,
  searchAutocomplete,
} from "../../util/category-utils.js";
import { milestoneLabel } from "../../util/milestones.js";
import { reply } from "../../util/reply.js";

function parseThresholds(input: string) {
  const thresholds = new Set<number>();
  for (const part of input.split(",")) {
    const value = part.trim();
    const amount = Number(value);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(amount) || amount < 1)
      return;
    thresholds.add(amount);
  }
  return [...thresholds].sort((a, b) => a - b);
}

function describe(subcategory: Subcategories) {
  const { milestones, name } = subcategory;
  if (!milestones) return `Mijlpalen voor **${name}** staan uit.`;
  return `Mijlpalen voor **${name}**: ${milestones.thresholds.join(", ")}.\nVoorbeeld: **${milestones.thresholds[0]!.toLocaleString("nl-NL")} ${milestoneLabel(subcategory)}!**`;
}

const command: SlashCommand = {
  type: ApplicationCommandType.ChatInput,
  command: new SlashCommandBuilder()
    .setName("mijlpalen")
    .setDescription(
      "Bekijk of wijzig de jaarlijkse mijlpalen voor een subcategorie",
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild)
    .addStringOption((option) =>
      option
        .setName("zoeken")
        .setDescription("Kies een subcategorie")
        .setRequired(true)
        .setAutocomplete(true),
    )
    .addStringOption((option) =>
      option
        .setName("aantallen")
        .setDescription(
          "Vervang alle mijlpalen (bijv. 25, 50, 100), vul ‘uit’ in of laat leeg om ze te bekijken",
        )
        .setMaxLength(500),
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
    const input = interaction.options.getString("aantallen")?.trim();
    const label = interaction.options.getString("tekst")?.trim();
    if (input === undefined && label === undefined) {
      await reply(interaction, describe(subcategory));
      return;
    }
    let milestones: Subcategories["milestones"] = null;
    if (input?.toLowerCase() === "uit") {
      if (label !== undefined) {
        await reply(
          interaction,
          "Laat de tekst weg om de mijlpalen uit te zetten.",
        );
        return;
      }
    } else {
      const thresholds =
        input === undefined
          ? subcategory.milestones?.thresholds
          : parseThresholds(input);
      if (!thresholds) {
        await reply(
          interaction,
          "Vul positieve gehele getallen in, gescheiden door komma’s, bijvoorbeeld 25, 50, 100.",
        );
        return;
      }
      if (label === "") {
        await reply(interaction, "De tekst mag niet leeg zijn.");
        return;
      }
      milestones = {
        thresholds,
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
};

export default command;
