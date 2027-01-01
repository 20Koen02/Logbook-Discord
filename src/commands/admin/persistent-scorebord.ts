import {
  ApplicationCommandType,
  InteractionContextType,
  SlashCommandBuilder,
} from "discord.js";
import { logbookAdmin } from "../../util/logbook-admin.js";
import { guilds } from "../../db/schema.js";
import { generateScoreboardEmbed } from "../../util/scoreboard-utils.js";
import { reply } from "../../util/reply.js";

const command = logbookAdmin({
  type: ApplicationCommandType.ChatInput,
  command: new SlashCommandBuilder()
    .setName("persistent-scorebord")
    .setDescription("Maakt een scorebord aan die door de bot wordt bijgewerkt")
    .setContexts(InteractionContextType.Guild),
  execute: async (interaction, logbookChannel) => {
    const embed = await generateScoreboardEmbed(
      interaction.client,
      interaction.guildId!,
    );

    const sbMessage = await logbookChannel.send({ embeds: [embed] });

    await interaction.client.db
      .insert(guilds)
      .values({ id: interaction.guildId!, scoreboard_message: sbMessage.id })
      // if the guild already exists, update the scoreboard_message
      .onConflictDoUpdate({
        target: guilds.id,
        set: { scoreboard_message: sbMessage.id },
      });

    await reply(
      interaction,
      `Scoreboard bericht is succesvol toegevoegd: ${sbMessage.url}`,
    );
  },
});

export default command;
