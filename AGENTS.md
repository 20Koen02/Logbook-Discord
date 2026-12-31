# Agent instructions

Discord bot for logging community events, scoreboards, and graphs. Uses TypeScript,
discord.js, and Drizzle ORM with SQLite/libSQL.

## Setup and checks

- Use Node.js 26 and Yarn 4.19.0, as pinned in `package.json`.
- Install dependencies with `yarn install --immutable`.
- See `README.md` and `example.env` for local configuration. Keep secrets out of code.
- Validate code changes with `yarn check-types`, `yarn lint`, and relevant Vitest tests
  (`yarn test` or `yarn test tests/<name>.test.ts`). Tests live in `tests/`.
- Do not run builds or commit code unless explicitly requested.
- `yarn start:dev` connects to Discord and registers global commands;
  `yarn db:migrate` changes the configured database schema. Do not use either as a check.
- After schema changes, run `yarn db:generate` and review the generated migration.

## Code conventions

- Put commands in `src/commands/<category>/`, events in `src/events/`, shared helpers
  in `src/util/`, and database definitions in `src/db/schema.ts`.
- Follow existing command and event exports; `src/handlers/` loads them dynamically.
- Use strict TypeScript, type-only imports where appropriate, and `.js` extensions
  for local ESM imports.
- Match existing style and use the project's Oxfmt and Oxlint configuration.
- Keep database queries scoped to the relevant Discord guild.
- Default to no comment. Write one only for a constraint, external quirk, or
  invariant the code can't show.

## Working approach

- Trace the affected execution path and identify the root cause before fixing bugs.
- Make the smallest change that solves the task. Preserve unrelated user changes
  and avoid unrelated refactors or formatting.
- Add or update tests when behavior changes, following nearby tests.
- State material assumptions and report which checks ran or were skipped.
- If a rule here fights the task in front of you, say so loudly and get a human
  sign-off before breaking it.

## Documentation

Read [decisions](docs/decisions.md) for reporting and deletion behavior, and
[operations](docs/operations.md) for deployment, schema updates, and troubleshooting.

- Keep documentation brief and useful for maintaining this small project. Most code
  changes do not need new documentation.
- Document non-obvious decisions, constraints, and setup or usage pitfalls. Avoid
  repeating what the code already explains; link to it when useful.
- Put local reasoning in a short nearby code comment. Use a document when the
  explanation spans multiple parts of the project.
- Update or remove outdated guidance when behavior changes. Do not append change
  summaries or create a page for every feature.
- Keep temporary plans, research notes, and agent scratch files outside the worktree;
  do not commit them.
