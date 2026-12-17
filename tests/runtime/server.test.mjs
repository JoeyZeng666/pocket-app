import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { fixture, valid, serve } from '../util.mjs'
import { Store, readSource } from '../../dist/runtime/index.js'
import { sections } from '../../dist/studio/generate.js'

test('local session requires a token and a matching origin', async t => {
  const { url, send } = await serve(t, fixture(t).root)
  assert.equal((await fetch(url + 'api/current')).status, 403)
  assert.equal((await send('api/current', undefined, { origin: 'https://example.org' })).status, 403)
  const page = await fetch(url)
  assert.doesNotMatch(page.headers.get('content-security-policy'), /unsafe-eval/)
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'self'/)
  for (const path of ['app.sqlite', 'app.oui', '.env', 'asset/.env', 'client.js.map'])
    assert.notEqual((await fetch(url + path)).status, 200)
})
test('standalone app cannot edit source, browse apps or send arbitrary SQL', async t => {
  const { send } = await serve(t, fixture(t).root)
  for (const op of [
    'source',
    'read',
    'schema',
    'start',
    'create',
    'generate',
    'remove',
    'assets',
    'provider',
  ])
    assert.equal((await send('api/' + op, {})).status, 403)
  assert.notEqual((await send('api/current?app=Other')).status, 200)
})
test('execute by declared id, with exact revision and literal parameters only', async t => {
  const a = fixture(t),
    { send, api } = await serve(t, a.root)
  const { revision } = await api('api/current')
  assert.equal((await send('api/execute', { revision, id: 'fake', params: {} })).status, 403)
  assert.equal(
    (await send('api/execute', { revision, id: 'list', params: {}, sql: 'SELECT 2' })).status,
    400,
  )
  const title = "Film '); DELETE FROM items; --"
  const added = await api('api/execute', { revision, id: 'add', params: { title } })
  assert.equal(added.changes, 1)
  const current = await api('api/execute', { revision, id: 'list', params: {} })
  assert.deepEqual(
    current.rows.map(row => row.title),
    ['First', title],
  )
  writeFileSync(a.source, valid + '\n')
  assert.equal((await send('api/execute', { revision, id: 'add', params: { title: 'other' } })).status, 409)
})
test('app names cannot escape the workspace', async t => {
  const { api, send } = await serve(t, fixture(t).root, { studio: true })
  for (const name of ['..', '..\\more', 'x/y', '.tmp', 'c:', 'NUL', 'NUL.exe', 'name.']) {
    assert.equal((await send('api/create', { name })).status, 400)
  }
  assert.equal((await api('api/create', { name: '一个示例', template: 'health' })).name, '一个示例')
  assert.equal((await api('api/current?app=' + encodeURIComponent('一个示例'))).ok, true)
})
test('read pane does not accept writes', async t => {
  const { api, send } = await serve(t, fixture(t).root, { studio: true })
  assert.equal((await send('api/read', { sql: 'DELETE FROM items' })).status, 422)
  assert.equal((await api('api/read', { sql: 'SELECT title FROM items' })).rows[0].title, 'First')
})
test('assets preserve bytes and can be removed via Studio', async t => {
  const { api, send, url } = await serve(t, fixture(t).root, { studio: true })
  const file = await api('api/upload?name=one.txt', Buffer.from('test file'))
  const res = await fetch(url + file.path)
  assert.equal(res.headers.get('content-disposition'), 'attachment')
  assert.equal(await res.text(), 'test file')
  assert.equal((await api('api/assets')).length, 1)
  await send('api/remove', { name: file.path.slice(6) })
  assert.equal((await fetch(url + file.path)).status, 404)
})
test('invalid editor changes do not replace valid source', async t => {
  const a = fixture(t),
    { api, send } = await serve(t, a.root, { studio: true })
  const { revision } = await api('api/current')
  assert.equal((await send('api/source', { revision, source: 'root = Bogus()' })).status, 422)
  assert.equal(readSource(a), valid)
  assert.equal((await send('api/source', { revision, source: valid + '\n' })).status, 200)
  assert.equal((await send('api/source', { revision, source: valid })).status, 409)
})
test('Pi draft is streamed, validated, repaired once and saved; record contents never become context', async t => {
  const a = fixture(t)
  let tries = 0
  const { api, send } = await serve(t, a.root, {
    studio: true,
    complete: async (system, prompt, emit) => {
      assert.doesNotMatch(prompt, /First/)
      assert.match(prompt, /CREATE TABLE items/)
      tries++
      const output =
        tries === 1
          ? '===SQL===\nDROP TABLE items;\n===UI===\nroot = Text("Draft")'
          : '===SQL===\nALTER TABLE items ADD COLUMN note TEXT;\n===UI===\n' +
            valid.replace('id,title', 'id,title,note')
      for (const c of output) emit(c)
      assert.equal(readSource(a), valid)
      return { input: 50, output: 100 }
    },
  })
  const { revision } = await api('api/current')
  const events = (await (await send('api/generate', { prompt: 'Add a note', revision })).text())
    .trim()
    .split('\n')
    .map(line => JSON.parse(line))
  assert.equal(events.filter(e => e.type === 'repair').length, 1)
  assert.equal(events.at(-1).type, 'done')
  assert.equal(events.at(-1).input, 100)
  assert.ok(events.filter(e => e.type === 'preview').length > 20)
  assert.ok(events[0].durationMs >= 0)
  assert.deepEqual(events[0], {
    type: 'context',
    tables: 1,
    names: ['items'],
    sourceBytes: Buffer.byteLength(valid),
    durationMs: events[0].durationMs,
  })
  const saved = events.find(e => e.type === 'saving')
  assert.ok(saved.validationMs >= 0 && events.at(-1).saveMs >= 0)
  assert.deepEqual(
    events.filter(e => e.type === 'saving'),
    [
      {
        type: 'saving',
        queries: 1,
        mutations: 1,
        scripts: 0,
        schema: true,
        validationMs: saved.validationMs,
      },
    ],
  )
  assert.deepEqual(
    events.filter(e => !['schema', 'preview'].includes(e.type)).map(e => e.type),
    ['context', 'start', 'validate', 'repair', 'start', 'validate', 'saving', 'done'],
  )
  assert.doesNotMatch(JSON.stringify(events), /First/)
  const db = new Store(a.db)
  try {
    assert.equal(db.execute('query', 'SELECT title,note FROM items').rows[0].title, 'First')
  } finally {
    db.close()
  }
})
test('Studio separates split schema and UI streams, ignoring fences and marker strings in SQL', async t => {
  const a = fixture(t)
  const sql = "ALTER TABLE items ADD COLUMN note TEXT DEFAULT '===UI===';"
  const { api, send } = await serve(t, a.root, {
    studio: true,
    complete: async (_, __, emit, _signal, retry) => {
      retry(500)
      for (const c of '```oui\r\n===SQL===\r\n' + sql + '\r\n  ===UI===\r\n' + valid + '```') emit(c)
      return { input: 8, output: 6 }
    },
  })
  const { revision } = await api('api/current')
  const events = (await (await send('api/generate', { prompt: 'Add a note', revision })).text())
    .trim()
    .split('\n')
    .map(line => JSON.parse(line))
  const text = type =>
    events
      .filter(e => e.type === type)
      .map(e => e.text)
      .join('')
      .trim()
  assert.equal(text('schema'), sql)
  assert.equal(text('preview'), valid.trim())
  assert.equal(events[2].type, 'retry')
  assert.equal(events.at(-2).type, 'saving')
  assert.equal(events.at(-1).type, 'done')
})
test('malformed generation output is rejected after two drafts', async t => {
  const a = fixture(t),
    initial = readFileSync(a.db)
  const { api, send } = await serve(t, a.root, {
    studio: true,
    complete: async (s, p, emit) => {
      emit('partial')
      return { input: 0, output: 0 }
    },
  })
  const { revision } = await api('api/current')
  const result = await (await send('api/generate', { prompt: 'Change', revision })).text()
  assert.equal((result.match(/"type":"start"/g) || []).length, 2)
  assert.match(result, /"type":"error"/)
  assert.doesNotMatch(result, /"type":"saving"|partial/)
  assert.deepEqual(readFileSync(a.db), initial)
  assert.equal(readSource(a), valid)
})
test('section parsing handles code fences, CRLF and missing input', () => {
  assert.deepEqual(sections('```oui\r\n===SQL===\r\n===UI===\r\nroot = App([])\r\n```'), {
    sql: '',
    source: 'root = App([])\n',
  })
  assert.throws(() => sections('===SQL==='))
})
