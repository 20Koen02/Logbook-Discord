import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  MessageFlags,
  DiscordjsError,
  DiscordjsErrorCodes,
  type ChatInputCommandInteraction,
} from "discord.js";
import { and, eq } from "drizzle-orm";
import {
  categories,
  subcategories,
  type Categories,
  type Subcategories,
} from "../db/schema.js";
import { mutateScoreboard } from "./scoreboard-utils.js";

export async function confirmArchive(
  interaction: ChatInputCommandInteraction,
  category: Categories,
  subcategory?: Subcategories,
) {
  const db = interaction.client.db;
  const guild = interaction.guildId!;
  const children = and(
    eq(subcategories.guild, guild),
    eq(subcategories.category, category.id),
    eq(subcategories.archived, false),
    subcategory && eq(subcategories.id, subcategory.id),
  );
  const count = subcategory ? 0 : await db.$count(subcategories, children);
  const target = subcategory
    ? `Subcategorie ${subcategory.name}`
    : `Categorie ${category.name} met ${count} actieve ${count === 1 ? "subcategorie" : "subcategorieën"}`;
  const payload = {
    content: `${target} archiveren? Nieuwe logs zijn dan niet meer mogelijk. Bestaande logs blijven meetellen voor dit jaar.`,
    flags: MessageFlags.Ephemeral as const,
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("archive_confirm")
          .setLabel("Archiveren")
          .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
          .setCustomId("archive_cancel")
          .setLabel("Annuleren")
          .setStyle(ButtonStyle.Secondary),
      ),
    ],
  };
  const prompt =
    interaction.replied || interaction.deferred
      ? await interaction.followUp(payload)
      : await interaction.reply(payload);
  const button = await prompt
    .awaitMessageComponent({
      componentType: ComponentType.Button,
      filter: (i) => i.user.id === interaction.user.id,
      time: 60_000,
    })
    .catch((error: unknown) => {
      if (
        error instanceof DiscordjsError &&
        error.code === DiscordjsErrorCodes.InteractionCollectorError
      )
        return null;
      throw error;
    });
  if (!button) {
    await prompt.edit({
      content: "De bevestiging is verlopen. Er is niets gearchiveerd.",
      components: [],
    });
    return;
  }
  await button.deferUpdate();
  if (button.customId !== "archive_confirm") {
    await prompt.edit({ content: "Archiveren geannuleerd.", components: [] });
    return;
  }
  const archiveChildren = db
    .update(subcategories)
    .set({ archived: true })
    .where(children);
  if (subcategory) await archiveChildren;
  else
    await db.batch([
      archiveChildren,
      db
        .update(categories)
        .set({ archived: true })
        .where(
          and(eq(categories.guild, guild), eq(categories.id, category.id)),
        ),
    ]);
  await prompt.edit({ content: `${target} is gearchiveerd.`, components: [] });
  await mutateScoreboard(interaction.client, guild);
}
