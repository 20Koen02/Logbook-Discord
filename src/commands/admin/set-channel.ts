import { eq } from "drizzle-orm";
import {
  ApplicationCommandType,
  InteractionContextType,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import type { SlashCommand } from "../../types.js";
import { guilds } from "../../db/schema.js";
import { generateScoreboardEmbed } from "../../util/scoreboard-utils.js";
import { reply } from "../../util/reply.js";

const command: SlashCommand = {
  type: ApplicationCommandType.ChatInput,
  command: new SlashCommandBuilder()
    .setName("set-channel")
    .setDescription(
      "Voer dit commando uit in het logboekkanaal of de thread waarin u gebeurtenissen wilt bijhouden",
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild),
  execute: async (interaction) => {
    if (
      !interaction.inCachedGuild() ||
      !interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)
    ) {
      await reply(
        interaction,
        "Je hebt de toestemming ‘Server beheren’ nodig om het logboekkanaal te wijzigen.",
      );
      return;
    }
    const { client, channelId } = interaction;
    const guildId = interaction.guildId!;
    const [guild] = await client.db
      .select()
      .from(guilds)
      .where(eq(guilds.id, guildId));
    let scoreboardMessage = guild?.scoreboard_message ?? null;
    if (scoreboardMessage && guild?.log_channel !== channelId) {
      const channel = interaction.channel;
      if (!channel?.isSendable()) {
        await reply(interaction, "Ik kan hier geen scorebord plaatsen.");
        return;
      }
      const embed = await generateScoreboardEmbed(client, guildId);
      const message = await channel.send({ embeds: [embed] });
      scoreboardMessage = message.id;
    }
    await client.db
      .insert(guilds)
      .values({ id: guildId, log_channel: channelId })
      .onConflictDoUpdate({
        target: guilds.id,
        set: { log_channel: channelId, scoreboard_message: scoreboardMessage },
      });

    await reply(
      interaction,
      `Het logboekkanaal is succesvol ingesteld op ${interaction.channel}`,
    );
  },
};

export default command;
