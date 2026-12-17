#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { install } from './install.js'
import { service } from './service.js'
import { create, examples } from '../runtime/templates.js'
import { check, checkSource, validated } from '../runtime/check.js'
import { startServer } from '../server/index.js'
import { AppError, describe, required } from '../runtime/errors.js'
import { openApp, inspectStore, readSource, withStore } from '../runtime/files.js'
import { applyChange, exportTemplate } from '../runtime/change.js'
import { currentRevision } from '../runtime/revision.js'
import { saveSnapshot, listHistory } from '../runtime/history.js'
import { prepareScript, runScript } from '../runner/local.js'

const help = `PocketApp · local OpenUI apps for coding agents

  pocket-app init <dir> [--example ${examples.join('|')}] [--lang zh|en] [--empty]
  pocket-app check <dir> [--json]
  pocket-app inspect <dir> [--json]
  pocket-app sql <dir> --file <schema.sql|-> [--json]
  pocket-app script <dir> <action-id> [--file <params.json|->] [--json]
  pocket-app apply <dir> --source <draft.oui> [--file <additions.sql>] [--revision <hash>]
  pocket-app run <dir> [--port <n>] [--open] [--lang zh|en]
  pocket-app start <dir> [--port <n>] [--open] [--json]
  pocket-app status <dir> [--json]
  pocket-app stop <dir> [--json]
  pocket-app studio [dir] [--workspace <apps-dir>] [--port <n>] [--open] [--lang zh|en]
  pocket-app template <dir> <new-dir>
  pocket-app history <dir>
  pocket-app skill <codex|claude> [project-dir]

Check before opening an app. Apply validates both files before publishing.
Start opens a background app service. Run stays in the foreground.
SQL runs a trusted local setup script in a transaction. Use - to read stdin.
Script runs a declared local program with your permissions. Review it first.
Use --json for structured diagnostics. Exit codes: 0 success, 1 failure, 2 invalid app.`

function browser(url: string) {
  const [command, args]: [string, string[]] =
    process.platform === 'win32'
      ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]]
  const env = { ...process.env }
  delete env.OPENAI_API_KEY
  const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true, env })
  child.on('error', () => console.error('Open ' + url + ' in your browser.'))
  child.unref()
}
function file(path: string) {
  return readFileSync(path === '-' ? 0 : path, 'utf8').replace(/^\uFEFF/, '')
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      json: { type: 'boolean' },
      example: { type: 'string' },
      lang: { type: 'string' },
      empty: { type: 'boolean' },
      source: { type: 'string' },
      file: { type: 'string' },
      port: { type: 'string' },
      workspace: { type: 'string' },
      open: { type: 'boolean' },
      revision: { type: 'string' },
    },
  })
  const [cmd, target, destination] = positionals
  if (values.lang && !['zh', 'en'].includes(values.lang))
    throw new AppError('USAGE', 'Choose --lang zh or --lang en.')
  if (values.version)
    return console.log(
      JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version,
    )
  if (values.help || !cmd) return console.log(help)
  const out = (data: unknown, plain?: string) =>
    console.log(values.json ? JSON.stringify(data) : (plain ?? JSON.stringify(data, null, 2)))
  if (positionals.length > (['template', 'skill', 'script'].includes(cmd) ? 3 : 2))
    throw new AppError('USAGE', 'Unexpected argument. Run pocket-app --help.')
  if (cmd === 'skill') {
    const path = install(required(target, 'agent name'), destination || '.')
    return out({ ok: true, path }, 'Installed project skill at ' + path)
  }
  if (cmd === 'run' || cmd === 'studio' || cmd === 'start' || cmd === 'status' || cmd === 'stop') {
    const port = Number(values.port ?? 0)
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new AppError('USAGE', 'Invalid port.')
    if (cmd === 'start' || cmd === 'status' || cmd === 'stop') {
      const state = await service(cmd, required(target, 'app folder'), port)
      out(state, state.url ?? 'Stopped')
      if (cmd === 'start' && values.open && state.url) browser(state.url)
      return
    }
    const dir = cmd === 'run' ? required(target, 'app folder') : target
    const running = await startServer({ dir, studio: cmd === 'studio', port, workspace: values.workspace })
    const url = running.url + (values.lang ? '?lang=' + values.lang : '')
    out({ ok: true, url }, 'PocketApp ' + cmd + ' · ' + url)
    if (values.open) browser(url)
    for (const signal of ['SIGINT', 'SIGTERM'])
      process.once(signal, () => {
        void running.close()
      })
    return
  }
  if (!['init', 'check', 'inspect', 'sql', 'apply', 'template', 'history', 'script'].includes(cmd))
    throw new AppError('USAGE', 'Unknown command. Run pocket-app --help.')
  const dir = required(target, 'app folder')
  if (cmd === 'init') {
    const app = create(dir, values.example, {
      locale: values.lang === 'en' ? 'en' : 'zh',
      sampleData: !values.empty,
    })
    return out({ ok: true, dir: app.root }, 'Created ' + app.root)
  }
  if (cmd === 'check') {
    const result = check(dir)
    out(
      result,
      [
        result.ok
          ? 'Valid · ' +
            result.statements.length +
            ' SQL statements · ' +
            result.scripts.length +
            (result.scripts.length === 1 ? ' script' : ' scripts')
          : 'Invalid',
        ...[...result.errors, ...result.warnings].map(
          e => (e.line ? 'Line ' + e.line + ' · ' : '') + e.code + ' · ' + e.message,
        ),
      ].join('\n'),
    )
    if (!result.ok) process.exitCode = 2
    return
  }
  if (cmd === 'history') return out({ ok: true, ...listHistory(dir) })
  const app = openApp(dir)
  if (cmd === 'script') {
    const id = required(destination, 'action ID')
    const action = validated(check(dir)).scripts.find(s => s.id === id)
    if (!action) throw new AppError('UNKNOWN_SCRIPT', 'Choose a declared script action ID.')
    const input = values.file ? JSON.parse(file(values.file)) : {}
    const data = await runScript(prepareScript(app, action, input))
    return out({ ok: true, data })
  }
  if (cmd === 'inspect')
    return out(
      inspectStore(app.db, db => {
        const { revision, scripts } = checkSource(readSource(app), db, app)
        return { ok: true, revision, tables: db.schema({ includeViews: true }), scripts }
      }),
    )
  if (cmd === 'template') {
    const dest = required(destination, 'new folder')
    exportTemplate(app, dest)
    return out(
      { ok: true, dir: resolve(dest) },
      'Empty template saved to ' +
        resolve(dest) +
        '. Review app.oui and Scripts/ for private content before sharing.',
    )
  }
  if (cmd === 'apply') {
    const source = file(required(values.source, '--source <draft.oui>'))
    const { check: report, saved } = await applyChange(
      app,
      values.revision || currentRevision(app),
      source,
      values.file ? file(values.file) : '',
    )
    return out({ ...report, saved }, 'Saved ' + app.source + '\nSnapshot ' + saved)
  }
  const sql = file(required(values.file, '--file <schema.sql|->'))
  const saved = await saveSnapshot(app)
  withStore(app.db, db => db.migrate(sql))
  out({ ok: true, saved }, 'Applied setup SQL. Snapshot ' + saved)
}

main().catch(error => {
  const diagnostic = { code: error instanceof AppError ? error.code : 'ERROR', message: describe(error) }
  if (process.argv.includes('--json')) console.log(JSON.stringify({ ok: false, errors: [diagnostic] }))
  else console.error(diagnostic.code + ' · ' + diagnostic.message)
  process.exitCode = 1
})
