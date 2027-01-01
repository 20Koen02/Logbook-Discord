import type {
  AutocompleteInteraction,
  SlashCommandIntegerOption,
} from "discord.js";
import { and, desc, eq, gte, lt, lte, sql } from "drizzle-orm";
import { logs } from "../db/schema.js";
import {
  getReportingMonthStart,
  getReportingPeriod,
  toSqliteTimestamp,
} from "./reporting-time.js";

export function reportYearOption(option: SlashCommandIntegerOption) {
  return option
    .setName("jaar")
    .setDescription("Jaar van het overzicht (standaard het huidige jaar)")
    .setMinValue(1000)
    .setMaxValue(9999)
    .setAutocomplete(true);
}

export async function autocompleteReportYear(
  interaction: AutocompleteInteraction,
) {
  // Amsterdam is UTC+1 at New Year. Summer time cannot change the year.
  const year = sql<number>`cast(strftime('%Y', ${logs.created_at}, '+1 hour') as integer)`;
  const years = await interaction.client.db
    .selectDistinct({ year })
    .from(logs)
    .where(
      and(
        eq(logs.guild, interaction.guildId!),
        lte(logs.created_at, toSqliteTimestamp(new Date())),
      ),
    )
    .orderBy(desc(year));

  const prefix = interaction.options.getFocused();
  await interaction.respond(
    years
      .filter(({ year }) => String(year).startsWith(prefix))
      .slice(0, 25)
      .map(({ year }) => ({ name: String(year), value: year })),
  );
}

export function reportYear(guildId: string, selectedYear?: number | null) {
  const current = getReportingPeriod();
  const year = selectedYear ?? current.year;
  return {
    year,
    isCurrentYear: year === current.year,
    filter: and(
      eq(logs.guild, guildId),
      gte(logs.created_at, toSqliteTimestamp(getReportingMonthStart(year, 0))),
      year < current.year
        ? lt(
            logs.created_at,
            toSqliteTimestamp(getReportingMonthStart(year + 1, 0)),
          )
        : lte(logs.created_at, toSqliteTimestamp(current.now)),
    ),
  };
}
