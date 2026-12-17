import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { browser } from '../browser.mjs'
import { serve, temporary } from '../util.mjs'
import { create } from '../../dist/runtime/index.js'

let chrome
before(async () => {
  chrome = await browser()
})
after(async () => chrome?.close())
const photo = name => readFileSync('examples/health/asset/' + name + '.jpg')

async function visit(t, sampleData = false) {
  const app = create(join(temporary(t), 'journal'), 'health', { sampleData })
  const { url } = await serve(t, app.root)
  const page = await chrome.newPage({ viewport: { width: 1300, height: 860 } })
  page.setDefaultTimeout(6500)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  t.after(async () => {
    await page.close()
    assert.deepEqual(errors, [])
  })
  await page.goto(url)
  const get = sql => {
    const db = new DatabaseSync(app.db, { readOnly: true })
    try {
      return db.prepare(sql).all()
    } finally {
      db.close()
    }
  }
  const click = name => page.getByRole('button', { name, exact: true }).click()
  const field = name => page.getByLabel(name, { exact: true })
  async function fill(kg, rate = '', day = '', image) {
    await field('体重（kg）').fill(kg)
    await field('体脂率（%）').fill(rate)
    await field('记录日期').fill(day)
    if (image) {
      await field('状态照片').setInputFiles({
        name: 'same.jpg',
        mimeType: 'image/jpeg',
        buffer: photo(image),
      })
      await page.locator('.pa-field .pa-thumb img').waitFor()
    }
  }
  async function add(...params) {
    await fill(...params)
    await click('保存记录')
    await page.waitForFunction(() => document.querySelector('input[type=number]')?.value === '')
  }
  return { page, app, get, click, field, fill, add }
}

test('two same-day uploads keep distinct bytes, editing and deleting select by ID and refresh the chart', async t => {
  const { page, app, add, field, click, get } = await visit(t)
  await add('61.5', '23.5', '2028-02-29', 'park')
  await add('62.1', '23.1', '2028-02-29', 'track')
  const rows = () => get('SELECT * FROM measurements ORDER BY id')
  const [first, second] = rows()
  assert.notEqual(first.photo, second.photo)
  assert.deepEqual(readFileSync(join(app.root, first.photo)), photo('park'))
  assert.deepEqual(readFileSync(join(app.root, second.photo)), photo('track'))
  await page
    .locator('.pa-records li')
    .filter({ hasText: '61.5 kg' })
    .locator('button[aria-pressed]')
    .click()
  await click('修改记录')
  await field('体重（kg）').fill('61.2')
  await click('保存修改')
  await page.locator('.pa-records').getByText('61.2 kg').waitFor()
  assert.equal(rows()[0].weight, 61.2)
  assert.deepEqual(rows()[1], second)
  await field('查看趋势').selectOption('体脂率')
  await page.locator('.pa-plot').getByText('23.50', { exact: true }).waitFor()
  await page
    .locator('.pa-records li')
    .filter({ hasText: '62.1 kg' })
    .locator('button[aria-pressed]')
    .click()
  await click('删除记录')
  await page.locator('.pa-records li').nth(1).waitFor({ state: 'detached' })
  assert.equal(rows().length, 1)
  await page.reload()
  await page.getByText('1 张状态照片').waitFor()
  await page.locator('.pa-records .pa-thumb').click()
  await page.locator('dialog[open] img').waitFor()
  const src = await page.locator('dialog[open] img').getAttribute('src')
  const downloaded = await page.request.get(new URL(src, page.url()).href)
  assert.deepEqual(await downloaded.body(), photo('park'))
})

test('invalid measurements keep the form; double-clicking a valid save adds exactly one row', async t => {
  const { page, fill, click, get, field } = await visit(t)
  await fill('-1', '45')
  await click('保存记录')
  await page.getByRole('alert').waitFor()
  assert.equal(await field('体重（kg）').inputValue(), '-1')
  assert.deepEqual(get('SELECT * FROM measurements'), [])
  await page.getByRole('alert').click()
  await fill('61.7')
  await page.getByRole('button', { name: '保存记录' }).dblclick()
  await page.getByText('1 次', { exact: true }).waitFor()
  const rows = get("SELECT weight,fat,photo,day=date('now','localtime') AS today FROM measurements")
  assert.equal(rows.length, 1)
  assert.deepEqual({ ...rows[0] }, { weight: 61.7, fat: null, photo: null, today: 1 })
  await click('变化视频')
  await page.getByText(/先在身体记录/).waitFor()
  assert.equal(await page.getByRole('button', { name: '生成变化视频' }).count(), 0)
})

test('saving cannot race a photo upload', async t => {
  const { page, field, fill } = await visit(t)
  await fill('58.2')
  let release
  const pending = new Promise(resolve => {
    release = resolve
  })
  await page.route('**/api/upload?*', async route => {
    await pending
    await route.continue()
  })
  await field('状态照片').setInputFiles('examples/health/asset/coast.jpg')
  try {
    await page.getByText('正在上传…').waitFor()
    assert.equal(await page.getByRole('button', { name: '保存记录' }).isDisabled(), true)
  } finally {
    release()
  }
  await page.locator('.pa-field .pa-thumb img').waitFor()
  assert.equal(await page.getByRole('button', { name: '保存记录' }).isEnabled(), true)
})

test('custom plan crosses the year boundary, preserves check-ins, and downloads a matching calendar', async t => {
  const { page, field, click, get } = await visit(t)
  await click('训练计划')
  await field('主要项目').fill('慢跑, 拉伸; 放松')
  await field('交替项目').fill('散步')
  await field('开始日期').fill('2026-12-28')
  await field('训练时间').fill('23:50')
  await field('每次时长（分钟）').selectOption('30')
  await click('生成训练计划')
  await page.getByText('新增 3 次训练', { exact: false }).waitFor()
  const rows = () => get('SELECT * FROM workouts ORDER BY day,clock')
  const records = rows()
  assert.deepEqual(
    records.map(r => r.day),
    ['2026-12-28', '2026-12-30', '2027-01-01'],
  )
  await page.getByRole('button', { name: /2026-12-30/ }).click()
  await click('完成打卡')
  await page.getByText('已打卡 1 / 3 次', { exact: false }).waitFor()
  await click('生成训练计划')
  await page.getByText('新增 0 次训练', { exact: false }).waitFor()
  assert.deepEqual(
    rows().map(r => r.done),
    [0, 1, 0],
  )
  assert.deepEqual(
    rows().map(r => r.uid),
    records.map(r => r.uid),
  )
  await page.reload()
  await click('训练计划')
  await page.getByText('已打卡 1 / 3 次', { exact: false }).waitFor()
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: '添加到日历' }).click(),
  ])
  assert.match(file.suggestedFilename(), /\.ics$/)
  const text = readFileSync(await file.path(), 'utf8')
  assert.equal(text.match(/BEGIN:VEVENT/g).length, 3)
  assert(text.includes('SUMMARY:慢跑\\, 拉伸\\; 放松\r\n'))
  assert(text.includes('DTSTART:20270101T235000\r\nDTEND:20270102T002000'))
  for (const record of records) assert(text.includes('UID:' + record.uid + '@pocketapp.local'))
  assert(!text.includes('measurements'))
  await page.getByRole('button', { name: /2026-12-30/ }).click()
  await click('撤销打卡')
  await page.getByText('已打卡 0 / 3 次', { exact: false }).waitFor()
  await click('移除安排')
  await page.getByText('已打卡 0 / 2 次', { exact: false }).waitFor()
  assert.deepEqual(
    rows().map(r => r.id),
    [records[0].id, records[2].id],
  )
})

test('backdated entries survive moving the folder and leave the first copy independent', async t => {
  const { app, add, page, get } = await visit(t)
  await add('59.1', '21', '2028-03-01', 'coast')
  await add('60', '', '2028-02-29', 'track')
  await add('59.8', '22', '2028-02-29', 'park')
  await page.locator('.pa-metric').getByText('59.1 kg').waitFor()
  const copy = join(app.root, '..', 'copy')
  cpSync(app.root, copy, { recursive: true })
  const { url } = await serve(t, copy)
  await page.goto(url)
  await page.getByRole('button', { name: '变化视频' }).click()
  await page.locator('.pa-tiles li').nth(2).waitFor()
  assert.deepEqual(await page.locator('.pa-tiles small').allInnerTexts(), ['60 kg', '59.8 kg', '59.1 kg'])
  await page.getByRole('button', { name: '身体记录' }).click()
  await add('62', '', '2028-03-06')
  assert.equal(get('SELECT count(*) AS n FROM measurements')[0].n, 3)
})

test('the three health views fit phone, tablet and desktop widths', async t => {
  const { page, click } = await visit(t, true)
  for (const width of [320, 360, 390, 760, 1440]) {
    await page.setViewportSize({ width, height: 850 })
    for (const section of ['身体记录', '训练计划', '变化视频']) {
      await click(section)
      await page.locator('.pa-app').waitFor()
      const overflow = await page.evaluate(() =>
        [...document.querySelectorAll('body,.pa-app,.pa-card')]
          .filter(el => el.scrollWidth > el.clientWidth + 1)
          .map(el => [el.className, el.scrollWidth, el.clientWidth]),
      )
      assert.deepEqual(overflow, [], width + ' ' + section + ' ' + JSON.stringify(overflow))
    }
  }
})
