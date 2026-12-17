import test from 'node:test'
import assert from 'node:assert/strict'
import { syncBuiltinESMExports } from 'node:module'
import fs, {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fixture, serve, valid, temporary } from '../util.mjs'
import {
  Store,
  check,
  init,
  openApp,
  applyChange,
  currentRevision,
  generate,
  historyDir,
} from '../../dist/runtime/index.js'
import { listHistory } from '../../dist/runtime/history.js'

test('a journal disappearing after inspection does not make the app unreadable', t => {
  const app = fixture(t)
  const journal = app.db + '-journal'
  writeFileSync(journal, 'transient')
  const stat = fs.lstatSync
  const mock = t.mock.method(fs, 'lstatSync', (path, options) => {
    const observed = stat(path, options)
    if (path === journal && observed) fs.unlinkSync(journal)
    return observed
  })
  syncBuiltinESMExports()
  try {
    assert.deepEqual(openApp(app.root), app)
    assert.equal(existsSync(journal), false)
  } finally {
    mock.mock.restore()
    syncBuiltinESMExports()
  }
})

function replaceDb(app) {
  const path = join(app.root, 'new.sqlite')
  copyFileSync(app.db, path)
  renameSync(path, app.db)
}
function alter(app) {
  const db = new Store(app.db)
  try {
    db.evolve('ALTER TABLE items ADD COLUMN amount INTEGER')
  } finally {
    db.close()
  }
}
for (const [name, change] of [
  ['database replacement', replaceDb],
  ['external DDL', alter],
]) {
  test(
    name + ' rejects stale browser reads, writes and source edits, even when UI text is unchanged',
    async t => {
      const app = fixture(t)
      const { api, send } = await serve(t, app.root, { studio: true })
      const before = await api('api/current')
      change(app)
      const revision = currentRevision(app)
      assert.notEqual(before.revision, revision)
      assert.equal((await api('api/current')).revision, revision)
      assert.equal((await api('api/revision')).revision, revision)
      for (const [id, params] of [
        ['add', { title: 'Should not persist' }],
        ['list', {}],
      ])
        assert.equal((await send('api/execute', { id, params, revision: before.revision })).status, 409)
      assert.equal(
        (await send('api/source', { revision: before.revision, source: valid + '\n' })).status,
        409,
      )
      const { rows } = await api('api/execute', { id: 'list', params: {}, revision })
      assert.deepEqual(rows, [{ id: 1, title: 'First' }])
    },
  )
  test(name + ' during drafting aborts publication without a repair or a snapshot', async t => {
    const app = fixture(t)
    let calls = 0
    await assert.rejects(
      generate(
        app,
        currentRevision(app),
        'change',
        () => {},
        new AbortController().signal,
        async (_, __, emit) => {
          calls++
          change(app)
          emit('===SQL===\n===UI===\n' + valid.replace('Title', 'Changed'))
          return { input: 1, output: 1 }
        },
      ),
      e => e.code === 'CONFLICT',
    )
    assert.equal(calls, 1)
    assert.equal(readFileSync(app.source, 'utf8'), valid)
    assert.ok(!existsSync(historyDir(app)))
  })
}
test('schema publication reports the exact revision usable by the browser', async t => {
  const a = fixture(t),
    revision = currentRevision(a)
  const result = await applyChange(a, revision, valid, 'ALTER TABLE items ADD COLUMN status TEXT')
  assert.notEqual(result.check.revision, revision)
  assert.equal(result.check.revision, check(a.root).revision)
  assert.equal(result.check.revision, currentRevision(a))
})
test('checking and inspecting an existing WAL database preserves its journal mode', async t => {
  const a = fixture(t)
  const db = new DatabaseSync(a.db)
  db.exec('PRAGMA journal_mode=WAL')
  db.close()
  assert.equal(check(a.root).ok, true)
  const { api } = await serve(t, a.root, { studio: true })
  await api('api/schema')
  const { revision } = await api('api/current')
  assert.equal((await api('api/execute', { id: 'list', params: {}, revision })).rows.length, 1)
  const after = new DatabaseSync(a.db, { readOnly: true })
  try {
    assert.equal(after.prepare('PRAGMA journal_mode').get().journal_mode, 'wal')
  } finally {
    after.close()
  }
})
test('Studio can discover and open multiple folders with non-ASCII names', async t => {
  const app = fixture(t)
  const workspace = join(app.root, '..')
  const { api } = await serve(t, app.root, { studio: true, workspace })
  const titles = ['健康打卡 · 清晨', '健康打卡 · 傍晚']
  for (const title of titles) init(join(workspace, title))
  const { apps } = await api('api/session')
  for (const title of titles) {
    assert.ok(apps.includes(title))
    assert.equal((await api('api/current?app=' + encodeURIComponent(title))).name, title)
  }
})
test('three-file legacy apps load without creating Scripts', t => {
  const a = fixture(t)
  rmSync(a.scripts, { recursive: true })
  assert.equal(openApp(a.root).root, a.root)
  assert.ok(check(a.root).ok)
  assert.ok(!existsSync(a.scripts))
})
test('incomplete snapshots and removed attachments do not appear as restorable app versions', async t => {
  const a = fixture(t)
  const { saved } = await applyChange(a, currentRevision(a), valid + '\n')
  const base = historyDir(a)
  for (const name of ['.pending-123', 'removed', '1234567890-12345678']) mkdirSync(join(base, name))
  renameSync(a.source, a.source + '.broken')
  renameSync(a.db, a.db + '.broken')
  assert.deepEqual(listHistory(a.root).snapshots, [saved.slice(base.length + 1)])
})
test('init refuses pre-existing SQLite sidecars before opening the database', t => {
  for (const ext of ['-wal', '-shm', '-journal']) {
    const root = temporary(t),
      file = join(root, 'app.sqlite' + ext)
    writeFileSync(file, 'keep')
    assert.throws(
      () => init(root),
      e => e.code === 'EXISTS',
    )
    assert.equal(readFileSync(file, 'utf8'), 'keep')
    assert.ok(!existsSync(join(root, 'app.oui')))
  }
})
test('Studio creation never populates an existing unrelated directory', async t => {
  const a = fixture(t)
  const root = join(a.root, '..')
  const occupied = join(root, 'Existing')
  mkdirSync(occupied)
  const { send } = await serve(t, a.root, { studio: true, workspace: root })
  assert.equal((await send('api/create', { name: 'Existing', template: 'blank' })).status, 409)
  assert.ok(!existsSync(join(occupied, 'app.sqlite')))
})
