import {
  ApplicationCommandType,
  EmbedBuilder,
  InteractionContextType,
  type Message,
  MessageFlags,
  SlashCommandBuilder,
} from "discord.js";
import { and, eq, sql, getTableColumns } from "drizzle-orm";
import type { SlashCommand } from "../../types.js";
import { type Logs, logs, subcategories } from "../../db/schema.js";
import { checkGuildOk } from "../../util/check-guild.js";
import { confirmIfDuplicate } from "../../util/confirm-duplicate.js";
import { getThemeColor } from "../../util/util.js";
import { announceMilestone } from "../../util/milestones.js";
import { toSqliteTimestamp } from "../../util/reporting-time.js";
import { mutateScoreboard } from "../../util/scoreboard-utils.js";
import {
  searchAutocomplete,
  executeGetCategoryAndSubcategory,
} from "../../util/category-utils.js";
import { stripIndents } from "common-tags";
import { reply } from "../../util/reply.js";
import { logger } from "../../logger.js";

const command: SlashCommand = {
  type: ApplicationCommandType.ChatInput,
  command: new SlashCommandBuilder()
    .setName("log")
    .setDescription("Voeg een gebeurtenis toe aan het logboek")
    .setContexts(InteractionContextType.Guild)
    .addStringOption((option) =>
      option
        .setName("bewijs")
        .setDescription("Bijvoorbeeld de reden of een Message Link")
        .setRequired(true),
    )
    .addIntegerOption((option) =>
      option
        .setName("aantal")
        .setDescription("Hoeveel moet ik aan het logboek toevoegen?")
        .setRequired(true)
        .setMinValue(1)
        .setMaxValue(1_000_000_000),
    )
    .addStringOption((option) =>
      option
        .setName("zoeken")
        .setDescription("Zoek de subcategorie van de gebeurtenis")
        .setAutocomplete(true),
    ),
  autocomplete: searchAutocomplete,
  execute: async (interaction) => {
    const logbookChannel = await checkGuildOk(interaction);

    if (!logbookChannel) {
      await reply(interaction, "Logboek kanaal is nog niet ingesteld!");
      return;
    }

    const reason = interaction.options.getString("bewijs", true);
    const amount = interaction.options.getInteger("aantal", true);
    const search = interaction.options.getString("zoeken");

    if (["[object Object]", "undefined", "null", "NaN", ""].includes(reason)) {
      await reply(
        interaction,
        "Geef een geldige reden op (stop fucking around)",
      );
      return;
    }

    if (reason.length > 1000) {
      await reply(
        interaction,
        "Geef een geldige reden op (maximaal 1000 tekens)",
      );
      return;
    }

    if (!Number.isInteger(amount) || amount < 1 || amount > 1_000_000_000) {
      await reply(interaction, "Geef een geldig aantal op");
      return;
    }

    logger.info(`User ${interaction.user.username} executed log command`, {
      reason,
      amount,
      search,
      user: interaction.user.username,
      userId: interaction.user.id,
      guild: interaction.guildId!,
      guildName: interaction.guild!.name,
    });

    const result = await executeGetCategoryAndSubcategory(interaction, search);
    if (!result) return;

    const { category, subcategory } = result;

    if (!interaction.replied && !interaction.deferred) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    }

    const entry = {
      guild: interaction.guildId!,
      category: category.id,
      subcategory: subcategory.id,
      amount,
      reason,
    };

    const proceed = await confirmIfDuplicate(
      interaction,
      logbookChannel.id,
      entry,
    );
    if (!proceed) return;

    logger.info(`Adding log entry`, {
      reason,
      amount,
      user: interaction.user.username,
      userId: interaction.user.id,
      categoryId: category.id,
      category: category.name,
      subcategoryId: subcategory.id,
      subcategory: subcategory.name,
      guildId: interaction.guildId!,
      guild: interaction.guild!.name,
    });

    let logMessage: Message | undefined;
    let saved: (Logs & Pick<typeof subcategory, "milestones">) | undefined;
    try {
      const unitFormatted = subcategory.unit ? subcategory.unit + " " : "";
      const embed = new EmbedBuilder()
        .setColor(getThemeColor())
        .setTitle(`+${amount} ${unitFormatted}${subcategory.name}`)
        .setDescription(
          stripIndents`${reason}
          Toegevoegd door ${interaction.user}`,
        )
        .setFooter({
          text: `${category.name} › ${subcategory.name}`,
          iconURL: interaction.user.avatarURL() || undefined,
        });
      logMessage = await logbookChannel.send({ embeds: [embed] });

      // Archiving can race confirmation or sending. A missing ID fails the
      // NOT NULL constraint and triggers the same cleanup as any failed save.
      const db = interaction.client.db;
      const active = and(
        eq(subcategories.guild, entry.guild),
        eq(subcategories.id, subcategory.id),
        eq(subcategories.archived, false),
      );
      const selected = db
        .select({ id: subcategories.id })
        .from(subcategories)
        .where(active);
      // An admin can change the interval while the duplicate prompt is open.
      const settings = db
        .select({ milestones: subcategories.milestones })
        .from(subcategories)
        .where(active);
      [saved] = await db
        .insert(logs)
        .values({
          ...entry,
          subcategory: sql`${selected}`,
          added_by: interaction.user.id,
          log_channel: logbookChannel.id,
          created_at: toSqliteTimestamp(new Date()),
          log_message: logMessage.id,
        })
        .returning({
          ...getTableColumns(logs),
          milestones: sql`${settings}`.mapWith(subcategories.milestones),
        });
    } catch (e) {
      logger.error("Error adding log entry", e);
      let cleanupFailed = false;
      if (logMessage) {
        await logMessage.delete().catch((error: unknown) => {
          cleanupFailed = true;
          logger.error("Error removing unsaved log message", error);
        });
      }
      await reply(
        interaction,
        "Er is een fout opgetreden bij het toevoegen van de gebeurtenis!" +
          (cleanupFailed
            ? " Het geplaatste bericht is niet opgeslagen en kon niet worden verwijderd. Laat een moderator dit bericht verwijderen."
            : ""),
      );
      return;
    }

    try {
      await reply(interaction, `Gebeurtenis toegevoegd in ${logbookChannel}!`);
    } catch (error) {
      logger.error("Error confirming saved log entry", error);
    }

    if (saved) {
      try {
        await announceMilestone(interaction.client.db, logbookChannel, saved, {
          ...subcategory,
          milestones: saved.milestones,
        });
      } catch (error) {
        logger.error(
          "Error announcing milestone after adding log entry",
          error,
        );
      }
    }

    for (const emoji of ["👍", "👎"]) {
      await logMessage.react(emoji).catch((error: unknown) => {
        logger.error("Error adding log reaction", error);
      });
    }

    try {
      await mutateScoreboard(interaction.client, interaction.guildId!);
    } catch (error) {
      logger.error("Error updating scoreboard after adding log entry", error);
    }
  },
};

export default command;
