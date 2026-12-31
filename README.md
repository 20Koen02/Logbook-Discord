# Logbook Discord Bot

Discord bot for logging community events by category, with scoreboards and graphs.

## Setup

Requires Node.js 26 LTS and Yarn 4.19.0 (pinned in `package.json`).

```bash
yarn install --immutable
cp example.env .env
```

Set `TOKEN`, `CLIENT_ID`, and `DB_FILE_NAME` in `.env`. Startup applies pending
database migrations before connecting to Discord.

```bash
yarn start:dev
```

## Development

```bash
yarn check-types
yarn lint          # Oxfmt formatting check and Oxlint
yarn format        # Apply formatting
yarn test          # Run Vitest once
yarn test:watch    # Run Vitest in watch mode
```

After editing [the schema](src/db/schema.ts), run `yarn db:generate`, review the
SQL, and commit all changes under `drizzle/`. Use `yarn db:migrate` to migrate
without starting Discord. See [operations](docs/operations.md#schema-changes).

Source lives in `src/`, with commands in `src/commands/` and events in `src/events/`.
Use `.js` extensions in local imports for native ESM compatibility.

Unit tests live in `tests/` and run in Node with Vitest.

## Deployment

```bash
yarn build
yarn start
```

For a new Docker installation, create the writable `local.db` file before
starting Compose so Docker mounts a file instead of creating a directory.
Create `./backups/` on the host with write access for UID 1000.
Docker Compose configuration is in `docker-compose.yml`. The container runs as UID
1000; its mounted `.env` must be readable and database and logs must be writable.

## License

[MIT](LICENSE).
