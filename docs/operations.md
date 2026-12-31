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

Startup runs the [migration runner](../src/db/migrate.ts) once before spawning
Discord shards. Generate migrations with `yarn db:generate` and include the SQL
and metadata in the same commit as the schema change. Review generated SQL for
data loss. Never edit an applied migration or run `drizzle-kit push` on a
tracked database.

The first run recognizes the two original SQLite schemas by replaying the
initial migrations in memory and comparing their definitions. A matching
database keeps its data and records the matching migrations as applied.
Unknown schemas or mismatched history stop startup. Inspect the database path
and migration files before retrying.

For an existing SQLite file, adoption and pending migrations first create a
consistent snapshot in the host directory `./backups/`, bind-mounted at
`/usr/src/app/backups`. Create the directory before starting Compose and give
UID 1000 write access. Keep backups private. If migration fails, stop the restart
loop and inspect the error. To roll back, stop database writers, restore the
matching backup with the original file ownership and run the previous image.

## Persistent scoreboard recovery

The bot updates the stored scoreboard message in the configured log channel.
Changing channels with `/set-channel` posts a replacement in the new channel if
a scoreboard was tracked. The old message stays in Discord. To enable the board
or replace a deleted message in the same channel, run `/persistent-scorebord`.

See the [scoreboard updater](../src/util/scoreboard-utils.ts) and
[creation command](../src/commands/admin/persistent-scorebord.ts).

## Monthly delivery

Automatic recaps start off per server. Use `/maandoverzicht status:aan` to
include the current Amsterdam month and subsequent months. Enabling in January
makes 1 February the first delivery date. Use `/maandoverzicht` to check the
setting or `/maandoverzicht status:uit` to disable delivery.

The bot posts to the configured log channel at 09:00 Amsterdam time on the
first of each month. It needs permission to attach files. A restart later
that same day can deliver a missed recap. Empty months and missed delivery
days are skipped.

## Logs

Use `docker compose logs -f logbook-discord` for container output. The
[logger](../src/logger.ts) also writes `logs/combined.log` and `logs/error.log`.
Log command diagnostics include submitted reasons and user and guild identifiers;
check those before sharing logs.
