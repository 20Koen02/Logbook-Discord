import type { Client } from "discord.js";
import { ActivityType, Events } from "discord.js";
import type { BotEvent } from "../types.js";
import { mutateScoreboard } from "../util/scoreboard-utils.js";
import { logger } from "../logger.js";
import {
  getReportingMonthStart,
  getReportingPeriod,
} from "../util/reporting-time.js";

const event: BotEvent<Events.ClientReady> = {
  name: Events.ClientReady,
  once: true,
  execute: async (client: Client) => {
    if (!client.user) throw new Error("Client user is undefined");
    client.user.setActivity("Koen", { type: ActivityType.Watching });

    logger.info(`Logged in as ${client.user?.tag}`);

    const refreshScoreboards = async () => {
      for (const [guildId] of await client.guilds.fetch()) {
        try {
          await mutateScoreboard(client, guildId);
        } catch (error) {
          logger.error(
            `Error refreshing scoreboard for guild ${guildId}`,
            error,
          );
        }
      }
    };

    const scheduleRefresh = () => {
      const { year } = getReportingPeriod();
      const nextYear = getReportingMonthStart(year + 1, 0).getTime();
      // Node timers cannot wait more than about 25 days in a single timeout.
      const delay = Math.min(nextYear - Date.now(), 2_147_483_647);
      setTimeout(() => {
        const refresh =
          getReportingPeriod().year === year
            ? Promise.resolve()
            : refreshScoreboards();
        void refresh
          .catch((error: unknown) => {
            logger.error("Error refreshing scoreboards at New Year", error);
          })
          .finally(scheduleRefresh);
      }, delay).unref();
    };

    await refreshScoreboards();
    scheduleRefresh();
  },
};

export default event;
