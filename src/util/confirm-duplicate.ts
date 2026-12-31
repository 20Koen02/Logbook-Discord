import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type ChatInputCommandInteraction,
  ComponentType,
  DiscordjsError,
  DiscordjsErrorCodes,
  messageLink,
  MessageFlags,
} from "discord.js";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { logs, type Logs } from "../db/schema.js";
import { getReportingPeriod, toSqliteTimestamp } from "./reporting-time.js";

export async function confirmIfDuplicate(
  interaction: ChatInputCommandInteraction,
  channelId: string,
  entry: Pick<Logs, "guild" | "category" | "subcategory" | "amount" | "reason">,
) {
  const { startOfYear, now } = getReportingPeriod();
  const [existing] = await interaction.client.db
    .select({ message: logs.log_message, channel: logs.log_channel })
    .from(logs)
    .where(
      and(
        eq(logs.guild, entry.guild),
        gte(logs.created_at, toSqliteTimestamp(startOfYear)),
        lte(logs.created_at, toSqliteTimestamp(now)),
        eq(logs.category, entry.category),
        eq(logs.subcategory, entry.subcategory),
        eq(logs.amount, entry.amount),
        eq(logs.reason, entry.reason),
      ),
    )
    .orderBy(desc(logs.created_at))
    .limit(1);

  if (!existing) return true;

  const link = messageLink(
    existing.channel ?? channelId,
    existing.message,
    entry.guild,
  );
  const payload = {
    content: `⚠️ Dit is mogelijk een duplicaat van [deze log](${link}).`,
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("log_confirm")
          .setLabel("Toch toevoegen")
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId("log_cancel")
          .setLabel("Annuleren")
          .setStyle(ButtonStyle.Secondary),
      ),
    ],
  };
  const prompt = interaction.replied
    ? await interaction.followUp({ ...payload, flags: MessageFlags.Ephemeral })
    : await interaction.editReply(payload);

  const button = await prompt
    .awaitMessageComponent({
      componentType: ComponentType.Button,
      filter: (button) => button.user.id === interaction.user.id,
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
  const confirmed = button?.customId === "log_confirm";
  const result = {
    content: confirmed
      ? `Gebeurtenis wordt toegevoegd naast de [bestaande log](${link}).`
      : `Geen gebeurtenis toegevoegd. [Bekijk de bestaande log](${link}).`,
    components: [],
  };
  if (button) await button.update(result);
  else await prompt.edit(result);
  return confirmed;
}
