import {
  PermissionFlagsBits,
  DiscordAPIError,
  RESTJSONErrorCodes,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type SendableChannels,
} from "discord.js";
import type { SlashCommand } from "../types.js";
import { checkGuildOk } from "./check-guild.js";
import { reply } from "./reply.js";

type AdminCommand = Omit<SlashCommand, "execute"> & {
  execute: (
    interaction: ChatInputCommandInteraction,
    channel: SendableChannels,
  ) => Promise<void>;
};

const unavailable =
  "Het logboekkanaal is niet beschikbaar. Stel het in met /set-channel.";

async function access(
  interaction: ChatInputCommandInteraction | AutocompleteInteraction,
) {
  if (!interaction.inCachedGuild()) return unavailable;
  const channel = await checkGuildOk(interaction).catch((error: unknown) => {
    if (
      error instanceof DiscordAPIError &&
      (error.code === RESTJSONErrorCodes.UnknownChannel ||
        error.code === RESTJSONErrorCodes.MissingAccess)
    )
      return null;
    throw error;
  });
  if (
    !channel ||
    !("guildId" in channel) ||
    channel.guildId !== interaction.guildId
  )
    return unavailable;
  const permissions = channel.permissionsFor(interaction.member);
  if (
    !permissions?.has([
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.ManageMessages,
    ])
  ) {
    return "Je hebt de toestemming ‘Berichten beheren’ nodig in het logboekkanaal.";
  }
  return channel;
}

// Discord's default command permissions apply to the invoking channel.
export function logbookAdmin({
  execute,
  autocomplete,
  ...command
}: AdminCommand): SlashCommand {
  return {
    ...command,
    async execute(interaction) {
      const channel = await access(interaction);
      if (typeof channel === "string") {
        await reply(interaction, channel);
        return;
      }
      await execute(interaction, channel);
    },
    autocomplete:
      autocomplete &&
      (async (interaction) => {
        if (typeof (await access(interaction)) === "string") {
          await interaction.respond([]);
          return;
        }
        await autocomplete(interaction);
      }),
  };
}
