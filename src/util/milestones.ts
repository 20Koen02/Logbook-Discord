import {
  DiscordAPIError,
  RESTJSONErrorCodes,
  EmbedBuilder,
  type Client,
  type SendableChannels,
} from "discord.js";
import { and, eq, gte, lt, sql, isNull, inArray } from "drizzle-orm";
import {
  announcements,
  logs,
  type Logs,
  type Subcategories,
} from "../db/schema.js";
import {
  dayOfYear,
  getReportingMonthStart,
  getReportingPeriod,
  toSqliteTimestamp,
  toUtcIsoString,
} from "./reporting-time.js";
import { logger } from "../logger.js";
import { getThemeColor } from "./util.js";

type MilestoneSource = Pick<Subcategories, "name" | "unit" | "milestones">;

export function milestoneLabel({ name, unit, milestones }: MilestoneSource) {
  return milestones?.label ?? [unit, name, "bereikt"].filter(Boolean).join(" ");
}

const milestoneYear = (entry: Logs) =>
  getReportingPeriod(new Date(toUtcIsoString(entry.created_at))).year;
const milestonePrefix = (year: number, subcategory: string) =>
  `milestone:${year}:${subcategory}:`;

function history(db: Client["db"], entry: Logs, year: number) {
  return (
    db
      .select({ id: logs.id, amount: logs.amount, created_at: logs.created_at })
      .from(logs)
      .where(
        and(
          eq(logs.guild, entry.guild),
          eq(logs.subcategory, entry.subcategory),
          gte(
            logs.created_at,
            toSqliteTimestamp(getReportingMonthStart(year, 0)),
          ),
          lt(
            logs.created_at,
            toSqliteTimestamp(getReportingMonthStart(year + 1, 0)),
          ),
        ),
      )
      // SQLite timestamps have second precision. Break ties in insertion order.
      .orderBy(logs.created_at, sql`rowid`)
  );
}

export async function announceMilestone(
  db: Client["db"],
  channel: SendableChannels,
  entry: Logs,
  subcategory: MilestoneSource,
) {
  if (!subcategory.milestones) return;
  const year = milestoneYear(entry);
  const rows = await history(db, entry, year);
  const index = rows.findIndex((row) => row.id === entry.id);
  if (index < 0) return;
  const before = rows.slice(0, index).reduce((sum, row) => sum + row.amount, 0);
  const crossed = subcategory.milestones.thresholds.filter(
    (n) => before < n && before + entry.amount >= n,
  );
  const threshold = crossed.at(-1);
  if (!threshold) return;

  const label = milestoneLabel(subcategory);
  const records = crossed.map((n) => ({
    guild: entry.guild,
    key: milestonePrefix(year, entry.subcategory) + n,
    log_id: entry.id,
    milestone_title: `${n.toLocaleString("nl-NL")} ${label}`,
  }));
  const claimed = await db
    .insert(announcements)
    .values(records)
    .onConflictDoNothing()
    .returning();
  const highest = records.at(-1)!;
  if (!claimed.some((row) => row.key === highest.key)) return;

  const days = dayOfYear(entry.created_at);
  const lines = [
    `Dit jaar hadden we daar **${days} ${days === 1 ? "dag" : "dagen"}** voor nodig.`,
  ];
  let previous = 0;
  for (const row of await history(db, entry, year - 1)) {
    previous += row.amount;
    if (previous < threshold) continue;
    const faster = dayOfYear(row.created_at) - days;
    if (faster > 0)
      lines.push(
        `Dat is **${faster} ${faster === 1 ? "dag" : "dagen"} sneller** dan vorig jaar.`,
      );
    break;
  }
  const embed = new EmbedBuilder()
    .setColor(getThemeColor())
    .setTitle(`${highest.milestone_title}!`)
    .setDescription(lines.join("\n"));
  const message = await channel.send({ embeds: [embed] });
  const [tracked] = await db
    .update(announcements)
    .set({ channel_id: channel.id, message_id: message.id })
    .where(
      and(
        eq(announcements.guild, entry.guild),
        eq(announcements.key, highest.key),
        isNull(announcements.message_id),
      ),
    )
    .returning();
  // A correction may have revoked the milestone while Discord was sending it.
  if (!tracked) await message.delete();
}

async function removeAnnouncement(
  client: Client,
  channelId: string,
  messageId: string,
) {
  try {
    const channel = await client.channels.fetch(channelId);
    if (channel?.isSendable()) await channel.messages.delete(messageId);
  } catch (error) {
    if (
      error instanceof DiscordAPIError &&
      error.code === RESTJSONErrorCodes.UnknownMessage
    )
      return;
    logger.error(
      `Could not delete milestone message ${messageId} in ${channelId}`,
      error,
    );
  }
}

export async function reconcileMilestones(client: Client, deleted: Logs[]) {
  const { db } = client;
  const affected = new Map<string, { entry: Logs; year: number }>();
  for (const entry of deleted) {
    const year = milestoneYear(entry);
    affected.set(milestonePrefix(year, entry.subcategory), { entry, year });
  }
  const cleanup: { channel: string; message: string }[] = [];
  for (const [prefix, { entry, year }] of affected) {
    const inGuild = eq(announcements.guild, entry.guild);
    const records = await db
      .select({ key: announcements.key, log: announcements.log_id })
      .from(announcements)
      .where(and(inGuild, sql`instr(${announcements.key},${prefix}) = 1`));
    if (!records.length) continue;
    const rows = await history(db, entry, year);
    const revoked: string[] = [];
    for (const record of records) {
      const threshold = Number(record.key.slice(prefix.length));
      let total = 0;
      const crossing = rows.find((row) => {
        total += row.amount;
        return total >= threshold;
      });
      if (!crossing) {
        revoked.push(record.key);
      } else if (crossing.id !== record.log) {
        await db
          .update(announcements)
          .set({ log_id: crossing.id })
          .where(and(inGuild, eq(announcements.key, record.key)));
      }
    }
    if (!revoked.length) continue;
    const removed = await db
      .delete(announcements)
      .where(and(inGuild, inArray(announcements.key, revoked)))
      .returning();
    for (const row of removed) {
      if (row.channel_id && row.message_id)
        cleanup.push({ channel: row.channel_id, message: row.message_id });
    }
  }
  for (const { channel, message } of cleanup)
    await removeAnnouncement(client, channel, message);
}
