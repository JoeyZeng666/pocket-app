# Security and recovery

PocketApp is for one person running trusted local folders. Treat an app as a program. Inspect `app.oui`, the schema, `Scripts/` and dependencies before using an unfamiliar folder. Work on a copy of valuable data. The SQLite file, photos, exported videos and recovery history are unencrypted. The health example uses synthetic data. Use an empty copy for personal records. Importing a calendar file can sync training titles and times to the calendar provider you choose.

## What the runtime checks

- The server binds to `127.0.0.1`. Browser API calls require a per-process token. It checks Host, Origin and Fetch Metadata when present. Anyone with local access to this service can get the token. Keep the port private. Do not expose it through a tunnel, reverse proxy or shared notebook.
- Standalone `run` can execute only the current revision's declared statement IDs with bound values. It can upload assets. Studio also offers source edits, read-only SQL inspection, creation, file removal and model access. The **Open app** link in Studio changes the view on the same server. For a single-app service with Studio routes disabled use `run`.
- SQLite authorizes operations during prepare. Query and mutation have separate permissions. File attachment, extension loading, pragmas and multi-statement application requests are blocked. A declared update or delete can still affect every row in its own database. Review predicates, constraints and any pre-existing triggers.
- The server runs statements in a separate process with an eight-second deadline. Result limits are 10,000 rows and 8 MiB. This does not bound all SQLite memory, disk or CPU use. The CLI and schema validation run locally with your account's privileges.
- Files use a flat `asset/` namespace. Uploads have random names, a 12 MiB limit and basic content checks. Expected application files and served assets must be regular files. Content checks cannot determine that a PDF, image, video or text file is safe to open. Avoid untrusted folders and concurrent filesystem changes.

## Trusted scripts

**A script runs as your operating system user, without a sandbox.** It can read and change files beyond the app, access the network and start other processes. SQLite permissions and asset checks on the runtime's own endpoints do not constrain a local program. Review all imported code and external tools. Avoid opening untrusted apps or running scripts while their files are being edited.

The browser submits an action ID, app revision and values. The server resolves a regular direct child of `Scripts/` and uses [Node execFile](https://nodejs.org/api/child_process.html#child_processexecfilefile-args-options-callback) with the shell disabled. Input travels as JSON on stdin. A script must validate its own inputs and avoid constructing shell commands from them. See [OWASP's command injection guidance](https://cheatsheetseries.owasp.org/cheatsheets/OS_Command_Injection_Defense_Cheat_Sheet.html).

Validation reads the entry as plain text. The first browser request shows the code for approval. A grant covers this server session, physical app, app revision, interpreter path and entry bytes. It applies to further input values and tabs on that server. Imported dependencies and changes to an interpreter at the same path are outside that check. Stop the server to clear all grants. Review prompts prevent surprise clicks. A local process with access to the server can call its API directly. The `script` CLI command runs the declared entry immediately.

The runner passes a limited environment to each process. A program can still read credentials accessible to your user. Keep stdout, stderr and error messages free of secrets. A timeout stops the direct process. Child programs can outlive it. File changes and prior SQL writes may survive a later failure or cancellation. Inspect outputs before retrying. See the [script contract](skills/pocket-app/references/scripts.md).

## Models and coding agents

The optional Pi adapter sends the request, current source and table declarations to your configured provider. Its two read-only tools can return existing table metadata and component definitions. A repair can also send a previous draft and a diagnostic. Treat source literals, schema names, defaults and validation messages as data that can leave your device. It does not supply shell tools, run app scripts, read database rows for the prompt or attach images. A third-party coding agent has its own permissions. Custom completion adapters must redact their own tool events before sending them to the browser.

Use a trusted HTTPS Chat Completions endpoint or a loopback provider. The Studio connection form stores its key in server memory for the lifetime of the connection. It does not write to local storage or any app. Disconnect or stop the service after use. Environment-managed credentials remain in the launching environment. Every app in a Studio session can use its model. A model can produce harmful logic even when an app passes all checks.

Never include keys, private rows or receipts in an issue, screenshot, public app, test report or source commit. If a key was disclosed, revoke it at the provider and replace it.

## Backups and recovery

1. Stop all processes writing to the app before copying, moving or restoring the folder. Keep a full private copy, including `asset/` and `Scripts/`. A live database may also have journal files.
2. Run `node dist/cli/main.js history <app-folder>` from the runtime directory to locate the history. It is keyed by the absolute app path under `~/.pocket-app/history`, or `POCKET_APP_HOME/history`. Moved folders have distinct histories.
3. Published UI edits save the previous source. Schema changes through `apply` and trusted setup through `sql` also snapshot SQLite. Routine app writes and script files have no automatic snapshot. Studio copies removed attachments to the history's `removed/` subdirectory. The history command lists completed source snapshots separately and still works if app files are missing. History is private and remains until you delete it.
4. Recover into a **new copy** of the closed folder. Copy the chosen source and, if needed, its matching database from the snapshot. Recover missing attachments by their original names. Restoring an older database loses later changes in the restored copy. Run `check`, inspect the saved data and try it in the browser before replacing anything.
5. A power interruption between source replacement and database commit may require recovery. After a timeout, verify the record before retrying a write.

Use `template` for an empty copy, then inspect the UI, schema and copied script entries for embedded data. Use `sql` only for a setup script you personally trust. It supports destructive migrations.

## Reporting

For a public GitHub repository, use **Security → Report a vulnerability** if enabled. Otherwise open an issue asking the maintainer for a private reporting channel. Do not publish private data or reproduction details in that issue. Include the version, Node version, operating system and a minimal synthetic example in the private report.
