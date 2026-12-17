import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { cpSync, readFileSync } from 'node:fs'
import { fixture, serve } from '../util.mjs'
import { openApp, Store, applyChange, currentRevision } from '../../dist/runtime/index.js'

test('identical applications in the same workspace never mix statements, files or edits', async t => {
  const a = fixture(t)
  const root = join(a.root, '..')
  const copy = join(root, 'Second')
  cpSync(a.root, copy, { recursive: true })
  const b = openApp(copy)
  const { api, send, url } = await serve(t, a.root, { studio: true, workspace: root })
  const rev = currentRevision(a)
  const secondRev = currentRevision(b)
  assert.notEqual(secondRev, rev)
  const revisions = { Demo: rev, Second: secondRev }
  assert.equal(
    (await send('api/execute?app=Second', { revision: rev, id: 'add', params: { title: 'wrong app' } }))
      .status,
    409,
  )
  const names = ['Demo', 'Second']
  const jobs = Array.from({ length: 24 }, (_, idx) => {
    const name = names[idx % 2]
    return api('api/execute?app=' + name, {
      revision: revisions[name],
      id: 'add',
      params: { title: name + '-' + idx },
    })
  })
  for (const result of await Promise.all(jobs)) assert.equal(result.changes, 1, JSON.stringify(result))
  for (const name of names) {
    const result = await api('api/execute?app=' + name, {
      revision: revisions[name],
      id: 'list',
      params: {},
    })
    assert.equal(result.rows.length, 13)
    assert.ok(result.rows.slice(1).every(r => r.title.startsWith(name + '-')))
  }
  const file = await api('api/upload?app=Demo&name=notes.txt', Buffer.from('file from Demo'))
  assert.equal((await fetch(url + file.path + '?app=Second')).status, 404)
  assert.equal((await fetch(url + file.path + '?app=Demo')).status, 200)
  assert.deepEqual(await api('api/assets?app=Second'), [])
  const replacement = readFileSync(a.source, 'utf8').replace('Title', 'Details')
  await applyChange(a, rev, replacement, 'ALTER TABLE items ADD COLUMN details TEXT')
  assert.equal(
    (await send('api/execute?app=Demo', { revision: rev, id: 'add', params: { title: 'stale' } })).status,
    409,
  )
  assert.equal(
    (await send('api/execute?app=Second', { revision: secondRev, id: 'add', params: { title: 'legal' } }))
      .status,
    200,
  )
  assert.equal((await api('api/schema?app=Second'))[0].columns.length, 2)
  assert.equal(currentRevision(b), secondRev)
})

test(
  'the worker deadline cancels a runaway query and a new worker can read the same database',
  { timeout: 20000 },
  async t => {
    const a = fixture(t)
    const { send, api } = await serve(t, a.root, { studio: true })
    const pending = send('api/read', {
      sql: 'WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq) SELECT max(i) FROM seq',
    })
    assert.equal((await api('api/current')).ok, true)
    const result = await pending
    assert.equal(result.status, 408)
    assert.equal((await result.json()).code, 'SQL_TIMEOUT')
    assert.equal((await api('api/read', { sql: 'SELECT title FROM items' })).rows[0].title, 'First')
  },
)

test('live edits retain a new row added while the assistant was drafting', async t => {
  const a = fixture(t)
  const previous = readFileSync(a.source, 'utf8')
  let resume, ready
  const started = new Promise(resolve => {
    ready = resolve
  })
  const hold = new Promise(resolve => {
    resume = resolve
  })
  const { api, send } = await serve(t, a.root, {
    studio: true,
    complete: async (system, prompt, emit) => {
      emit('===SQL===\nALTER TABLE items ADD COLUMN note TEXT;\n===UI===\n')
      ready()
      await hold
      emit(previous.replace('id,title', 'id,title,note'))
      return { input: 0, output: 0 }
    },
  })
  const revision = currentRevision(a)
  const response = send('api/generate', { revision, prompt: 'Include an extra note' })
  await started
  try {
    const result = await api('api/execute', { revision, id: 'add', params: { title: 'While drafting' } })
    assert.equal(result.changes, 1)
    assert.equal((await send('api/source', { revision, source: previous })).status, 409)
  } finally {
    resume()
  }
  assert.match(await (await response).text(), /"type":"done"/)
  const db = new Store(a.db)
  try {
    const rows = db.execute('query', 'SELECT title,note FROM items ORDER BY id').rows
    assert.deepEqual(rows, [
      { title: 'First', note: null },
      { title: 'While drafting', note: null },
    ])
  } finally {
    db.close()
  }
})
