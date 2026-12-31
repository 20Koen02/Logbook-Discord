import { and, asc, eq, gte, lte, sql } from "drizzle-orm";
import {
  ApplicationCommandType,
  AttachmentBuilder,
  InteractionContextType,
  SlashCommandBuilder,
} from "discord.js";
import { logs } from "../db/schema.js";
import { logger } from "../logger.js";
import type { SlashCommand } from "../types.js";
import {
  executeGetCategoryAndSubcategory,
  searchAutocomplete,
} from "./category-utils.js";
import { checkGuildOk } from "./check-guild.js";
import { renderHeatmap } from "./heatmap.js";
import { GRAPH_FILE_NAME, renderGraph } from "./graph-utils.js";
import { reply } from "./reply.js";
import { getReportingPeriod, toSqliteTimestamp } from "./reporting-time.js";

export function activityCommand(name: "graph" | "heatmap"): SlashCommand {
  const heatmap = name === "heatmap";
  const label = heatmap ? "heatmap" : "grafiek";
  return {
    type: ApplicationCommandType.ChatInput,
    command: new SlashCommandBuilder()
      .setName(name)
      .setDescription(
        heatmap
          ? "Toon de dagelijkse activiteit van dit jaar, eventueel per subcategorie of gebruiker"
          : "Toon de grafiek van dit jaar voor een subcategorie, een gebruiker of beide",
      )
      .setContexts(InteractionContextType.Guild)
      .addStringOption((option) =>
        option
          .setName("zoeken")
          .setDescription(`Zoek de subcategorie van de ${label}`)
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

      logger.info(
        `User ${interaction.user.username} executed ${name} command`,
        {
          search,
          targetUserId: user?.id,
          user: interaction.user.username,
          userId: interaction.user.id,
          guild: interaction.guildId!,
          guildName: interaction.guild!.name,
        },
      );

      let selection;
      if ((!heatmap && !user) || search) {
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
        const header = {
          subject: subcategory?.name ?? "Logactiviteit",
          category: selection?.category.name,
          user: user && {
            username: user.username,
            avatarURL: user.displayAvatarURL({ extension: "png", size: 128 }),
          },
        };
        let attachment: AttachmentBuilder;
        if (heatmap) {
          const { image, description } = await renderHeatmap(data, header, now);
          attachment = new AttachmentBuilder(image, {
            name: "heatmap.png",
            description,
          });
        } else {
          const image = await renderGraph(data, header, startOfYear, now);
          attachment = new AttachmentBuilder(image, { name: GRAPH_FILE_NAME });
        }
        const payload = {
          files: [attachment],
        };

        if (interaction.replied || interaction.deferred) {
          await interaction.followUp(payload);
        } else {
          await interaction.reply(payload);
        }
      } catch (error) {
        logger.error(`Error rendering ${name}`, error);
        await reply(
          interaction,
          `Er is een fout opgetreden bij het renderen van de ${label}!`,
        );
      }
    },
  };
}
