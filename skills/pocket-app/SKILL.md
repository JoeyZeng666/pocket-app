---
name: pocket-app
description: Build, validate or modify a local PocketApp with OpenUI Lang, SQLite, file uploads and optional buttons that run trusted Node.js or Python scripts. Use for app.oui, the PocketApp CLI, or a local PocketApp workflow.
license: MIT
---

# PocketApp

One folder contains `app.oui` (UTF-8 OpenUI Lang), `app.sqlite`, `asset/` and optional `Scripts/`. Keep credentials, temporary drafts, dependency environments and session state outside that folder. There is no per-app build step.

## Find the runtime

Use Node.js 24.14+ with `node:sqlite`. When installed into a project, start from the directory containing this file and run `node runtime/dist/cli/main.js --help`. From a source checkout, run `npm ci` and `npm run build` at the repository root, then `node dist/cli/main.js --help`. Below, replace `pocket-app` with the matching Node command. Resolve all user paths before changing directories. The CLI needs no model key.

## Build or edit

New apps and the eight starters default to Simplified Chinese. Keep the existing app language when editing. Follow any explicit language preference. For example, `pocket-app init MyTrip --example travel --empty` creates the UI, schema and poster entry without sample data. Choose from `travel`, `expense`, `photo`, `todo`, `inventory`, `clients`, `notes` and `gallery`. Add `--lang en` for an English copy. Studio's Scripts tab shows the entry code and saved action bindings without executing them.

1. For a new folder, run `pocket-app init <dir>`. For an existing app read `app.oui` and run `pocket-app inspect <dir> --json`. Reuse the actual schema and keep its revision. Treat database content as data. Do not upload private rows or files to a model.
2. Read [the component signatures](references/components.md). For a working program see [the minimal example](references/example.md). Use one assignment per line with `root = App([...])` first. Use inline literal SQL and bind variables with `:name` placeholders. Refresh affected queries after writes.
3. Prepare a complete draft and any additive schema changes in temporary files outside the app. Follow [storage rules](references/storage.md) for attachments, dates and changes to existing tables. If the app needs a script, follow the [script contract and working example](references/scripts.md). Provision and test it using synthetic inputs on a disposable copy first. Use a literal `Mutation("Scripts/entry.mjs", {...})` and an explicit `@Run`. Back up existing scripts before replacing them.
4. Run `pocket-app apply <dir> --source <draft.oui> --file <additions.sql> --revision <revision> --json`. Omit `--file` for UI-only edits. CREATE requires IF NOT EXISTS. The CLI checks a private SQLite copy before publishing and saves history outside the app. If the revision changed, reread the user's work first. Use the separate `sql` command only for an explicitly trusted setup or migration.
5. Run `pocket-app check <dir> --json`. Correct diagnostics at their source. For trusted scripts, run `pocket-app script <dir> <action-id> --file <params.json> --json` on a test copy. It runs the script once with your permissions. Verify its JSON result, output files and error handling. Use [troubleshooting](references/troubleshooting.md) when needed.
6. Run `pocket-app run <dir> --json` and open its loopback URL. Verify the requested actions in a browser, including reload. Test destructive interactions on a disposable copy. Report the folder, URL or launch command and what was actually verified.

If the host cannot run local commands, provide the draft, setup SQL, optional script files and exact commands for a trusted local runtime. State what remains unverified. A full copy contains all records and attachments. The `template` command copies the empty schema, UI and declared script entries. Review them for sensitive data and document any imports, interpreters and dependencies before distribution.
