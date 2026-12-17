import type { saveAsset } from '../runtime/assets.js'
import type { Check } from '../runtime/check.js'
import type { GenerationEvent } from '../studio/events.js'
import type { Store } from '../runtime/storage.js'
import { chineseUI, withLanguage } from '../ui/locale.js'

export type Current = Check & { name: string; source: string }
export type { Session } from '../server/studio.js'
export type Schema = ReturnType<Store['schema']>
export type Rows = ReturnType<Store['execute']>
export type Asset = ReturnType<typeof saveAsset>

const token = document.querySelector<HTMLMetaElement>('meta[name=pocket-token]')!.content
const appName = () => new URLSearchParams(location.search).get('app') || ''
export const appURL = (name: string) => withLanguage('/app?app=' + encodeURIComponent(name))
export const assetURL = (path: string, name = appName()) =>
  path?.startsWith('asset/') && !/[\\/]/.test(path.slice(6))
    ? '/asset/' + encodeURIComponent(path.slice(6)) + '?app=' + encodeURIComponent(name)
    : ''

async function send(path: string, body?: unknown, signal?: AbortSignal) {
  const url = new URL('/api/' + path, location.origin)
  url.searchParams.set('app', appName())
  const result = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    signal,
    headers: {
      'x-pocket-token': token,
      'content-type': body instanceof File ? 'application/octet-stream' : 'application/json',
    },
    body: body instanceof File ? body : JSON.stringify(body),
  })
  if (!result.ok) {
    const { error, code } = await result.json()
    if (chineseUI) {
      if (code === 'INTERPRETER')
        throw new Error('没有找到可用的 Python。请先准备好解释器，或设置 POCKET_PYTHON 的绝对路径。')
      if (code === 'BAD_CONTENT' || code === 'BAD_ASSET')
        throw new Error('文件内容或格式不符，请选择支持的图片、MP4、PDF 或文本。')
      if (code === 'FILE_LIMIT') throw new Error('请选择非空文件，最大 12 MiB。')
      if (code === 'EXISTS') throw new Error('该名称已被占用，请换个名称。')
      if (path === 'execute' && /UNIQUE constraint failed/i.test(error))
        throw new Error('这条记录已经存在，请检查重复的内容。')
      if (
        path === 'execute' &&
        /CHECK constraint failed|NOT NULL constraint failed|cannot store .* value in .* column/i.test(error)
      )
        throw new Error('记录未保存，请检查必填项、数值和日期。')
    }
    throw new Error(error || 'Request failed')
  }
  return result
}
export async function api<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  return (await send(path, body, signal)).json()
}
export async function upload(file: File) {
  return (await api<Asset>('upload?name=' + encodeURIComponent(file.name), file)).path
}
export async function generate(
  prompt: string,
  revision: string,
  onEvent: (event: GenerationEvent) => void,
  signal: AbortSignal,
  example?: string,
) {
  const result = await send('generate', { prompt, revision, example }, signal)
  const reader = result.body!.pipeThrough(new TextDecoderStream()).getReader()
  let pending = '',
    done = false
  for (;;) {
    const chunk = await reader.read()
    if (chunk.done) break
    const events = (pending + chunk.value).split('\n')
    pending = events.pop()!
    for (const value of events) {
      const event: GenerationEvent = JSON.parse(value)
      if (event.type === 'error') throw new Error(event.message)
      if (event.type === 'done') done = true
      onEvent(event)
    }
  }
  if (!done) throw new Error('Stream interrupted. Reload to check the saved version.')
}
