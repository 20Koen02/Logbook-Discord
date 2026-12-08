import env from "./env.js";

import { drizzle } from "drizzle-orm/libsql";
import { Client, Collection, GatewayIntentBits, Partials } from "discord.js";
const { Guilds, MessageContent, GuildMessages } = GatewayIntentBits;
import type { Command } from "./types.js";
import loadCommands from "./handlers/Command.js";
import loadEvents from "./handlers/Event.js";
import { logger } from "./logger.js";

const client = new Client({
  intents: [Guilds, MessageContent, GuildMessages],
  partials: [Partials.Message],
});
client.commands = new Collection<string, Command>();
client.db = drizzle(env.DB_FILE_NAME);

try {
  await loadEvents(client);
  await loadCommands(client);
  await client.login(env.TOKEN);
} catch (error) {
  logger.error("Error starting bot", error);
  await client.destroy();
  client.db.$client.close();
  process.exitCode = 1;
}
