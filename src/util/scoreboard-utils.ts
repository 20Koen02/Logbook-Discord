import type { Client } from "discord.js";
import { EmbedBuilder } from "discord.js";
import { getThemeColor } from "./util.js";
import { categories, guilds, logs, subcategories } from "../db/schema.js";
import { and, eq, gte, lte, sum, or, isNotNull, sql } from "drizzle-orm";
import { stripIndents } from "common-tags";
import { getReportingPeriod, toSqliteTimestamp } from "./reporting-time.js";

export async function generateScoreboardEmbed(
  client: Client,
  guildId: string,
): Promise<EmbedBuilder> {
  const { year, startOfYear, now } = getReportingPeriod();
  const result = await client.db
    .select({
      category: categories.name,
      subcategory: subcategories.name,
      amount: sum(logs.amount),
    })
    .from(categories)
    .innerJoin(
      subcategories,
      and(
        eq(categories.id, subcategories.category),
        eq(subcategories.guild, guildId),
      ),
    )
    .leftJoin(
      logs,
      and(
        eq(subcategories.id, logs.subcategory),
        eq(logs.guild, guildId),
        gte(logs.created_at, toSqliteTimestamp(startOfYear)),
        lte(logs.created_at, toSqliteTimestamp(now)),
      ),
    )
    .where(
      and(
        eq(categories.guild, guildId),
        or(
          and(
            eq(categories.archived, false),
            eq(subcategories.archived, false),
          ),
          isNotNull(logs.id),
        ),
      ),
    )
    .groupBy(subcategories.id)
    .orderBy(sql`categories.rowid`, subcategories.name);

  const categoryMap = new Map<
    string,
    { subcategory: string; amount: number | null }[]
  >();
  let longestSubcategoryNameLength = 0;
  for (const row of result) {
    if (!row.subcategory) continue;
    if (row.subcategory.length > longestSubcategoryNameLength)
      longestSubcategoryNameLength = row.subcategory.length;
    const list = categoryMap.get(row.category) || [];
    const amount = row.amount == null ? null : Number(row.amount);
    list.push({ subcategory: row.subcategory, amount });
    categoryMap.set(row.category, list);
  }

  const embed = new EmbedBuilder()
    .setColor(getThemeColor())
    .setTitle(`Stand Scoreboard Logboek ${year}`);

  for (const [categoryName, subcategoriesForCategory] of categoryMap) {
    const value = stripIndents`\`\`\`py
        ${subcategoriesForCategory
          .map((sc) => {
            const line =
              (sc.subcategory + ":").padEnd(
                longestSubcategoryNameLength + 4,
                " ",
              ) + (sc.amount || 0);
            return line;
          })
          .join("\n")}\`\`\``;

    embed.addFields({ name: categoryName, value });
  }

  return embed;
}

export async function mutateScoreboard(client: Client, guildId: string) {
  const [guild] = await client.db
    .select()
    .from(guilds)
    .where(eq(guilds.id, guildId));

  if (!guild) return;
  const { scoreboard_message, log_channel } = guild;
  if (!scoreboard_message || !log_channel) return;

  const channel = await client.channels.fetch(log_channel);
  if (!channel || !channel.isSendable()) return;

  const embedPromise = generateScoreboardEmbed(client, guildId);
  const messagePromise = channel.messages
    .fetch(scoreboard_message)
    .catch(() => null);

  const [embed, scoreboardMessage] = await Promise.all([
    embedPromise,
    messagePromise,
  ]);

  if (!scoreboardMessage) return;

  await scoreboardMessage.edit({ embeds: [embed] });
}
