import type { IncomingMessage, ServerResponse } from 'node:http'
import { AppError } from '../runtime/errors.js'
export async function readBody(req: IncomingMessage, limit = 512 * 1024) {
  let size = 0
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new AppError('BODY_LIMIT', 'Request too large.', 413)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
export function respond(res: ServerResponse, body: unknown, code = 200) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

export async function jsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const value = JSON.parse((await readBody(req)).toString('utf8'))
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new AppError('BAD_REQUEST', 'Send a JSON object.')
  return value
}

export function disconnect(res: ServerResponse) {
  const control = new AbortController()
  res.once('close', () => {
    if (!res.writableEnded) control.abort()
  })
  if (res.destroyed) control.abort()
  return control.signal
}
