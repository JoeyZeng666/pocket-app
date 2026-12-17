import { join } from 'node:path'
import { temporary } from '../util.mjs'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createParser, evaluate } from '@openuidev/lang-core'
import { Store, create } from '../../dist/runtime/index.js'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const parser = createParser(JSON.parse(read('../../dist/runtime/schema.json')), 'App')
const source = name =>
  name === 'expense-base'
    ? read('fixtures/expense-base.oui')
    : read(`../../dist/runtime/seeds/${name}/app.en.oui`)

function program(db, name) {
  const parsed = parser.parse(source(name))
  assert.deepEqual(parsed.meta.errors, [])
  assert.deepEqual(parsed.meta.unresolved, [])
  assert.deepEqual(parsed.meta.orphaned, [])
  const statements = new Map()
  for (const stmt of [...parsed.queryStatements, ...parsed.mutationStatements]) {
    const kind = 'defaultsAST' in stmt ? 'query' : 'mutation'
    const keys = db.validate(kind, stmt.toolAST.v)
    assert.deepEqual(keys.sort(), stmt.argsAST.entries.map(([key]) => key).sort())
    statements.set(stmt.statementId, { kind, stmt })
  }
  return (id, state = {}) => {
    const { kind, stmt } = statements.get(id)
    const args = evaluate(stmt.argsAST, { getState: key => state[key] ?? parsed.stateDeclarations[key] })
    const result = db.execute(kind, stmt.toolAST.v, args)
    return kind === 'query' ? result.rows : result
  }
}

function fixture(t, name) {
  const db = new Store(':memory:')
  t.after(() => db.close())
  db.migrate(
    read(
      name === 'expense-base'
        ? 'fixtures/expense-base.sql'
        : `../../dist/runtime/seeds/${name}/seed.en.sql`,
    ),
  )
  return { db, run: program(db, name) }
}

for (const name of ['expense', 'todo', 'gallery']) {
  test(`${name} initializes a self-contained folder`, t => {
    const { root: dir, db: file } = create(join(temporary(t), name), name)
    assert.deepEqual(readdirSync(dir).sort(), ['Scripts', 'app.oui', 'app.sqlite', 'asset'])
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
      if (name === 'todo') return
      const sql =
        name === 'expense'
          ? 'SELECT receipt AS path FROM expenses WHERE receipt IS NOT NULL'
          : 'SELECT path FROM photos'
      for (const { path } of db.prepare(sql).all()) {
        assert.match(path, /^asset\/[a-f0-9]+\.png$/)
        assert.equal(readFileSync(join(dir, path)).subarray(1, 4).toString(), 'PNG')
      }
    } finally {
      db.close()
    }
  })
}

test('ledger handles empty periods, duplicate titles, cents and monthly limits', t => {
  const { run } = fixture(t, 'expense')
  const [now] = run('summary')
  assert.ok(now.entries > 0)
  assert.equal(run('trend').length, 6)
  assert.ok(run('mix').every(row => typeof row.value === 'number'))
  const period = { $month: '2099-04' }
  assert.deepEqual(run('ledger', period), [])
  assert.equal(run('summary', period)[0].cents, 0)
  const item = { ...period, $title: "Jo's Cafe", $amount: '3.576', $receipt: 'asset/demo.png' }
  const id = run('add', item).lastInsertRowid
  run('add', item)
  assert.equal(run('summary', period)[0].cents, 716)
  assert.equal(run('ledger', { ...period, $filter: 'Home' }).length, 0)
  const selected = { ...period, $selected: id }
  assert.equal(run('detail', selected)[0].spent_on, '2099-04-01')
  run('update', { ...item, $editing: id, $amount: '6', $category: 'Home' })
  assert.equal(run('ledger', { ...period, $filter: 'Home' })[0].id, id)
  run('setBudget', { ...period, $budget: '9' })
  assert.equal(run('summary', period)[0].balance, '$0.58')
  run('setBudget', { ...period, $budget: '10' })
  assert.equal(run('summary', period)[0].cap, 1000)
  assert.equal(run('summary')[0].cap, now.cap)
  run('remove', selected)
  assert.equal(run('ledger', period)[0].value, '$3.58')
  assert.throws(() => run('add', { ...item, $amount: '-1' }))
})

for (const name of ['expense-base', 'expense']) {
  test(`${name} preserves optional notes and groups daily totals within the selected month`, t => {
    const { run } = fixture(t, name)
    const month = { $month: '2096-02' }
    const item = { ...month, $day: '2096-02-29', $title: 'Coffee', $amount: '4.25' }
    const note = "Sam's order"
    run('add', item)
    const id = run('add', { ...item, $note: note }).lastInsertRowid
    run('add', { ...item, $day: '2096-03-01' })
    const latest = run('ledger', month)[0]
    assert.equal(latest.id, id)
    assert.ok(latest.subtitle.endsWith(note))
    const selected = { ...month, $selected: id }
    assert.equal(run('detail', selected)[0].note, note)
    const days = run('daily', month)
    assert.equal(days.length, 29)
    assert.equal(days[0].value, 0)
    assert.equal(days.at(-1).label, '02-29')
    assert.equal(days.at(-1).value, 8.5)
    run('update', { ...item, $editing: id, $note: 'Takeaway' })
    assert.ok(run('ledger', month)[0].subtitle.endsWith('Takeaway'))
    run('update', { ...item, $editing: id, $note: '  ' })
    assert.equal(run('detail', selected)[0].note, '')
    assert.ok(run('ledger', month)[0].subtitle.endsWith('Dining'))
    assert.ok(run('daily', { $month: '2096-04' }).every(day => day.value === 0))
  })
}

test('a budget upgrade keeps the existing ledger', t => {
  const { db, run } = fixture(t, 'expense-base')
  run('add', { $title: 'New row', $amount: '3.25' })
  const before = run('ledger')
  assert.doesNotMatch(source('expense-base'), /budget/i)
  db.evolve(
    'CREATE TABLE IF NOT EXISTS budgets(month TEXT PRIMARY KEY, amount_cents INTEGER NOT NULL CHECK(amount_cents > 0)) STRICT',
  )
  const upgraded = program(db, 'expense')
  upgraded('setBudget', { $budget: '500' })
  assert.deepEqual(upgraded('ledger'), before)
})

test('tasks toggle, filter and delete by ID', t => {
  const { run } = fixture(t, 'todo')
  const selected = { $selected: run('add', { $title: "Buy Ben's gift" }).lastInsertRowid }
  const before = run('totals')[0].pending
  run('toggle', selected)
  assert.equal(run('totals')[0].pending, before - 1)
  assert.equal(run('current', selected)[0].done, 1)
  assert.ok(run('list', { $filter: 'Completed' }).some(row => row.id === selected.$selected))
  run('remove', selected)
  assert.deepEqual(run('current', selected), [])
})

test('gallery previews the latest upload, selects an older item and removes a photo', t => {
  const { run } = fixture(t, 'gallery')
  const first = run('list')[0]
  const id = run('add', { $title: 'Sunrise', $photo: 'asset/demo.png' }).lastInsertRowid
  assert.equal(run('current')[0].id, id)
  assert.equal(run('current', { $selected: first.id })[0].path, first.image)
  run('remove', { $selected: id })
  assert.equal(run('current')[0].id, first.id)
})
