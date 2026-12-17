# What counts as a working app

An app earns a pass when its actual controls perform the requested operation, the visible data is correct, and the saved data survives reopening. A parsed program or a screenshot alone earns no generation score.

## Run the local suite

```sh
npm ci
npx playwright install chromium
npm run verify
```

The default suite uses temporary folders and synthetic fixtures. It runs without an API key. It includes a loopback Chat Completions endpoint to exercise the real Pi SDK. The benchmark scorer has its own positive and negative tests.

## Acceptance

- CLI tests launch detached services from independent processes, race concurrent starts, check loopback isolation and stop services after source damage. An occupied port must fail without disturbing the existing listener.
- Storage and runtime tests exercise named parameters, schema migrations, rollback, stale revisions, file isolation, script approval, timeout recovery and HTTP byte ranges.
- Studio starts without selecting a folder. Browser tests cover the first prompt, local example, live preview, cancellation, editing, tool activity and an independent standalone session.
- The health workflow records dates out of order, compares uploaded bytes, edits a single record, generates a schedule, checks off one session and parses the calendar download. The reference tests use separate synthetic fixtures for persistence and regression coverage.
- The [generation benchmark](benchmarks.md) evaluates 30 tasks separately. Review them with `npm run benchmark -- --list`. Live calls require explicit `--run` and may incur charges.

## Video integration

After the build, install Python 3.10+ and run

```sh
python -m pip install "Pillow>=10.1" imageio-ffmpeg
npm run test:video
```

Set `POCKET_PYTHON` to the absolute interpreter path when needed. The test uses the real browser approval dialog, script runner, MP4 file, database and HTTP endpoint. The test decodes the complete MP4 and compares each slide to the corresponding original in chronological order. The three journal photos are synthetic. No personal health data or calendar account is needed.
