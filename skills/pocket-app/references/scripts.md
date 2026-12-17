# Run a trusted local script from a button

Use this for file processing or an operation the user's agent already runs locally. Keep ordinary reads and writes in SQL. The agent owns the interpreter, dependencies and smoke test. The runtime supplies a working directory and a JSON channel.

## The health journal

In a disposable directory run `pocket-app init TEST_DIR --example health` to install the example with synthetic photos. Read `TEST_DIR/Scripts/video.py`. Prepare a Python 3.10+ interpreter with `python -m pip install "Pillow>=10.1" imageio-ffmpeg`. Use `POCKET_PYTHON` if the interpreter is outside PATH.

Save this as UTF-8 `params.json` next to TEST_DIR.

```json
{"frames":[{"day":"2026-10-01","weight":62.8,"photo":"asset/track.jpg"},{"day":"2026-10-08","weight":62.4,"photo":"asset/park.jpg"}]}
```

From inside TEST_DIR run `python Scripts/video.py < ../params.json` on POSIX, or `Get-Content -Raw -Encoding UTF8 ../params.json | python Scripts/video.py` on PowerShell. Verify the returned `path` is a playable MP4 inside `asset/`, `photos` equals 2 and both originals are intact. Check that an empty list is rejected.

The matching declarations from `app.oui` are

```oui
slides = Query("SELECT day,weight,photo FROM measurements WHERE photo IS NOT NULL ORDER BY day,id", {}, {rows:[]})
encode = Mutation("Scripts/video.py", {frames:slides.rows})
saveMovie = Mutation("INSERT INTO videos(path,photos) VALUES(:path,:photos)",{path:encode.data.path,photos:encode.data.photos})
render = Button("生成变化视频",Action([@Run(encode), @Run(saveMovie), @Run(latest)]))
```

From the parent directory run `pocket-app check TEST_DIR --json` followed by `pocket-app script TEST_DIR encode --file params.json --json`. The script command runs only the declared entry once. It returns an object with `ok` and `data`. Use `--file -` for stdin or omit the option to send `{}`. This test does not grant browser approval or execute `saveMovie`. Next test the button in Chrome. Inspect the source before approving it. Verify the video row and download after reload.

## Contract

- Use a literal path to one regular UTF-8 entry directly under `Scripts/`, up to 128 KiB. Supported suffixes are `.mjs`, `.cjs`, `.js` and `.py`. Prefer `.mjs` for ES modules. No links, subdirectories, command strings, flags or dynamic paths in the declaration. Separate actions sharing an entry must declare the same parameter names.
- A top-level `Mutation` and an explicit `@Run(actionId)` trigger the entry. Use `Query` for SQL reads. Validation, inspection, streamed previews and opening the app do not run the script.
- The runtime starts Node with its own executable. For Python use an absolute `POCKET_PYTHON` path or supply Python on the host PATH. Configure it before starting the app or Studio. Libraries and virtual environments stay under agent control. The child receives a small set of path, home, temporary, locale and Python settings. Do not rely on arbitrary environment variables.
- Working directory is the app root. Stdin is one UTF-8 JSON object with the exact declared keys, at most 128 KiB including the newline. Validate types, sizes and allowed paths inside the script. Number inputs are strings. Pass `asset/...` paths for files.
- On success exit zero and write one UTF-8 JSON object to stdout. Use stderr for diagnostics. Keep each stream within 1 MiB. On failure exit nonzero with a short, safe error on stderr. The server allows one script at a time per app with a 30 second process timeout.
- Use `actionId.status == "success"` before reading `actionId.data.field`. For durable results, follow the script with an SQL mutation referencing those fields and refresh the affected queries, e.g. `Action([@Run(encode), @Run(saveMovie), @Run(latest)])`. A failed step stops later actions. File writes, script effects and SQL commits are independent. Check existing outputs before retrying.

## Trust and portability

The script runs with the user's OS permissions. Review imported modules and any tools it launches. The browser remembers approval for the current server, app, revision, interpreter path and entry contents. Changing dependencies alone can change behavior without another prompt. Avoid modifying a live app's scripts or dependencies during execution. Keep secrets out of source and diagnostics. Only run code the user trusts.

Write outputs to new names and keep originals intact. Use `Video(encode.data.path, "体重变化视频")` for a temporary local preview or read the saved path from a query. A complete folder includes script source. The template command copies declared entry files only. Provide a separate dependency and setup note when a script imports helpers or needs additional software.
