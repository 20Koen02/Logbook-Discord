import "dotenv/config";
import { migrateDatabase } from "./migrate.js";

if (!process.env.DB_FILE_NAME) throw new Error("DB_FILE_NAME is required");
const backup = await migrateDatabase(process.env.DB_FILE_NAME);
if (backup) console.log(`Database migrated. Backup: ${backup}`);
