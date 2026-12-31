import type { Client } from "discord.js";
import { and, eq, inArray } from "drizzle-orm";
import { logs } from "../db/schema.js";
import { reconcileMilestones } from "./milestones.js";
import { mutateScoreboard } from "./scoreboard-utils.js";

export async function deleteLogs(
  client: Client,
  guild: string,
  messageIds: string[],
) {
  if (!messageIds.length) return;
  const deleted = await client.db
    .delete(logs)
    .where(and(eq(logs.guild, guild), inArray(logs.log_message, messageIds)))
    .returning();
  if (!deleted.length) return;
  await Promise.all([
    reconcileMilestones(client, deleted),
    mutateScoreboard(client, guild),
  ]);
}
