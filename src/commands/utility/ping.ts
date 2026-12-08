import {
  ApplicationCommandType,
  MessageFlags,
  SlashCommandBuilder,
} from "discord.js";
import type { SlashCommand } from "../../types.js";
import { stripIndents } from "common-tags";

const command: SlashCommand = {
  type: ApplicationCommandType.ChatInput,
  command: new SlashCommandBuilder()
    .setName("ping")
    .setDescription("Ping the bot"),
  execute: async (interaction) => {
    const sent = await interaction.reply({
      content: "Ping?",
      withResponse: true,
      flags: MessageFlags.Ephemeral,
    });
    await interaction.editReply(stripIndents`
      🏓 Pong!
      Roundtrip: ${sent.resource!.message!.createdTimestamp - interaction.createdTimestamp} ms
      `);
  },
};

export default command;
