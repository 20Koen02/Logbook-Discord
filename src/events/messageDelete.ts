import type { Message } from "discord.js";
import {
  Events,
  type OmitPartialGroupDMChannel,
  type PartialMessage,
} from "discord.js";
import type { BotEvent } from "../types.js";
import { logs } from "../db/schema.js";
import { and, eq } from "drizzle-orm";
import { mutateScoreboard } from "../util/scoreboard-utils.js";

const event: BotEvent<Events.MessageDelete> = {
  name: Events.MessageDelete,
  execute: async (
    message: OmitPartialGroupDMChannel<Message | PartialMessage>,
  ) => {
    if (!message.guildId) return;

    const deleted = await message.client.db
      .delete(logs)
      .where(
        and(eq(logs.guild, message.guildId), eq(logs.log_message, message.id)),
      )
      .returning();

    if (deleted.length) {
      await mutateScoreboard(message.client, message.guildId);
    }
  },
};

export default event;
