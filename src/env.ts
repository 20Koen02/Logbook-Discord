import "dotenv/config";
import { z } from "zod";
import { logger } from "./logger.js";

const envVariables = z.object({
  TOKEN: z.string().min(1),
  DB_FILE_NAME: z.string().min(1),
  CLIENT_ID: z.string().regex(/^\d+$/),
  NODE_ENV: z.enum(["development", "production", "test"]).default("production"),
});

const env = envVariables.parse(process.env);

logger.info(`Loaded ${Object.keys(env).length} environment variable(s)`);

export default env;
