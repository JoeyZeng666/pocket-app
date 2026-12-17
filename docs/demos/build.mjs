// Reuse the checked-in templates. Only their table definitions enter the new app.
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { init, readSource, startServer, Store } from '../../dist/runtime/index.js'
import { streamChange } from './stream.mjs'

const demos = {
  travel: {
    title: '旅行冲印社',
    entry: 'poster.py',
    prompt: '做本旅行相册。每站记下地点、日期、照片和分类花费，算出总额。',
    upgrade: {
      table: 'stops',
      column: 'photo',
      shortcut: '冲印',
      prompt: '接上 Scripts/poster.py，点照片换封面，一键生成海报。加上分类账单和冲印记录，保留原图。',
    },
    greeting: '点发送，从空白页做一本旅行相册。记下几站后，再发「冲印」，把准备好的海报脚本接到按钮上。',
  },
  expense: {
    title: '票据记账本',
    prompt: '做一个中文记账本。每笔支出记下名称、金额和分类，附一张小票，自动统计本月支出。',
    upgrade: {
      table: 'expenses',
      column: 'receipt',
      shortcut: '预算',
      prompt: '加上月度预算、分类占比和每日趋势。显示还剩多少钱，保留原来的账目和小票。',
    },
    greeting: '点发送，先做一个记账本。记下两笔支出后，再发「预算」，给同一本账加上月度计划。',
  },
  photo: {
    title: '照片工作室',
    entry: 'crop.py',
    prompt:
      '做个照片工作室。把上传的照片、裁剪比例和 JPEG 质量传给 Scripts/crop.py，预览成片，保存导出记录。',
    greeting: '点发送来搭建页面。脚本已经放进 Scripts 文件夹，等你检查并允许后才会运行。',
  },
}

function definitions(example, upgrade) {
  const db = new Store(':memory:')
  try {
    db.migrate(readFileSync(new URL('seed.sql', example), 'utf8'))
    const { rows } = db.execute(
      'query',
      'SELECT tbl_name, sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY rowid',
    )
    const initial = [],
      additions = []
    for (const row of rows) {
      const statements = upgrade && row.tbl_name !== upgrade.table ? additions : initial
      statements.push(row.sql.replace(/^CREATE (TABLE|INDEX) /, 'CREATE $1 IF NOT EXISTS ') + ';')
    }
    return { initial: initial.join('\n'), additions: additions.join('\n') }
  } finally {
    db.close()
  }
}

export function startDemo(name, dir) {
  if (!Object.hasOwn(demos, name)) throw Error('Choose ' + Object.keys(demos).join(', '))
  const demo = demos[name]
  const example = new URL('../../examples/' + name + '/', import.meta.url)
  const app = init(join(dir, demo.title))
  if (demo.entry) copyFileSync(new URL('Scripts/' + demo.entry, example), join(app.scripts, demo.entry))
  const blank = readSource(app)
  const { upgrade } = demo
  const final = readFileSync(new URL('app.oui', example), 'utf8')
  const first = upgrade ? readFileSync(new URL(name + '/first.oui', import.meta.url), 'utf8') : final
  const { initial, additions } = definitions(example, upgrade)
  const assistant = {
    name: '本地回放',
    greeting: demo.greeting + '\n\n按预写步骤回放，不调用模型。照片和记录会保存在这个应用里。',
    prompt: demo.prompt,
  }
  function complete(_system, _input, emit, signal, _retry, _resume, turn) {
    const { request, source, tables } = turn
    if (source === blank && !tables.length && request === demo.prompt)
      return streamChange(emit, signal, initial, first)
    if (upgrade && source === first && [upgrade.prompt, upgrade.shortcut].includes(request))
      return streamChange(emit, signal, additions, final, {
        turn,
        table: upgrade.table,
        column: upgrade.column,
      })
    throw Error('这段回放只接受指定的步骤。已修改的页面会保留，重新运行命令可以从头开始。')
  }
  return startServer({
    dir: app.root,
    studio: true,
    workspace: join(dir, 'workspace'),
    assistant,
    complete,
  })
}

if (import.meta.main) {
  const dir = mkdtempSync(join(tmpdir(), 'pocket-demo-'))
  process.env.POCKET_APP_HOME = join(dir, 'home')
  const name = process.argv[2]
  const host = await startDemo(name, dir)
  console.log('本地回放', host.url + '?lang=zh')
  console.log('应用目录', join(dir, demos[name].title))
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void host.close())
}
