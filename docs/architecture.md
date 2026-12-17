# Runtime architecture

A PocketApp contains a UTF-8 OpenUI Lang program named `app.oui`, one SQLite database named `app.sqlite`, a flat `asset/` directory and optional `Scripts/`. The upstream [language specification](https://github.com/thesysdev/openui/blob/main/spec/language.md) includes Query, Mutation, actions and state. PocketApp supplies a component library and binds literal tool names to SQL statements or trusted script entries.

```text
agent draft ──┐
              ├── validate on a private backup ── apply ── app.oui + app.sqlite
Pi stream ────┘                 │
     └── inert preview          └── errors go back to the author

browser ── revision, action ID, arguments ─┬─ prepared SQL ── SQLite worker
   │                                      └─ script review ── Node / Python
   └────── upload ── asset/ ── relative path ── bound argument
```

## Module boundaries

One package ships a CLI, a JS API and the browser build. Internally the source is divided by responsibility. The right column lists allowed runtime dependencies under `packages/`. Type-only references carry event and API contracts across the browser boundary.

| Directory | Responsibility | May import |
|---|---|---|
| `runtime` | Folder identity, history, assets, parser, SQL policy, validation, database transactions and script declarations | None of the other layers |
| `ui` | Component schema, controls, charts, image handling and styles | None of the other layers |
| `runner` | Resolve an interpreter, send JSON to a child process and validate its response | runtime |
| `studio` | Pi adapter, prompts, stream framing, validation and repair loop | runtime |
| `server` | Loopback HTTP, Studio routes, dispatch and script approvals | runtime, runner, studio |
| `web` | Browser transport, renderer, authoring panes and chat | ui |
| `cli` | Commands, launch and skill installation | runtime, server, runner |

`runtime/index.ts` is the public npm entry. It re-exports selected APIs across layers. Internal code imports the owning module directly. `tests/architecture/layers.test.mjs` checks boundaries, import cycles, browser imports and reachability from the CLI, API, browser and worker. TypeScript rejects unused locals and parameters. The build writes the component schema once so the server parser can run without React.

The build uses esbuild's normal resolver first. When a coding agent can read its workspace but cannot list a parent folder, `scripts/bundle.mjs` retries with [an import resolver](https://esbuild.github.io/plugins/#on-resolve) that uses the local dependency tree. Both paths bundle the same entry points and check the emitted imports and third-party licenses. Other build errors remain visible.

## Handing over a local app

`cli/service.ts` owns `start`, `status` and `stop`. The launcher waits for the background process to bind both the loopback web server and the local control pipe. It then checks the pipe from the parent process before returning the app URL. A canonical folder path and PocketApp home identify the service. On Windows the control channel is a named pipe. On Unix it uses a socket under a private per-user directory. The browser has no shutdown endpoint. No PID or service files go in the app.

`run` keeps the same standalone web server in the foreground. `studio` adds the editing endpoints and the optional chat adapter.

## One operation

1. `runtime/program.ts` uses `@openuidev/lang-core` to extract declarations, actions, state references and view requirements. `runtime/check.ts` binds them to SQLite metadata or script entries, checks parameters and reports diagnostics. Validation prepares SQL without stepping it. It reads script text without importing or running it.
2. `web/tools.tsx` binds a literal tool name to an ID. A query evaluates on mount and reacts to its parameters. A mutation runs on an explicit action. Declarations with an identical tool share a binding. A script path may have only one set of parameter names.
3. `server/actions.ts` resolves the ID against the current app revision. A revision covers the source text, database file identity and SQLite schema version. Row edits keep it stable. The SQLite worker repeats the revision check at dispatch. The [SQLite authorizer](https://nodejs.org/api/sqlite.html#databasesetauthorizercallback) enforces separate read, write, additive schema and trusted migration policies.
4. Mutations execute inside individual transactions. The runtime buffers returned rows and enforces output limits before commit. A sequence of multiple mutations is not a single transaction. Follow a write with `@Run` for each affected query.
5. A file upload returns a relative name like `asset/…png`. The UI binds the path. A mutation stores it in a column chosen by the author. Upload and insert are separate operations, so cancelling a form can leave an unused file. A deleted record can share a file with another row. Cleanup remains explicit.
6. A `Mutation` pointing to `Scripts/name.py` or a Node entry uses the same `/api/execute` request. The server validates the entry, returns a review ticket with the source for an unapproved job and rechecks the ticket before starting it. The child receives stdin as JSON and returns a JSON object on stdout. The next action can read `action.data.path` or any returned field. Only a trusted script may run. Its effects have no transactional relationship with SQL. See the [script protocol](../skills/pocket-app/references/scripts.md).

## Edits and generation

The CLI writes a complete new source through `apply`. Studio can validate a manual source edit, or use the optional Pi SDK with a Chat Completions adapter. Pi receives the current program, table and view definitions and the current request. Each turn reads the saved files again. The sidebar conversation is transient. Pi has no shell or filesystem tools.

Studio streams newline-delimited JSON. `web/chat` groups events by turn and joins SQL and UI deltas into expandable files. Pi can look up the current table definitions and component schema through two read-only tools. The adapter projects SDK events onto small, redacted tool records keyed by call ID. It forwards authored text and excludes internal reasoning. Host operations display separately with timing measured at the server. If an endpoint explicitly rejects tools before any tool call or draft, the adapter can retry once without tools. A validation repair starts a separate draft.

The outer iframe becomes inert as soon as generation starts. A transparent overlay intercepts clicks and drops while chat and stop controls stay available. The renderer receives `isStreaming`, an empty tool map and a disabled upload function. Keeping it mounted lets OpenUI reuse results already loaded by the published app. Partial SQL and scripts cannot execute. The iframe receives the latest draft each animation frame and on a late startup. The overlay respects reduced-motion settings.

On completion, the runtime uses SQLite backup to create a temporary database, applies additive DDL, checks that a previously valid program still validates and checks the new source. A first draft may also receive feedback about stale lists or control types. Validation failures can trigger one model correction. A failed publication is surfaced directly. Cancellation during generation and provider failures leave the prior app available.

Publication checks the source revision and database file identity. Additive changes are repeated against the current live database. New rows written during generation remain in place. The source is swapped before committing DDL, with rollback and source restoration on a reported failure. A power loss can still interrupt the two-file transition. [Recovery instructions](../SECURITY.md) cover snapshots.

## Boundaries

| Area | Contract |
|---|---|
| Source | 256 KiB. One root program and 19 components in the [reference](../skills/pocket-app/references/components.md). |
| SQL | One statement per database operation. `:name` placeholders and bare object keys. Server limits of 8 seconds, 10,000 rows and 8 MiB per result. |
| Scripts | Direct Node.js or Python entries only. 128 KiB each for source and input, 1 MiB per output stream, 30 second timeout. One active script per app per server. |
| Assets | PNG, JPG, JPEG, GIF, WebP, MP4, PDF or UTF-8 TXT. Uploads up to 12 MiB. Local MP4 files up to 256 MiB support HTTP range requests. |
| Studio | Loopback, one workspace, 12,000 characters per generation request and a 180 second generation deadline. |
| Standalone | `run` disables Studio routes. Copy a closed folder for independent use. Multiple views can write to the same database. Reload for changes made from another tab. |
| Privacy | App data and snapshots are plain local files. The selected provider sees the model context. See [security](../SECURITY.md). |

The browser polls for source changes. The CLI, server and skill share the same runtime. There is no app-specific server layer.

## Opening Studio

Without an explicit app, Studio lists local folders but creates nothing until submission. `POST /api/start` reserves a new folder. The prompt stays out of filenames and URLs. An explicit directory or `?app=` opens that folder directly.

The only bundled example is [health](../examples/health/). The CLI builds a new SQLite file from `schema.sql` and can populate it from `seed.sql` and synthetic photos. The home screen starts the example without sample rows. It stages the script and streams the local SQL and OpenUI source into the same validator and publisher used by Pi. A changed prompt uses the configured provider. Script execution is separate from source publication.

`CalendarLink` uses local calendar times and a stable event ID for each row. It creates an [iCalendar](https://www.rfc-editor.org/rfc/rfc5545.html) download in the browser. It does not connect to a calendar service. `Video` plays MP4 files through the local asset route. Both components accept ordinary bindings from any app.
