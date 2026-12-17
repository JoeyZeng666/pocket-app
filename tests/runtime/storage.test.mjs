import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { Store } from '../../dist/runtime/storage.js'

function fixture(t, path = ':memory:') {
  const s = new Store(path)
  t.after(() => s.close())
  s.migrate(`
    CREATE TABLE items(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL);
    INSERT INTO items(name) VALUES ('apple'),('pear');
  `)
  return s
}
const contents = s => s.execute('query', 'SELECT name FROM items ORDER BY id').rows.map(row => row.name)

test('exact file, default rollback journal, persistence, and separate connections', t => {
  const dir = mkdtempSync(join(tmpdir(), 'pocket-store-'))
  const path = join(dir, 'data with spaces.sqlite')
  try {
    const writer = new Store(path)
    try {
      writer.migrate("CREATE TABLE items(name TEXT, id INT); INSERT INTO items VALUES('pear',1)")
      const reader = new Store(path)
      try {
        assert.deepEqual(contents(reader), ['pear'])
        writer.execute('mutation', 'DELETE FROM items')
        assert.deepEqual(contents(reader), [])
      } finally {
        reader.close()
      }
    } finally {
      writer.close()
    }
    const db = new DatabaseSync(path)
    try {
      assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'delete')
      assert.equal(db.prepare('SELECT count(*) AS n FROM items').get().n, 0)
    } finally {
      db.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('close is idempotent and ends access', t => {
  const s = fixture(t)
  s.close()
  s.close()
  assert.throws(() => s.schema())
})

test('schema exposes table DDL and ordered columns without internal tables', t => {
  const s = fixture(t)
  s.migrate('CREATE VIEW v AS SELECT * FROM items; CREATE TABLE "odd name"(x, y AS (x+1))')
  const tables = s.schema()
  const view = s.schema({ includeViews: true }).find(t => t.name === 'v')
  assert.match(view.sql, /CREATE VIEW/)
  assert.deepEqual(
    view.columns.map(c => c.name),
    ['id', 'name'],
  )
  assert.deepEqual(
    tables.map(row => row.name),
    ['items', 'odd name'],
  )
  assert.match(tables[0].sql, /AUTOINCREMENT/)
  assert.deepEqual(tables[0].columns, [
    { name: 'id', type: 'INTEGER', notnull: false, pk: true },
    { name: 'name', type: 'TEXT', notnull: true, pk: false },
  ])
  assert.deepEqual(
    tables[1].columns.map(c => c.name),
    ['x', 'y'],
  )
})

test('parameters ignore strings, all identifier delimiters, and comments', t => {
  const s = fixture(t)
  assert.deepEqual(
    s.validate(
      'query',
      `
    SELECT :z, ':x'' ?; @x', :_a2 AS "d"":bad", :z AS [:xx],
      :Z AS \`:zz\` /* :comment */ -- :line
    ; -- tail`,
    ),
    ['z', '_a2', 'Z'],
  )
})

test('validation prepares without writing or evaluating functions', t => {
  const s = fixture(t)
  assert.deepEqual(s.validate('mutation', 'DELETE FROM items WHERE id=:key RETURNING id'), ['key'])
  assert.deepEqual(s.validate('query', 'SELECT abs(-9223372036854775808)'), [])
  assert.deepEqual(contents(s), ['apple', 'pear'])
  assert.throws(() => s.validate('query', 'SELECT absent FROM items'))
})

for (const param of ['?', '?3', '$id', '@name', ':1', ':a::b', ':a(suffix)', ':a$foo', '#abc']) {
  test('rejects nonstandard parameter ' + param, t => {
    assert.throws(() => fixture(t).validate('query', 'SELECT ' + param))
  })
}

for (const [kind, sql] of [
  ['query', 'DELETE FROM items RETURNING *'],
  ['query', "WITH x AS (SELECT 1) UPDATE items SET name='x'"],
  ['query', 'SELECT 1; /* hidden */ SELECT 2'],
  ['query', 'SELECT 1\0; DELETE FROM items'],
  ['query', 'PRAGMA writable_schema=ON'],
  ['query', 'SELECT * FROM pragma_database_list'],
  ['query', "SELECT load_extension('fake')"],
  ['query', 'EXPLAIN SELECT 1'],
  ['mutation', 'WITH x AS (SELECT 1) SELECT * FROM x'],
  ['mutation', 'DROP TABLE items'],
  ['mutation', 'DELETE FROM items; SELECT 1'],
  ['mutation', 'UPDATE sqlite_sequence SET seq=100'],
  ['mutation', 'CREATE INDEX ix ON items(name)'],
  ['mutation', 'ALTER TABLE items ADD x'],
  ['mutation', "ATTACH DATABASE ':memory:' AS other"],
  ['mutation', 'BEGIN'],
  ['mutation', 'SAVEPOINT foo'],
  ['mutation', 'VACUUM'],
  ['mutation', 'PRAGMA foreign_keys=OFF'],
  ['migrate', "ATTACH ':memory:' AS other"],
  ['migrate', 'PRAGMA journal_mode=OFF'],
  ['migrate', 'SAVEPOINT foo'],
  ['migrate', 'COMMIT'],
  ['migrate', 'ROLLBACK'],
  ['migrate', 'CREATE VIRTUAL TABLE v USING fts5(name)'],
  ['migrate', "SELECT load_extension('fake')"],
  ['evolve', 'CREATE TABLE other(name)'],
  ['evolve', 'CREATE INDEX ix ON items(name)'],
  ['evolve', 'CREATE TABLE IF NOT EXISTS copied AS SELECT * FROM items'],
  ['evolve', 'ALTER TABLE items RENAME TO other'],
  ['evolve', 'ALTER TABLE items RENAME COLUMN name TO label'],
  ['evolve', 'ALTER TABLE "items" /* ADD COLUMN */ DROP COLUMN name'],
  ['evolve', 'DELETE FROM items'],
  ['evolve', 'DROP TABLE items'],
  ['evolve', "INSERT INTO items(name) VALUES ('new')"],
  ['evolve', "WITH x AS (SELECT 1) UPDATE items SET name='x' WHERE id=1"],
  ['evolve', 'CREATE TRIGGER tr AFTER INSERT ON items BEGIN DELETE FROM items; END'],
]) {
  test(kind + ' denies ' + JSON.stringify(sql), t => {
    const s = fixture(t)
    if (kind === 'query' || kind === 'mutation') {
      assert.throws(() => s.validate(kind, sql))
      assert.throws(() => s.execute(kind, sql))
    } else {
      assert.throws(() => s[kind]('CREATE TABLE IF NOT EXISTS staged(a); ' + sql))
    }
    assert.deepEqual(contents(s), ['apple', 'pear'])
    assert.deepEqual(
      s.schema().map(table => table.name),
      ['items'],
    )
  })
}

test('exact binding, repeated names, booleans, null, and literal SQL text', t => {
  const s = fixture(t)
  const payload = "'; DROP TABLE items; --"
  assert.deepEqual(
    s.execute('query', 'SELECT :x AS a,:x AS b,:flag AS f,:n AS n', {
      x: payload,
      flag: true,
      n: null,
    }),
    { rows: [{ a: payload, b: payload, f: 1, n: null }], changes: 0, lastInsertRowid: null },
  )
  assert.deepEqual(contents(s), ['apple', 'pear'])
})

test('rejects missing, unused, nonscalar, out-of-range and nonfinite inputs', t => {
  const s = fixture(t)
  for (const params of [{}, { x: 1, other: 2 }, { x: {} }, { x: 2n ** 63n }, { x: NaN }]) {
    assert.throws(() => s.execute('query', 'SELECT :x', params))
  }
})

test('unsafe integers are exact decimal strings including returned row ids', t => {
  const s = fixture(t)
  const id = 9223372036854775807n
  assert.deepEqual(s.execute('mutation', "INSERT INTO items VALUES (:id,'fig') RETURNING id", { id }), {
    rows: [{ id: String(id) }],
    changes: 1,
    lastInsertRowid: String(id),
  })
  assert.deepEqual(s.execute('query', 'SELECT -9223372036854775808 AS low,9007199254740991 AS safe').rows, [
    { low: '-9223372036854775808', safe: Number.MAX_SAFE_INTEGER },
  ])
})

test('CTE DML returns rows and changes, queries never inherit connection metadata', t => {
  const s = fixture(t)
  assert.deepEqual(
    s.execute('mutation', "WITH a AS (SELECT 1) UPDATE items SET name='fig' WHERE id IN a RETURNING id"),
    { rows: [{ id: 1 }], changes: 1, lastInsertRowid: null },
  )
  assert.deepEqual(s.execute('query', 'WITH a AS (SELECT 1 AS x) SELECT * FROM a'), {
    rows: [{ x: 1 }],
    changes: 0,
    lastInsertRowid: null,
  })
})

test('mutation failures leave no partial writes and release the transaction', t => {
  const s = fixture(t)
  for (const algorithm of ['FAIL', 'ROLLBACK', 'ABORT']) {
    assert.throws(() =>
      s.execute('mutation', 'INSERT OR ' + algorithm + " INTO items(name) VALUES('fig'),('pear')"),
    )
    assert.deepEqual(contents(s), ['apple', 'pear'])
  }
  assert.deepEqual(s.execute('mutation', "INSERT INTO items(name) VALUES('fig')"), {
    rows: [],
    changes: 1,
    lastInsertRowid: 3,
  })
})

test('deferred foreign key failures roll back at commit', t => {
  const s = fixture(t)
  s.migrate('CREATE TABLE child(parent REFERENCES items(id) DEFERRABLE INITIALLY DEFERRED)')
  assert.throws(() => s.execute('mutation', 'INSERT INTO child VALUES(42)'), /FOREIGN KEY/)
  assert.deepEqual(s.execute('query', 'SELECT * FROM child').rows, [])
  s.execute('mutation', 'INSERT INTO child VALUES(1)')
  assert.throws(() => s.execute('mutation', 'DELETE FROM items'), /FOREIGN KEY/)
  assert.deepEqual(contents(s), ['apple', 'pear'])
})

test('trusted scripts preserve trigger bodies and string semicolons', t => {
  const s = fixture(t)
  s.migrate(`
    CREATE TABLE log(entry TEXT);
    CREATE TRIGGER tr AFTER DELETE ON items BEGIN
      INSERT INTO log VALUES (';');
      INSERT INTO log VALUES (old.name);
    END;
    DELETE FROM items WHERE id=2; -- trailing comment
  `)
  s.execute('mutation', 'DELETE FROM items')
  assert.deepEqual(
    s.execute('query', 'SELECT entry FROM log ORDER BY rowid').rows.map(r => r.entry),
    [';', 'pear', ';', 'apple'],
  )
})

test('trusted migration can rename, change data and remove tables', t => {
  const s = fixture(t)
  s.migrate("ALTER TABLE items RENAME COLUMN name TO fruit; UPDATE items SET fruit='fig' WHERE id=1")
  assert.equal(s.execute('query', 'SELECT fruit FROM items WHERE id=1').rows[0].fruit, 'fig')
  s.migrate('DROP TABLE items')
  assert.deepEqual(s.schema(), [])
})

test('syntax error rolls back DML and DDL together', t => {
  const s = fixture(t)
  assert.throws(() => s.migrate('DELETE FROM items; DROP TABLE items; INVALID SQL'))
  assert.deepEqual(contents(s), ['apple', 'pear'])
})

test('evolution supports quoted names, defaults, constraints, and idempotent indexes', t => {
  const s = fixture(t)
  const script = `CREATE TABLE IF NOT EXISTS main."second table" (id INTEGER PRIMARY KEY);
    CREATE UNIQUE INDEX IF NOT EXISTS ix ON items(name);`
  s.evolve(script)
  s.evolve(script)
  s.evolve('ALTER TABLE main."items" ADD COLUMN score INTEGER NOT NULL DEFAULT 1 CHECK(score>0)')
  assert.deepEqual(contents(s), ['apple', 'pear'])
  assert.deepEqual(s.execute('query', 'SELECT score FROM items').rows, [{ score: 1 }, { score: 1 }])
})

test('failed additive constraints revert earlier schema changes', t => {
  const s = fixture(t)
  const before = s.schema()
  assert.throws(() => s.evolve('ALTER TABLE items ADD x; ALTER TABLE items ADD y TEXT NOT NULL'))
  assert.deepEqual(s.schema(), before)
  assert.deepEqual(contents(s), ['apple', 'pear'])
})
