import type { ServerResponse } from 'node:http'
import { AppError, describe, required } from '../runtime/errors.js'
import { inspectStore } from '../runtime/files.js'
import { listAssets, removeAsset } from '../runtime/assets.js'
import { listScripts, readScript } from '../runtime/scripts.js'
import type { Workspace } from '../runtime/workspace.js'
import { examples } from '../runtime/templates.js'
import { applyChange } from '../runtime/change.js'
import { currentRevision, requireRevision } from '../runtime/revision.js'
import type { Executor } from '../runtime/execute.js'
import { generate } from '../studio/generate.js'
import { localExample } from '../studio/example.js'
import { settings, type Completion, piCompletion, validateProvider, type Settings } from '../studio/pi.js'
import { respond, disconnect } from './http.js'

export type StudioOptions = {
  complete?: Completion
  assistant?: { name: string; greeting: string; prompt: string }
}

export type Session = {
  name: string
  apps: string[]
  examples: typeof examples
  workspace?: string
  folder: string
  model: string
  configured: boolean
  fixed: boolean
  assistant?: StudioOptions['assistant']
}

export function studioRoutes(workspace: Workspace, executor: Executor, options: StudioOptions) {
  const { complete } = options
  const card = complete ? options.assistant : undefined
  const assistant = card && { name: card.name, greeting: card.greeting, prompt: card.prompt }
  const initial = settings()
  let temporary: Settings | undefined
  const fixed = !!complete || !!(initial.apiKey && initial.model)
  const pending = new Set<string>()

  return async function studioRequest(
    res: ServerResponse,
    name: string,
    get: boolean,
    path: string,
    body: Record<string, unknown>,
  ) {
    if (get && path === '/api/session') {
      const model = assistant?.name ?? temporary?.model ?? initial.model
      return respond(res, {
        name,
        apps: workspace.list(),
        examples,
        workspace: workspace.root,
        folder: name ? workspace.get(name).root : '',
        model,
        fixed,
        assistant,
        configured: fixed || !!temporary,
      } satisfies Session)
    }
    if (!get && path === '/api/provider') {
      if (fixed) throw new AppError('FIXED_PROVIDER', 'The provider is managed by the server.', 403)
      if (pending.size) throw new AppError('BUSY', 'Wait for the current change to finish.', 409)
      // Never re-use a credential for a different endpoint or return it to a client.
      temporary =
        body.clear === true
          ? undefined
          : validateProvider({
              apiKey: required(body.apiKey, 'API key').trim(),
              model: required(body.model, 'model').trim(),
              baseUrl: required(body.baseUrl, 'API base URL').trim().replace(/\/+$/, ''),
            })
      return respond(res, { ok: true })
    }
    if (!get && path === '/api/start') {
      const title = required(body.title, 'title').trim()
      const example = body.example === undefined ? undefined : required(body.example, 'example')
      const created = workspace.start(title, body.locale === 'en' ? 'en' : 'zh', example)
      return respond(res, { ...created, revision: currentRevision(workspace.get(created.name)) })
    }
    if (!get && path === '/api/create') {
      const title = required(body.name, 'name').trim()
      workspace.add(title, body.template === undefined ? 'blank' : required(body.template, 'template'), {
        locale: body.locale === 'en' ? 'en' : 'zh',
        sampleData: body.sampleData !== false,
      })
      return respond(res, { name: title })
    }
    const app = workspace.get(name)
    if (get && path === '/api/schema')
      return respond(
        res,
        inspectStore(app.db, db => db.schema({ includeViews: true })),
      )
    if (get && path === '/api/assets') return respond(res, listAssets(app.assets))
    if (get && path === '/api/scripts') return respond(res, listScripts(app))
    if (!get && path === '/api/script') {
      const { source, digest } = readScript(app, required(body.file, 'script entry'))
      return respond(res, { source, digest })
    }
    if (!get && path === '/api/remove') {
      const saved = removeAsset(app.assets, required(body.name, 'filename'))
      return respond(res, { ok: true, saved })
    }
    if (!get && path === '/api/read') {
      return respond(
        res,
        await executor.execute({
          root: app.root,
          revision: currentRevision(app),
          kind: 'query',
          sql: required(body.sql, 'SQL'),
          params: {},
        }),
      )
    }
    if (!get && (path === '/api/source' || path === '/api/generate')) {
      if (pending.has(app.root)) throw new AppError('BUSY', 'A change is in progress.', 409)
      const revision = required(body.revision, 'revision')
      requireRevision(currentRevision(app), revision)
      pending.add(app.root)
      const signal = disconnect(res)
      try {
        if (path === '/api/source') {
          const result = await executor.serialize(() =>
            applyChange(app, revision, required(body.source, 'source'), '', signal),
          )
          return respond(res, result.check)
        }
        const request = required(body.prompt, 'request')
        if (request.length > 12000)
          throw new AppError('PROMPT_LIMIT', 'Maximum prompt is 12,000 characters.')
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8' })
        const emit = (event: unknown) => {
          if (!res.destroyed) res.write(JSON.stringify(event) + '\n')
        }
        try {
          await generate(
            app,
            revision,
            request,
            emit,
            AbortSignal.any([signal, AbortSignal.timeout(180000)]),
            body.example === undefined
              ? (complete ?? piCompletion(temporary ?? initial))
              : localExample(required(body.example, 'example')),
            (...args) => executor.serialize(() => applyChange(...args)),
          )
        } catch (error) {
          emit({ type: 'error', message: describe(error) })
        }
        return res.end()
      } finally {
        pending.delete(app.root)
      }
    }
    throw new AppError('NOT_FOUND', 'No matching API route.', 404)
  }
}
