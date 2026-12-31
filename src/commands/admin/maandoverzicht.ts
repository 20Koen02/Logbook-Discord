import {
  ApplicationCommandType,
  InteractionContextType,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { guilds } from "../../db/schema.js";
import type { SlashCommand } from "../../types.js";
import { reply } from "../../util/reply.js";
import { reportingDay, toSqliteTimestamp } from "../../util/reporting-time.js";

const command: SlashCommand = {
  type: ApplicationCommandType.ChatInput,
  command: new SlashCommandBuilder()
    .setName("maandoverzicht")
    .setDescription(
      "Bekijk of wijzig de automatische plaatsing van het maandoverzicht",
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild)
    .addStringOption((option) =>
      option
        .setName("status")
        .setDescription("Zet het maandoverzicht aan of uit")
        .addChoices(
          { name: "Aan", value: "aan" },
          { name: "Uit", value: "uit" },
        ),
    ),
  execute: async (interaction) => {
    const db = interaction.client.db;
    const status = interaction.options.getString("status");
    const configured = and(
      eq(guilds.id, interaction.guildId!),
      isNotNull(guilds.log_channel),
    );
    const month = reportingDay(toSqliteTimestamp(new Date())).slice(0, 7);
    const [guild] =
      status === null
        ? await db.select().from(guilds).where(configured)
        : await db
            .update(guilds)
            .set({
              recap_from:
                status === "aan"
                  ? sql`coalesce(${guilds.recap_from},${month})`
                  : null,
            })
            .where(configured)
            .returning();
    if (!guild) {
      await reply(
        interaction,
        "Stel eerst het logboekkanaal in met /set-channel.",
      );
      return;
    }
    if (!guild.recap_from) {
      await reply(interaction, "Het automatische maandoverzicht staat uit.");
      return;
    }
    const firstMonth = new Date(
      guild.recap_from + "-01T00:00:00Z",
    ).toLocaleDateString("nl-NL", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
    await reply(
      interaction,
      `Het automatische maandoverzicht staat aan vanaf ${firstMonth}. De bot plaatst het overzicht op de eerste dag van de volgende maand om 09:00 (Amsterdam) in <#${guild.log_channel}>.`,
    );
  },
};
export default command;
