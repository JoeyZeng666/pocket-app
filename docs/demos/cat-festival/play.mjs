// A local completion adapter. It streams one prewritten change, without a model or a network call.
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import {
  applyChange,
  currentRevision,
  init,
  saveAsset,
  startServer,
  Store,
} from '../../../dist/runtime/index.js'

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8')
export const films = [
  ['月球来信', '汤圆', 'moon'],
  ['橘子海', '柚子', 'sea'],
  ['午夜侦探', '墨墨', 'night'],
]
export const prompt = '首轮平票了！只让并列第一的猫加赛。先拿到两票的赢得金爪奖，保留全部首轮票数和海报。'
export const assistant = {
  name: '本地剧本回放',
  greeting:
    '五张票，两个第一。点击发送，看看工作台如何保留海报和票数，再追加一轮加赛。\n\n这是预写好的离线演示，不会调用模型。展开运行过程可以查看 SQL 和页面源码。',
  prompt,
}

export async function playChange(
  _,
  __,
  emit,
  signal,
  _retry,
  _resume,
  { request, source, onTool, tables },
) {
  if (![prompt, '加赛'].includes(request)) throw Error('本地回放只演示一次加赛升级。请发送「加赛」。')
  // Protect hand edits, the upgraded program and any other app opened in this session.
  if (source !== read('first.oui')) throw Error('页面已经变化。请在新的演示副本上重试。')
  const tool = {
    type: 'tool',
    name: 'inspect_table',
    id: 'check-ballots',
    input: JSON.stringify({ name: 'ballots' }),
  }
  onTool({ ...tool, phase: 'running' })
  const started = performance.now()
  const columns = tables.find(t => t.name === 'ballots')?.columns
  const ok = columns?.some(column => column.name === 'film_id')
  onTool({
    ...tool,
    phase: ok ? 'success' : 'error',
    durationMs: performance.now() - started,
    output: JSON.stringify(columns ?? [], null, 2),
  })
  if (!ok) throw Error('找不到首轮选票，请重新开始演示。')
  await pause(850, undefined, { signal })
  emit('===SQL===\n')
  for (const line of read('runoff.sql').trimEnd().split('\n')) {
    emit(line + '\n')
    await pause(170, undefined, { signal })
  }
  emit('===UI===\n')
  for (const line of read('runoff.oui').trimEnd().split('\n')) {
    emit(line + '\n')
    await pause(115, undefined, { signal })
  }
  return { input: 0, output: 0 }
}

export async function startFestival(dir, port = 0) {
  const app = init(join(dir, '猫猫电影节'))
  const { check } = await applyChange(app, currentRevision(app), read('first.oui'), read('first.sql'))
  const sql = id => check.statements.find(s => s.id === id).sql
  const db = new Store(app.db)
  try {
    for (const [film, name, key] of films) {
      const file = key + '.png'
      const bytes = readFileSync(new URL('posters/' + file, import.meta.url))
      const photo = saveAsset(app.assets, file, bytes).path
      db.execute('mutation', sql('register'), { film, name, photo })
    }
    for (const id of [1, 2, 3, 1, 2]) db.execute('mutation', sql('ballot1'), { id })
  } finally {
    db.close()
  }
  return startServer({
    studio: true,
    dir: app.root,
    workspace: join(dir, 'workspace'),
    port,
    complete: playChange,
    assistant,
  })
}

if (import.meta.main) {
  const dir = mkdtempSync(join(tmpdir(), 'pocket-festival-'))
  process.env.POCKET_APP_HOME = join(dir, 'home')
  const server = await startFestival(dir, Number(process.argv[2] ?? 0))
  console.log('猫猫电影节 · 本地剧本回放', server.url + '?lang=zh')
  console.log('Demo folder', join(dir, '猫猫电影节'))
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void server.close())
}
