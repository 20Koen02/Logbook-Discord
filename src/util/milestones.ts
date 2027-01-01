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

const format = (value: number) => value.toLocaleString("nl-NL");

// Keep one unusually large log from producing an unbounded insert and recap image.
// Ten rows already take up about half a standard monthly recap.
const individualRows = 10;
function milestoneRows(
  first: number,
  last: number,
  interval: number,
  label: string,
) {
  const count = (last - first) / interval + 1;
  if (count > individualRows)
    return [
      {
        threshold: last,
        milestone_range: { first, interval, label },
        milestone_title: `${format(first)}–${format(last)} (per ${format(interval)}) ${label}`,
      },
    ];
  return Array.from({ length: count }, (_, i) => {
    const threshold = first + i * interval;
    return {
      threshold,
      milestone_range: null,
      milestone_title: `${format(threshold)} ${label}`,
    };
  });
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
  const { interval } = subcategory.milestones;
  const first = (Math.floor(before / interval) + 1) * interval;
  const threshold = Math.floor((before + entry.amount) / interval) * interval;
  if (threshold < first) return;

  const label = milestoneLabel(subcategory);
  const records = milestoneRows(first, threshold, interval, label).map(
    ({ threshold: n, ...row }) => ({
      ...row,
      guild: entry.guild,
      key: milestonePrefix(year, entry.subcategory) + n,
      log_id: entry.id,
    }),
  );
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
    .setTitle(`${format(threshold)} ${label}!`)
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
      .select({
        key: announcements.key,
        log: announcements.log_id,
        range: announcements.milestone_range,
      })
      .from(announcements)
      .where(and(inGuild, sql`instr(${announcements.key},${prefix}) = 1`));
    if (!records.length) continue;
    const rows = await history(db, entry, year);
    const revoked: string[] = [];
    let total = 0;
    const totals = rows.map((row) => {
      total += row.amount;
      return { id: row.id, total };
    });
    for (const record of records) {
      const threshold = Number(record.key.slice(prefix.length));
      const crossing = totals.find((row) => row.total >= threshold);
      if (!crossing) revoked.push(record.key);
      if (crossing?.id === record.log) continue;
      if (record.range) {
        // A corrected range can span multiple surviving logs and calendar months.
        const { interval, label } = record.range;
        let first = record.range.first;
        for (const row of totals) {
          if (row.total < first) continue;
          const last = Math.min(
            threshold,
            Math.floor(row.total / interval) * interval,
          );
          const kept = milestoneRows(first, last, interval, label);
          await db
            .insert(announcements)
            .values(
              kept.map(({ threshold: n, ...item }) => ({
                ...item,
                guild: entry.guild,
                key: prefix + n,
                log_id: row.id,
              })),
            )
            .onConflictDoUpdate({
              target: [announcements.guild, announcements.key],
              set: {
                log_id: row.id,
                milestone_title: sql`excluded.milestone_title`,
                milestone_range: sql`excluded.milestone_range`,
              },
            });
          if (last === threshold) break;
          first = last + interval;
        }
      } else if (crossing) {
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
