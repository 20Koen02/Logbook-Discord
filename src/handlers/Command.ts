import type { Client } from "discord.js";
import { REST, Routes } from "discord.js";
import { readdir } from "node:fs/promises";
import type { Command } from "../types.js";
import env from "../env.js";
import { logger } from "../logger.js";

const command = async (client: Client) => {
  const commandsDir = new URL("../commands/", import.meta.url);
  const commandFolders = await readdir(commandsDir, { withFileTypes: true });

  await Promise.all(
    commandFolders
      .filter((folder) => folder.isDirectory())
      .map(async (folder) => {
        const folderUrl = new URL(`${folder.name}/`, commandsDir);
        const files = await readdir(folderUrl);
        await Promise.all(
          files
            .filter(
              (file) => /\.(js|ts)$/.test(file) && !file.endsWith(".d.ts"),
            )
            .map(async (file) => {
              const command: Command = (
                await import(new URL(file, folderUrl).href)
              ).default;

              client.commands.set(command.command.name, command);
              logger.info(`Loaded command ${command.command.name}`);
            }),
        );
      }),
  );

  const rest = new REST({ version: "10" }).setToken(env.TOKEN);

  await rest
    .put(Routes.applicationCommands(env.CLIENT_ID), {
      body: client.commands.map((c) => c.command.toJSON()),
    })
    .then((data) => {
      logger.info(`Registered ${(data as object[]).length} command(s)`);
    });
};

export default command;
