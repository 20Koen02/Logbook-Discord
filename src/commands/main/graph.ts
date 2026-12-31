import { and, asc, eq, gte, lte, sql } from "drizzle-orm";
import {
  ApplicationCommandType,
  AttachmentBuilder,
  InteractionContextType,
  SlashCommandBuilder,
} from "discord.js";
import { logs } from "../../db/schema.js";
import { logger } from "../../logger.js";
import type { SlashCommand } from "../../types.js";
import {
  executeGetCategoryAndSubcategory,
  searchAutocomplete,
} from "../../util/category-utils.js";
import { checkGuildOk } from "../../util/check-guild.js";
import { GRAPH_FILE_NAME, renderGraph } from "../../util/graph-utils.js";
import { reply } from "../../util/reply.js";
import {
  getReportingPeriod,
  toSqliteTimestamp,
} from "../../util/reporting-time.js";

const command: SlashCommand = {
  type: ApplicationCommandType.ChatInput,
  command: new SlashCommandBuilder()
    .setName("graph")
    .setDescription(
      "Toon de grafiek van dit jaar voor een subcategorie, een gebruiker of beide",
    )
    .setContexts(InteractionContextType.Guild)
    .addStringOption((option) =>
      option
        .setName("zoeken")
        .setDescription("Zoek de subcategorie van de grafiek")
        .setAutocomplete(true),
    )
    .addUserOption((option) =>
      option
        .setName("gebruiker")
        .setDescription(
          "Toon alleen logs van deze gebruiker. Zonder subcategorie telt elke log één keer.",
        ),
    ),
  autocomplete: searchAutocomplete,
  execute: async (interaction) => {
    if (!(await checkGuildOk(interaction))) {
      await reply(interaction, "Logboek kanaal is nog niet ingesteld!");
      return;
    }

    const search = interaction.options.getString("zoeken");
    const user = interaction.options.getUser("gebruiker");

    logger.info(`User ${interaction.user.username} executed graph command`, {
      search,
      targetUserId: user?.id,
      user: interaction.user.username,
      userId: interaction.user.id,
      guild: interaction.guildId!,
      guildName: interaction.guild!.name,
    });

    let selection;
    if (!user || search) {
      selection = await executeGetCategoryAndSubcategory(interaction, search);
      if (!selection) return;
    }

    const subcategory = selection?.subcategory;
    const { startOfYear, now } = getReportingPeriod();

    const data = await interaction.client.db
      .select({
        amount: subcategory ? logs.amount : sql<number>`1`,
        created_at: logs.created_at,
      })
      .from(logs)
      .where(
        and(
          eq(logs.guild, interaction.guildId!),
          subcategory && eq(logs.subcategory, subcategory.id),
          user ? eq(logs.added_by, user.id) : undefined,
          gte(logs.created_at, toSqliteTimestamp(startOfYear)),
          lte(logs.created_at, toSqliteTimestamp(now)),
        ),
      )
      .orderBy(asc(logs.created_at));

    if (!data.length) {
      const scope = subcategory ? ` voor ${subcategory.name}` : "";
      await reply(
        interaction,
        user
          ? `${user.username} heeft dit jaar nog niets gelogd${scope}.`
          : `Er zijn dit jaar nog geen gegevens${scope}.`,
      );
      return;
    }

    try {
      const imageBuffer = await renderGraph(
        data,
        {
          subject: subcategory?.name ?? "Logactiviteit",
          category: selection?.category.name,
          user: user && {
            username: user.username,
            avatarURL: user.displayAvatarURL({ extension: "png", size: 128 }),
          },
        },
        startOfYear,
        now,
      );
      const attachment = new AttachmentBuilder(imageBuffer, {
        name: GRAPH_FILE_NAME,
      });

      const payload = {
        files: [attachment],
      };

      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(payload);
      } else {
        await interaction.reply(payload);
      }
    } catch (error) {
      logger.error("Error rendering graph", error);
      await reply(
        interaction,
        "Er is een fout opgetreden bij het renderen van de grafiek!",
      );
    }
  },
};

export default command;
