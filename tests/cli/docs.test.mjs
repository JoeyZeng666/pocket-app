import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

test('the single README includes launch steps, architecture and the inline health recording', () => {
  const doc = readFileSync('README.md', 'utf8')
  assert.match(doc, /npm ci\s+npm start/)
  assert.match(doc, /!\[.*\]\(docs\/architecture\.svg\)/)
  const diagram = readFileSync('docs/architecture.svg', 'utf8')
  for (const label of ['Controller', 'app.oui', 'app.sqlite', 'asset/', 'Scripts/'])
    assert.ok(diagram.includes(label))
  assert.match(doc, /## 健康打卡\s+https:\/\/github\.com\/user-attachments\/assets\/[\da-f-]+\s+## /)
  assert.equal(doc.match(/user-attachments\/assets\//g)?.length, 1)
  for (const dir of ['examples', 'benchmarks', 'docs', 'skills', 'tests', 'packages']) {
    assert.deepEqual(
      readdirSync(dir, { recursive: true }).filter(f => /readme\.md$/i.test(f)),
      [],
    )
  }
})

test('README, agent guides and documentation link to existing local files', () => {
  const paths = ['README.md', 'AGENTS.md', 'SECURITY.md', 'CONTRIBUTING.md']
  for (const dir of ['docs', 'skills'])
    for (const file of readdirSync(dir, { recursive: true }))
      if (file.endsWith('.md')) paths.push(join(dir, file))
  for (const file of paths)
    for (const [, url] of readFileSync(file, 'utf8').matchAll(/\[[^\]\n]*\]\(([^ )]+)\)/g)) {
      if (/^(?:https?:|mailto:|#)/.test(url)) continue
      const target = resolve(dirname(file), decodeURIComponent(url.split('#')[0]))
      assert.ok(existsSync(target), file + ' links to ' + url)
    }
})
