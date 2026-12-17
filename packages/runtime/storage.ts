import { constants as C, DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite'

import {
  firstToken,
  parameters,
  checkAdditive,
  policy,
  type Mode,
  type Kind,
  type Dependencies,
} from './sql-policy.js'

type Result = {
  rows: Record<string, unknown>[]
  changes: number
  lastInsertRowid: number | string | null
}
type Table = {
  name: string
  columns: { name: string; type: string; notnull: boolean; pk: boolean }[]
  sql: string
}

function integer(value: bigint) {
  const n = Number(value)
  return Number.isSafeInteger(n) ? n : value.toString()
}

function bind(params: Record<string, unknown>): Record<string, SQLInputValue> {
  const values: Record<string, SQLInputValue> = Object.create(null)
  for (const [name, value] of Object.entries(params)) {
    if (!/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(name)) throw new Error('Expected bare SQL parameter name')
    if (typeof value === 'boolean') values[':' + name] = Number(value)
    else if (
      value === null ||
      typeof value === 'string' ||
      value instanceof Uint8Array ||
      (typeof value === 'number' && Number.isFinite(value)) ||
      (typeof value === 'bigint' && BigInt.asIntN(64, value) === value)
    ) {
      values[':' + name] = value
    } else throw new Error('Invalid SQL parameter: ' + name)
  }
  return values
}

export class Store {
  readonly #db: DatabaseSync

  constructor(file: string, { readOnly = false } = {}) {
    if (!file || file.includes('\0')) throw new Error('Invalid database path')
    const db = (this.#db = new DatabaseSync(file, {
      timeout: 5000,
      enableForeignKeyConstraints: true,
      defensive: true,
      allowExtension: false,
      readOnly,
    }))
    try {
      db.exec('PRAGMA trusted_schema=OFF')
    } catch (error) {
      db.close()
      throw error
    }
  }

  close(): void {
    if (this.#db.isOpen) this.#db.close()
  }

  schemaVersion(): number {
    return Number(this.#db.prepare('PRAGMA schema_version').get()!.schema_version)
  }

  schema({ includeViews = false } = {}): Table[] {
    const tables = this.#db
      .prepare(
        "SELECT name, sql FROM main.sqlite_schema WHERE (type='table' OR (? AND type='view')) AND name NOT GLOB 'sqlite_*' ORDER BY type,name",
      )
      .all(Number(includeViews))
    const columns = this.#db.prepare(
      `SELECT name, type, "notnull", pk FROM pragma_table_xinfo(?, 'main') WHERE hidden <> 1 ORDER BY cid`,
    )
    return tables.map(({ name, sql }) => ({
      name: String(name),
      sql: String(sql),
      columns: columns.all(String(name)).map(c => ({
        name: String(c.name),
        type: String(c.type),
        notnull: Boolean(c.notnull),
        pk: Boolean(c.pk),
      })),
    }))
  }

  #transaction<T>(work: () => T): T {
    this.#db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      this.#db.exec('COMMIT')
      return result
    } catch (error) {
      if (this.#db.isTransaction) this.#db.exec('ROLLBACK')
      throw error
    }
  }

  #statement<T>(
    mode: Mode,
    sql: string,
    work: (stmt: StatementSync, operation?: number) => T,
    dependencies?: Dependencies,
  ): T {
    if (typeof sql !== 'string' || sql.includes('\0')) throw new Error('Invalid SQL')
    const rules = policy(mode, dependencies)
    this.#db.setAuthorizer(rules.authorize)
    try {
      const statement = this.#db.prepare(sql)
      try {
        const source = statement.sourceSQL
        const first = firstToken(source)?.toUpperCase()
        if (mode === 'query' || mode === 'mutation') {
          if (firstToken(sql.slice(source.length))) throw new Error('Expected a single SQL statement')
          const allowed =
            mode === 'query'
              ? ['SELECT', 'WITH', 'VALUES'].includes(first ?? '')
              : rules.operation() && ['INSERT', 'UPDATE', 'DELETE', 'REPLACE', 'WITH'].includes(first ?? '')
          if (!allowed) throw new Error('Expected a SQL ' + mode)
        } else if (mode === 'evolve') checkAdditive(source)
        else if (first === 'PRAGMA' || first === 'VACUUM') throw new Error('Forbidden migration statement')
        return work(statement, rules.operation())
      } finally {
        ;(statement as StatementSync & { close?: () => void }).close?.()
      }
    } finally {
      this.#db.setAuthorizer(null)
    }
  }

  validate(kind: Kind, sql: string): string[] {
    return this.describe(kind, sql).params
  }

  /** SQLite provides access information during prepare, without executing a draft. */
  describe(kind: Kind, sql: string) {
    if (kind !== 'query' && kind !== 'mutation') throw new Error('Invalid SQL kind')
    const deps: Dependencies = { reads: [], updates: [], writes: new Set() }
    return this.#statement(
      kind,
      sql,
      stmt => ({
        params: parameters(stmt.sourceSQL),
        columns: stmt.columns().map(column => column.name),
        ...deps,
      }),
      deps,
    )
  }

  execute(kind: Kind, sql: string, params: Record<string, unknown> = {}): Result {
    if (kind !== 'query' && kind !== 'mutation') throw new Error('Invalid SQL kind')
    const values = bind(params)
    const run = () =>
      this.#statement(kind, sql, (stmt, op) => {
        for (const name of parameters(stmt.sourceSQL)) {
          if (!Object.hasOwn(values, ':' + name)) throw new Error('Missing SQL parameter: ' + name)
        }
        stmt.setAllowBareNamedParameters(false)
        stmt.setReadBigInts(true)
        // Enforce limits before COMMIT, including UPDATE/INSERT ... RETURNING.
        const rows: Result['rows'] = []
        let bytes = 0
        for (const row of stmt.iterate(values)) {
          const record = Object.fromEntries(
            Object.entries(row).map(([key, v]) => [key, typeof v === 'bigint' ? integer(v) : v]),
          )
          bytes += Buffer.byteLength(JSON.stringify(record)) + 1
          if (rows.length >= 10000 || bytes > 8 * 1024 * 1024) {
            throw new Error('Too many results. Use pagination, aggregation or a LIMIT.')
          }
          rows.push(record)
        }
        if (kind === 'query') return { rows, changes: 0, lastInsertRowid: null }
        const metadata = this.#db.prepare('SELECT changes() AS n, last_insert_rowid() AS id')
        metadata.setReadBigInts(true)
        const { n, id } = metadata.get()!
        return {
          rows,
          changes: Number(n),
          lastInsertRowid: op === C.SQLITE_INSERT && n ? integer(id as bigint) : null,
        }
      })
    // OR FAIL can otherwise persist a prefix of a failed multi-row mutation.
    return kind === 'mutation' ? this.#transaction(run) : run()
  }

  #script(mode: 'migrate' | 'evolve', sql: string, beforeCommit?: () => void): void {
    if (typeof sql !== 'string' || sql.includes('\0')) throw new Error('Invalid SQL')
    this.#transaction(() => {
      while (firstToken(sql)) {
        const length = this.#statement(mode, sql, stmt => {
          if (parameters(stmt.sourceSQL).length) throw new Error('Setup SQL cannot have parameters')
          stmt.run()
          return stmt.sourceSQL.length
        })
        sql = sql.slice(length)
      }
      beforeCommit?.()
    })
  }

  migrate(sql: string): void {
    this.#script('migrate', sql)
  }

  evolve(sql: string, beforeCommit?: () => void): void {
    this.#script('evolve', sql, beforeCommit)
  }
}
