# Working with PocketApp

## Build a local app

Read [the skill](skills/pocket-app/SKILL.md) and its [component reference](skills/pocket-app/references/components.md). Use the local CLI directly. Pi is only the optional Studio chat adapter. A CLI session needs no model key. Use Node.js 24.14+.

1. Run `npm ci` and `npm run build` from the repository root if the CLI has not been built. Run `node dist/cli/main.js --help` to see the commands. Use `--json` for structured results.
2. Use the requested destination. When creating a personal app without a specified location, ask where to save it before creating it. Keep the app outside temporary checkouts. Use `init` once. Read `app.oui` and run `inspect` before editing an existing app. Leave the bundled example unchanged.
3. Write UI and bound SQL in a draft outside the app. Submit the complete page and any additive DDL with `apply --revision`. Keep the user's current language and data. If the revision has changed, inspect again before merging.
4. For scripts, follow [the JSON contract](skills/pocket-app/references/scripts.md). Review the code and imports, prepare the environment and test with synthetic data in a disposable copy.
5. Run `check` and test with synthetic data in a disposable copy in headless Chrome. Stop the test service. For the real app run `start --json`, then `status --json` in a separate process. Verify the returned URL. Open only the standalone app and keep the reply short. Follow the skill’s handoff steps.

## Reproduce the health example in Chrome

For a disposable test, use an empty directory, here called `TEST_DIR`. From the built checkout run

```sh
node dist/cli/main.js init TEST_DIR --example health --empty
node dist/cli/main.js check TEST_DIR --json
node dist/cli/main.js start TEST_DIR --json
node dist/cli/main.js status TEST_DIR --json
```

Open the printed loopback URL in headless Chrome. The app runs without Studio. Use [the three synthetic photos](examples/health/asset/) on a test copy. Save measurements in reverse date order, reload, generate a training plan, mark one session done and download the calendar file. Verify the dates and count of events. Check that the video includes each saved photo in date order. The video entry needs Python 3.10+, Pillow 10.1+ and imageio-ffmpeg. Read [the script](examples/health/Scripts/video.py) before approving it. Stop the test service with `node dist/cli/main.js stop TEST_DIR` when done.

For automated browser checks, use Playwright from the checkout and launch the installed Chrome with `chromium.launch({channel:'chrome'})`. Keep credentials, browser profiles and recordings out of the app. The [agent guide](docs/agents.md) covers editing, installation and error handling.

## Change PocketApp itself

Read [the architecture](docs/architecture.md) and [contribution guide](CONTRIBUTING.md). Keep app-specific logic in the app. Run `npm run verify` for the build, module boundaries, SQLite and browser tests. Run `npm run test:video` for the local video workflow when relevant. Only start paid model calls with explicit user approval.

Keep credentials, app folders, recovery snapshots, provider responses and personal files out of commits.
