# Operations

## Docker deployment

Follow the [README setup](../README.md#setup) first to create `.env` and initialize
the database. The supplied [Compose configuration](../docker-compose.yml) mounts
`.env`, `local.db`, and `logs/` from the project directory. Keep
`DB_FILE_NAME=file:local.db` for these mounts; changing the database path also
requires updating the mount.

The container runs as UID 1000. Its mounted `.env` must be readable, and `local.db`
and `logs/` must be writable by that user.

To deploy or update using the configured image, run from the project root:

```sh
docker compose pull
docker compose up -d --no-build
```

Startup [registers global commands](../src/handlers/Command.ts) for `CLIENT_ID`
before connecting the bot. Development startup does this too; use a separate
Discord application when testing command changes that should not affect the
deployed bot.

## Schema changes

Run `yarn db:push` from a checkout with development dependencies installed and
`.env` pointing at the intended database. It applies
[src/db/schema.ts](../src/db/schema.ts) through
[drizzle.config.ts](../drizzle.config.ts). Bot startup does not apply schema
changes, and the Docker runtime excludes Drizzle Kit.

## Persistent scoreboard recovery

The bot updates the stored scoreboard message in the configured log channel.
It does not recreate a missing message. After deleting the scoreboard or changing
channels with `/set-channel`, run `/persistent-scorebord` to create and track a
new one. Previous scoreboard messages remain in Discord.

See the [scoreboard updater](../src/util/scoreboard-utils.ts) and
[creation command](../src/commands/admin/persistent-scorebord.ts).

## Logs

Use `docker compose logs -f logbook-discord` for container output. The
[logger](../src/logger.ts) also writes `logs/combined.log` and `logs/error.log`.
Log command diagnostics include submitted reasons and user and guild identifiers;
check those before sharing logs.
