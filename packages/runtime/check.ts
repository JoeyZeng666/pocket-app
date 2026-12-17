import type { Store } from './storage.js'
import { hash, openApp, readSource, sourceLimit, inspectStore, type AppFiles } from './files.js'
import { AppError, describe } from './errors.js'
import { revisionOf } from './revision.js'
import { entryName, readScript, type ScriptBinding } from './scripts.js'
import { parseProgram, type Diagnostic } from './program.js'
export type { Diagnostic } from './program.js'

export type Statement = { id: string; kind: 'query' | 'mutation'; sql: string; params: string[] }
export type Check = {
  ok: boolean
  revision: string
  statements: Statement[]
  scripts: ScriptBinding[]
  errors: Diagnostic[]
  warnings: Diagnostic[]
  fields: { label: string; type: string; statement: string }[]
}

type Program = ReturnType<typeof parseProgram>
type StatementInfo = ReturnType<Store['describe']>
type Metadata = Map<string, StatementInfo>

function checkViews({ views, fail }: Program, info: Metadata) {
  for (const view of views) {
    const query = info.get(view.query)
    if (!query) continue
    const missing = view.keys.filter(key => !query.columns.includes(key))
    if (missing.length)
      fail(
        'VIEW_COLUMNS',
        view.name +
          ' needs ' +
          missing.join(', ') +
          ' in ' +
          view.query +
          ' using exact SQL aliases. Found ' +
          query.columns.join(', ') +
          '.',
        view.id,
      )
  }
}

function readsColumn(query: StatementInfo, { table, column }: StatementInfo['updates'][number]) {
  return query.reads.some(r => r.table === table && r.column === column)
}

// A list must be re-read after a write. A detail can also be invalidated
// by changing its selection instead of rerunning the detail query.
function missesRefresh(steps: string[], mutation: string, query: string, selection?: string) {
  const write = steps.lastIndexOf(mutation)
  return (
    write >= 0 && steps.lastIndexOf(query) < write && (!selection || steps.lastIndexOf(selection) < write)
  )
}

function checkRefresh(
  { selections, actions, calls, lines }: Program,
  info: Metadata,
  warnings: Diagnostic[],
) {
  const reads = calls.filter(call => call.kind === 'query')
  const writes = calls.filter(call => call.kind === 'mutation')
  for (const [queryId, selected] of selections) {
    const query = info.get(queryId)
    if (!query) continue
    for (const mutation of writes) {
      const id = mutation.id
      const detail = info.get(id)
      if (!detail || !query.reads.some(r => detail.writes.has(r.table))) continue
      if (!mutation.states.has(selected)) continue
      const notRead = detail.updates.filter(
        u => query.reads.some(r => r.table === u.table) && !readsColumn(query, u),
      )
      if (notRead.length)
        warnings.push({
          code: 'HIDDEN_UPDATE',
          line: lines.get(queryId),
          statement: queryId,
          message:
            id +
            ' updates ' +
            notRead.map(u => u.column).join(', ') +
            ' but this record list never reads it. Show editable values in each record with AS value or AS badge. Leave other rows unchanged. A separate detail view alone will disappear on reload.',
        })
      const affected = actions.filter(steps => steps.includes(id))
      if (!affected.length) continue
      if (affected.some(steps => missesRefresh(steps, id, queryId))) {
        warnings.push({
          code: 'STALE_LIST',
          line: lines.get(id),
          statement: id,
          message: 'Refresh the affected Records list with @Run(' + queryId + ') after @Run(' + id + ').',
        })
      }
      for (const other of reads) {
        const key = other.id
        if (key === queryId || !other.states.has(selected)) continue
        const related = info.get(key)
        if (!related?.reads.some(r => detail.writes.has(r.table))) continue
        if (detail.updates.length && !detail.updates.some(u => readsColumn(related, u))) continue
        if (affected.some(steps => missesRefresh(steps, id, key, selected))) {
          warnings.push({
            code: 'STALE_DETAIL',
            line: lines.get(id),
            statement: id,
            message:
              'The selected record may still show old data. After @Run(' +
              id +
              '), refresh the detail query with @Run(' +
              key +
              ') or clear the selection with @Reset(' +
              selected +
              ').',
          })
        }
      }
    }
  }
}

function sameKeys(expected: string[], actual: string[]) {
  return expected.length === actual.length && expected.every(key => actual.includes(key))
}

function bind(program: Program, result: Check, db: Store, app?: AppFiles) {
  const { fail, calls } = program
  const { statements, scripts } = result
  const info: Metadata = new Map()
  const signatures = new Map<string, string[]>()
  for (const { id, kind, tool, keys } of calls) {
    if (tool.startsWith('Scripts/')) {
      if (kind !== 'mutation') {
        fail('SCRIPT_TRIGGER', 'Scripts require Mutation and an explicit @Run action.', id)
        continue
      }
      try {
        if (app) readScript(app, tool)
        else entryName(tool)
        const signature = signatures.get(tool)
        if (signature && !sameKeys(signature, keys))
          throw new Error('All actions for the same script must declare the same parameter names.')
        signatures.set(tool, keys)
        scripts.push({ id, file: tool, params: keys })
      } catch (error) {
        fail('INVALID_SCRIPT', describe(error), id)
      }
      continue
    }
    const sql = tool
    try {
      const metadata = db.describe(kind, sql)
      info.set(id, metadata)
      const { params } = metadata
      if (!sameKeys(params, keys)) {
        fail('SQL_PARAMETERS', 'Expected {' + params.join(', ') + '}, got {' + keys.join(', ') + '}.', id)
      }
      statements.push({ id, kind, sql, params })
    } catch (error) {
      const msg = describe(error)
      const code = /no such column/i.test(msg)
        ? 'SQL_UNKNOWN_COLUMN'
        : /no such table/i.test(msg)
          ? 'SQL_UNKNOWN_TABLE'
          : 'INVALID_SQL'
      fail(code, msg, id)
    }
  }

  checkViews(program, info)
  checkRefresh(program, info, result.warnings)
}

/** Pure source checks validate syntax. An app context also verifies script files. */
export function checkSource(source: string, db: Store, app?: AppFiles): Check {
  const result: Check = {
    ok: false,
    revision: app ? revisionOf(app, source, db.schemaVersion()) : hash(source),
    statements: [],
    scripts: [],
    errors: [],
    warnings: [],
    fields: [],
  }
  if (Buffer.byteLength(source) > sourceLimit) {
    result.errors.push({ code: 'SOURCE_LIMIT', message: 'app.oui exceeds 256 KiB.' })
    return result
  }
  try {
    bind(parseProgram(source, result), result, db, app)
  } catch (error) {
    result.errors.push({ code: 'PARSE', message: describe(error) })
  }
  result.ok = !result.errors.length
  return result
}

export function check(dir: string) {
  const app = openApp(dir)
  return inspectStore(app.db, store => checkSource(readSource(app), store, app))
}

export function validated(report: Check) {
  if (!report.ok) {
    throw new AppError(
      'INVALID_APP',
      report.errors
        .slice(0, 12)
        .map(d => (d.line ? 'Line ' + d.line + ' ' : '') + d.code + ': ' + d.message)
        .join('\n'),
      422,
    )
  }
  return report
}
