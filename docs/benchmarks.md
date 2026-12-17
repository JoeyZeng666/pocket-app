# PocketApp generation benchmark

The suite measures whether a generated app can complete a user workflow. The catalog contains 30 English requests with synthetic inputs. The generator sees only the relevant prompt, while a Playwright page performs the acceptance steps against the standalone app. Each case earns one pass only if all its checks succeed.

| Level | Development (20 total) | Holdout (10 total) | What must work |
| --- | --- | --- | --- |
| 1 | Shelf, kit, contacts, ideas | Queue, nursery | Add two records, edit one, delete one, reopen and check saved values |
| 2 | Trails, tickets, auction, schedule | Labels, ranking | Apply live filters, check order and restore the list |
| 3 | Mileage, scores, orders, peak | Loans, routes | Group by period or category, compute totals or extrema, or associate linked records |
| 4 | Gallery, proofs, receipts, albums | Manuals, permits | Upload two distinct files, edit one item, recover the correct bytes and reference for each |
| 5 | Archive, lookup, rating, transfer | Remove, sort | Change an existing app while preserving prior data and creation behavior |

## Run and compare

From a built checkout with Node and Chromium, start with the catalog. Generation requires an explicit `--run`, an OpenAI-compatible Chat Completions base URL, an API key and a model ID in the environment. Use `OPENAI_BASE_URL`, `OPENAI_API_KEY` and `OPENAI_MODEL`. The commands below use distinct run directories.

```sh
node benchmarks/run.mjs --list
node benchmarks/run.mjs --run --split dev --name experiment
node benchmarks/run.mjs --run --repeat 3 --jobs 3 --name release-candidate
node benchmarks/summarize.mjs release-candidate
```

The complete evaluation contains 90 workflows. Six tasks are two-turn edits, so budget for 108 model calls before corrections and transport retries. There is a 150 second deadline per generation turn and an 8,192 token output limit. The runner does not send the acceptance steps to the generator. A workflow can pass on its first drafts or after up to one validation repair per turn. Browser failures do not trigger a repair. Each generation uses an independent app and browser context.

The release gate requires at least 77/90 first passes, at least 86/90 after corrections and at least two passes per task. A provider outage still counts against the total. The current Pi adapter can wait 3 and 10 seconds after a transient provider error before any output. These transport retries are separate from validation repairs. The server never retries a partial stream.

Local reports under `benchmarks/runs` can include SQL, error details, generated programs, snapshots and screenshots. Keep them private. The summary command creates a smaller file in `benchmarks/reports`. Review the model ID before sharing it. Each letter in a case's result represents one repetition.

| Code | Result |
|---|---|
| P | Passed with no validation repair |
| R | Passed with at least one repair |
| B | Browser or persistence check failed |
| N | Provider or network failure |
| G | Other generation failure |
| I | Setup or harness failure |

Reported token totals come from completed generation calls. Failed responses may have additional billed usage. The first-preview measurement starts at the first prompt and ends at the first UI delta, before the browser paints. For two-turn cases this metric covers the first turn. Elapsed time covers the whole workflow including browser actions. [Local verification](testing.md) runs without a model.

Run `node --test tests/benchmark/score.test.mjs` from the project root to check the catalog and scorer locally. The browser fixture uses local Chromium, Chrome or Edge. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` for another installation. If no executable is found, the fixture explicitly skips. The test routes all page traffic locally and uses disposable SQLite data. These tests establish scorer behavior and never count as generation scores.

Use the project's benchmark runner for generation. Keep each case in a fresh app directory and browser context. Call `listTasks()` synchronously and pass only `prompt` to the generator. For level 5, first generate from `basePrompt`, open that app and await `prepareBase(page, task, appDir)`. Have the agent modify the same app using `prompt`, preserving the database and assets. Reopen the resulting app. For every level, await `score(page, task, appDir)` on the standalone page. A thrown error identifies the task, phase, step, inputs and first unmet expectation.

Tune on development cases. Freeze the model, skill, runner, task catalog, browser, token and time budgets, retries and sampling settings before evaluating holdout. Restrict agent file access to the app and intended resources to avoid leaking the answer steps. The holdout is a public evaluation convention. Its inputs are reproducible and visible in this repository.

Compare identical IDs at the same revision. Report passes over all attempted tasks by split and level, plus paired gains and regressions by ID. Keep failed base generations in the level 5 denominator. Show infrastructure errors and missing runs separately. Record repetitions, latency and cost when available. A single holdout case changes its level score by 50 percentage points, so report counts and avoid strong conclusions from a single run.

## Add or revise a case

Each `tasks/*.json` file contains an array. Give the case a unique stable `id`, integer `level`, `split` of `dev` or `holdout`, an English `prompt` and a `steps` array. Include `basePrompt` and `baseSteps` for level 5. Specify exact labels, input types, default filters, display formats and update behavior. Keep fixture values out of the prompt. Update the catalog test and counts if changing the split.

The scorer replaces each `#` in step values with a deterministic suffix derived from the ID, shared across both phases. For example, `["submit","Add",{"Book":"Amber #","number:Pages":"163"}]` fills the named controls and presses Add. All input values are strings. Use one step per line and include a positive UI assertion before reloading after a write.

| Operation | Arguments after operation name |
| --- | --- |
| `fill` | Field object. Keys are labels for text or `type:Label` for other inputs, selects and files |
| `click`, `submit` | Exact button label. For submit, append a field object |
| `pick` | Clickable record title. Checks selected state |
| `view` | Array of visible names, optional absent names, optional `"ordered"` for relative order |
| `row` | Separate values required in the same table row |
| `summary` | Group key and numeric result in one unique two-cell row |
| `record`, `without` | Record title and separate value that must appear or be absent there |
| `reload` | No arguments. Follow with fresh UI assertions |
| `db` | Required scalar values and optional forbidden values across SQLite user tables |
| `asset` | Record title, extension and variant. Upload `pngA`, `pngB`, `txtA` or `txtB` with a file field first |

Use at least two distinguishable records to detect accidental bulk changes. Verify both live updates and persistence. Include an explicit database check in both phases and check asset bytes, references and display after reload for file workflows.

## Diagnose failures

| Category | Evidence to inspect |
| --- | --- |
| Infrastructure | Browser startup, provider availability, timeout, missing workspace or local server |
| Generation | Missing app, invalid language, schema setup or render error |
| Interaction | Incorrect accessible label, control type, missing option or record selection |
| Behavior | Wrong item changed, wrong filter order, stale totals or incorrect associations |
| Persistence | UI diverges after reload, SQLite data missing or stale, lost base records |
| Assets | Missing bytes, wrong file association, broken thumbnail or missing saved path |
| Harness | Renderer markup changed, ambiguous prompt or incorrect expectation |

The scorer assumes the standard Records, Table and form markup. It checks exact labels and plain visible values. Alternate formatting can fail even when a human understands it. Database checks scan scalar cells in small local tables without assuming names or joins. They cannot prove a particular schema or rule out coincidental matches, and serialized or transformed values can fail. UI checks provide association and ordering evidence. The suite samples finite workflows and does not assess aesthetics, security, concurrency, accessibility compliance or arbitrary inputs.
