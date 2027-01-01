import {
  MessageFlags,
  PermissionsBitField,
  PermissionFlagsBits as flags,
  type AutocompleteInteraction,
} from "discord.js";
import { expect, it, vi } from "vitest";
import add from "../src/commands/admin/add-categorie.js";
import recap from "../src/commands/admin/maandoverzicht.js";
import milestones from "../src/commands/admin/mijlpalen.js";
import persistent from "../src/commands/admin/persistent-scorebord.js";
import remove from "../src/commands/admin/remove-categorie.js";
import removeSub from "../src/commands/admin/remove-subcategorie.js";
import setChannel from "../src/commands/admin/set-channel.js";
import { guilds } from "../src/db/schema.js";
import { createDatabase, seedLogbook } from "./helpers/database.js";
import { createDiscord } from "./helpers/discord.js";

vi.mock("../src/logger.js", () => ({ logger: { error: vi.fn() } }));

const commands = [add, recap, milestones, persistent, remove, removeSub];

it.each(commands.map((c) => [c.command.name, c] as const))(
  "denies /%s if Manage Messages is only available elsewhere",
  async (_, command) => {
    const db = await createDatabase();
    const book = await seedLogbook(db);
    const f = createDiscord(db, { strings: { status: "aan" } });
    Object.assign(f.interaction, {
      channelId: "elsewhere",
      memberPermissions: new PermissionsBitField([
        flags.ManageMessages,
        flags.ManageGuild,
      ]),
    });
    f.channel.permissionsFor.mockReturnValue(
      new PermissionsBitField(flags.ViewChannel),
    );
    expect(command.command.toJSON().default_member_permissions).toBeUndefined();
    await command.execute(f.interaction);
    expect(f.fetchChannel).toHaveBeenCalledWith(book.guild.log_channel);
    expect(f.channel.permissionsFor).toHaveBeenCalledWith(f.interaction.member);
    expect(f.reply).toHaveBeenCalledExactlyOnceWith({
      content: expect.stringContaining("Berichten beheren"),
      flags: MessageFlags.Ephemeral,
    });
    expect(f.send).not.toHaveBeenCalled();
    expect(await db.select().from(guilds)).toEqual([book.guild]);
    if (command.autocomplete) {
      const respond = vi.fn();
      const autocomplete = Object.assign(f.interaction, {
        respond,
        options: { getFocused: () => "" },
      }) as unknown as AutocompleteInteraction;
      await command.autocomplete(autocomplete);
      expect(respond).toHaveBeenCalledExactlyOnceWith([]);
      f.channel.permissionsFor.mockReturnValue(
        new PermissionsBitField([flags.ViewChannel, flags.ManageMessages]),
      );
      await command.autocomplete(autocomplete);
      expect(respond.mock.calls[1]![0]).toHaveLength(1);
    }
  },
);

it("allows a logbook moderator to manage recaps from another channel and checks again after switching", async () => {
  const db = await createDatabase();
  await seedLogbook(db);
  const f = createDiscord(db, { strings: { status: "aan" } });
  Object.assign(f.interaction, {
    channelId: "elsewhere",
    member: { permissions: new PermissionsBitField() },
    memberPermissions: new PermissionsBitField(),
  });
  await recap.execute(f.interaction);
  expect((await db.select().from(guilds))[0]?.recap_from).toBeTruthy();
  await db.update(guilds).set({ log_channel: "new" });
  f.channel.permissionsFor.mockReturnValue(
    new PermissionsBitField(flags.ViewChannel),
  );
  await recap.execute(f.interaction);
  expect(f.fetchChannel).toHaveBeenLastCalledWith("new");
  expect(f.reply.mock.calls[1]![0].content).toContain("Berichten beheren");
});

it("does not grant access to hidden or inaccessible logbook channels", async () => {
  const db = await createDatabase();
  const book = await seedLogbook(db);
  const f = createDiscord(db, { strings: { status: "aan" } });
  f.channel.permissionsFor.mockReturnValue(
    new PermissionsBitField(flags.ManageMessages),
  );
  await recap.execute(f.interaction);
  f.fetchChannel.mockResolvedValueOnce(null);
  await recap.execute(f.interaction);
  f.fetchChannel.mockResolvedValueOnce({ ...f.channel, guildId: "other" });
  await recap.execute(f.interaction);
  expect(await db.select().from(guilds)).toEqual([book.guild]);
  expect(f.reply).toHaveBeenCalledTimes(3);
});

it("requires Manage Server to set the channel even when Discord permits invoking the command", async () => {
  const db = await createDatabase();
  const f = createDiscord(db);
  expect(setChannel.command.toJSON().default_member_permissions).toBe(
    String(flags.ManageGuild),
  );
  Object.assign(f.interaction, {
    member: { permissions: new PermissionsBitField(flags.ManageMessages) },
  });
  await setChannel.execute(f.interaction);
  expect(f.reply).toHaveBeenCalledWith({
    flags: MessageFlags.Ephemeral,
    content: expect.stringContaining("Server beheren"),
  });
  expect(await db.$count(guilds)).toBe(0);
  Object.assign(f.interaction, {
    member: { permissions: new PermissionsBitField(flags.ManageGuild) },
  });
  await setChannel.execute(f.interaction);
  expect(await db.$count(guilds)).toBe(1);
  expect(f.fetchChannel).not.toHaveBeenCalled();
});
