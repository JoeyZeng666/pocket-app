import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { temporary } from '../util.mjs'
import { Store } from '../../dist/runtime/index.js'

const cli = resolve('dist/cli/main.js')
const readme = readFileSync('README.md', 'utf8').replaceAll('\r\n', '\n')
const fence = String.fromCharCode(96).repeat(3)

test('README notebook works with the published page, schema and commands', t => {
  const dir = temporary(t)
  const app = join(dir, 'apps/notebook')
  for (const [file, lang] of [
    ['draft.oui', 'oui'],
    ['schema.sql', 'sql'],
  ]) {
    const source = readme.split(fence + lang + '\n')[1].split(fence)[0]
    writeFileSync(join(dir, file), source)
  }
  const run = (...args) =>
    JSON.parse(execFileSync(process.execPath, [cli, ...args, '--json'], { cwd: dir, encoding: 'utf8' }))
  const commands = readme
    .split('\n')
    .filter(line => /^node dist\/cli\/main\.js (init|apply) apps\/notebook\b/.test(line))
  assert.equal(commands.length, 2)
  for (const command of commands) assert.ok(run(...command.split(' ').slice(2)).ok)
  const info = run('check', app)
  assert.deepEqual([...info.errors, ...info.warnings], [])
  const db = new Store(join(app, 'app.sqlite'))
  try {
    const insert = info.statements.find(s => s.id === 'add')
    const read = info.statements.find(s => s.id === 'notes')
    assert.equal(db.execute('mutation', insert.sql, { body: '  买铅笔  ' }).changes, 1)
    assert.deepEqual(Object.values(db.execute('query', read.sql).rows[0]), ['买铅笔'])
  } finally {
    db.close()
  }
})

test('README, agent guides and documentation link to existing local files', () => {
  const paths = ['README.md', 'AGENTS.md', 'SECURITY.md', 'CONTRIBUTING.md', 'benchmarks/README.md']
  for (const dir of ['docs', 'skills'])
    for (const file of readdirSync(dir, { recursive: true }))
      if (file.endsWith('.md')) paths.push(join(dir, file))
  for (const file of paths)
    for (const [, url] of readFileSync(file, 'utf8').matchAll(/\[[^\]\n]*\]\(([^ )]+)\)/g)) {
      if (/^(?:https?:|mailto:|#)/.test(url)) continue
      const target = resolve(dirname(file), decodeURIComponent(url.split('#')[0]))
      assert.ok(existsSync(target), file + ' links to ' + url)
    }
})
