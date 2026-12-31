import type { Message } from "discord.js";
import {
  Events,
  type OmitPartialGroupDMChannel,
  type PartialMessage,
} from "discord.js";
import type { BotEvent } from "../types.js";
import { deleteLogs } from "../util/delete-logs.js";

const event: BotEvent<Events.MessageDelete> = {
  name: Events.MessageDelete,
  execute: async (
    message: OmitPartialGroupDMChannel<Message | PartialMessage>,
  ) => {
    if (message.guildId)
      await deleteLogs(message.client, message.guildId, [message.id]);
  },
};

export default event;
