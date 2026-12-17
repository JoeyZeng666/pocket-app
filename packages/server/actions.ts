import { createHmac, randomBytes } from 'node:crypto'
import { AppError } from '../runtime/errors.js'
import { checkSource, validated, type Check } from '../runtime/check.js'
import { type AppFiles, inspectStore, readSource } from '../runtime/files.js'
import { requireRevision, revisionOf } from '../runtime/revision.js'
import type { Executor } from '../runtime/execute.js'
import type { Store } from '../runtime/storage.js'
import { prepareScript, runScript } from '../runner/local.js'

export type ScriptResponse =
  { review: { file: string; source: string; approval: string } } | { data: Record<string, unknown> }

// Renderer keys are opaque. A caller cannot supply SQL, a script path, or argv.
// Review tickets are tied to the server, app, revision, interpreter and entry bytes.
export class Actions {
  private readonly reports = new Map<string, Check>()
  private readonly secret = randomBytes(32)
  private readonly approved = new Map<string, string>()
  private readonly running = new Set<string>()

  constructor(private readonly executor: Executor) {}

  current(app: AppFiles) {
    const source = readSource(app)
    const report = inspectStore(app.db, db => {
      const previous = this.reports.get(app.root)
      if (
        previous?.ok &&
        !previous.scripts.length &&
        previous.revision === revisionOf(app, source, db.schemaVersion())
      )
        return previous
      const result = checkSource(source, db, app)
      this.reports.set(app.root, result)
      return result
    })
    return { source, ...report }
  }

  async execute(
    app: AppFiles,
    body: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<ReturnType<Store['execute']> | ScriptResponse> {
    const { id, revision, params, approval } = body
    if (
      Object.keys(body).some(key => !['id', 'revision', 'params', 'approval'].includes(key)) ||
      !params ||
      typeof params !== 'object' ||
      Array.isArray(params)
    )
      throw new AppError('BAD_PARAMS', 'Send the declared action ID and its parameters.')

    const current = this.current(app)
    requireRevision(current.revision, typeof revision === 'string' ? revision : '')
    validated(current)
    const sql = current.statements.find(s => s.id === id)
    if (sql)
      return this.executor.execute({
        root: app.root,
        revision: current.revision,
        kind: sql.kind,
        sql: sql.sql,
        params: params as Record<string, unknown>,
      })

    const binding = current.scripts.find(s => s.id === id)
    if (!binding) throw new AppError('UNKNOWN_STATEMENT', 'Unknown statement.', 403)
    const job = prepareScript(app, binding, params)
    const key = JSON.stringify([app.root, binding.file])
    const ticket = createHmac('sha256', this.secret)
      .update(JSON.stringify([key, current.revision, job.interpreter, job.digest]))
      .digest('base64url')
    if (this.approved.get(key) !== ticket && approval !== ticket) {
      return { review: { file: job.file, source: job.source, approval: ticket } }
    }
    if (this.running.has(app.root))
      throw new AppError('BUSY', 'A script is already running in this app.', 409)
    this.approved.set(key, ticket)
    this.running.add(app.root)
    try {
      return { data: await runScript(job, signal) }
    } finally {
      this.running.delete(app.root)
    }
  }
}
