import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { readdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { create } from '../../dist/runtime/index.js'
import { fixture, temporary } from '../util.mjs'

async function cli(command, dir, ...args) {
  const result = await promisify(execFile)(
    process.execPath,
    ['dist/cli/main.js', command, dir, ...args, '--json'],
    {
      windowsHide: true,
      timeout: 20000,
    },
  )
  return JSON.parse(result.stdout)
}
const failsWith = code => e => e.code === 1 && JSON.parse(e.stdout).errors[0].code === code

test('the app survives CLI exit, reuses its origin and never exposes Studio', async t => {
  const app = create(join(temporary(t), '健康 打卡'), 'health', { sampleData: false })
  const contents = readdirSync(app.root)
  assert.equal((await cli('status', app.root)).running, false)
  try {
    const started = await cli('start', app.root)
    assert.match(started.url, /^http:\/\/127\.0\.0\.1:\d+\/$/)
    assert.ok(started.running)
    assert.deepEqual(await cli('status', app.root), started)
    assert.deepEqual(await cli('start', app.root), started)
    const page = await (await fetch(started.url)).text()
    assert.match(page, /data-mode="app"/)
    const token = page.match(/name="pocket-token" content="([^"]+)"/)[1]
    const response = await fetch(started.url + 'api/apps', { headers: { 'x-pocket-token': token } })
    assert.equal(response.status, 403)
    assert.equal((await response.json()).code, 'STUDIO_ONLY')
    assert.deepEqual(readdirSync(app.root), contents)
    await assert.rejects(cli('start', app.root, '--port', '1'), failsWith('PORT_CONFLICT'))
    assert.equal((await cli('stop', app.root)).running, false)
    await assert.rejects(fetch(started.url))
    assert.equal((await cli('stop', app.root)).running, false)
    assert.equal((await cli('status', app.root)).running, false)
    assert.ok((await cli('start', app.root)).running)
    writeFileSync(app.source, 'broken\n')
    await assert.rejects(cli('start', app.root), failsWith('INVALID_APP'))
    assert.equal((await cli('stop', app.root)).running, false)
  } finally {
    await cli('stop', app.root)
  }
})

test('simultaneous handoffs converge on one service and stop independently of other apps', async t => {
  const first = fixture(t)
  const second = create(join(first.root, '..', 'second'))
  try {
    const results = await Promise.all([first, first, second, first].map(app => cli('start', app.root)))
    assert.equal(results[0].url, results[1].url)
    assert.equal(results[0].url, results[3].url)
    assert.notEqual(results[0].url, results[2].url)
    await cli('stop', first.root)
    assert.equal((await cli('status', first.root)).running, false)
    assert.ok((await fetch(results[2].url)).ok)
  } finally {
    await Promise.all([cli('stop', first.root), cli('stop', second.root)])
  }
})

test('an occupied port never gets reported as a successful handoff', async t => {
  const { root } = fixture(t)
  const other = createServer()
  other.listen(0, '127.0.0.1')
  await once(other, 'listening')
  try {
    await assert.rejects(
      cli('start', root, '--port', String(other.address().port)),
      failsWith('SERVICE_START'),
    )
    assert.equal((await cli('status', root)).running, false)
    assert.ok(other.listening)
  } finally {
    other.close()
    await cli('stop', root)
  }
})
