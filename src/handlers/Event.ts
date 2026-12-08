import type { Client } from "discord.js";
import type { BotEvent } from "../types.js";
import { readdir } from "node:fs/promises";
import { logger } from "../logger.js";

const event = async (client: Client) => {
  const eventsDir = new URL("../events/", import.meta.url);
  const eventFiles = await readdir(eventsDir);

  await Promise.all(
    eventFiles
      .filter((file) => /\.(js|ts)$/.test(file) && !file.endsWith(".d.ts"))
      .map(async (file) => {
        const event: BotEvent = (await import(new URL(file, eventsDir).href))
          .default;
        const execute = (...args: Parameters<BotEvent["execute"]>) => {
          Promise.resolve()
            .then(() => event.execute(...args))
            .catch((error: unknown) => {
              logger.error(`Error handling event ${event.name}`, error);
            });
        };

        if (event.once) {
          client.once(event.name, execute);
        } else {
          client.on(event.name, execute);
        }

        logger.info(`Loaded event ${event.name}`);
      }),
  );
};

export default event;
