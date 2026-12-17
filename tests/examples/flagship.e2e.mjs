import assert from 'node:assert/strict'
import { test, before, after } from 'node:test'
import { join } from 'node:path'
import { cpSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { browser } from '../browser.mjs'
import { temporary } from '../util.mjs'
import {
  openApp,
  create,
  init,
  startServer,
  Store,
  applyChange,
  currentRevision,
  exportTemplate,
} from '../../dist/runtime/index.js'

let chrome
before(async () => {
  chrome = await browser()
})
after(async () => {
  await chrome?.close()
})
const png = readFileSync('examples/expense/asset/161dfc057024420595ce3e34d04000f3.png')
const other = readFileSync('examples/expense/asset/2ce67bb5c5964d878e7aed7965fb6f21.png')

async function boot(t, dir, options = {}) {
  const server = await startServer({ dir, ...options })
  const page = await chrome.newPage({ viewport: { width: 1200, height: 850 } })
  page.setDefaultTimeout(4500)
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  page.on('request', req => {
    if (!req.url().startsWith(server.url) && !req.url().startsWith('data:')) errors.push('Remote request')
  })
  t.after(async () => {
    await page.close()
    await server.close()
    assert.deepEqual(errors, [])
  })
  await page.goto(server.url + '?lang=en')
  await page.locator('.pa-app').waitFor()
  return page
}
async function empty(t) {
  const dir = join(temporary(t), 'Expenses')
  exportTemplate(create(join(dir, '..', 'Seed'), 'expense', { locale: 'en' }), dir)
  const page = await boot(t, dir)
  const read = (sql = 'SELECT * FROM expenses ORDER BY id') => {
    const db = new Store(openApp(dir).db)
    try {
      return db.execute('query', sql).rows
    } finally {
      db.close()
    }
  }
  return { page, dir, read }
}
const input = (page, name) => page.getByLabel(name, { exact: true }).and(page.locator('input'))
const click = (page, name) => page.getByRole('button', { name, exact: true }).click()
const row = (page, title) =>
  page.locator('.pa-records li').filter({ has: page.getByText(title, { exact: true }) })
async function upload(page, bytes) {
  const file = input(page, 'Receipt')
  await file.setInputFiles({ name: 'same.png', mimeType: 'image/png', buffer: bytes })
  await page.locator('.pa-attachment .pa-thumb img').waitFor()
}
async function add(page, name = 'Café', amount = '12.34', extra = {}) {
  await input(page, 'Title').fill(name)
  await input(page, 'Amount').fill(amount)
  if (extra.note) await input(page, 'Note').fill(extra.note)
  if (extra.date) await input(page, 'Date').fill(extra.date)
  if (extra.category)
    await page.getByRole('combobox', { name: 'Category', exact: true }).selectOption(extra.category)
  if (extra.file) await upload(page, extra.file)
  await click(page, 'Add expense')
  await row(page, name).first().waitFor()
  await page.waitForFunction(
    () => document.querySelector('input[placeholder="Merchant or description"]')?.value === '',
  )
}
async function total(page, value) {
  await page.locator('.pa-metric').first().getByText(value, { exact: true }).waitFor()
}

test('E01 empty database shows zero, not sample content', async t => {
  const { page, read } = await empty(t)
  await total(page, '$0.00')
  await page.getByText('No expenses match this month and category.').waitFor()
  assert.equal(read().length, 0)
})
test('E02 cents survive form submission exactly', async t => {
  const { page, read } = await empty(t)
  await add(page)
  await total(page, '$12.34')
  assert.equal(read()[0].amount_cents, 1234)
})
test('E03 edit one of two identically named rows', async t => {
  const { page, read } = await empty(t)
  await add(page, 'Tea', '2.19')
  await add(page, 'Tea', '7.81')
  await total(page, '$10.00')
  await row(page, 'Tea').filter({ hasText: '7.81' }).locator('button[aria-pressed]').click()
  await click(page, 'Edit expense')
  await input(page, 'Amount').fill('4.99')
  await click(page, 'Save changes')
  await total(page, '$7.18')
  assert.deepEqual(
    read().map(r => r.amount_cents),
    [219, 499],
  )
})
test('E04 delete refreshes totals and database', async t => {
  const { page, read } = await empty(t)
  await add(page)
  await row(page, 'Café').locator('button[aria-pressed]').click()
  await click(page, 'Delete expense')
  await total(page, '$0.00')
  assert.equal(read().length, 0)
})
test('E05 upload and preview an actual receipt', async t => {
  const { page, dir, read } = await empty(t)
  await add(page, 'Store', '18.50', { file: png })
  const img = row(page, 'Store').locator('.pa-thumb img')
  await img.scrollIntoViewIfNeeded()
  await row(page, 'Store').locator('.pa-thumb').click()
  await page.locator('dialog[open] img').waitFor()
  assert.deepEqual(readFileSync(join(dir, read()[0].receipt)), png)
  assert.ok(await img.evaluate(el => el.naturalWidth > 0))
})
test('E06 two same-name receipts keep different contents and keys', async t => {
  const { page, dir, read } = await empty(t)
  await add(page, 'A', '8', { file: png })
  await add(page, 'B', '1', { file: other })
  const paths = read().map(row => join(dir, row.receipt))
  assert.equal(new Set(paths).size, 2)
  assert.deepEqual(
    paths.map(p => readFileSync(p)),
    [png, other],
  )
})
test('E07 leap day month switch and daily chart', async t => {
  const { page, read } = await empty(t)
  await input(page, 'Month').fill('2028-02')
  await add(page, 'Leap', '9.80', { date: '2028-02-29' })
  await input(page, 'Month').fill('2028-03')
  await total(page, '$0.00')
  await add(page, 'Spring', '14.40', { date: '2028-03-01' })
  await input(page, 'Month').fill('2028-02')
  await total(page, '$9.80')
  assert.equal(read().length, 2)
  await page.getByText('Daily spending', { exact: true }).waitFor()
  await page.getByRole('combobox', { name: 'Trend' }).selectOption('Monthly')
  await page.getByText('Last six months').waitFor()
})
test('E08 category filter never discards rows', async t => {
  const { page, read } = await empty(t)
  await add(page, 'Dinner')
  await add(page, 'Books', '7', { category: 'Shopping' })
  await page.getByRole('combobox', { name: 'Filter by category' }).selectOption('Shopping')
  await row(page, 'Dinner').waitFor({ state: 'detached' })
  assert.equal(await row(page, 'Books').count(), 1)
  assert.equal(read().length, 2)
})
test('E09 donut and per-category totals match the ledger', async t => {
  const { page, read } = await empty(t)
  await add(page, 'Dinner', '6')
  await add(page, 'Books', '2', { category: 'Shopping' })
  await page.locator('.pa-donut li').filter({ hasText: 'Shopping' }).waitFor()
  assert.equal(await page.locator('.pa-donut li').count(), 2)
  const sums = read('SELECT category,sum(amount_cents) AS n FROM expenses GROUP BY category')
  for (const r of sums) {
    const legend = page.locator('.pa-donut li').filter({ hasText: r.category })
    assert.ok((await legend.innerText()).includes(String(r.n / 100)))
  }
  assert.equal(await page.locator('.pa-donut svg circle[stroke-dasharray]').count(), 2)
})
test('E10 Unicode note and quotes are data', async t => {
  const { page, read } = await empty(t)
  const note = "O'Brien · 下午茶 🌱 <b>test</b>"
  await add(page, 'Tea', '4.41', { note })
  assert.equal(read()[0].note, note)
  assert.ok((await row(page, 'Tea').innerText()).includes(note))
})
test('E11 double-click does not duplicate a purchase', async t => {
  const { page, read } = await empty(t)
  await input(page, 'Title').fill('One')
  await input(page, 'Amount').fill('10')
  await page.getByRole('button', { name: 'Add expense' }).dblclick()
  await row(page, 'One').waitFor()
  await delay(420)
  assert.equal(read().length, 1)
  assert.equal(await page.getByRole('alert').count(), 0)
})
test('E12 budget upgrade retains historical data and receipts', async t => {
  const a = init(join(temporary(t), 'Ledger'))
  writeFileSync(a.source, readFileSync('tests/examples/fixtures/expense-base.oui'))
  cpSync('examples/expense/asset', a.assets, { recursive: true })
  const db = new Store(a.db)
  db.migrate(readFileSync('tests/examples/fixtures/expense-base.sql', 'utf8'))
  const rows = db.execute('query', 'SELECT * FROM expenses ORDER BY id').rows
  db.close()
  const page = await boot(t, a.root)
  await page.locator('.pa-records li').first().waitFor()
  assert.equal(await input(page, 'Monthly budget').count(), 0)
  await applyChange(
    a,
    currentRevision(a),
    readFileSync('dist/runtime/seeds/expense/app.en.oui', 'utf8'),
    'CREATE TABLE IF NOT EXISTS budgets(month TEXT PRIMARY KEY, amount_cents INTEGER NOT NULL CHECK(amount_cents > 0));',
  )
  await input(page, 'Monthly budget').fill('3000')
  await click(page, 'Save budget')
  await page.getByText('Budget · $3000.00', { exact: false }).waitFor()
  const next = new Store(a.db)
  try {
    assert.deepEqual(next.execute('query', 'SELECT * FROM expenses ORDER BY id').rows, rows)
    assert.equal(next.execute('query', 'SELECT * FROM budgets').rows[0].amount_cents, 300000)
    for (const item of rows.filter(r => r.receipt))
      assert.ok(readFileSync(join(a.root, item.receipt)).length > 0)
  } finally {
    next.close()
  }
})
test('E13 budget warning and recovery after changing budget', async t => {
  const { page } = await empty(t)
  await add(page, 'A', '18.50')
  await input(page, 'Monthly budget').fill('10')
  await click(page, 'Save budget')
  await page.getByText('Over budget by $8.50').waitFor()
  await input(page, 'Monthly budget').fill('20')
  await click(page, 'Save budget')
  await page.getByText('$1.50 remaining').waitFor()
})
test('E14 fresh page and server retain purchase and image', async t => {
  const { page, dir } = await empty(t)
  await add(page, 'Kitchen', '500', { file: png })
  await page.close()
  const reopened = await boot(t, dir)
  await total(reopened, '$500.00')
  await row(reopened, 'Kitchen').locator('.pa-thumb img').waitFor()
})
test('E15 folder copies retain assets and diverge independently', async t => {
  const { page, dir, read } = await empty(t)
  await add(page, 'Travel', '99', { file: other })
  const copy = join(dir, '..', '拷贝')
  cpSync(dir, copy, { recursive: true })
  const next = await boot(t, copy)
  await add(next, 'New', '2')
  await total(next, '$101.00')
  assert.equal(read().length, 1)
  assert.deepEqual(readFileSync(join(copy, 'asset', readdirSync(join(copy, 'asset'))[0])), other)
})
