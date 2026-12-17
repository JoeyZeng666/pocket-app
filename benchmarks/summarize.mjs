// Aggregate a finished run. Never copy prompts, error bodies, paths, asset bytes or generated SQL.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { listTasks } from './lib/score.mjs'
import assert from 'node:assert/strict'

const args = process.argv.slice(2)
if (!args.length) throw Error('Supply one or more completed run names')
const published = new Set(listTasks().map(t => t.id))
const count = rows => ({
  attempts: rows.length,
  firstPass: rows.filter(r => r.pass && !r.repairs).length,
  passed: rows.filter(r => r.pass).length,
})
const percentile = (array, p) => {
  const numbers = array.filter(Number.isFinite).sort((a, b) => a - b)
  return numbers[Math.ceil(numbers.length * p) - 1] ?? null
}
function outcome(row) {
  if (row.pass) return row.repairs ? 'R' : 'P'
  if (row.stage.includes('behavior')) return 'B'
  if (row.errorCode === 'PROVIDER' || /^(?:Connection error|429|5\d\d)/i.test(row.error)) return 'N'
  return row.stage.includes('generation') ? 'G' : 'I'
}
for (const name of args) {
  assert.match(name, /^[a-z0-9_-]+$/i)
  const {
    settings: s,
    stat,
    results,
  } = JSON.parse(readFileSync(join('benchmarks', 'runs', name, 'report.json')))
  assert.ok(s.tasks.every(id => published.has(id)))
  assert.ok(!/\bsk-[\w-]{10,}/i.test(s.model) && s.model.length < 201)
  assert.equal(s.tasks.length * s.repeat, stat.total)
  assert.equal(stat.completed, stat.total)
  const cases = {}
  for (const id of s.tasks) {
    const rows = results.filter(r => r.id === id).sort((a, b) => a.iteration - b.iteration)
    assert.deepEqual(
      rows.map(r => r.iteration),
      Array.from({ length: s.repeat }, (_, i) => i + 1),
    )
    cases[id] = rows.map(outcome).join('')
  }
  const totals = count(results)
  assert.equal(totals.passed, stat.passed)
  assert.equal(totals.firstPass, stat.firstPass)
  const summary = {
    started: s.started,
    model: s.model,
    node: s.node,
    browser: s.browser,
    jobs: s.jobs,
    repeat: s.repeat,
    hashes: {
      catalog: s.catalogHash,
      scorer: s.scorerHash,
      prompt: s.promptHash,
      runner: s.runnerHash,
      client: s.clientHash,
    },
    totals,
    bySplit: Object.fromEntries(
      ['dev', 'holdout'].map(k => [k, count(results.filter(r => r.split === k))]),
    ),
    byLevel: Object.fromEntries([1, 2, 3, 4, 5].map(k => [k, count(results.filter(r => r.level === k))])),
    repairs: results.reduce((n, r) => n + r.repairs, 0),
    recordedTransportRetries: results.every(r => Number.isInteger(r.transportRetries))
      ? results.reduce((n, r) => n + r.transportRetries, 0)
      : null,
    reportedTokens: { input: stat.input, output: stat.output },
    elapsedMs: {
      median: percentile(
        results.map(r => r.elapsedMs),
        0.5,
      ),
      p95: percentile(
        results.map(r => r.elapsedMs),
        0.95,
      ),
    },
    firstPreviewMs: {
      median: percentile(
        results.map(r => r.firstPreviewMs),
        0.5,
      ),
      p95: percentile(
        results.map(r => r.firstPreviewMs),
        0.95,
      ),
    },
    perCaseMinimum: Math.min(...Object.values(cases).map(x => x.replace(/[^PR]/g, '').length)),
    cases,
  }
  summary.gatePassed =
    summary.perCaseMinimum >= Math.ceil((s.repeat * 2) / 3) &&
    totals.firstPass / totals.attempts >= 0.85 &&
    totals.passed / totals.attempts >= 0.95
  mkdirSync('benchmarks/reports', { recursive: true })
  writeFileSync(join('benchmarks/reports', name + '.json'), JSON.stringify(summary, null, 2) + '\n')
  console.log(name, totals, 'min', summary.perCaseMinimum, 'gate', summary.gatePassed)
}
