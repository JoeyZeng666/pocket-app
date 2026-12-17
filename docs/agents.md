# Building apps with a coding agent

The public interface is a folder plus a CLI. Pi is an example adapter. An agent with permission to edit files and execute Node can use the same runtime.

## Choose a host

| Host | Starting point |
|---|---|
| Codex | `node dist/cli/main.js skill codex /path/to/project` installs into `.agents/skills/pocket-app` |
| Claude Code | `node dist/cli/main.js skill claude /path/to/project` installs into `.claude/skills/pocket-app` |
| Other local agents | Read [the skill](../skills/pocket-app/SKILL.md) and call `node dist/cli/main.js` in the built repository |
| ChatGPT or another chat client | Provide the [skill](../skills/pocket-app/SKILL.md) and [references](../skills/pocket-app/references/components.md). If the client lacks local execution, ask for two complete text files and apply them on the machine that holds the data. |

The project installers expect a directory that already exists. They refuse to replace a skill. Run `npm ci` and `npm run build` at the root with Node 24.14+ first. The installer copies the compiled CLI, references and the health example into the target project. Invoke `node <skill-directory>/runtime/dist/cli/main.js` from that project. An agent's host may require a new session before discovering a skill.

## Authoring loop

Use the user's chosen app folder. If no location was given for a new personal app, ask once and wait for their answer. Keep the runtime and dependencies outside the app. Use a new destination for the example and skip `init` when editing. Run these commands from the built checkout. Replace JOURNAL with the full quoted app path.

```sh
node dist/cli/main.js init JOURNAL --example health --empty --json
node dist/cli/main.js inspect JOURNAL --json
```

For a new health journal without changes, skip `apply` and go directly to `check`.

1. Read `JOURNAL/app.oui`. Inspect the table names, columns, CREATE statements, scripts and revision. An inspect result contains no saved rows. Keep drafts in a separate working directory.
2. Write the whole page into `draft.oui` and any additive schema changes into `schema.sql`. See [the health app](../examples/health/app.oui) and [its schema](../examples/health/schema.sql). Submit them together. Replace `REVISION` with the returned hash.

```sh
node dist/cli/main.js apply JOURNAL --source draft.oui --file schema.sql --revision REVISION --json
node dist/cli/main.js check JOURNAL --json
node dist/cli/main.js start JOURNAL --json
node dist/cli/main.js status JOURNAL --json
```

3. Omit `--file` for UI-only edits. Allowed schema changes are `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS` and `ALTER TABLE … ADD COLUMN`. Avoid adding required columns without a default. Reread a conflicting source or schema before merging. A revision tracks source text, database identity and SQLite schema version. Adding a row does not invalidate a pending edit. Apply saves history outside the app.
4. Use headless Chrome for tests on a disposable copy. Add two distinct records. Change one, reload and verify both. For uploads, compare file bytes after reopening the copied folder.
5. Stop the test service even on failure. On the real folder, verify `status` and open the printed address after the launcher exits. Show only the final standalone app. Return the working URL and folder. State what remains unverified.

## Service lifetime

`start` checks the app and launches a background loopback server. Later starts reuse its origin. `status` and `stop` communicate over a local named pipe or Unix socket, including when the UI source is damaged. They do not send management requests through the browser. Keep `POCKET_APP_HOME` consistent. Run `node dist/cli/main.js stop JOURNAL` before moving the folder or changing interpreters. Run `node dist/cli/main.js start JOURNAL --open` to reopen. A system restart ends the service. For foreground operation use `run` and leave the process running.

## Connect an existing script

The authoring agent can turn an existing command into a reusable UI. Supply one entry under `Scripts/`, validate its inputs and use JSON on stdin and stdout. First test the script directly in a disposable app folder. Next declare a `Mutation` and wire `@Run` to a button. After `apply`, use `node dist/cli/main.js script JOURNAL encode --file params.json --json` with the actual action ID and values. That command executes the entry once. Test the complete button workflow separately, including rejection, errors and persistence. See the [script contract](../skills/pocket-app/references/scripts.md) and the [Python video entry](../examples/health/Scripts/video.py).

Pi can bind an existing entry if you specify the path, inputs and result keys in your request. Its tools cannot create entry files, prepare interpreters or execute scripts. The provider sees the current UI and any paths declared there. The adapter omits script bodies. Browser approval is a local decision.

## Machine-readable output

`--json` prints one object on stdout for each command, including the startup URL of a long-running server. Exit code 0 means success. A failed `check` on an existing app exits 2 and includes `errors`, `warnings`, `statements`, `scripts`, `fields` and a `revision`. Other command failures exit 1. SQL statements and diagnostics can contain private literals. Keep logs local.

```json
{
  "code": "SQL_UNKNOWN_COLUMN",
  "statement": "measurements",
  "line": 8,
  "message": "no such column: photo_path"
}
```

Correct the field name or submit the missing additive migration. [Troubleshooting](../skills/pocket-app/references/troubleshooting.md) lists other common diagnostics.

## JavaScript

From the built project, import the module directly. For an installed npm tarball the same exports are available from `pocket-app`. No TypeScript compiler is needed to run a packaged app.

```js
import { create, check, startServer } from './dist/runtime/index.js'

const app = create('./journal', 'health', { sampleData: false })
const report = check(app.root)
if (!report.ok) throw Error(JSON.stringify(report.errors))
const server = await startServer({ dir: app.root })
console.log(server.url)
process.once('SIGINT', () => server.close())
```

To integrate another streaming model, supply `complete(system, prompt, onText, signal)` to `startServer({studio:true, complete})`. Stream text deltas into `onText` and return `{input, output}` token counts. The model response has two sections. Leave the first empty for a UI-only change.

```text
===SQL===
CREATE TABLE IF NOT EXISTS measurements(id INTEGER PRIMARY KEY, day TEXT, weight REAL);
===UI===
root = App([Table(log.rows)])
log = Query("SELECT day AS 日期, weight AS 体重 FROM measurements ORDER BY id DESC", {}, {rows:[]})
```

The server previews the UI portion, validates the final pair, and permits one repair for a validation failure. The `complete` callback is trusted local code. Grant it only the capabilities the integration needs.

For a custom adapter, optional arguments five and six report transport retry and resume. Argument seven is a `TurnContext` with `request`, `source`, `tables` and `onTool`. Emit a `ToolEvent` with a stable per-attempt `id`, `name`, `type: "tool"` and one of the phases `preparing`, `running`, `success` or `error`. Redact `input` and `output` before sending them as strings. Supply `durationMs` when known. Only report operations that actually ran. The SDK integration excludes raw messages, credentials and internal reasoning. Pass `assistant: {name, greeting, prompt}` alongside `complete` to label your adapter and prefill a first request.
