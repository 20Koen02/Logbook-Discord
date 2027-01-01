import {
  ApplicationCommandType,
  EmbedBuilder,
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
} from "discord.js";
import type { SlashCommand } from "../../types.js";
import { getThemeColor } from "../../util/util.js";
import { count, desc } from "drizzle-orm";
import { logs } from "../../db/schema.js";
import { stripIndents } from "common-tags";
import {
  autocompleteReportYear,
  reportYearOption,
  reportYear,
} from "../../util/report-year.js";

const command: SlashCommand = {
  type: ApplicationCommandType.ChatInput,
  command: new SlashCommandBuilder()
    .setName("top-loggers")
    .setDescription("Lijst met de top 10 mensen die het vaakst hebben gelogd")
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption(reportYearOption),

  autocomplete: autocompleteReportYear,

  execute: async (interaction) => {
    const selectedYear = interaction.options.getInteger("jaar");
    const { year, filter } = reportYear(interaction.guildId!, selectedYear);
    const topLoggers = await interaction.client.db
      .select({
        added_by: logs.added_by,
        event_count: count(logs.added_by),
      })
      .from(logs)
      .where(filter)
      .groupBy(logs.added_by)
      .orderBy(desc(count(logs.amount)))
      .limit(10);

    if (topLoggers.length === 0) {
      await interaction.reply({
        content: selectedYear
          ? `Er zijn geen logs voor ${year}.`
          : "Er zijn dit jaar nog geen logs.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const getMedal = (rank: number) => {
      if (rank === 0) return "🥇";
      if (rank === 1) return "🥈";
      if (rank === 2) return "🥉";
      return "";
    };

    const lines = topLoggers.map((row, i) =>
      `${i + 1}. <@${row.added_by}> ${row.event_count} logs ${getMedal(i)}`.trim(),
    );

    const embed = new EmbedBuilder()
      .setColor(getThemeColor())
      .setTitle(`Top Loggers ${year}`)
      .setDescription(
        stripIndents`
        De top 10 mensen die het vaakst hebben gelogd

        ${lines.join("\n")}
      `,
      );

    await interaction.reply({ embeds: [embed] });
  },
};

export default command;
