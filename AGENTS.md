# Working with PocketApp

## Build a local app

Read [the skill](skills/pocket-app/SKILL.md) and its [component reference](skills/pocket-app/references/components.md). The CLI works without a model key. Use Node.js 24.14+.

1. Run `npm ci` and `npm run build` from the repository root if the CLI has not been built. Run `node dist/cli/main.js --help` to see the commands. Use `--json` for structured results.
2. Keep new apps in `apps/` or the user's requested directory. Use `init` once. Read `app.oui` and run `inspect` before editing an existing app. Leave the examples unchanged.
3. Write UI and bound SQL in a draft outside the app. Submit the complete page and any additive DDL with `apply --revision`. Keep the user's current language and data. If the revision has changed, inspect again before merging.
4. For scripts, follow [the JSON contract](skills/pocket-app/references/scripts.md). Review the code and imports, prepare the environment and test with synthetic data in a disposable copy.
5. Run `check`, then `run`. Use the browser to test the requested actions and verify the saved data after reload. Report the folder, launch command and any unverified steps.

[Agent guide](docs/agents.md) covers the full command sequence, install paths and error handling.

## Change PocketApp itself

Read [the architecture](docs/architecture.md) and [contribution guide](CONTRIBUTING.md). Keep app-specific logic in the app. Run `npm run verify` for the build, module boundaries, SQLite and browser tests. Run `npm run test:photo` for the two Python workflows when relevant. Only start paid model calls with explicit user approval.

Keep credentials, app folders, recovery snapshots, provider responses and personal files out of commits.
