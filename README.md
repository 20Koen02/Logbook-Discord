# Logbook Discord Bot

Discord bot for logging community events by category, with scoreboards and graphs.

## Logbook rules

- Amounts must be positive whole numbers, up to 1,000,000,000. Fractional input is rejected.
- A log is successful when its database entry and Discord message exist. Failed reactions or scoreboard updates do not undo it.
- Thumbs-down votes inform moderation; they do not automatically remove an entry. When a moderator deletes a log message, individually or in bulk, its entry is removed from the totals, including after a channel change.
- Scoreboards, rankings, and graphs use the current Europe/Amsterdam calendar year through the present. Entries use their recording time, and previous years remain stored. Persistent scoreboards refresh at New Year.
- Removing a subcategory requires confirmation showing its entry count across all years. Confirmation permanently deletes that history; cancellation or timeout deletes nothing. Existing Discord messages remain visible.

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

Unit tests belong in `tests/**/*.test.ts` and run in Node. An empty suite is allowed.

## Deployment

```bash
yarn build
yarn start
```

Docker Compose configuration is in `docker-compose.yml`. The container runs as UID
1000; its mounted `.env` must be readable and database and logs must be writable.

## License

[MIT](LICENSE).
