---
name: pocket-app
description: Build, validate, edit and open a local app with OpenUI Lang, SQLite, file uploads and buttons that run trusted Node.js or Python scripts. Use for app.oui, the PocketApp CLI or a local app handoff.
license: MIT
---

# PocketApp

A portable app folder contains `app.oui` (UTF-8 OpenUI Lang), `app.sqlite`, `asset/` and optional `Scripts/`. Keep the runtime, credentials, drafts, virtual environments and session state separate. Apps need no build step or model key. Use the CLI directly. Studio and its Pi adapter are optional.

## Choose the destination

- Use the user's stated location. If a new personal app has no destination yet, **ask once before creating it**. For example, “应用文件夹放在哪里？建议放在 `~/.pocket-app/apps/健康打卡`，也可以指定其他目录。” Adapt the name to the app. Wait for the answer. You can prepare the runtime and use a disposable test directory in the meantime.
- Resolve relative paths against the user's original working directory and expand `~`. Quote paths, including spaces. Use a new folder for an example. If the user specifies an existing parent directory, create a named child inside it. Never overwrite a different project. Keep an existing app in place and preserve its data.
- Keep the runtime in a stable location so the service and future restarts work after your session. Do not put the user's app inside a temporary clone.

## Find the CLI

Use Node.js 24.14+ with `node:sqlite`. From the directory containing an installed skill run `node runtime/dist/cli/main.js --help`. In a source checkout run `npm ci` and `npm run build` once at the repository root, then `node dist/cli/main.js --help`. Substitute the matching Node command for `pocket-app` below.

## Build or edit

1. For a new blank app run `pocket-app init <dir>`. The default language is Simplified Chinese. Use `--lang en` for English. For the Chinese health journal use `pocket-app init <dir> --example health --empty`. Omit `--empty` only for a disposable demo with synthetic records and photos. Video export needs Python 3.10+, Pillow 10.1+ and imageio-ffmpeg. Set `POCKET_PYTHON` to the absolute interpreter path before starting the service if needed.
2. Read `app.oui` and run `pocket-app inspect <dir> --json`. Keep the schema and revision. Never send private records, photos or secrets to a provider. Skip edits if the initialized example already meets the request.
3. Read [component signatures](references/components.md) and [storage rules](references/storage.md). Start with `root = App([...])`. Write one assignment per line. Bind inline SQL with `:name` placeholders and refresh affected queries after writes. For scripts use the [JSON contract](references/scripts.md). Review the entry and imports, provision dependencies and test synthetic inputs on a disposable copy. Back up existing script files before replacing them.
4. Write drafts outside the app. Run `pocket-app apply <dir> --source <draft.oui> --file <additions.sql> --revision <revision> --json`. Omit `--file` for UI-only edits. CREATE requires IF NOT EXISTS. Apply checks a private SQLite copy and saves history outside the app. If the revision changed, read the latest work first. Reserve `sql` for explicitly trusted setup or migrations.
5. Run `pocket-app check <dir> --json`. Fix errors and inspect warnings. Use [troubleshooting](references/troubleshooting.md) if needed. On a disposable copy test each trusted entry with `pocket-app script <dir> <action-id> --file <params.json> --json`. Check its return value and actual output files. Browser approval is separate.

## Verify and hand over

1. Use a disposable copy for sample data and destructive tests. Start it with `pocket-app start <test-dir> --json`, exercise the requested controls in headless Chrome and reload to verify persistence. Check uploaded bytes, script output and SQLite where applicable. Stop the test service with `pocket-app stop <test-dir> --json` even after a failure. Never import test events into a personal calendar.
2. Verify that the real app has only the user's intended data. Run `pocket-app start <dir> --json`. It starts or reuses a background service on `127.0.0.1` and exits. In a separate command run `pocket-app status <dir> --json`. Require `running: true`, the same URL and a working app page. Check that page without creating test records.
3. Open only the final standalone page for the user. Use `pocket-app start <dir> --open` once, or open the verified URL in the requested browser. Keep Studio, test windows and terminals out of view. Lead with the working link. Keep the handoff short and mention where the files live. Disclose anything still unverified.
4. Stop with `pocket-app stop <dir>`. After a reboot, folder move or interpreter change, start again and use the returned URL. Stop the service before moving the app. No login service is installed. If your host terminates detached jobs, explain that and provide the exact foreground command `pocket-app run <dir> --open`. Never claim a dead URL is working.

If the host cannot execute local commands, supply complete source, setup SQL and script files with local verification steps. Copying the entire folder includes all private records and files. For sharing an empty copy, use `template` and review the resulting UI, schema and script entries for private literals and external dependencies.
