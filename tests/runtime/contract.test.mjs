import test from 'node:test'
import assert from 'node:assert/strict'
import {
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { fixture, valid, temporary } from '../util.mjs'
import {
  check,
  checkSource,
  init,
  openApp,
  Store,
  readSource,
  saveAsset,
  readAsset,
  listAssets,
  removeAsset,
  applyChange,
  currentRevision,
  exportTemplate,
} from '../../dist/runtime/index.js'

test('init creates just the app folder contract with a valid UI', t => {
  const a = init(join(temporary(t), 'Hello 世界'))
  assert.deepEqual(readdirSync(a.root).sort(), ['Scripts', 'app.oui', 'app.sqlite', 'asset'])
  assert.equal(check(a.root).ok, true)
  assert.throws(() => init(a.root), /overwrite/)
})
test('parser preserves literal SQL, variable names and tool kinds', t => {
  const a = fixture(t),
    r = check(a.root)
  assert.deepEqual(r.errors, [])
  assert.deepEqual(
    r.statements.map(s => [s.id, s.kind, s.params]),
    [
      ['list', 'query', []],
      ['add', 'mutation', ['title']],
    ],
  )
  assert.match(r.statements[0].sql, /ORDER BY id$/)
})
const invalid = [
  ['no explicit root', 'heading = Text("hi")', 'MISSING_ROOT'],
  ['missing reference', 'root = App([missing])', 'UNRESOLVED'],
  ['unclosed string', 'root = App([Text("Cut', 'INCOMPLETE'],
  ['human prose', valid + '\nHere is what I changed:', 'SYNTAX'],
  ['unknown component', 'root = App([Fictional("abc")])', 'unknown-component'],
  ['invalid target', valid.replace('@Run(add)', '@Run(field)'), 'BAD_RUN'],
  ['undeclared state', valid.replace('$title = ""', ''), 'MISSING_STATE'],
  ['invalid binding', valid.replace('Input("Title", $title)', 'Input("Title", "title")'), 'BAD_BINDING'],
  ['duplicate statement', valid + 'input = Text("override")', 'DUPLICATE'],
  ['unbound parameter', valid.replace('VALUES (:title)', 'VALUES (:name)'), 'SQL_PARAMETERS'],
  [
    'SQL expression',
    valid.replace('"SELECT id,title FROM items ORDER BY id"', '"SELECT " + $title'),
    'SQL_LITERAL',
  ],
  ['missing table', valid.replace('FROM items', 'FROM fake'), 'SQL_UNKNOWN_TABLE'],
  ['missing column', valid.replace('id,title', 'id,ghost'), 'SQL_UNKNOWN_COLUMN'],
  ['invalid @Reset', valid.replace('@Reset($title)', '@Reset(table)'), 'BAD_RESET'],
  [
    'write on open',
    valid.replace('SELECT id,title FROM items ORDER BY id', 'DELETE FROM items'),
    'INVALID_SQL',
  ],
  ['multiple commands', valid.replace('ORDER BY id', 'ORDER BY id; DELETE FROM items'), 'INVALID_SQL'],
  ['overlong program', 'a'.repeat(256 * 1024 + 1), 'SOURCE_LIMIT'],
]
for (const [name, source, code] of invalid)
  test('reject ' + name, t => {
    const a = fixture(t),
      db = new Store(a.db)
    try {
      const result = checkSource(source, db)
      assert.equal(result.ok, false)
      assert.ok(
        result.errors.some(e => e.code === code),
        JSON.stringify(result.errors),
      )
      assert.equal(db.execute('query', 'SELECT * FROM items').rows.length, 1)
    } finally {
      db.close()
    }
  })
test('diagnostics include the line and statement on Windows', t => {
  const a = fixture(t)
  writeFileSync(a.source, valid.replaceAll('\n', '\r\n').replace('id,title', 'id,ghost'))
  const e = check(a.root).errors.find(e => e.code === 'SQL_UNKNOWN_COLUMN')
  assert.deepEqual([e.statement, e.line], ['list', 5])
})
test('changing the view snapshots previous source without replacing data', async t => {
  const a = fixture(t)
  const before = readFileSync(a.db)
  const updated = valid.replace('Title', 'New title')
  const { saved } = await applyChange(a, currentRevision(a), updated)
  assert.equal(readFileSync(join(saved, 'app.oui'), 'utf8'), valid)
  assert.equal(readSource(a), updated)
  assert.deepEqual(readFileSync(a.db), before)
})
test('additive changes keep all old rows and create a recovery copy', async t => {
  const a = fixture(t)
  const { saved } = await applyChange(
    a,
    currentRevision(a),
    valid.replace('id,title', 'id,title,note'),
    'ALTER TABLE items ADD COLUMN note TEXT;',
  )
  const next = new Store(a.db),
    snapshot = new Store(join(saved, 'app.sqlite'))
  try {
    assert.deepEqual(next.execute('query', 'SELECT * FROM items').rows, [
      { id: 1, title: 'First', note: null },
    ])
    assert.equal(snapshot.schema()[0].columns.length, 2)
  } finally {
    next.close()
    snapshot.close()
  }
})
test('failed validation and cancelled changes preserve original files', async t => {
  const a = fixture(t),
    rev = currentRevision(a)
  const original = readFileSync(a.db)
  await assert.rejects(applyChange(a, rev, 'root = Bad()', 'ALTER TABLE items ADD COLUMN note TEXT;'))
  await assert.rejects(applyChange(a, rev, valid, 'DROP TABLE items;'))
  await assert.rejects(applyChange(a, rev, valid, '', AbortSignal.abort()))
  assert.equal(currentRevision(a), rev)
  assert.deepEqual(readFileSync(a.db), original)
})
test('an external edit wins over an old draft', async t => {
  const a = fixture(t),
    rev = currentRevision(a)
  writeFileSync(a.source, 'root = Text("Changed")')
  await assert.rejects(applyChange(a, rev, valid), /changed/)
  assert.equal(readSource(a), 'root = Text("Changed")')
})
test('template is independent and contains no records or attachments', t => {
  const a = fixture(t),
    dest = join(a.root, '..', 'Empty')
  saveAsset(a.assets, 'memo.txt', Buffer.from('Confidential'))
  exportTemplate(a, dest)
  assert.equal(check(dest).ok, true)
  assert.deepEqual(readdirSync(join(dest, 'asset')), [])
  const db = new Store(join(dest, 'app.sqlite'))
  try {
    assert.equal(db.execute('query', 'SELECT * FROM items').rows.length, 0)
  } finally {
    db.close()
  }
  assert.throws(() => exportTemplate(a, dest), /new folder/)
})
test('physical receipt content and path survive relocation', t => {
  const a = fixture(t),
    b = init(join(a.root, '..', 'Duplicate'))
  const receipt = readFileSync(
    new URL('../../examples/expense/asset/161dfc057024420595ce3e34d04000f3.png', import.meta.url),
  )
  const { path } = saveAsset(a.assets, 'scan.PNG', receipt)
  assert.match(path, /^asset\/[a-f0-9-]+\.png$/)
  copyFileSync(join(a.root, path), join(b.root, path))
  assert.deepEqual(readAsset(b.assets, path.slice(6)).bytes, receipt)
})
test('concurrent file names cannot overwrite an existing attachment', t => {
  const a = fixture(t)
  const [x, y] = ['first', 'second'].map(s => saveAsset(a.assets, 'scan.txt', Buffer.from(s)))
  assert.notEqual(x.path, y.path)
  assert.equal(listAssets(a.assets).length, 2)
  removeAsset(a.assets, x.path.slice(6))
  assert.equal(readAsset(a.assets, y.path.slice(6)).bytes.toString(), 'second')
  assert.equal(existsSync(join(a.root, x.path)), false)
})
test('assets reject scripts, fake images, empty and oversized files', t => {
  const a = fixture(t)
  for (const [name, bytes] of [
    ['doc.html', '<form>'],
    ['file.svg', '<svg>'],
    ['pic.jpg', 'test'],
    ['pic.txt', ''],
    ['foo.txt', '\0'],
    ['huge.txt', Buffer.alloc(13 * 1024 * 1024)],
  ]) {
    assert.throws(() => saveAsset(a.assets, name, Buffer.from(bytes)))
  }
  assert.deepEqual(listAssets(a.assets), [])
})
test('reject path traversal and device names', t => {
  const a = fixture(t)
  for (const name of [
    '../secret.txt',
    '..\\secret.txt',
    'C:secret.txt',
    'CON.txt',
    'a/b.jpg',
    'file.txt:abc.txt',
    'app.sqlite',
  ]) {
    assert.throws(() => readAsset(a.assets, name), /Choose/)
  }
})
test('reject hard linked app files', t => {
  const a = fixture(t)
  linkSync(a.db, join(a.root, 'second.sqlite'))
  assert.throws(() => openApp(a.root), /regular/)
})
test('reject linked asset directories', t => {
  const a = fixture(t),
    outside = join(a.root, '..', 'Outside')
  rmSync(a.assets, { recursive: true })
  mkdirSync(outside)
  symlinkSync(outside, a.assets, process.platform === 'win32' ? 'junction' : 'dir')
  assert.throws(() => openApp(a.root), /regular/)
})
