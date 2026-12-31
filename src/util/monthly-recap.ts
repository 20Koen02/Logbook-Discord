import { AttachmentBuilder, type Client } from "discord.js";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { announcements, guilds, logs, subcategories } from "../db/schema.js";
import { logger } from "../logger.js";
import {
  getReportingMonthStart,
  getReportingPeriod,
  reportingDay,
  toSqliteTimestamp,
} from "./reporting-time.js";
import { loadAvatar } from "./report-canvas.js";
import { renderRecap } from "./recap-render.js";
import { capitalize } from "./util.js";

export function recapSchedule(now = new Date()) {
  const { year, month } = getReportingPeriod(now);
  // Amsterdam's clock changes never occur on the first of a month.
  const sendAt = (m: number) =>
    getReportingMonthStart(year, m).getTime() + 9 * 60 * 60 * 1000;
  const today = reportingDay(toSqliteTimestamp(now));
  const before = now.getTime() < sendAt(month);
  const previous = new Date(Date.UTC(year, month - 1, 1));
  return {
    due:
      !before && today.endsWith("-01")
        ? { year: previous.getUTCFullYear(), month: previous.getUTCMonth() }
        : null,
    next: sendAt(before ? month : month + 1),
  };
}

const monthName = (year: number, month: number) =>
  new Date(Date.UTC(year, month, 1)).toLocaleString("nl-NL", {
    month: "long",
    timeZone: "UTC",
  });

export type Ranking = {
  id: string;
  name: string;
  count: number;
  previous: number;
};

export async function monthlySummary(
  db: Client["db"],
  guild: string,
  year: number,
  month: number,
) {
  const start = toSqliteTimestamp(getReportingMonthStart(year, month));
  const previous = toSqliteTimestamp(getReportingMonthStart(year, month - 1));
  const yearStart = toSqliteTimestamp(getReportingMonthStart(year, 0));
  const end = toSqliteTimestamp(getReportingMonthStart(year, month + 1));
  const data = await db
    .select({
      id: logs.subcategory,
      name: subcategories.name,
      user: logs.added_by,
      time: logs.created_at,
    })
    .from(logs)
    .innerJoin(subcategories, eq(subcategories.id, logs.subcategory))
    .where(
      and(
        eq(logs.guild, guild),
        eq(subcategories.guild, guild),
        gte(logs.created_at, month === 0 ? previous : yearStart),
        lt(logs.created_at, end),
      ),
    )
    .orderBy(logs.created_at);
  if (!data.length || data.at(-1)!.time < start) return;

  const days = Array<number>(
    new Date(Date.UTC(year, month + 1, 0)).getUTCDate(),
  ).fill(0);
  const earlier = new Map<string, number>();
  const categories = new Map<string, Ranking>();
  const users = new Map<string, Ranking>();
  const label = monthName(year, month);
  let compare = false;
  function rank(
    map: Map<string, Ranking>,
    id: string,
    name: string,
    current: boolean,
  ) {
    const item = map.get(id) ?? { id, name, count: 0, previous: 0 };
    if (current) item.count++;
    else item.previous++;
    map.set(id, item);
  }
  for (const row of data) {
    const current = row.time >= start;
    if (row.time >= previous) {
      if (!current) compare = true;
      rank(categories, row.id, row.name, current);
      rank(users, row.user, row.user, current);
    }
    if (row.time < yearStart) continue;
    const date = reportingDay(row.time);
    if (!current) {
      earlier.set(date, (earlier.get(date) ?? 0) + 1);
      continue;
    }
    const day = Number(date.slice(8));
    days[day - 1]!++;
  }
  const reached = await db
    .select({ title: announcements.milestone_title, time: logs.created_at })
    .from(announcements)
    .innerJoin(logs, eq(logs.id, announcements.log_id))
    .where(
      and(
        eq(announcements.guild, guild),
        eq(logs.guild, guild),
        gte(logs.created_at, start),
        lt(logs.created_at, end),
      ),
    )
    .orderBy(logs.created_at, sql`announcements.rowid`);
  const milestones = reached.map((row) => ({
    date: `${Number(reportingDay(row.time).slice(8))} ${label}`,
    title: row.title!,
  }));
  const sorted = (map: Map<string, Ranking>) =>
    [...map.values()]
      .filter((r) => r.count)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "nl"));
  const ranked = sorted(categories);
  const loggers = sorted(users);
  const highlights: { label: string; value: string }[] = [];
  const growth = ranked
    .filter((r) => r.previous && r.count > r.previous)
    .sort((a, b) => b.count - b.previous - (a.count - a.previous))[0];
  if (growth)
    highlights.push({
      label: "Grootste groei",
      value: `${growth.name} van ${growth.previous} naar ${growth.count} logs (+${growth.count - growth.previous})`,
    });
  const peak = Math.max(...days);
  if (earlier.size && peak > Math.max(...earlier.values())) {
    highlights.push({
      label: "Dagrecord",
      value: `${peak} logs op ${days.indexOf(peak) + 1} ${label}`,
    });
  }
  const total = days.reduce((a, b) => a + b, 0);
  const active = days.filter(Boolean).length;
  return {
    title: `${capitalize(label)} ${year}`,
    subtitle: `${total} ${total === 1 ? "log" : "logs"}  •  ${active} actieve ${active === 1 ? "dag" : "dagen"}  •  ${loggers.length} ${loggers.length === 1 ? "logger" : "loggers"}`,
    previousMonth: compare ? monthName(year, month - 1) : null,
    days,
    categories: ranked.slice(0, 3),
    loggers: loggers.slice(0, 3),
    highlights,
    milestones,
  };
}

export type Summary = NonNullable<Awaited<ReturnType<typeof monthlySummary>>>;

async function loggerProfile(client: Client, row: Ranking) {
  const user = await client.users.fetch(row.id).catch((error: unknown) => {
    logger.warn(`Could not load recap user ${row.id}`, error);
    return null;
  });
  return {
    ...row,
    name: user?.username ?? "Onbekende gebruiker",
    avatar: user
      ? await loadAvatar(user.displayAvatarURL({ extension: "png", size: 128 }))
      : null,
  };
}

export async function postRecap(client: Client, guild: string) {
  const { due } = recapSchedule();
  if (!due) return;
  const { year, month } = due;
  const period = `${year}-${String(month + 1).padStart(2, "0")}`;
  const key = `recap:${period}`;
  const match = and(eq(announcements.guild, guild), eq(announcements.key, key));
  if (await client.db.$count(announcements, match)) return;
  const [settings] = await client.db
    .select()
    .from(guilds)
    .where(eq(guilds.id, guild));
  if (
    !settings?.log_channel ||
    !settings.recap_from ||
    period < settings.recap_from
  )
    return;
  const summary = await monthlySummary(client.db, guild, year, month);
  if (!summary) return;
  const channel = await client.channels.fetch(settings.log_channel);
  if (!channel?.isSendable()) return;
  const loggers = await Promise.all(
    summary.loggers.map((row) => loggerProfile(client, row)),
  );
  const image = renderRecap({ ...summary, loggers });
  const description = [
    summary.title,
    summary.subtitle,
    ...[...summary.categories, ...loggers].map((r) => `${r.name}: ${r.count}`),
    ...summary.highlights.map((h) => h.value),
    ...summary.milestones.map((m) => `${m.date}: ${m.title}`),
  ].join(". ");
  const attachment = new AttachmentBuilder(image, {
    name: `maandoverzicht-${year}-${month + 1}.png`,
    description: description.slice(0, 1024),
  });
  // An avatar request can finish after local midnight on a late restart.
  if (!recapSchedule().due) return;
  const [claim] = await client.db
    .insert(announcements)
    .values({ guild, key })
    .onConflictDoNothing()
    .returning();
  if (!claim) return;
  try {
    await channel.send({ files: [attachment] });
  } catch (error) {
    await client.db.delete(announcements).where(match);
    throw error;
  }
}
