import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import { AppError, describe, required } from '../runtime/errors.js'
import { saveAsset, readAsset, maxAssetSize } from '../runtime/assets.js'
import { Workspace } from '../runtime/workspace.js'
import { currentRevision } from '../runtime/revision.js'
import { Executor } from '../runtime/execute.js'
import { Actions } from './actions.js'
import { disconnect, jsonBody, readBody, respond } from './http.js'
import { studioRoutes, type StudioOptions } from './studio.js'
import { serveVideo } from './video.js'

export type ServerOptions = StudioOptions & {
  dir?: string
  studio?: boolean
  workspace?: string
  port?: number
}
export async function startServer(options: ServerOptions) {
  const { studio = false, port = 0 } = options
  const workspace = new Workspace(options.dir, studio, options.workspace)

  const token = randomBytes(32).toString('base64url')
  const executor = new Executor()
  const actions = new Actions(executor)
  let edit = studio ? studioRoutes(workspace, executor, options) : undefined
  const js = readFileSync(new URL('../public/client.js', import.meta.url))
  const css = readFileSync(new URL('../public/client.css', import.meta.url))
  let origin = ''
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'; object-src 'none'",
    )
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Referrer-Policy', 'no-referrer')
    handler(req, res).catch(error => {
      if (res.headersSent) {
        res.end()
        return
      }
      respond(
        res,
        { error: describe(error), code: error instanceof AppError ? error.code : 'REQUEST_FAILED' },
        error instanceof AppError ? error.status : 400,
      )
    })
  })
  async function handler(req: IncomingMessage, res: ServerResponse) {
    if (
      'http://' + req.headers.host !== origin ||
      (req.headers.origin && req.headers.origin !== origin) ||
      (req.headers['sec-fetch-site'] &&
        !['same-origin', 'none'].includes(String(req.headers['sec-fetch-site'])))
    ) {
      throw new AppError('ORIGIN', 'Local origin required.', 403)
    }
    const url = new URL(req.url || '/', origin)
    const path = url.pathname
    const get = req.method === 'GET'
    const name = url.searchParams.get('app') || workspace.first
    if (get && (path === '/' || path === '/app')) {
      const mode = studio && path === '/' ? 'studio' : 'app'
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return res.end(
        '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="pocket-token" content="' +
          token +
          '"><title>PocketApp</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/client.css"><script type="module" src="/client.js"></script></head><body data-mode="' +
          mode +
          '"><div id="root"></div></body></html>',
      )
    }
    if (get && (path === '/client.js' || path === '/client.css')) {
      res.writeHead(200, {
        'Content-Type': path.endsWith('js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8',
      })
      return res.end(path.endsWith('js') ? js : css)
    }
    if ((get || req.method === 'HEAD') && path.startsWith('/asset/')) {
      const { assets } = workspace.get(name)
      const filename = decodeURIComponent(path.slice(7))
      res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'")
      if (/\.mp4$/i.test(filename)) return serveVideo(req, res, assets, filename)
      const file = readAsset(assets, filename)
      if (!file.type.startsWith('image/')) res.setHeader('Content-Disposition', 'attachment')
      res.writeHead(200, { 'Content-Type': file.type })
      return res.end(file.bytes)
    }
    if (!path.startsWith('/api/')) throw new AppError('NOT_FOUND', 'Not found.', 404)
    if (req.headers['x-pocket-token'] !== token)
      throw new AppError('TOKEN', 'Reload the page to start a session.', 403)
    if (!get && req.method !== 'POST') throw new AppError('METHOD', 'Unexpected method.', 405)

    if (!get && path === '/api/upload') {
      const filename = required(url.searchParams.get('name'), 'filename')
      const bytes = await readBody(req, maxAssetSize)
      return respond(res, saveAsset(workspace.get(name).assets, filename, bytes))
    }

    const body = get ? {} : await jsonBody(req)
    if (get && path === '/api/revision')
      return respond(res, { revision: currentRevision(workspace.get(name)) })
    if (get && path === '/api/current')
      return respond(res, { name, ...actions.current(workspace.get(name)) })
    if (!get && path === '/api/execute')
      return respond(res, await actions.execute(workspace.get(name), body, disconnect(res)))
    if (!edit) throw new AppError('STUDIO_ONLY', 'Requires Studio.', 403)
    return edit(res, name, get, path, body)
  }
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw new Error('Unable to start the local server.')
  origin = 'http://127.0.0.1:' + addr.port
  return {
    url: origin + '/',
    async close() {
      edit = undefined
      executor.close()
      const closed = once(server, 'close')
      server.close()
      server.closeAllConnections()
      await closed
    },
  }
}
