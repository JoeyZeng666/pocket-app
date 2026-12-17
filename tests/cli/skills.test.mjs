import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { join } from 'node:path'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { temporary } from '../util.mjs'
for (const [host, place] of [
  ['codex', '.agents'],
  ['claude', '.claude'],
]) {
  test('project ' + host + ' installation bundles a working independent CLI', t => {
    const dir = temporary(t)
    const target = join(dir, place, 'skills', 'pocket-app')
    const cli = join(target, 'runtime', 'dist', 'cli', 'main.js')
    const result = execFileSync(process.execPath, ['dist/cli/main.js', 'skill', host, dir, '--json'], {
      encoding: 'utf8',
    })
    assert.equal(JSON.parse(result).path, target)
    assert.ok(existsSync(join(target, 'SKILL.md')))
    assert.deepEqual(
      readdirSync(target, { recursive: true }).filter(file => file.includes('.sqlite')),
      [],
    )
    for (const match of readFileSync(join(target, 'SKILL.md'), 'utf8').matchAll(
      /\]\((references\/.*?\.md)\)/g,
    )) {
      assert.ok(existsSync(join(target, match[1])))
    }
    const run = (...args) =>
      JSON.parse(execFileSync(process.execPath, [cli, ...args, '--json'], { cwd: dir, encoding: 'utf8' }))
    run('init', 'journal', '--example', 'health')
    assert.ok(run('check', 'journal').ok)
    run('init', 'empty', '--example', 'health', '--empty')
    assert.equal(run('check', 'empty').scripts[0].file, 'Scripts/video.py')
    try {
      const { url } = run('start', 'empty')
      assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/)
      assert.equal(run('status', 'empty').url, url)
    } finally {
      assert.equal(run('stop', 'empty').running, false)
    }
  })
}
