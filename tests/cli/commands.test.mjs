import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync, spawn } from 'node:child_process'
import { writeFileSync, readFileSync, existsSync, readdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { once } from 'node:events'
import { temporary, fixture, valid } from '../util.mjs'
import { Store } from '../../dist/runtime/index.js'

const cli = 'dist/cli/main.js'
function exec(args, code = 0, stdin = '') {
  const result = spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    input: stdin,
    timeout: 15000,
    windowsHide: true,
  })
  assert.equal(result.status, code, [result.stdout, result.stderr, result.error].join(' '))
  return result.stdout.trim()
}
function json(args, code = 0, stdin = '') {
  return JSON.parse(exec([...args, '--json'], code, stdin))
}
test('help presents core agent commands', () => assert.match(exec(['--help']), /apply <dir>.*--source/))
test('version agrees with npm metadata', () =>
  assert.equal(exec(['--version']), JSON.parse(readFileSync('package.json')).version))
test('invalid command has structured diagnostics', () =>
  assert.equal(json(['bad'], 1).errors[0].code, 'USAGE'))
test('missing directory is an error', () => assert.equal(json(['check'], 1).ok, false))
test('init accepts spaces, CJK text and nested directories', t => {
  const path = join(temporary(t), '示例 one', '清单')
  const result = json(['init', path])
  assert.equal(result.dir, realpathSync(path))
  assert.deepEqual(readdirSync(path).sort(), ['Scripts', 'app.oui', 'app.sqlite', 'asset'])
})
test('init never overwrites an existing app', t => {
  const a = fixture(t)
  assert.equal(json(['init', a.root], 1).errors[0].code, 'EXISTS')
  assert.equal(readFileSync(a.source, 'utf8'), valid)
})
for (const name of ['expense', 'todo', 'gallery'])
  test('portable ' + name + ' example', t => {
    const path = join(temporary(t), name)
    assert.equal(json(['init', path, '--example', name]).ok, true)
    const result = json(['check', path])
    assert.equal(result.ok, true)
    assert.ok(result.statements.length >= 3)
    assert.ok(existsSync(join(path, 'asset')))
  })
test('unknown examples are not interpreted as paths', t => {
  const path = join(temporary(t), 'sample')
  assert.equal(json(['init', path, '--example', '../'], 1).ok, false)
  assert.ok(!existsSync(path))
})
test('invalid app returns exit 2 with the correct line', t => {
  const a = fixture(t)
  writeFileSync(a.source, valid.replace('id,title', 'id,titles'))
  const result = json(['check', a.root], 2)
  assert.equal(result.errors[0].line, 5)
  assert.equal(result.errors[0].code, 'SQL_UNKNOWN_COLUMN')
})
test('inspect lists tables, columns and a source revision, never rows', t => {
  const a = fixture(t),
    data = json(['inspect', a.root])
  assert.equal(data.tables[0].name, 'items')
  assert.deepEqual(
    data.tables[0].columns.map(c => c.name),
    ['id', 'title'],
  )
  assert.match(data.revision, /^[0-9a-f]{64}$/)
  assert.ok(!JSON.stringify(data).includes('First'))
})
test('SQL accepts UTF-8 via a file and saves a recovery snapshot', t => {
  const a = fixture(t),
    file = join(a.root, '..', 'schema.sql')
  writeFileSync(file, "\uFEFFINSERT INTO items(title) VALUES ('收据');")
  const result = json(['sql', a.root, '--file', file])
  assert.ok(existsSync(join(result.saved, 'app.sqlite')))
  const db = new Store(a.db)
  try {
    assert.equal(db.execute('query', 'SELECT * FROM items WHERE id = 2').rows[0].title, '收据')
  } finally {
    db.close()
  }
})
test('SQL accepts stdin', t => {
  const a = fixture(t)
  json(['sql', a.root, '--file', '-'], 0, 'CREATE TABLE log(id);')
  assert.equal(json(['inspect', a.root]).tables.length, 2)
})
test('failed setup transaction keeps previous data', t => {
  const a = fixture(t)
  json(['sql', a.root, '--file', '-'], 1, 'DELETE FROM items; CREATE TABLE broken(')
  const db = new Store(a.db)
  try {
    assert.equal(db.execute('query', 'SELECT * FROM items').rows[0].title, 'First')
  } finally {
    db.close()
  }
})
test('apply accepts additive DDL together with updated source', t => {
  const a = fixture(t),
    file = join(a.root, '..', 'step.sql')
  writeFileSync(file, 'ALTER TABLE items ADD COLUMN cost INTEGER;')
  const update = valid.replace('id,title', 'id,title,cost')
  assert.equal(json(['apply', a.root, '--file', file, '--source', '-'], 0, update).ok, true)
  assert.equal(readFileSync(a.source, 'utf8'), update)
})
test('apply rejects stale revision', t => {
  const a = fixture(t)
  assert.equal(
    json(['apply', a.root, '--source', '-', '--revision', 'stale'], 1, valid).errors[0].code,
    'CONFLICT',
  )
})
test('template creates reusable empty DB', t => {
  const a = fixture(t),
    dest = join(a.root, '..', 'share')
  assert.equal(json(['template', a.root, dest]).ok, true)
  assert.equal(json(['check', dest]).ok, true)
})
test('invalid port rejected', t =>
  assert.equal(json(['run', fixture(t).root, '--port', '65536'], 1).ok, false))
for (const cmd of ['run', 'studio'])
  test(cmd + ' hands agents a usable loopback URL', async t => {
    const a = fixture(t)
    const child = spawn(process.execPath, [cli, cmd, a.root, '--json'], { windowsHide: true })
    t.after(() => child.kill())
    const [data] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(12000) })
    const { url } = JSON.parse(data)
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/)
    const html = await (await fetch(url)).text()
    assert.ok(html.includes('data-mode="' + (cmd === 'run' ? 'app' : 'studio') + '"'))
  })
