import type { Client } from "discord.js";
import { ActivityType, Events } from "discord.js";
import type { BotEvent } from "../types.js";
import { postRecap, recapSchedule } from "../util/monthly-recap.js";
import { mutateScoreboard } from "../util/scoreboard-utils.js";
import { logger } from "../logger.js";
import {
  getReportingMonthStart,
  getReportingPeriod,
} from "../util/reporting-time.js";

function schedule(next: () => number, run: () => Promise<void>) {
  const at = next();
  const wait = () => {
    // Node timers cannot wait more than about 25 days in a single timeout.
    setTimeout(
      () => {
        if (Date.now() < at) {
          wait();
          return;
        }
        void run()
          .catch((error: unknown) =>
            logger.error("Error running scheduled report", error),
          )
          .finally(() => schedule(next, run));
      },
      Math.min(at - Date.now(), 2_147_483_647),
    ).unref();
  };
  wait();
}

const event: BotEvent<Events.ClientReady> = {
  name: Events.ClientReady,
  once: true,
  execute: async (client: Client) => {
    if (!client.user) throw new Error("Client user is undefined");
    client.user.setActivity("Koen", { type: ActivityType.Watching });

    logger.info(`Logged in as ${client.user?.tag}`);

    const runForGuilds = async (
      name: string,
      task: (guild: string) => Promise<void>,
    ) => {
      for (const [guild] of await client.guilds.fetch()) {
        try {
          await task(guild);
        } catch (error) {
          logger.error(`Error running ${name} for guild ${guild}`, error);
        }
      }
    };
    const refresh = () =>
      runForGuilds("scoreboard refresh", (guild) =>
        mutateScoreboard(client, guild),
      );
    const recaps = async () => {
      if (!recapSchedule().due) return;
      await runForGuilds("monthly recap", (guild) => postRecap(client, guild));
    };
    schedule(
      () => getReportingMonthStart(getReportingPeriod().year + 1, 0).getTime(),
      refresh,
    );
    schedule(() => recapSchedule().next, recaps);
    await Promise.all([refresh(), recaps()]);
  },
};

export default event;
