# Logbook Discord Bot

Discord bot for logging community events by category, with scoreboards and graphs.

## Setup

Requires Node.js 26 LTS and Yarn 4.19.0 (pinned in `package.json`).

```bash
yarn install --immutable
cp example.env .env
```

Set `TOKEN`, `CLIENT_ID`, and `DB_FILE_NAME` in `.env`, then initialize the database
and start the development bot:

```bash
yarn db:push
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

Source lives in `src/`, with commands in `src/commands/` and events in `src/events/`.
Use `.js` extensions in local imports for native ESM compatibility.

Unit tests live in `tests/` and run in Node with Vitest.

## Deployment

```bash
yarn build
yarn start
```

Docker Compose configuration is in `docker-compose.yml`. The container runs as UID
1000; its mounted `.env` must be readable and database and logs must be writable.

## License

[MIT](LICENSE).
