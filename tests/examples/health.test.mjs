import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'
import { check, create, Store } from '../../dist/runtime/index.js'
import { temporary } from '../util.mjs'

// Execute the statements from app.oui, so a change to the UI also exercises its SQL.
function journal(t, exercise) {
  const app = create(join(temporary(t), 'journal'), 'health', { sampleData: false })
  const report = check(app.root)
  assert.deepEqual(report.errors, [])
  const db = new Store(app.db)
  try {
    exercise((id, params = {}) => {
      const { kind, sql } = report.statements.find(row => row.id === id)
      return db.execute(kind, sql, params)
    })
  } finally {
    db.close()
  }
}

for (const [times, dates] of [
  ['2', ['02-27', '03-01']],
  ['3', ['02-27', '02-29', '03-02']],
  ['4', ['02-27', '02-28', '03-01', '03-03']],
  ['5', ['02-27', '02-28', '02-29', '03-02', '03-03']],
])
  test('a ' + times + '-session week spans leap day without replacing check-ins', t => {
    journal(t, run => {
      const plan = {
        start: '2028-02-27',
        clock: '23:55',
        times,
        minutes: '20',
        main: '快走',
        alternate: '拉伸',
      }
      assert.equal(run('schedule', plan).changes, dates.length)
      const before = run('events').rows
      assert.deepEqual(
        before.map(r => r.start),
        dates.map(date => '2028-' + date + 'T23:55'),
      )
      assert.deepEqual(
        before.map(r => r.title),
        dates.map((_, i) => (i % 2 ? '拉伸' : '快走')),
      )
      for (const row of before)
        assert.equal(Date.parse(row.end + 'Z') - Date.parse(row.start + 'Z'), 20 * 60000)
      const id = run('workouts').rows[1].id
      run('toggle', { id })
      assert.equal(run('schedule', { ...plan, main: '跑步' }).changes, 0)
      assert.deepEqual(run('events').rows, before)
      assert.equal(run('progress').rows[0].completed, 1)
      run('clearSession', { id })
      assert.deepEqual(
        run('events').rows,
        before.filter((_, i) => i !== 1),
      )
      assert.equal(run('progress').rows[0].completed, 0)
    })
  })

test('the journal rejects invalid measurements and empty training titles without partial writes', t => {
  journal(t, run => {
    const row = { id: 0, day: '2028-02-29', kg: '65.1', fat: '21.3', photo: '' }
    for (const bad of [
      { kg: '' },
      { kg: 'abc' },
      { kg: '0' },
      { kg: '1000' },
      { fat: '-1' },
      { fat: '100' },
      { day: '2027-02-29' },
      { photo: '../private.jpg' },
    ])
      assert.throws(() => run('writeLog', { ...row, ...bad }))
    assert.deepEqual(run('entries').rows, [])
    assert.throws(() =>
      run('schedule', {
        start: '2026-12-01',
        clock: '12:30',
        times: '3',
        minutes: '30',
        main: '跑步',
        alternate: '  ',
      }),
    )
    assert.deepEqual(run('workouts').rows, [])
    run('writeLog', row)
    run('writeLog', { ...row, day: '2028-03-01', fat: '' })
    assert.equal(run('series', { metric: '体脂率' }).rows.length, 1)
    assert.equal(run('summary').rows[0].rate, '—')
  })
})
