import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { browser } from '../tests/browser.mjs'
import { listTasks, score, prepareBase } from './lib/score.mjs'
import { init, startServer, readSource } from '../dist/runtime/index.js'
import { currentRevision } from '../dist/runtime/index.js'
import { instructions } from '../dist/studio/prompt.js'
import { generate } from '../dist/studio/generate.js'
import { describe } from '../dist/runtime/errors.js'

const { values } = parseArgs({
  options: {
    list: { type: 'boolean' },
    run: { type: 'boolean' },
    split: { type: 'string' },
    tasks: { type: 'string' },
    repeat: { type: 'string', default: '1' },
    jobs: { type: 'string', default: '1' },
    name: { type: 'string' },
  },
})
const all = listTasks()
const tasks = all.filter(
  t =>
    (!values.tasks || values.tasks.split(',').includes(t.id)) &&
    (!values.split || t.split === values.split),
)
if (!tasks.length) throw Error('No matching cases.')
if (values.list || !values.run) {
  console.table(tasks.map(({ id, split, level }) => ({ id, split, level })))
  console.log(
    'Use --run to call the provider. Choose --tasks id1,id2 or --split dev, optionally --repeat 3 --jobs 2.',
  )
  process.exit(0)
}
const repeat = Number(values.repeat),
  jobs = Number(values.jobs)
if (
  !Number.isSafeInteger(repeat) ||
  repeat < 1 ||
  repeat > 10 ||
  !Number.isSafeInteger(jobs) ||
  jobs < 1 ||
  jobs > 4
)
  throw Error('Use 1–10 repetitions and 1–4 parallel jobs.')
if (!process.env.OPENAI_API_KEY || !process.env.OPENAI_MODEL)
  throw Error('Set OPENAI_API_KEY and OPENAI_MODEL.')
const name = values.name || new Date().toISOString().replace(/[:.]/g, '-')
if (!/^[a-zA-Z0-9_-]+$/.test(name)) throw Error('Use a simple directory name.')
const root = join('benchmarks', 'runs', name)
mkdirSync(join('benchmarks', 'runs'), { recursive: true })
mkdirSync(root)
process.env.POCKET_APP_HOME = join(process.cwd(), root, 'home')
const digest = s => createHash('sha256').update(s).digest('hex')
const chromium = await browser()
// Refuse to spend tokens if the built browser bundle cannot render the starter.
const sanity = await startServer({ dir: init(join(root, 'sanity')).root })
try {
  const page = await chromium.newPage()
  await page.goto(sanity.url + '?lang=en')
  await page.locator('.pa-app').waitFor({ timeout: 8000 })
  await page.close()
} catch (cause) {
  await chromium.close()
  throw new Error('Runtime preflight failed. Rebuild the client before benchmarking.', { cause })
} finally {
  await sanity.close()
}
const settings = {
  started: new Date().toISOString(),
  model: process.env.OPENAI_MODEL,
  node: process.version,
  browser: chromium.version(),
  tasks: tasks.map(t => t.id),
  repeat,
  jobs,
  promptHash: digest(instructions),
  catalogHash: digest(JSON.stringify(all)),
  clientHash: digest(readFileSync('dist/public/client.js')),
  scorerHash: digest(readFileSync('benchmarks/lib/score.mjs')),
  runnerHash: digest(readFileSync('benchmarks/run.mjs')),
}
const results = []
const total = tasks.length * repeat
function persist() {
  const bySplit = Object.fromEntries(
    ['dev', 'holdout'].map(split => {
      const attempted = results.filter(r => r.split === split)
      return [split, { passed: attempted.filter(r => r.pass).length, attempts: attempted.length }]
    }),
  )
  const stat = {
    total,
    completed: results.length,
    passed: results.filter(r => r.pass).length,
    firstPass: results.filter(r => r.pass && !r.repairs).length,
    bySplit,
    input: results.reduce((n, r) => n + r.input, 0),
    output: results.reduce((n, r) => n + r.output, 0),
  }
  writeFileSync(join(root, 'report.json'), JSON.stringify({ settings, stat, results }, null, 2) + '\n')
  return stat
}
async function attempt({ task, iteration }) {
  const started = Date.now()
  const dir = join(root, task.id + '-' + iteration)
  const app = init(dir)
  const record = {
    id: task.id,
    split: task.split,
    level: task.level,
    iteration,
    pass: false,
    stage: 'init',
    input: 0,
    output: 0,
    repairs: 0,
    transportRetries: 0,
    firstPreviewMs: null,
    diagnostics: [],
  }
  let page, server
  try {
    server = await startServer({ dir })
    page = await chromium.newPage({ viewport: { width: 1280, height: 900 } })
    page.setDefaultTimeout(6000)
    page.on('pageerror', e => record.diagnostics.push(describe(e)))
    const phase = async (prompt, base = false) => {
      record.stage = base ? 'base generation' : 'generation'
      const begin = Date.now()
      let text = ''
      const usage = await generate(
        app,
        currentRevision(app),
        prompt,
        e => {
          if (e.type === 'retry') record.transportRetries++
          if (e.type === 'preview') {
            record.firstPreviewMs ??= Date.now() - begin
            text += e.text
          }
          if (e.type === 'repair') {
            record.repairs++
            record.diagnostics.push(e.message)
            writeFileSync(
              join(root, task.id + '-' + iteration + (base ? '-base' : '') + '-draft.oui'),
              text,
            )
            text = ''
          }
        },
        AbortSignal.timeout(150000),
      )
      record.input += usage.input
      record.output += usage.output
      record.generationMs = (record.generationMs || 0) + Date.now() - begin
      if (base) writeFileSync(join(root, task.id + '-' + iteration + '-base.oui'), readSource(app))
      record.stage = base ? 'base behavior' : 'behavior'
      await page.goto(server.url + '?lang=en')
      await (base ? prepareBase : score)(page, task, dir)
    }
    if (task.basePrompt) await phase(task.basePrompt, true)
    await phase(task.prompt)
    record.pass = true
    record.stage = 'complete'
  } catch (error) {
    record.errorCode = error.code || error.name
    record.error = describe(error)
    if (page)
      await page
        .screenshot({ path: join(root, task.id + '-' + iteration + '.png'), timeout: 2500 })
        .catch(() => {})
  } finally {
    await page?.close().catch(() => {})
    await server?.close()
    record.elapsedMs = Date.now() - started
    results.push(record)
    const stat = persist()
    console.log(
      '[' + stat.completed + '/' + total + ']',
      task.id,
      iteration,
      record.pass ? 'PASS' : 'FAIL',
      record.repairs + ' repairs',
      record.elapsedMs + ' ms',
      record.error?.slice(0, 155) || '',
    )
  }
}
const queue = Array.from({ length: repeat }, (_, i) =>
  tasks.map(task => ({ task, iteration: i + 1 })),
).flat()
try {
  console.log('Running', total, 'trials with', settings.model, 'in', root)
  await Promise.all(
    Array.from({ length: jobs }, async () => {
      while (queue.length) await attempt(queue.shift())
    }),
  )
  const stat = persist()
  console.log(JSON.stringify(stat))
  const byTask = tasks.every(
    t => results.filter(r => r.id === t.id && r.pass).length >= Math.ceil((repeat * 2) / 3),
  )
  if (stat.passed / total < 0.95 || stat.firstPass / total < 0.85 || !byTask) process.exitCode = 1
} finally {
  await chromium.close()
}
