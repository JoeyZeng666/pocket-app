import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { join } from 'node:path'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { temporary } from '../util.mjs'
import { init, Store, checkSource } from '../../dist/runtime/index.js'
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
    run('init', 'book', '--example', 'expense')
    assert.ok(run('check', 'book').ok)
    run('init', 'trip', '--example', 'travel', '--empty')
    assert.equal(run('check', 'trip').scripts[0].file, 'Scripts/poster.py')
  })
}
test('Skill example creates real SQL and compiles', t => {
  const example = readFileSync('skills/pocket-app/references/example.md', 'utf8')
  const db = new Store(init(join(temporary(t), 'notes')).db)
  try {
    db.evolve(example.split('```sql\n')[1].split('```')[0])
    const result = checkSource(example.split('```oui\n')[1].split('```')[0], db)
    assert.deepEqual(result.errors, [])
    assert.equal(result.statements.length, 4)
  } finally {
    db.close()
  }
})
