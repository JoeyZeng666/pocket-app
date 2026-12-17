import assert from 'node:assert/strict'
import { test } from 'node:test'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { check, create, examples } from '../../dist/runtime/index.js'
import { temporary } from '../util.mjs'

const entries = { travel: 'poster.py', photo: 'crop.py', notes: 'export.mjs' }

test('the template catalog covers every bundled app', () => {
  assert.deepEqual([...examples].sort(), readdirSync('examples').sort())
  assert.deepEqual([...examples].sort(), readdirSync('dist/runtime/seeds').sort())
  for (const name of examples) {
    const entries = readdirSync(join('examples', name))
    assert.ok(entries.includes('seed.sql'))
    assert.ok(!entries.some(entry => entry.includes('.sqlite')))
  }
})
for (const name of examples) {
  test(name + ' creates independent, valid English and Chinese app folders', t => {
    const root = temporary(t)
    const shipped = join('examples', name)
    const copies = ['en', 'zh'].map(locale => create(join(root, locale), name, { locale }))
    const reports = copies.map(app => check(app.root))
    const [english, chinese] = reports
    const bindings = report => report.statements.map(s => [s.kind, s.id, s.params])
    assert.deepEqual(english.scripts, chinese.scripts)
    assert.deepEqual(bindings(english), bindings(chinese))
    const normalized = source => source.replaceAll('\r\n', '\n')
    assert.notEqual(
      normalized(readFileSync(copies[0].source, 'utf8')),
      normalized(readFileSync(copies[1].source, 'utf8')),
    )
    for (const [i, app] of copies.entries()) {
      const result = reports[i]
      assert.deepEqual([...result.errors, ...result.warnings], [])
      assert.deepEqual(readdirSync(app.root).sort(), ['Scripts', 'app.oui', 'app.sqlite', 'asset'])
      const db = new DatabaseSync(app.db, { readOnly: true })
      try {
        assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
        assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
        for (const { kind, sql, params } of result.statements) {
          if (kind === 'query') db.prepare(sql).all(Object.fromEntries(params.map(key => [key, ''])))
        }
        if (name === 'travel')
          assert.equal(db.prepare('SELECT sum(cents) AS cents FROM stops').get().cents, 14250)
        if (name === 'expense')
          assert.equal(
            db.prepare('SELECT count(*) AS n FROM expenses WHERE category=?').get(i ? '餐饮' : 'Dining').n,
            8,
          )
      } finally {
        db.close()
      }
      if (entries[name])
        assert.deepEqual(
          readFileSync(join(app.scripts, entries[name])),
          readFileSync(join(shipped, 'Scripts', entries[name])),
        )
      const assets = join(shipped, 'asset')
      const files = existsSync(assets) ? readdirSync(assets) : []
      assert.deepEqual(readdirSync(app.assets).sort(), files.sort())
      for (const asset of files) {
        assert.deepEqual(
          readFileSync(join(app.assets, asset)),
          readFileSync(
            !i && name === 'expense' ? join(shipped, 'asset.en', asset) : join(shipped, 'asset', asset),
          ),
        )
      }
    }
    const saved = readFileSync(copies[1].source)
    assert.deepEqual(saved, readFileSync(join(shipped, 'app.oui')))
    assert.match(saved.toString(), /\p{Script=Han}/u)
    for (const locale of ['zh', 'en']) {
      const blank = create(join(root, 'empty-' + locale), name, { locale, sampleData: false })
      assert.deepEqual(check(blank.root).errors, [])
      assert.deepEqual(readdirSync(blank.assets), [])
      assert.deepEqual(readdirSync(blank.scripts), entries[name] ? [entries[name]] : [])
      const db = new DatabaseSync(blank.db, { readOnly: true })
      try {
        const tables = db
          .prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*'")
          .all()
        assert.ok(tables.length > 0)
        for (const table of tables)
          assert.equal(
            db.prepare('SELECT count(*) AS n FROM "' + table.name.replaceAll('"', '""') + '"').get().n,
            0,
          )
      } finally {
        db.close()
      }
    }
    writeFileSync(copies[0].source, 'private edit')
    assert.deepEqual(readFileSync(copies[1].source), saved)
    assert.throws(() => create(copies[0].root, name), { code: 'EXISTS' })
    assert.equal(readFileSync(copies[0].source, 'utf8'), 'private edit')
  })
}
