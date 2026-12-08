import { ShardingManager } from "discord.js";
import { fileURLToPath } from "node:url";
import env from "./env.js";
import { logger } from "./logger.js";

const manager = new ShardingManager(
  fileURLToPath(new URL("./bot.js", import.meta.url)),
  {
    token: env.TOKEN,
  },
);

manager.on("shardCreate", (shard) =>
  logger.info(`Registered Shard ${shard.id}`),
);

await manager.spawn();
logger.info("Shards are now running");
