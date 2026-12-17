import assert from 'node:assert/strict'
import { copyFileSync, readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { waitForOutput } from '../browser.mjs'
import { startServer, openApp } from '../../dist/runtime/index.js'

const photo = fileURLToPath(new URL('../../docs/demos/travel/soda.jpg', import.meta.url))

function inspect(app, sql) {
  const db = new DatabaseSync(app.db, { readOnly: true })
  try {
    return db.prepare(sql).all()
  } finally {
    db.close()
  }
}

export async function travelFlow(chrome, dir, capture = async () => {}) {
  const workspace = join(dir, 'Workspace')
  const host = await startServer({ studio: true, workspace })
  const page = await chrome.newPage({ viewport: { width: 1440, height: 998 }, colorScheme: 'light' })
  page.setDefaultTimeout(7600)
  const app = openApp(join(workspace, '示例 · 旅行冲印社'))
  if (process.env.POCKET_TEST_FONT)
    copyFileSync(process.env.POCKET_TEST_FONT, join(app.scripts, 'NotoSansSC-Regular.otf'))
  const frame = page.frameLocator('iframe')
  const click = name => frame.getByRole('button', { name, exact: true }).click()
  const nav = name => page.getByRole('button', { name, exact: true }).click()
  const field = name => frame.getByLabel(name, { exact: true })
  const records = () => inspect(app, 'SELECT * FROM prints ORDER BY id')
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', req => {
    if (!req.url().startsWith(host.url) && !req.url().startsWith('data:'))
      errors.push('Unexpected external request')
  })
  const bytes = path => readFileSync(join(app.root, path))
  const originals = readdirSync(app.assets).map(name => ['asset/' + name, bytes('asset/' + name)])
  const downloaded = async row => {
    const image = frame.getByRole('button', { name: '预览 旅行海报预览' }).getByRole('img')
    await image.evaluate(el => el.decode())
    assert.deepEqual(await image.evaluate(el => [el.naturalWidth, el.naturalHeight]), [1600, 2000])
    const data = bytes(row.path)
    assert.equal(row.bytes, data.length)
    assert.equal(data.subarray(0, 3).toString('hex'), 'ffd8ff')
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      frame.getByRole('link', { name: '下载海报' }).click(),
    ])
    assert.deepEqual(readFileSync(await download.path()), data)
  }
  try {
    await page.goto(host.url)
    await frame.getByRole('heading', { name: '镰仓，慢一站' }).waitFor()
    await frame
      .getByText(/¥142\.50/)
      .first()
      .waitFor()
    assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN')
    assert.equal(await frame.locator('.pa-tiles li').count(), 3)
    await frame.locator('.pa-cover img').evaluate(el => el.decode())
    await capture(page, 'travel', 1.65)
    await nav('模板')
    await capture(page, 'picker', 1.3)
    await page.keyboard.press('Escape')
    await nav('脚本')
    await page.getByText('@Run(compose)').waitFor()
    assert.equal(
      await page.locator('.script-source code').textContent(),
      readFileSync(join(app.scripts, 'poster.py'), 'utf8'),
    )
    await capture(page, 'scripts', 1.2)
    await nav('预览')
    await click('生成旅行海报')
    const review = frame.getByRole('dialog', { name: '运行本机脚本？' })
    await review.waitFor()
    await capture(page, 'review', 1.3)
    assert.equal(readdirSync(app.assets).length, 3)
    assert.equal(records().length, 0)
    await click('允许运行')
    const proof = frame.getByRole('link', { name: '下载海报' })
    await waitForOutput(frame, proof)
    const [first] = records()
    assert.equal(first.stops, 3)
    assert.equal(first.cents, null)
    assert.equal(first.paper, '海盐白')
    assert.equal(JSON.parse(first.frames)[0].photo, 'asset/train.jpg')
    const initial = bytes(first.path)
    await downloaded(first)
    await capture(page, 'first-print', 1.1)
    await click('预览 旅行海报预览')
    await capture(page, 'lightbox', 1.25)
    await click('关闭预览')
    await click('新增一站')
    await field('地点').fill('江之岛 · 海盐汽水')
    await field('旅行日期').fill('2026-06-17')
    await field('旅行照片').setInputFiles(photo)
    await frame.getByRole('button', { name: '预览 旅行照片' }).waitFor()
    await field('类别').selectOption('餐饮')
    await field('花费（元）').fill('28.40')
    await capture(page, 'new-stop', 1.5)
    await click('保存行程')
    await frame
      .getByText(/¥170\.90/)
      .first()
      .waitFor()
    await frame.locator('.pa-tiles li.active').getByText('江之岛 · 海盐汽水').waitFor()
    const [last] = inspect(app, 'SELECT * FROM stops ORDER BY id DESC LIMIT 1')
    assert.equal(last.cents, 2840)
    assert.deepEqual(bytes(last.photo), readFileSync(photo))
    await frame.locator('.pa-cover img').evaluate(el => el.decode())
    await capture(page, 'uploaded', 1)
    await click('旅程账单')
    await frame.locator('.pa-donut').waitFor()
    await frame.getByText('¥170.90', { exact: true }).waitFor()
    await capture(page, 'costs', 1.3)
    await click('旅行胶卷')
    await field('相纸').selectOption('深海蓝')
    await field('分享设置').selectOption('印上花费')
    await field('海报标题').fill('汽水味的夏天')
    await capture(page, 'customized', 1.2)
    await click('生成旅行海报')
    await waitForOutput(frame, proof)
    assert.equal(await review.count(), 0)
    const all = records()
    assert.equal(all.length, 2)
    const second = all[1]
    assert.equal(second.cents, 17090)
    assert.equal(second.stops, 4)
    assert.equal(second.title, '汽水味的夏天')
    assert.equal(JSON.parse(second.frames)[0].photo, last.photo)
    await downloaded(second)
    await capture(page, 'second-print', 1.35)
    await click('预览 旅行海报预览')
    await capture(page, 'final-print', 1.8)
    await click('关闭预览')
    await nav('附件')
    await page.locator('.asset-grid img').nth(5).waitFor()
    assert.equal(await page.locator('.asset-grid img').count(), 6)
    await capture(page, 'images', 1.1)
    await nav('数据库')
    await nav('prints')
    await page.getByRole('cell', { name: '汽水味的夏天' }).waitFor()
    await capture(page, 'sqlite', 1)
    await page.reload()
    await click('冲印记录')
    await frame.locator('.pa-records li').nth(1).locator('button[aria-pressed]').click()
    await frame.getByText('已隐藏花费', { exact: false }).waitFor()
    await downloaded(first)
    await capture(page, 'history', 1.5)
    assert.deepEqual(bytes(first.path), initial)
    for (const [path, data] of originals) assert.deepEqual(bytes(path), data)
    assert.deepEqual(errors, [])
    return { app, first, second }
  } finally {
    await page.close()
    await host.close()
  }
}
