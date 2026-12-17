# What counts as a working app

An app earns a pass when its actual controls perform the requested operation, the visible data is correct, and the saved data survives reopening. A parsed program or a screenshot alone earns no generation score.

## Run the local suite

```sh
npm ci
npx playwright install chromium
npm run verify
```

The default suite uses temporary folders and synthetic fixtures. It runs without an API key. It includes a loopback Chat Completions endpoint to exercise the real Pi SDK. The benchmark scorer has its own positive and negative tests.

| Coverage | Required behavior |
|---|---|
| Runtime and storage | Bind by exact name, reject undeclared SQL, diagnose invalid views and fields, roll back failed writes, cap large results, enforce a query deadline and recover the worker. |
| Isolation and changes | Interleave writes to two copies with identical source. Make attachments and revisions independent. Keep an edit that arrived during generation. Reject stale application revisions. |
| CLI, skill and documentation | Exercise commands and JSON errors, install the Codex and Claude Code layouts into empty projects, execute their bundled CLIs and execute the README example and check documentation links. |
| 40 app workflows | Four per app across expenses, tasks, gallery, contacts, inventory, reading, job applications, habits, notes and CRM. Use a real browser and database. |
| 15 dedicated ledger cases | Check cents, duplicate titles, deletion, same-name receipts, leap day, daily chart, filters, category totals, Unicode, double clicks, budget upgrades, overspending, restarts and independent copies. |
| Starter apps | Check eight Chinese and English templates with and without sample data. Switch apps in a narrow viewport, retain edits and open script source without executing it. |
| Studio | Exercise streaming with disabled draft actions, cancellation, source conflicts, provider setup and removal, uploads, database inspection, a 360 px viewport and standalone launch. |
| Saved model outputs | Replay the English and Chinese receipt programs and a separate correction of an ambiguous form. Use the same runtime and browser actions as a live app. |
| Chat | Show tool preparation, execution, results and errors from the SDK. Stream SQL and UI separately, inspect a previous attempt, show validation and repair, preserve readable scroll positions, stop a draft and reject hidden reasoning content. |
| Script actions | Reject paths outside Scripts/, automatic queries, malformed JSON, extra parameters, changed grants and duplicate bindings with incompatible keys. Check first approval, cancel, Unicode data, failure, SQL follow-up and reload. |
| Architecture | Type-check strict TypeScript, detect cycles, orphan modules, disallowed imports and Node built-ins in browser code. |
| Recovery | Reject an old revision after a database replacement or schema edit, preserve existing WAL mode on inspection and find snapshots even if the app is damaged. |

## Image workflows

Run `npm run test:photo` after the build. Use Python 3.10+, Pillow 10.1+ and a Chinese font such as Noto Sans CJK. Set `POCKET_PYTHON` to an absolute interpreter path if needed. In CI, the [Python setup step](https://github.com/actions/setup-python/blob/v6/action.yml) selects the interpreter. The test copies a checksum-verified [Noto Sans SC](https://github.com/notofonts/noto-cjk/tree/main/Sans/SubsetOTF/SC) file from `POCKET_TEST_FONT` into its temporary app so Pillow can [load a font file](https://pillow.readthedocs.io/en/stable/reference/ImageFont.html#PIL.ImageFont.truetype) without a system install. The [photo studio](demos/photo-studio/README.md) test checks five aspect ratios and compares exported bytes after a reload. The [travel test](demos/travel/README.md) adds a fourth photo, checks the SQLite total and prints two versions with different privacy settings. Both tests preserve the original files.

## Model evaluation

The [benchmark](../benchmarks/README.md) contains 30 generation tasks. Run `npm run benchmark -- --list` to review them. `npm run test:live` previews the two-turn receipt scenario. Only add `--run` if you intend to call a configured provider. It may charge for requests. Keep generated apps, reports and logs private.

## Refresh demo images

After a build, run `npm run docs:media -- travel`, `npm run docs:media -- photo-studio` or `npm run docs:media -- cat-festival` with FFmpeg and Chromium installed. These commands update the images in `docs/media/` from the browser workflows using synthetic fixtures. Review media before committing.
