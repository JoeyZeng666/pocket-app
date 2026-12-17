import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { copyFileSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { fixture, valid } from '../util.mjs'
import { Store, check, saveAsset, removeAsset, currentRevision } from '../../dist/runtime/index.js'
import { Executor } from '../../dist/runtime/execute.js'
import { generate } from '../../dist/studio/generate.js'

test('an oversized INSERT RETURNING result rolls back before a retry', t => {
  const a = fixture(t),
    db = new Store(a.db)
  try {
    const sql =
      "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<10001) INSERT INTO items(title) SELECT 'x'||i FROM n RETURNING id"
    assert.throws(() => db.execute('mutation', sql), /Too many results/)
    assert.equal(db.execute('query', 'SELECT COUNT(*) AS n FROM items').rows[0].n, 1)
  } finally {
    db.close()
  }
})
test('failed source publication rolls back the live DDL', t => {
  const a = fixture(t),
    db = new Store(a.db)
  try {
    assert.throws(
      () =>
        db.evolve('ALTER TABLE items ADD COLUMN note TEXT;', () => {
          throw Error('disk failure')
        }),
      /disk failure/,
    )
    assert.equal(db.schema()[0].columns.length, 2)
  } finally {
    db.close()
  }
})
test('an old statement cannot be dispatched after the source changes', async t => {
  const a = fixture(t),
    executor = new Executor()
  t.after(() => executor.close())
  const job = {
    root: a.root,
    revision: currentRevision(a),
    kind: 'mutation',
    sql: 'DELETE FROM items',
    params: {},
  }
  const pending = executor.execute(job)
  writeFileSync(a.source, valid + '\n')
  await assert.rejects(pending, /changed/)
  const db = new Store(a.db)
  try {
    assert.equal(db.execute('query', 'SELECT * FROM items').rows.length, 1)
  } finally {
    db.close()
  }
})
test('worker refuses a different file behind the same request path', async t => {
  const a = fixture(t),
    executor = new Executor()
  t.after(() => executor.close())
  const second = join(a.root, 'second.db')
  copyFileSync(a.db, second)
  const revision = currentRevision(a)
  renameSync(second, a.db)
  await assert.rejects(
    executor.execute({
      root: a.root,
      revision,
      kind: 'mutation',
      sql: 'DELETE FROM items',
      params: {},
    }),
    /changed/,
  )
})
test('deleted assets leave recoverable bytes outside the app', t => {
  const a = fixture(t),
    file = saveAsset(a.assets, 'sample.txt', Buffer.from('memo'))
  const name = file.path.slice(6)
  const trash = removeAsset(a.assets, name)
  assert.equal(trash.startsWith(a.root), false)
  assert.equal(readFileSync(join(trash, name), 'utf8'), 'memo')
})
test('selection feedback is diagnostic for authors and repairable on generation', async t => {
  const a = fixture(t)
  const body = `root = App([list])
$pick = 0
list = Records(q.rows, $pick)
q = Query("SELECT id,title,CASE WHEN id=:id THEN title END AS value FROM items", {id:$pick}, {rows:[]})`
  writeFileSync(a.source, body)
  const checked = check(a.root)
  assert.equal(checked.ok, true)
  assert.ok(checked.warnings.some(w => w.code === 'SELECTION_FEEDBACK'))
  let calls = 0
  const result = await generate(
    a,
    currentRevision(a),
    'Keep display independent',
    () => {},
    new AbortController().signal,
    async (s, p, emit) => {
      emit('===SQL===\n===UI===\n' + (calls++ ? valid : body))
      return { input: 1, output: 2 }
    },
  )
  assert.equal(result.attempts, 2)
  assert.equal(check(a.root).warnings.length, 0)
})
test('a write error is not an occasion to call the model a second time', async t => {
  const a = fixture(t)
  let calls = 0
  await assert.rejects(
    generate(
      a,
      currentRevision(a),
      'Add a note',
      () => {},
      new AbortController().signal,
      async (s, p, emit) => {
        calls++
        emit('===SQL===\n===UI===\n' + valid)
        return { input: 1, output: 1 }
      },
      async () => {
        throw Error('disk full')
      },
    ),
    /disk full/,
  )
  assert.equal(calls, 1)
})
