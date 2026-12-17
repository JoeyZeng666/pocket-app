import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  linkSync,
  readFileSync,
  readdirSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { fixture, serve } from '../util.mjs'
import { applyChange, check, currentRevision, exportTemplate, openApp } from '../../dist/runtime/index.js'
import { prepareScript, runScript } from '../../dist/runner/local.js'

const source =
  [
    'root = App([field,go,result])',
    '$input = ""',
    'field = Input("Label",$input)',
    'go = Button("Run", Action([@Run(transform)]))',
    'result = transform.status == "success" ? Text(transform.data.label) : null',
    'transform = Mutation("Scripts/echo.mjs",{value:$input})',
  ].join('\n') + '\n'
const echo = [
  "import { appendFileSync, readFileSync } from 'node:fs'",
  "const {value}=JSON.parse(readFileSync(0,'utf8'))",
  "appendFileSync('calls.txt','!')",
  "console.error('diagnostic')",
  'console.log(JSON.stringify({label:value,argc:process.argv.length,secret:process.env.OPENAI_API_KEY || null}))',
].join('\n')
function appWithScript(t) {
  const app = fixture(t)
  writeFileSync(join(app.scripts, 'echo.mjs'), echo)
  writeFileSync(app.source, source)
  return app
}
const label = 'MiXeD 表单 "quotes", $HOME ; & | 50% / ../ 🌕'
const payload = app => ({ revision: currentRevision(app), id: 'transform', params: { value: label } })

test('script inspection is scoped to Studio and does not execute unbound entries', async t => {
  const app = appWithScript(t)
  writeFileSync(join(app.scripts, '本地.py'), 'print("never started")')
  writeFileSync(join(app.scripts, 'notes.txt'), 'private')
  const isolated = join(app.root, 'unrelated')
  writeFileSync(isolated, 'secret')
  linkSync(isolated, join(app.scripts, 'linked.py'))
  const { send, api } = await serve(t, app.root, { studio: true })
  assert.deepEqual(await api('api/scripts'), ['Scripts/echo.mjs', 'Scripts/本地.py'])
  const value = await api('api/script', { file: 'Scripts/echo.mjs' })
  assert.deepEqual(Object.keys(value).sort(), ['digest', 'source'])
  assert.equal(value.source, echo)
  assert.match(value.digest, /^[a-f0-9]{64}$/)
  for (const file of [
    'Scripts/linked.py',
    'Scripts/notes.txt',
    'Scripts/../unrelated',
    'Scripts/sub/a.js',
    app.source,
  ]) {
    assert.equal((await send('api/script', { file })).ok, false)
  }
  assert.equal((await send('api/scripts', undefined, { 'x-pocket-token': '' })).status, 403)
  const standalone = await serve(t, app.root)
  assert.equal((await standalone.send('api/scripts')).status, 403)
  assert.equal((await standalone.send('api/script', { file: 'Scripts/echo.mjs' })).status, 403)
  assert.equal(existsSync(join(app.root, 'calls.txt')), false)
})

test('check and apply validate script entries without executing or importing them', async t => {
  const app = appWithScript(t)
  const { check: report } = await applyChange(app, currentRevision(app), source)
  assert.deepEqual(report.statements, [])
  assert.deepEqual(report.scripts, [{ id: 'transform', file: 'Scripts/echo.mjs', params: ['value'] }])
  assert.equal(existsSync(join(app.root, 'calls.txt')), false)
})
for (const path of [
  'Scripts/missing.py',
  'Scripts/../echo.mjs',
  'Scripts/sub/file.js',
  'Scripts/unused.txt',
  'Scripts/CON.py',
  'Scripts/echo.mjs:stream',
  'Scripts/./echo.mjs',
  'Scripts/run.cmd',
  'Scripts/evil.py --arg',
]) {
  test('script rejects ' + path, t => {
    const app = appWithScript(t)
    writeFileSync(app.source, source.replace('Scripts/echo.mjs', path))
    assert.ok(check(app.root).errors.some(e => e.code === 'INVALID_SCRIPT'))
  })
}
test('reject linked entries and linked script directories', t => {
  const a = appWithScript(t)
  linkSync(join(a.scripts, 'echo.mjs'), join(a.root, 'other.mjs'))
  assert.equal(check(a.root).ok, false)
  const alt = join(a.root, 'original')
  renameSync(a.scripts, alt)
  symlinkSync(alt, a.scripts, process.platform === 'win32' ? 'junction' : 'dir')
  assert.throws(
    () => openApp(a.root),
    e => e.code === 'UNSAFE_PATH',
  )
})
test('scripts cannot be automatic queries or have ambiguous parameter names', t => {
  const app = appWithScript(t)
  writeFileSync(app.source, source.replace('Mutation(', 'Query('))
  assert.ok(check(app.root).errors.some(e => e.code === 'SCRIPT_TRIGGER'))
  writeFileSync(app.source, source + 'other = Mutation("Scripts/echo.mjs",{other:$input})\n')
  assert.ok(check(app.root).errors.some(e => e.code === 'INVALID_SCRIPT'))
  writeFileSync(app.source, source + 'other = Mutation("Scripts/echo.mjs",{value:"second"})\n')
  assert.equal(check(app.root).ok, true)
})
test('template includes only declared entry points, no unreferenced scripts or recovery files', t => {
  const app = appWithScript(t),
    dest = join(app.root, '..', 'template')
  writeFileSync(join(app.scripts, 'private.py'), '# private')
  exportTemplate(app, dest)
  assert.deepEqual(readdirSync(join(dest, 'Scripts')), ['echo.mjs'])
  assert.equal(check(dest).ok, true)
  assert.equal(existsSync(join(dest, 'calls.txt')), false)
})
test('the one execute route accepts only an ID, the revision and exact arguments', async t => {
  const app = appWithScript(t),
    { url, send } = await serve(t, app.root)
  assert.equal((await fetch(url + 'Scripts/echo.mjs')).status, 404)
  assert.equal(
    (await fetch(url + 'api/execute', { method: 'POST', body: JSON.stringify(payload(app)) })).status,
    403,
  )
  for (const [override, status] of [
    [{ file: 'Scripts/echo.mjs' }, 400],
    [{ command: 'node' }, 400],
    [{ sql: 'SELECT 1' }, 400],
    [{ id: 'Scripts/echo.mjs' }, 403],
    [{ revision: 'stale' }, 409],
    [{ params: {} }, 400],
    [{ params: { value: 'a', other: 1 } }, 400],
    [{ params: [] }, 400],
    [{ params: { value: 'x'.repeat(140000) } }, 413],
  ])
    assert.equal((await send('api/execute', { ...payload(app), ...override })).status, status)
  assert.equal(existsSync(join(app.root, 'calls.txt')), false)
})
test('a session grant cannot be reused after a script change, app edit, copy or server restart', async t => {
  const app = appWithScript(t),
    root = join(app.root, '..')
  const { api } = await serve(t, app.root, { studio: true, workspace: root })
  const path = 'api/execute'
  const file = join(app.scripts, 'echo.mjs')
  const log = join(app.root, 'calls.txt')
  const body = payload(app)
  const { review } = await api(path, body)
  assert.equal(review.source, echo)
  assert.match(review.approval, /^[a-zA-Z0-9_-]{43}$/)
  const allowed = { ...body, approval: review.approval }
  writeFileSync(file, echo + '\n// reviewed again')
  const changed = await api(path, allowed)
  assert.notEqual(changed.review.approval, review.approval)
  assert.equal(existsSync(log), false)
  const approved = { ...body, approval: changed.review.approval }
  const result = await api(path, approved)
  assert.deepEqual(result, { data: { label, argc: 2, secret: null } })
  assert.equal((await api(path, body)).data.label, label)
  assert.equal(readFileSync(log, 'utf8'), '!!')
  cpSync(app.root, join(root, 'Another'), { recursive: true })
  const other = openApp(join(root, 'Another'))
  assert.ok((await api(path + '?app=Another', { ...approved, revision: currentRevision(other) })).review)
  const restarted = await serve(t, app.root)
  assert.ok((await restarted.api(path, approved)).review)
  writeFileSync(app.source, source + '\n')
  assert.ok((await api(path, { ...approved, revision: currentRevision(app) })).review)
  assert.equal(readFileSync(log, 'utf8'), '!!')
})
test('CLI tests a declared action with the same UTF-8 JSON contract and no shell arguments', t => {
  const app = appWithScript(t)
  const call = id =>
    spawnSync(process.execPath, ['dist/cli/main.js', 'script', app.root, id, '--file', '-', '--json'], {
      input: JSON.stringify({ value: label }),
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, OPENAI_API_KEY: 'not-for-the-runner' },
    })
  const result = call('transform')
  assert.equal(result.status, 0, result.stdout)
  assert.deepEqual(JSON.parse(result.stdout), { ok: true, data: { label, argc: 2, secret: null } })
  assert.equal(JSON.parse(call('Scripts/echo.mjs').stdout).errors[0].code, 'UNKNOWN_SCRIPT')
  assert.equal(readFileSync(join(app.root, 'calls.txt'), 'utf8'), '!')
})
for (const [title, program, expected] of [
  ['mixed logs and output', "console.log('debug\\n{}')", 'SCRIPT_OUTPUT'],
  ['malformed UTF-8', 'process.stdout.write(Buffer.from([0xff]))', 'SCRIPT_OUTPUT'],
  ['array response', "console.log('[]')", 'SCRIPT_OUTPUT'],
  ['empty response', 'process.exit(0)', 'SCRIPT_OUTPUT'],
  ['nonzero status', "console.error('bad data');process.exit(2)", 'SCRIPT_FAILED'],
  ['too much output', "console.log('x'.repeat(1100000))", 'SCRIPT_LIMIT'],
  ['too much stderr', "console.error('x'.repeat(1100000))", 'SCRIPT_LIMIT'],
])
  test('rejects ' + title, async t => {
    const a = appWithScript(t),
      file = join(a.scripts, 'echo.mjs')
    writeFileSync(file, program)
    const job = prepareScript(a, check(a.root).scripts[0], { value: label })
    await assert.rejects(runScript(job), e => e.code === expected)
  })
test('interrupting a job stops the local child without a second execution', async t => {
  const app = appWithScript(t)
  writeFileSync(join(app.scripts, 'echo.mjs'), 'setInterval(()=>{},1000)')
  const job = prepareScript(app, check(app.root).scripts[0], { value: label })
  const cancel = new AbortController()
  const pending = runScript(job, cancel.signal)
  cancel.abort()
  await assert.rejects(pending, e => e.code === 'SCRIPT_CANCELLED')
})

test('entry checks reject binary data, invalid UTF-8, empty and oversized files without executing them', t => {
  const app = appWithScript(t)
  for (const input of [Buffer.from([0]), Buffer.from([0xff]), '', 'x'.repeat(128 * 1024 + 1)]) {
    writeFileSync(join(app.scripts, 'echo.mjs'), input)
    assert.equal(check(app.root).errors[0].code, 'INVALID_SCRIPT')
  }
  assert.equal(existsSync(join(app.root, 'calls.txt')), false)
})

test('configured Python must be absolute and a missing interpreter produces a stable error', async t => {
  const app = appWithScript(t)
  const saved = process.env.POCKET_PYTHON
  t.after(() => {
    if (saved === undefined) delete process.env.POCKET_PYTHON
    else process.env.POCKET_PYTHON = saved
  })
  writeFileSync(app.source, source.replace('echo.mjs', 'echo.py'))
  writeFileSync(join(app.scripts, 'echo.py'), 'print("{}")')
  const binding = check(app.root).scripts[0]
  process.env.POCKET_PYTHON = 'python'
  assert.throws(
    () => prepareScript(app, binding, { value: label }),
    e => e.code === 'INTERPRETER',
  )
  process.env.POCKET_PYTHON = join(app.root, 'missing-python-executable')
  await assert.rejects(
    runScript(prepareScript(app, binding, { value: label })),
    e => e.code === 'INTERPRETER',
  )
})

test('a slow script blocks repeated calls in the same app, keeps reads available and releases its slot', async t => {
  const app = appWithScript(t)
  writeFileSync(
    join(app.scripts, 'echo.mjs'),
    [
      "import {writeFileSync,existsSync} from 'node:fs'",
      "import {setTimeout as wait} from 'node:timers/promises'",
      "writeFileSync('started','yes')",
      "while(!existsSync('continue')) await wait(20)",
      "console.log('{}')",
    ].join('\n'),
  )
  writeFileSync(app.source, source + 'items = Query("SELECT title FROM items", {}, {rows:[]})\n')
  const { api, send } = await serve(t, app.root)
  const body = payload(app)
  const { review } = await api('api/execute', body)
  const pending = api('api/execute', { ...body, approval: review.approval })
  try {
    for (let i = 0; i < 200 && !existsSync(join(app.root, 'started')); i++) await wait(20)
    assert.ok(existsSync(join(app.root, 'started')))
    const repeated = await send('api/execute', body)
    assert.equal(repeated.status, 409)
    assert.equal((await repeated.json()).code, 'BUSY')
    const result = await api('api/execute', { id: 'items', revision: body.revision, params: {} })
    assert.deepEqual(result.rows, [{ title: 'First' }])
  } finally {
    writeFileSync(join(app.root, 'continue'), 'go')
    await pending
  }
  assert.deepEqual(await pending, { data: {} })
  assert.deepEqual(await api('api/execute', body), { data: {} })
})

test('a Unicode entry accepts structured JSON and exact keys without shell splitting', async t => {
  const app = appWithScript(t)
  const filename = '格式 转换.cjs'
  writeFileSync(app.source, source.replace('echo.mjs', filename))
  writeFileSync(join(app.scripts, filename), 'process.stdin.pipe(process.stdout)')
  const binding = check(app.root).scripts[0]
  const input = { value: { list: [null, true, 42, label], key: '😀' } }
  assert.deepEqual(await runScript(prepareScript(app, binding, input)), input)
})
