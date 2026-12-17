# Contributing to PocketApp

Start with one user action and the persistent result it should produce. A small reproducer made of `app.oui`, setup SQL and synthetic sample values makes a useful issue.

## Work locally

Use Node.js 24.14 or later. Install npm dependencies from the lockfile. If your machine already has a supported browser, the test helper can find it. Otherwise install Chromium with Playwright.

```sh
npm ci
npx playwright install chromium
npm run verify
```

`npm run verify` checks formatting and fixture hashes, builds TypeScript, bundles the server dependencies and browser, runs the local tests and then the browser workflows. Use `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to select a browser executable. Tests use a local provider fixture. For the crop and travel print integrations, use Python 3.10+, Pillow 10.1+ and a Chinese font and run `npm run test:photo`. Set `POCKET_PYTHON` to the absolute interpreter path when needed.

## Design rules

- Keep a closed app portable with `app.oui`, `app.sqlite`, `asset/` and optional `Scripts/`. Put development files, virtual environments, session secrets and recovery copies outside it.
- Keep the runtime generic. A feature specific to one app belongs in its UI, SQL or local script. Test each new script with a valid and rejected input. Do not add business-specific endpoints.
- Follow the [dependency table](docs/architecture.md). Import directly from the owning module. The public npm entry is for consumers. The architecture test checks the production import graph, including dynamic imports.
- Preserve parameter binding, statement authorization, revision checks and the isolation of uncommitted drafts. A new browser endpoint needs a test for its permissions.
- A component change should update its schema, renderer, skill reference, optional Pi instructions and a real browser test.
- A regression test should fail for a known reason on the previous implementation. Use two distinguishable records when checking selection and upload associations. Check the actual SQLite values and file bytes where applicable.
- Keep paid runs explicit. Document any catalog or scorer change separately from improvements to generation quality.

Before a pull request, format touched files with Prettier, run the relevant tests, review the diff for private data and describe exactly what was verified. Include a screenshot for visual changes. Follow [the security guide](SECURITY.md) for vulnerability reports.
