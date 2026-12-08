import { ApplicationCommandType, Events, type Interaction } from "discord.js";
import type { BotEvent } from "../types.js";
import { reply } from "../util/reply.js";
import { logger } from "../logger.js";

const event: BotEvent<Events.InteractionCreate> = {
  name: Events.InteractionCreate,
  execute: async (interaction: Interaction) => {
    const isCommand = interaction.isChatInputCommand();
    const isAutocomplete = interaction.isAutocomplete();
    const isContextMenu = interaction.isMessageContextMenuCommand();

    if (isCommand) {
      const command = interaction.client.commands.get(interaction.commandName);
      if (!command || command.type !== ApplicationCommandType.ChatInput) return;
      try {
        await command.execute(interaction);
      } catch (error) {
        logger.error("Error executing command", error);
        await reply(
          interaction,
          "There was an error while executing this command!",
        );
      }
    } else if (isAutocomplete) {
      const command = interaction.client.commands.get(interaction.commandName);
      if (
        !command ||
        command.type !== ApplicationCommandType.ChatInput ||
        !command.autocomplete
      )
        return;
      try {
        await command.autocomplete(interaction);
      } catch (error) {
        logger.error("Error executing autocomplete", error);
      }
    } else if (isContextMenu) {
      const command = interaction.client.commands.get(interaction.commandName);
      if (!command || command.type !== ApplicationCommandType.Message) return;
      try {
        await command.execute(interaction);
      } catch (error) {
        logger.error("Error executing context menu command", error);
        await reply(
          interaction,
          "There was an error while executing this command!",
        );
      }
    }
  },
};

export default event;
