import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fixture, valid } from '../util.mjs'
import { check, Store, currentRevision, historyDir } from '../../dist/runtime/index.js'
import { generate } from '../../dist/studio/generate.js'

const program = `root = App([list, status, button])
$pick = 0
$value = ""
list = Records(itemsData.rows, $pick)
itemsData = Query("SELECT id,title FROM items", {}, {rows:[]})
status = Input("Status", $value)
edit = Mutation("UPDATE items SET status=:s WHERE id=:selected", {s:$value,selected:$pick})
button = Button("Set",Action([@Run(edit)]))
`
const fixed = program
  .replace('id,title', 'id,title,status AS value')
  .replace('@Run(edit)', '@Run(edit), @Run(itemsData)')
const schema = 'ALTER TABLE items ADD COLUMN status TEXT;'
test('a shared control in multiple layout slots is diagnosed while repeated display text remains legal', t => {
  const a = fixture(t)
  for (const body of ['Card([input]), Card([input])', 'input, Input("Title",$title)']) {
    writeFileSync(a.source, valid.replace('[input,', '[' + body + ','))
    assert.ok(check(a.root).warnings.some(x => x.code === 'REPEATED_FIELD'))
  }
  writeFileSync(a.source, valid.replace('[input,', '[label, label, input,') + 'label = Text("Section")\n')
  assert.deepEqual(check(a.root).warnings, [])
})
test('selection details are refreshed or cleared after updating the main list', t => {
  const a = fixture(t)
  const db = new Store(a.db)
  try {
    db.evolve(schema)
  } finally {
    db.close()
  }
  const body =
    fixed.replace('list, status, button', 'list, status, button, Table(detailData.rows)') +
    'detailData = Query("SELECT status FROM items WHERE id=:id", {id:$pick}, {rows:[]})\n'
  const warning = source => {
    writeFileSync(a.source, source)
    const report = check(a.root)
    assert.deepEqual(report.errors, [])
    return report.warnings.map(w => w.code)
  }
  assert.deepEqual(warning(body), ['STALE_DETAIL'])
  for (const next of ['@Run(detailData)', '@Reset($pick)', '@Set($pick,0)']) {
    assert.deepEqual(warning(body.replace('@Run(itemsData)', '@Run(itemsData),' + next)), [])
  }
  assert.deepEqual(warning(body.replace('SELECT status', 'SELECT title')), [])
})
for (const [name, expr, code] of [
  ['a raw collection in a card', 'Card([list.rows])', 'RAW_ROWS'],
  ['a case-sensitive column mismatch', 'Table(list.rows,["Title"])', 'VIEW_COLUMNS'],
  ['a chart with the wrong aliases', 'Chart("bar",list.rows)', 'VIEW_COLUMNS'],
  ['a record without a key', 'Records(list.rows,$title)', 'VIEW_COLUMNS'],
])
  test('check diagnoses ' + name, t => {
    const app = fixture(t)
    const source = valid.replace('Table(list.rows)', expr)
    writeFileSync(
      app.source,
      name.startsWith('a record') ? source.replace('SELECT id,title', 'SELECT title') : source,
    )
    const r = check(app.root)
    assert.equal(r.ok, false)
    assert.ok(r.errors.some(e => e.code === code && e.statement === 'table'))
  })

test('a selected row update has to be visible and refreshed to avoid warnings', t => {
  const a = fixture(t)
  const db = new Store(a.db)
  try {
    db.evolve(schema)
  } finally {
    db.close()
  }
  writeFileSync(a.source, program)
  assert.deepEqual(
    check(a.root)
      .warnings.map(e => e.code)
      .sort(),
    ['HIDDEN_UPDATE', 'STALE_LIST'],
  )
  writeFileSync(a.source, fixed)
  assert.deepEqual(check(a.root).warnings, [])
})

test('validation of a generated edit works against staged DDL and never publishes an invalid first preview', async t => {
  const app = fixture(t)
  const before = readFileSync(app.db)
  let calls = 0
  const updates = []
  const result = await generate(
    app,
    currentRevision(app),
    'Allow editing a selected status',
    e => updates.push(e),
    new AbortController().signal,
    async (_system, request, emit) => {
      assert.deepEqual(readFileSync(app.db), before)
      assert.equal(readFileSync(app.source, 'utf8'), valid)
      assert.ok(!existsSync(historyDir(app)))
      if (calls) assert.match(request, /updates status/)
      emit('===SQL===\n' + schema + '\n===UI===\n' + (calls++ ? fixed : program))
      return { input: 10, output: 8 }
    },
  )
  assert.equal(result.attempts, 2)
  assert.equal(updates.filter(e => e.type === 'repair').length, 1)
  assert.equal(result.input, 20)
  assert.equal(readFileSync(app.source, 'utf8'), fixed)
  const db = new Store(app.db)
  try {
    assert.deepEqual(db.execute('query', 'SELECT title,status FROM items').rows, [
      { title: 'First', status: null },
    ])
  } finally {
    db.close()
  }
})

test('Pi verifies explicit input types without guessing a type from the label', async t => {
  const a = fixture(t)
  const draft = valid.replace('"Title"', '"Recipient"')
  let i = 0
  await generate(
    a,
    currentRevision(a),
    'Provide an email input "Recipient".',
    () => {},
    new AbortController().signal,
    async (_system, prompt, emit) => {
      if (i) assert.match(prompt, /requested email control/)
      emit('===SQL===\n===UI===\n' + (i++ ? draft.replace('$title)', '$title, "email")') : draft))
      return { input: 0, output: 0 }
    },
  )
  assert.equal(i, 2)
  assert.deepEqual(check(a.root).fields, [{ label: 'Recipient', type: 'email', statement: 'input' }])
})
