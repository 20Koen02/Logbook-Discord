import type {
  ChatInputCommandInteraction,
  MessageContextMenuCommandInteraction,
} from "discord.js";
import { MessageFlags } from "discord.js";

export const reply = async (
  interaction:
    | ChatInputCommandInteraction
    | MessageContextMenuCommandInteraction,
  content: string,
) => {
  if (interaction.deferred && !interaction.replied) {
    await interaction.editReply({ content });
  } else if (interaction.replied) {
    await interaction.followUp({ content, flags: MessageFlags.Ephemeral });
  } else {
    await interaction.reply({ content, flags: MessageFlags.Ephemeral });
  }
};
