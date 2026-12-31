import type { Message } from "discord.js";
import {
  Events,
  type GuildTextBasedChannel,
  type OmitPartialGroupDMChannel,
  type PartialMessage,
  type ReadonlyCollection,
  type Snowflake,
} from "discord.js";
import type { BotEvent } from "../types.js";
import { deleteLogs } from "../util/delete-logs.js";

const event: BotEvent<Events.MessageBulkDelete> = {
  name: Events.MessageBulkDelete,
  execute: async (
    messages: ReadonlyCollection<
      Snowflake,
      OmitPartialGroupDMChannel<Message | PartialMessage>
    >,
    channel: GuildTextBasedChannel,
  ) => {
    await deleteLogs(channel.client, channel.guildId, [...messages.keys()]);
  },
};

export default event;
