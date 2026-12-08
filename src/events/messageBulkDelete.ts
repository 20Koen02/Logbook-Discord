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
import { logs } from "../db/schema.js";
import { and, eq, inArray } from "drizzle-orm";
import { mutateScoreboard } from "../util/scoreboard-utils.js";

const event: BotEvent<Events.MessageBulkDelete> = {
  name: Events.MessageBulkDelete,
  execute: async (
    messages: ReadonlyCollection<
      Snowflake,
      OmitPartialGroupDMChannel<Message | PartialMessage>
    >,
    channel: GuildTextBasedChannel,
  ) => {
    if (!messages.size) return;

    const deleted = await channel.client.db
      .delete(logs)
      .where(
        and(
          eq(logs.guild, channel.guildId),
          inArray(logs.log_message, [...messages.keys()]),
        ),
      )
      .returning();

    if (deleted.length) await mutateScoreboard(channel.client, channel.guildId);
  },
};

export default event;
