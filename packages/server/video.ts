import type { IncomingMessage, ServerResponse } from 'node:http'
import { pipeline } from 'node:stream/promises'
import { openVideo } from '../runtime/assets.js'

// Browser seeking uses a single byte range, including suffix ranges near EOF.
function byteRange(value: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value)
  if (!match || (!match[1] && !match[2])) return
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  return start <= end ? { start, end } : undefined
}

export async function serveVideo(req: IncomingMessage, res: ServerResponse, dir: string, name: string) {
  const { file, size, type } = await openVideo(dir, name)
  try {
    res.setHeader('Accept-Ranges', 'bytes')
    res.setHeader('Content-Type', type)
    const range = req.method === 'HEAD' ? undefined : req.headers.range
    const bounds = range ? byteRange(range, size) : { start: 0, end: size - 1 }
    if (!bounds) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + size })
      res.end()
      return
    }
    const { start, end } = bounds
    if (range) res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
    res.writeHead(range ? 206 : 200, { 'Content-Length': end - start + 1 })
    if (req.method === 'HEAD') res.end()
    else await pipeline(file.createReadStream({ start, end, autoClose: false }), res)
  } finally {
    await file.close()
  }
}
