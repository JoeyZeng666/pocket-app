import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { browser } from '../browser.mjs'
import { temporary } from '../util.mjs'
import { startServer, Store, create } from '../../dist/runtime/index.js'

let chrome
before(async () => {
  chrome = await browser()
})
after(async () => {
  await chrome?.close()
})
async function context(t, name) {
  const root = temporary(t)
  const app = create(join(root, name), name, { locale: 'en' })
  const open = async dir => {
    const host = await startServer({ dir })
    const page = await chrome.newPage()
    page.setDefaultTimeout(5500)
    t.after(async () => {
      await page.close()
      await host.close()
    })
    await page.goto(host.url + '?lang=en')
    await page.locator('.pa-records').first().waitFor()
    return page
  }
  const page = await open(app.root)
  return {
    page,
    sql: query => {
      const db = new Store(app.db)
      try {
        return db.execute('query', query).rows
      } finally {
        db.close()
      }
    },
    copy: async () => {
      const copy = join(root, 'Copy')
      cpSync(app.root, copy, { recursive: true })
      return open(copy)
    },
  }
}
const pick = (page, title) =>
  page.locator('.pa-records li').filter({ hasText: title }).locator('button[aria-pressed]').click()
const click = (page, title) => page.getByRole('button', { name: title, exact: true }).click()
const fill = (page, label, text) =>
  page.getByLabel(label, { exact: true }).and(page.locator('input')).fill(text)
const entry = (page, title) => page.locator('.pa-records li').filter({ hasText: title })
test('todo / create, copy and reopen', async t => {
  const { page, sql, copy } = await context(t, 'todo')
  await fill(page, 'Task', 'A new note')
  await click(page, 'Add task')
  await entry(page, 'A new note').waitFor()
  assert.equal(sql("SELECT * FROM tasks WHERE title='A new note'")[0].done, 0)
  await entry(await copy(), 'A new note').waitFor()
})
test('todo / toggle only one task and reopen', async t => {
  const { page, sql } = await context(t, 'todo')
  await pick(page, 'Pick up a new bike light')
  await click(page, 'Mark complete')
  await entry(page, 'Pick up a new bike light').getByText('Done').waitFor()
  assert.equal(sql("SELECT done FROM tasks WHERE title LIKE 'Pick up%'")[0].done, 1)
  await page.reload()
  await pick(page, 'Pick up a new bike light')
  await click(page, 'Reopen task')
  await entry(page, 'Pick up a new bike light').getByText('To do').waitFor()
})
test('todo / delete persists', async t => {
  const { page, sql } = await context(t, 'todo')
  await pick(page, 'Water the balcony herbs')
  await click(page, 'Delete task')
  await entry(page, 'Water the balcony herbs').waitFor({ state: 'detached' })
  await page.reload()
  await entry(page, 'Reserve a table').waitFor()
  assert.equal(sql('SELECT * FROM tasks').length, 4)
})
test('todo / completed filter agrees with saved state', async t => {
  const { page, sql } = await context(t, 'todo')
  await page.getByRole('combobox', { name: 'Show' }).selectOption('Completed')
  await entry(page, 'Reserve a table').waitFor({ state: 'detached' })
  assert.equal(await page.locator('.pa-records li').count(), sql('SELECT * FROM tasks WHERE done=1').length)
})
test('gallery / publish file', async t => {
  const { page, sql } = await context(t, 'gallery')
  await fill(page, 'Title', 'Test image')
  await page
    .locator('input[type=file]')
    .setInputFiles('examples/expense/asset/161dfc057024420595ce3e34d04000f3.png')
  await page.locator('.pa-attachment .pa-thumb img').waitFor()
  await click(page, 'Add photo')
  await entry(page, 'Test image').waitFor()
  const ref = sql("SELECT path FROM photos WHERE title='Test image'")[0].path
  const result = await page.request.get(new URL(ref, page.url()).href)
  assert.deepEqual(
    await result.body(),
    readFileSync('examples/expense/asset/161dfc057024420595ce3e34d04000f3.png'),
  )
})
test('gallery / pick changes the large photo', async t => {
  const { page, sql } = await context(t, 'gallery')
  await pick(page, 'Tide pools')
  const path = sql("SELECT path FROM photos WHERE title='Tide pools'")[0].path
  await page.locator('.pa-image button img[alt="Tide pools"]').waitFor()
  assert.ok((await page.locator('.pa-image button img').getAttribute('src')).includes(path))
})
test('gallery / preview original bytes after folder move', async t => {
  const { copy } = await context(t, 'gallery')
  const page = await copy()
  await entry(page, 'Dune walk').locator('button.pa-thumb').click()
  const image = page.locator('dialog[open] img')
  await image.waitFor()
  await image.evaluate(img => img.decode())
  assert.ok(await image.evaluate(img => img.naturalWidth > 0))
  await page.keyboard.press('Escape')
})
test('gallery / delete one record only', async t => {
  const { page, sql } = await context(t, 'gallery')
  await pick(page, 'Dune walk')
  await click(page, 'Delete photo')
  await entry(page, 'Dune walk').waitFor({ state: 'detached' })
  assert.equal(sql('SELECT * FROM photos').length, 2)
  await page.reload()
  await entry(page, 'Alpine dusk').waitFor()
  assert.equal(await entry(page, 'Dune walk').count(), 0)
})
test('expense / new purchase with date', async t => {
  const { page, sql } = await context(t, 'expense')
  await fill(page, 'Title', 'Trip')
  await fill(page, 'Amount', '19.05')
  await fill(page, 'Month', '2033-12')
  await fill(page, 'Date', '2033-12-24')
  await click(page, 'Add expense')
  await entry(page, 'Trip').waitFor()
  assert.deepEqual(sql("SELECT amount_cents, spent_on FROM expenses WHERE title='Trip'"), [
    { amount_cents: 1905, spent_on: '2033-12-24' },
  ])
})
test('expense / changing category moves an entry between chart groups', async t => {
  const { page, sql } = await context(t, 'expense')
  await entry(page, 'June Coffee').filter({ hasText: '$11.50' }).locator('button[aria-pressed]').click()
  await click(page, 'Edit expense')
  await page.getByRole('combobox', { name: 'Category', exact: true }).selectOption('Leisure')
  await click(page, 'Save changes')
  await entry(page, 'June Coffee').filter({ hasText: 'Leisure' }).waitFor()
  assert.equal(
    sql("SELECT count(*) AS n FROM expenses WHERE title='June Coffee' AND category='Leisure'")[0].n,
    1,
  )
})
test('expense / chart displays the current monthly breakdown', async t => {
  const { page, sql } = await context(t, 'expense')
  const groups = sql(
    "SELECT category FROM expenses WHERE strftime('%Y-%m',spent_on)=strftime('%Y-%m','now','localtime') GROUP BY category",
  )
  for (const row of groups)
    await page.locator('.pa-donut li').getByText(row.category, { exact: true }).waitFor()
  assert.equal(await page.locator('.pa-donut li').count(), groups.length)
})
test('expense / budget and purchases travel together', async t => {
  const { page, sql, copy } = await context(t, 'expense')
  await fill(page, 'Monthly budget', '85')
  await click(page, 'Save budget')
  await page.getByText(/Over budget by/).waitFor()
  assert.equal(sql('SELECT amount_cents FROM budgets')[0].amount_cents, 8500)
  await (await copy()).getByText(/Over budget by/).waitFor()
})
