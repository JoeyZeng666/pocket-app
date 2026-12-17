import type { GenerationEvent } from './events.js'
import { readSource, inspectStore, type AppFiles } from '../runtime/files.js'
import { assertCurrent } from '../runtime/revision.js'
import { AppError, describe } from '../runtime/errors.js'
import { piCompletion, type Completion } from './pi.js'
import { instructions, scriptInstructions } from './prompt.js'
import { applyChange } from '../runtime/change.js'
import type { Check } from '../runtime/check.js'

// Review the staged schema once. These are editing hints, not restrictions
// on a hand-authored app. Selection-dependent detail views can be intentional.
function reviewDraft(report: Check, request: string) {
  const reviewable = new Set([
    'SELECTION_FEEDBACK',
    'HIDDEN_UPDATE',
    'STALE_LIST',
    'STALE_DETAIL',
    'REPEATED_FIELD',
    'UNUSED_MUTATION',
  ])
  const messages = report.warnings
    .filter(w => reviewable.has(w.code))
    .map(w => w.statement + ' ' + w.message)
  // Only enforce explicit, quoted type/label pairs. Never infer a data model
  // or a field's intended type from a business term such as "price".
  const fields =
    /\b(text|textarea|date|time|number|month|email|search|password|select|file)\s+(?:field|input|upload|selector)\s+["“]([^"”\n]+)["”]/gi
  for (const [, type, label] of request.matchAll(fields)) {
    if (!type || !label) continue
    const actual = report.fields.find(f => f.label === label)
    if (actual && actual.type !== type.toLowerCase())
      messages.push(actual.statement + ' must use the requested ' + type + ' control for "' + label + '".')
  }
  if (messages.length) throw new AppError('INVALID_APP', messages.slice(0, 12).join('\n'))
}

const unfence = (text: string) => text.trimStart().replace(/^```(?:sql|oui|openui)?\s*/i, '')
const divider = /^[ \t]*===UI===[ \t]*\r?$/m

// Only forward the two authored artifacts. A marker or closing fence can be
// split across tokens, and a SQL string can itself contain "===UI===".
function streamDraft(emit: (event: GenerationEvent) => void) {
  let sqlSent = 0,
    uiSent = 0
  return (text: string) => {
    if (text.length > 300000) return
    const body = unfence(text)
    if (!body.startsWith('===SQL===')) return
    const marker = divider.exec(body)
    let sql = body.slice(9, marker?.index)
    if (!marker) {
      const last = sql.lastIndexOf('\n') + 1
      if ('===UI==='.startsWith(sql.slice(last).trim())) sql = sql.slice(0, last)
    }
    sql = sql.trim()
    if (sql.length > sqlSent) {
      emit({ type: 'schema', text: sql.slice(sqlSent) })
      sqlSent = sql.length
    }
    if (!marker) return
    const ui = body
      .slice(marker.index + marker[0].length)
      .trimStart()
      .replace(/\n[ \t]*`{1,3}\s*$/, '\n')
    if (ui.length > uiSent) {
      emit({ type: 'preview', text: ui.slice(uiSent) })
      uiSent = ui.length
    }
  }
}

export function sections(text: string) {
  const clean = unfence(text).replace(/```\s*$/, '')
  const pieces = clean.split(divider)
  const [sql, source] = pieces
  if (!sql?.startsWith('===SQL===') || pieces.length !== 2 || !source?.trim()) {
    throw new AppError(
      'INVALID_OUTPUT',
      'Expected ===SQL=== then ===UI=== on separate lines, with a complete root = App(...) program.',
    )
  }
  return { sql: sql.slice(9).trim(), source: source.trim() + '\n' }
}

export async function generate(
  app: AppFiles,
  revision: string,
  request: string,
  emit: (event: GenerationEvent) => void,
  signal: AbortSignal,
  complete: Completion = piCompletion(),
  publish: typeof applyChange = applyChange,
) {
  signal.throwIfAborted()
  const opened = performance.now()
  assertCurrent(app, revision)
  const original = readSource(app)
  const tables = inspectStore(app.db, db => db.schema({ includeViews: true }))
  const prompt =
    'Current SQLite definitions:\n' +
    tables.map(t => t.sql).join(';\n') +
    '\nCurrent app.oui:\n' +
    original +
    '\nUser request:\n' +
    request
  emit({
    type: 'context',
    tables: tables.length,
    names: tables.slice(0, 48).map(t => t.name.slice(0, 128)),
    sourceBytes: Buffer.byteLength(original),
    durationMs: performance.now() - opened,
  })
  let correction = '',
    input = 0,
    output = 0
  for (let attempt = 1; attempt <= 2; attempt++) {
    signal.throwIfAborted()
    emit({ type: 'start', attempt })
    let text = ''
    const stream = streamDraft(emit)
    const tokens = await complete(
      prompt.includes('Scripts/') ? instructions + scriptInstructions : instructions,
      prompt + correction,
      delta => {
        text += delta
        stream(text)
      },
      signal,
      waitMs => emit({ type: 'retry', waitMs }),
      () => emit({ type: 'resume' }),
      {
        request,
        source: original,
        tables,
        onTool: event => emit({ ...event, id: attempt + '-' + event.id }),
        onTextOnly: () => emit({ type: 'text_only' }),
      },
    )
    input += tokens.input
    output += tokens.output
    signal.throwIfAborted()
    const checking = performance.now()
    let saving = checking
    emit({ type: 'validate', draftBytes: Buffer.byteLength(text) })
    try {
      const { source, sql } = sections(text)
      const review = (report: Check) => {
        if (attempt === 1) reviewDraft(report, request)
        signal.throwIfAborted()
        const queries = report.statements.filter(s => s.kind === 'query').length
        saving = performance.now()
        emit({
          type: 'saving',
          validationMs: saving - checking,
          queries,
          mutations: report.statements.length - queries,
          scripts: report.scripts.length,
          schema: !!sql,
        })
      }
      const { check } = await publish(app, revision, source, sql, signal, review)
      const result = {
        type: 'done' as const,
        attempts: attempt,
        input,
        output,
        revision: check.revision,
        saveMs: performance.now() - saving,
      }
      emit(result)
      return result
    } catch (error) {
      if (
        signal.aborted ||
        attempt === 2 ||
        !(error instanceof AppError) ||
        !['INVALID_APP', 'INVALID_OUTPUT', 'INVALID_SCHEMA'].includes(error.code)
      )
        throw error
      const message = describe(error)
      emit({ type: 'repair', message, validationMs: performance.now() - checking })
      correction =
        '\nYour previous draft did not pass validation:\n' +
        text.slice(0, 40000) +
        '\nError:\n' +
        message +
        '\nPlease correct it. Return both complete sections.'
    }
  }
  throw new Error('Failed to generate an app.')
}
