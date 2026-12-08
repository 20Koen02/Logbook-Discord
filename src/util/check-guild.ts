import type { ChatInputCommandInteraction } from "discord.js";
import { type SendableChannels } from "discord.js";
import { guilds } from "../db/schema.js";
import { eq } from "drizzle-orm";

export const checkGuildOk = async (
  interaction: ChatInputCommandInteraction,
): Promise<SendableChannels | null> => {
  // get guild from database
  const [guild] = await interaction.client.db
    .select()
    .from(guilds)
    .where(eq(guilds.id, interaction.guildId!));

  if (!guild?.log_channel) return null;

  const channel = await interaction.client.channels.fetch(guild.log_channel);

  if (!channel) return null;

  if (!channel.isSendable()) return null;

  return channel;
};
