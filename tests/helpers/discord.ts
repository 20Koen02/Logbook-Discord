import { PermissionFlagsBits, PermissionsBitField } from "discord.js";
import type { ChatInputCommandInteraction, Client, User } from "discord.js";
import { vi } from "vitest";

export function createDiscord(
  db: Client["db"],
  {
    guildId = "guild-a",
    strings = {} as Record<string, string>,
    users = {} as Record<
      string,
      Pick<User, "id" | "username" | "displayAvatarURL">
    >,
    ephemeral = null as boolean | null,
    year = null as number | null,
    interval = null as number | null,
    amount = 1,
  } = {},
) {
  const edit = vi.fn().mockResolvedValue(undefined);
  const fetchMessage = vi.fn().mockResolvedValue({ edit });
  const react = vi.fn().mockResolvedValue(undefined);
  const deleteMessage = vi.fn().mockResolvedValue(undefined);
  const send = vi
    .fn()
    .mockResolvedValue({ id: "new-message", react, delete: deleteMessage });
  const deleteAnnouncement = vi.fn().mockResolvedValue(undefined);
  const permissionsFor = vi
    .fn()
    .mockReturnValue(
      new PermissionsBitField([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.ManageMessages,
      ]),
    );
  const channel = {
    guildId,
    permissionsFor,
    id: "channel-a",
    isSendable: () => true,
    send,
    messages: { fetch: fetchMessage, delete: deleteAnnouncement },
    toString: () => "<#channel-a>",
  };
  const fetchChannel = vi.fn().mockResolvedValue(channel);
  const fetchUser = vi.fn().mockImplementation(async (id: string) => ({
    id,
    username: id,
    displayAvatarURL: () => "data:image/png;base64,invalid",
  }));
  const client = {
    db,
    users: { fetch: fetchUser },
    channels: { fetch: fetchChannel },
  } as unknown as Client;
  const reply = vi.fn().mockResolvedValue(undefined);
  const followUp = vi.fn().mockResolvedValue(undefined);
  const editReply = vi.fn().mockResolvedValue(undefined);
  const deferReply = vi.fn().mockImplementation(async () => {
    interaction.deferred = true;
  });
  const interaction = {
    client,
    guildId,
    guild: { name: "Test community" },
    inCachedGuild: () => true,
    member: {
      permissions: new PermissionsBitField(PermissionFlagsBits.ManageGuild),
    },
    channelId: channel.id,
    channel,
    user: {
      id: "user-a",
      username: "Alice",
      avatarURL: () => null,
      toString: () => "<@user-a>",
    },
    options: {
      getString: (name: string) => strings[name] ?? null,
      getUser: (name: string) => users[name] ?? null,
      getBoolean: (name: string) => (name === "ephemeral" ? ephemeral : null),
      getNumber: () => amount,
      getInteger: (name: string) =>
        name === "jaar" ? year : name === "interval" ? interval : amount,
    },
    replied: false,
    deferred: false,
    reply,
    followUp,
    editReply,
    deferReply,
  } as unknown as ChatInputCommandInteraction;
  return {
    client,
    interaction,
    channel,
    send,
    react,
    deleteMessage,
    deleteAnnouncement,
    edit,
    fetchChannel,
    fetchUser,
    fetchMessage,
    reply,
    followUp,
    editReply,
    deferReply,
  };
}
