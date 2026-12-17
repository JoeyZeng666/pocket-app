// Replay a failed first draft and its independently generated correction.
// This remains outside the scored generation run.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { listTasks, score } from '../../benchmarks/lib/score.mjs'
import { init, generate, currentRevision, startServer } from '../../dist/runtime/index.js'
import { temporary } from '../util.mjs'
import { browser } from '../browser.mjs'

test('a duplicate field in two cards triggers one correction that passes the unchanged queue workflow', async t => {
  const app = init(join(temporary(t), 'Queue'))
  const task = listTasks().find(item => item.id === 'l1-queue')
  const sql =
    'CREATE TABLE IF NOT EXISTS episodes(id INTEGER PRIMARY KEY, title TEXT NOT NULL CHECK(length(trim(title))>0), minutes REAL NOT NULL CHECK(minutes>0));'
  let n = 0
  const feedback = []
  const done = await generate(
    app,
    currentRevision(app),
    task.prompt,
    event => {
      if (event.type === 'repair') feedback.push(event.message)
    },
    AbortSignal.timeout(10000),
    async (system, prompt, emit) => {
      const program = readFileSync(new URL(n++ ? 'repaired.oui' : 'repeated.oui', import.meta.url), 'utf8')
      emit('===SQL===\n' + sql + '\n===UI===\n' + program)
      return { input: 0, output: 0 }
    },
  )
  assert.equal(done.attempts, 2)
  assert.equal(feedback.length, 1)
  assert.match(feedback[0], /appear more than once/)
  const chrome = await browser()
  t.after(() => chrome.close())
  const host = await startServer({ dir: app.root })
  t.after(() => host.close())
  const page = await chrome.newPage()
  await page.goto(host.url + '?lang=en')
  await score(page, task, app.root)
})
