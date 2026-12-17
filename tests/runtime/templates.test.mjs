import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { check, create, examples, exportTemplate, openApp, readSource } from '../../dist/runtime/index.js'
import { temporary, serve } from '../util.mjs'

test('the health app is the only distributed example', () => {
  assert.deepEqual(examples, ['health'])
  for (const folder of ['examples', 'dist/runtime/seeds']) {
    assert.deepEqual(readdirSync(folder), examples)
    assert.deepEqual(readdirSync(join(folder, 'health')).sort(), [
      'Scripts',
      'app.oui',
      'asset',
      'schema.sql',
      'seed.sql',
    ])
  }
})

test('materialized, empty and exported apps have the same UI, script, and schema', t => {
  const root = temporary(t)
  const full = create(join(root, 'journal'), 'health')
  const empty = create(join(root, 'blank'), 'health', { sampleData: false })
  const dest = join(root, 'export')
  exportTemplate(full, dest)
  const exported = openApp(dest)
  const schemas = []
  for (const app of [full, empty, exported]) {
    const report = check(app.root)
    assert.deepEqual([...report.errors, ...report.warnings], [])
    assert.equal(readSource(app), readFileSync('examples/health/app.oui', 'utf8'))
    assert.deepEqual(readdirSync(app.scripts), ['video.py'])
    assert.deepEqual(
      readFileSync(join(app.scripts, 'video.py')),
      readFileSync('examples/health/Scripts/video.py'),
    )
    const db = new DatabaseSync(app.db, { readOnly: true })
    try {
      schemas.push(db.prepare('SELECT sql FROM sqlite_schema ORDER BY name').all())
      const paths = db
        .prepare('SELECT photo FROM measurements WHERE photo IS NOT NULL ORDER BY day,id')
        .all()
      assert.equal(paths.length, app === full ? 3 : 0)
      assert.equal(readdirSync(app.assets).length, paths.length)
      for (const { photo } of paths)
        assert.deepEqual(readFileSync(join(app.root, photo)), readFileSync(join('examples/health', photo)))
      for (const name of ['workouts', 'videos'])
        assert.equal(db.prepare('SELECT count(*) AS n FROM ' + name).get().n, 0)
      assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
    } finally {
      db.close()
    }
  }
  assert.deepEqual(schemas[0], schemas[1])
  assert.deepEqual(schemas[1], schemas[2])
  assert.throws(() => create(full.root, 'health'), { code: 'EXISTS' })
})

test('the start screen creates nothing and leaves occupied folder names alone', async t => {
  const root = temporary(t),
    workspace = join(root, 'Workspace')
  const { api, send } = await serve(t, undefined, { studio: true, workspace })
  const info = await api('api/session')
  assert.equal(info.name, '')
  assert.deepEqual(info.apps, [])
  assert.deepEqual(readdirSync(workspace), [])
  assert.equal((await send('api/current')).status, 404)
  assert.equal((await send('api/start', { title: '../unsafe' })).status, 400)
  assert.equal((await send('api/start', { title: 'Clean', example: '../bad' })).status, 400)
  mkdirSync(join(workspace, '健康打卡'))
  writeFileSync(join(workspace, '健康打卡', 'keep.txt'), 'keep')
  const started = await Promise.all(
    [1, 2].map(() => api('api/start', { title: '健康打卡', example: 'health' })),
  )
  assert.deepEqual(started.map(r => r.name).sort(), ['健康打卡 2', '健康打卡 3'])
  assert.deepEqual(readdirSync(join(workspace, '健康打卡')), ['keep.txt'])
  for (const { name, folder, revision } of started) {
    const app = '?app=' + encodeURIComponent(name)
    assert.deepEqual(await api('api/schema' + app), [])
    assert.deepEqual(readdirSync(join(folder, 'Scripts')), ['video.py'])
    assert.equal((await api('api/current' + app)).revision, revision)
  }
  assert.equal((await api('api/session')).name, '')
})

test('the local example cannot overwrite existing data or fall through to a provider', async t => {
  const root = temporary(t)
  const existing = create(join(root, 'journal'), 'health')
  let called = false
  const { api, send } = await serve(t, existing.root, {
    studio: true,
    complete: () => {
      called = true
    },
  })
  const request = { revision: (await api('api/current')).revision, example: 'health', prompt: 'existing' }
  const response = await send('api/generate', request)
  assert.match(await response.text(), /require a blank app/)
  assert.equal(called, false)
  assert.equal((await api('api/current')).revision, request.revision)
})
