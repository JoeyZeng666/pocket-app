import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { browser } from '../browser.mjs'
import { listTasks, prepareBase, score } from '../../benchmarks/lib/score.mjs'

const tasks = listTasks()

test('independent catalog reads, balanced splits and executable acceptance steps', () => {
  assert.equal(tasks.length, 30)
  assert.equal(new Set(tasks.map(t => t.id)).size, tasks.length)
  assert.deepEqual(tasks, listTasks())
  assert.notEqual(tasks[0], listTasks()[0])
  for (let level = 1; level <= 5; level++) {
    const group = tasks.filter(t => t.level === level)
    assert.equal(group.filter(t => t.split === 'dev').length, 4)
    assert.equal(group.filter(t => t.split === 'holdout').length, 2)
    for (const task of group) {
      assert.equal(!!task.basePrompt, level === 5)
      assert.equal(!!task.baseSteps, level === 5)
      for (const [steps, prompt] of [
        [task.steps, task.prompt],
        [task.baseSteps, task.basePrompt],
      ]) {
        if (!steps) continue
        assert.ok(prompt && !prompt.includes('#'))
        for (const op of ['submit', 'reload', 'db'])
          assert.ok(
            steps.some(s => s[0] === op),
            task.id,
          )
        for (const [op, arg, fields] of steps) {
          assert.ok(
            'fill submit click reload pick view db row summary asset record without'
              .split(' ')
              .includes(op),
          )
          const spec = prompt + (task.basePrompt ?? '')
          if (op === 'submit' || op === 'click') assert.ok(spec.includes(arg), task.id)
          if (op === 'submit' || op === 'fill') {
            for (const [key, value] of Object.entries(op === 'fill' ? arg : fields)) {
              assert.equal(typeof value, 'string', task.id + ' ' + key + ' must be a string for Playwright')
              assert.ok(spec.includes(key.split(':').at(-1)), task.id + ' ' + key)
            }
          }
        }
      }
    }
  }
})

test('real browser actions, SQLite durability, file identity and failed checks', async t => {
  const chrome = await browser()
  t.after(() => chrome.close())
  const dir = mkdtempSync(join(tmpdir(), 'pocket-score-'))
  mkdirSync(join(dir, 'asset'))
  const db = new DatabaseSync(join(dir, 'app.sqlite'))
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  db.exec('CREATE TABLE "saved items" (name TEXT PRIMARY KEY, path TEXT)')
  const page = await chrome.newPage()
  await page.exposeFunction('saveEntry', (name, bytes, ext) => {
    const path = bytes
      ? 'asset/' + db.prepare('SELECT count(*) AS n FROM "saved items"').get().n + '.' + ext
      : null
    if (path) writeFileSync(join(dir, path), Buffer.from(bytes))
    db.prepare('INSERT INTO "saved items" VALUES (?, ?)').run(name, path)
  })
  await page.exposeFunction('renameEntry', (name, old) =>
    db.prepare('UPDATE "saved items" SET name=? WHERE name=?').run(name, old),
  )
  await page.exposeFunction('entries', () => db.prepare('SELECT * FROM "saved items"').all())
  let modified = false
  await page.route('**/*', route => {
    const path = new URL(route.request().url()).pathname
    if (path.startsWith('/asset/')) return route.fulfill({ path: join(dir, path) })
    return route.fulfill({
      contentType: 'text/html',
      body: `
      <label>Species<input id="species"></label><button id="add">Add</button>
      ${modified ? '<label>Lookup<input type="search" id="lookup"></label>' : ''}
      <label>Caption<input id="caption"></label><input type="file" aria-label="Photo" id="photo">
      <button id="publish">Publish</button><label>New caption<input id="replacement"></label>
      <button id="rename">Rename</button><label>Decision<select><option>Pending</option><option>Approved</option></select></label>
      <ul id="list"></ul>
      <script>
        let selected
        async function render() {
          const rows = await entries()
          const filter = window.lookup?.value.toLowerCase() || ''
          list.replaceChildren()
          for (const {name,path} of rows) {
            if (!name.toLowerCase().includes(filter)) continue
            const item = document.createElement('li')
            item.innerHTML = '<button aria-pressed="false"><strong></strong></button>'
            item.querySelector('strong').textContent = name
            item.firstChild.onclick = e => {
              selected = name
              e.currentTarget.setAttribute('aria-pressed', 'true')
            }
            if (path?.endsWith('.png')) item.append(Object.assign(new Image(), {src:path}))
            else if (path) item.append(Object.assign(document.createElement('small'), {textContent:path}))
            list.append(item)
          }
        }
        if (window.lookup) lookup.oninput = render
        add.onclick = async () => { await saveEntry(species.value); render() }
        publish.onclick = async () => {
          const file = photo.files[0]
          await saveEntry(caption.value, [...new Uint8Array(await file.arrayBuffer())], file.name.split('.').pop())
          render()
        }
        rename.onclick = async () => { await renameEntry(replacement.value, selected); render() }
        render()
      </script>`,
    })
  })
  await page.goto('http://fixture.invalid/')
  const lookup = tasks.find(t => t.id === 'l5-lookup')
  await prepareBase(page, lookup, dir)
  modified = true
  await page.reload()
  await score(page, lookup, dir)
  db.exec('DELETE FROM "saved items"')
  await assert.rejects(score(page, lookup, dir), /Missing SQLite value/)
  await page.reload()
  await score(
    page,
    tasks.find(t => t.id === 'l4-gallery'),
    dir,
  )
  await score(
    page,
    {
      id: 'documents',
      steps: [
        ['submit', 'Publish', { Caption: 'Paper #', 'file:Photo': 'txtA' }],
        ['asset', 'Paper #', 'txt', 'A'],
        ['reload'],
        ['asset', 'Paper #', 'txt', 'A'],
        ['fill', { 'select:Decision': 'Approved' }],
        ['without', 'Paper #', 'Approved'],
      ],
    },
    dir,
  )
  assert.equal(await page.locator('select').inputValue(), 'Approved')
  await page.setContent(
    '<table><tbody><tr><td>North</td><td>45.0</td></tr><tr><td>South</td><td>72</td></tr></tbody></table>',
  )
  await score(
    page,
    {
      id: 'table',
      steps: [
        ['row', 'South', '72'],
        ['summary', 'North', '45'],
        ['view', ['North', 'South'], ['West'], 'ordered'],
      ],
    },
    dir,
  )
  await page.setContent('<label>Amount<input type="text"></label>')
  await assert.rejects(
    score(page, { id: 'control', steps: [['fill', { 'number:Amount': '5' }]] }, dir),
    /control steps #1/,
  )
})
