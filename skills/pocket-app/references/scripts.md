# Run a trusted local script from a button

Use this for file processing or an operation the user's agent already runs locally. Keep ordinary reads and writes in SQL. The agent owns the interpreter, dependencies and smoke test. The runtime supplies a working directory and a JSON channel.

## Minimal working example

Run `pocket-app init Labels`. In an existing app create `Scripts/` if missing. Write `Labels/Scripts/label.mjs` with this content.

```js
import { readFileSync } from 'node:fs'

const { title } = JSON.parse(readFileSync(0, 'utf8'))
if (typeof title !== 'string' || !title.trim()) {
  console.error('Enter a title.')
  process.exit(1)
}
console.log(JSON.stringify({ label: title.trim().toUpperCase() }))
```

Create a UTF-8 file named `params.json` next to the app folder.

```json
{"title":" Moon mail "}
```

From inside `Labels`, first run the script independently. On POSIX run `node Scripts/label.mjs < ../params.json`. In PowerShell run `Get-Content -Raw -Encoding UTF8 ../params.json | node Scripts/label.mjs`. Verify that stdout contains one object with `"label":"MOON MAIL"`. Test rejected input as well.

Save this whole program as `draft.oui` next to `Labels`.

```oui
root = App([field, runButton, result], "Label maker")
$title = ""
field = Input("Title", $title)
runButton = Button("Make label", Action([@Run(makeLabel)]))
result = makeLabel.status == "success" ? Text(makeLabel.data.label, "success") : null
makeLabel = Mutation("Scripts/label.mjs", {title:$title})
```

Return to the parent directory and run these commands.

```sh
pocket-app apply Labels --source draft.oui
pocket-app check Labels --json
pocket-app script Labels makeLabel --file params.json --json
pocket-app run Labels --open
```

The `script` command is explicit permission to run the named action once. It prints `{"ok":true,"data":{"label":"MOON MAIL"}}` and skips all other UI steps. Use `--file -` to read JSON on stdin. Omitting `--file` sends `{}`. In the browser enter a title, click **Make label**, inspect the source and approve only if you trust the app, entry, interpreter and dependencies. Verify the resulting text. The CLI test does not grant browser permission.

## Contract

- Use a literal path to one regular UTF-8 entry directly under `Scripts/`, up to 128 KiB. Supported suffixes are `.mjs`, `.cjs`, `.js` and `.py`. Prefer `.mjs` for ES modules. No links, subdirectories, command strings, flags or dynamic paths in the declaration. Separate actions sharing an entry must declare the same parameter names.
- A top-level `Mutation` and an explicit `@Run(actionId)` trigger the entry. Use `Query` for SQL reads. Validation, inspection, streamed previews and opening the app do not run the script.
- The runtime starts Node with its own executable. For Python use an absolute `POCKET_PYTHON` path or supply Python on the host PATH. Configure it before launching Studio. Libraries and virtual environments stay under agent control. The child receives a small set of path, home, temporary, locale and Python settings. Do not rely on arbitrary environment variables.
- Working directory is the app root. Stdin is one UTF-8 JSON object with the exact declared keys, at most 128 KiB including the newline. Validate types, sizes and allowed paths inside the script. Number inputs are strings. Pass `asset/...` paths for files.
- On success exit zero and write one UTF-8 JSON object to stdout. Use stderr for diagnostics. Keep each stream within 1 MiB. On failure exit nonzero with a short, safe error on stderr. The server allows one script at a time per app with a 30 second process timeout.
- Use `actionId.status == "success"` before reading `actionId.data.field`. For durable results, follow the script with an SQL mutation referencing those fields and refresh the affected queries, e.g. `Action([@Run(crop), @Run(save), @Run(history)])`. A failed step stops later actions. File writes, script effects and SQL commits are independent. Check existing outputs before retrying.

## Trust and portability

The script runs with the user's OS permissions. Review imported modules and any tools it launches. The browser remembers approval for the current server, app, revision, interpreter path and entry contents. Changing dependencies alone can change behavior without another prompt. Avoid modifying a live app's scripts or dependencies during execution. Keep secrets out of source and diagnostics. Only run code the user trusts.

Write outputs to new names and keep originals intact. For image previews return a path like `asset/unique.jpg` and use `Image(crop.data.path, "Export")`. A complete folder includes script source. The template command copies declared entry files only. Provide a separate dependency and setup note when a script imports helpers or needs additional software.
