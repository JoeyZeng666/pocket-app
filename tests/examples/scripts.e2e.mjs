import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { browser } from '../browser.mjs'
import { fixture, serve } from '../util.mjs'
import { Store } from '../../dist/runtime/index.js'

const source =
  [
    'root = App([editor,submit,output,table])',
    '$text = ""',
    'editor = Input("Title",$text)',
    'submit = Button("Transform",Action([@Run(transform),@Run(save),@Run(list),@Reset($text)]))',
    'transform = Mutation("Scripts/transform.mjs",{title:$text})',
    'output = transform.status == "success" ? Text(transform.data.title,"success") : null',
    'save = Mutation("INSERT INTO items(title) VALUES (:title)",{title:transform.data.title})',
    'list = Query("SELECT title FROM items ORDER BY id",{}, {rows:[]})',
    'table = Table(list.rows)',
  ].join('\n') + '\n'
const program = [
  "import { readFileSync, appendFileSync } from 'node:fs'",
  "const {title} = JSON.parse(readFileSync(0, 'utf8'))",
  "appendFileSync('runs.txt','!')",
  "if(title==='fail'){ console.error('invalid value'); process.exit(1) }",
  'console.log(JSON.stringify({title: title.toUpperCase()}))',
].join('\n')

test('standalone script review, cancel, success, failure, changed entry and SQL follow-up', async t => {
  const app = fixture(t)
  const entry = join(app.scripts, 'transform.mjs'),
    log = join(app.root, 'runs.txt')
  writeFileSync(entry, program)
  writeFileSync(app.source, source)
  const { url } = await serve(t, app.root)
  const chrome = await browser()
  t.after(() => chrome.close())
  const page = await chrome.newPage({ viewport: { width: 375, height: 785 } })
  page.setDefaultTimeout(6500)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(url + '?lang=en')
  const click = name => page.getByRole('button', { name, exact: true }).click()
  const input = page.getByLabel('Title')
  const dialog = page.getByRole('dialog')
  const entryCount = () => readFileSync(log, 'utf8').length
  const run = async value => {
    await input.fill(value)
    await click('Transform')
  }
  await page.getByRole('cell', { name: 'First' }).waitFor()
  assert.ok(!existsSync(log))
  await run('tea')
  await dialog.getByText('Scripts/transform.mjs').waitFor()
  assert.equal(await dialog.locator('pre').textContent(), program)
  assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth), true)
  await click('Cancel')
  await page.getByRole('alert').filter({ hasText: 'cancelled' }).waitFor()
  assert.ok(!existsSync(log))
  assert.equal(await input.inputValue(), 'tea')
  await click('Transform')
  await click('Allow and run')
  await page.getByRole('cell', { name: 'TEA' }).waitFor()
  await page.locator('.success').filter({ hasText: 'TEA' }).waitFor()
  assert.equal(entryCount(), 1)
  assert.equal(await input.inputValue(), '')
  await run('coffee')
  await page.getByRole('cell', { name: 'COFFEE' }).waitFor()
  assert.equal(await dialog.count(), 0)
  assert.equal(entryCount(), 2)
  await run('fail')
  await page.getByRole('alert').filter({ hasText: 'invalid value' }).waitFor()
  assert.equal(entryCount(), 3)
  assert.equal(await input.inputValue(), 'fail')
  writeFileSync(entry, program.replace('toUpperCase', 'toLowerCase'))
  await run('Cocoa')
  await dialog.locator('pre').filter({ hasText: 'toLowerCase' }).waitFor()
  assert.equal(entryCount(), 3)
  await click('Allow and run')
  await page.getByRole('cell', { name: 'cocoa' }).waitFor()
  await page.reload()
  await page.getByRole('cell', { name: 'cocoa' }).waitFor()
  assert.equal(entryCount(), 4)
  const db = new Store(app.db, { readOnly: true })
  try {
    assert.deepEqual(
      db.execute('query', 'SELECT title FROM items ORDER BY id').rows.map(r => r.title),
      ['First', 'TEA', 'COFFEE', 'cocoa'],
    )
  } finally {
    db.close()
  }
  assert.deepEqual(errors, [])
})

test('a scripted Pi response can wire an existing entry without executing it or sending its code', async t => {
  const app = fixture(t)
  const entry = join(app.scripts, 'transform.mjs')
  writeFileSync(entry, program)
  const finish = Promise.withResolvers()
  const { url } = await serve(t, app.root, {
    studio: true,
    complete: async (system, prompt, emit) => {
      assert.match(system, /Scripts\//)
      assert.ok(!prompt.includes('appendFileSync'))
      emit('===SQL===\n===UI===\n' + source)
      await finish.promise
      return { input: 4, output: 5 }
    },
  })
  const chrome = await browser()
  t.after(() => chrome.close())
  const page = await chrome.newPage()
  page.setDefaultTimeout(7000)
  try {
    await page.goto(url + '?lang=en')
    await page.getByLabel('Ask Pi').fill('Add an action calling Scripts/transform.mjs with title')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    const frame = page.frameLocator('iframe')
    await frame.locator('[inert]').getByText('Transform', { exact: true }).waitFor()
    assert.equal(await frame.getByRole('dialog').count(), 0)
    assert.equal(existsSync(join(app.root, 'runs.txt')), false)
    finish.resolve()
    await page.getByText(/Saved and checked/).waitFor()
    assert.match(await page.locator('.messages').innerText(), /1 script/)
    await frame.getByRole('button', { name: 'Transform', exact: true }).waitFor()
    assert.equal(existsSync(join(app.root, 'runs.txt')), false)
  } finally {
    finish.resolve()
  }
})
