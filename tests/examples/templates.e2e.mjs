import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { browser } from '../browser.mjs'
import { temporary } from '../util.mjs'
import { startServer } from '../../dist/runtime/index.js'

let chrome
before(async () => {
  chrome = await browser()
})
after(async () => {
  await chrome?.close()
})

async function studio(t, lang = 'zh') {
  const work = join(temporary(t), 'templates')
  const app = await startServer({ studio: true, workspace: work })
  const page = await chrome.newPage({ viewport: { width: 1360, height: 884 } })
  page.setDefaultTimeout(6300)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => {
    if (response.status() >= 400) errors.push(response.url() + ' ' + response.status())
  })
  t.after(async () => {
    await page.close()
    await app.close()
    assert.deepEqual(errors, [])
  })
  await page.goto(app.url + (lang === 'zh' ? '' : '?lang=en'))
  const button = (scope, name) => scope.getByRole('button', { name, exact: true })
  const click = name => button(page, name).click()
  const panel = page.frameLocator('iframe')
  const field = name => panel.getByLabel(name, { exact: true })
  const press = name => button(panel, name).click()
  const folder = name => join(work, (lang === 'zh' ? '示例 · ' : 'Sample · ') + name)
  async function choose(name) {
    await click(lang === 'zh' ? '模板' : 'Templates')
    await button(page.locator('.templates'), name).click()
    const target = (lang === 'zh' ? '示例 · ' : 'Sample · ') + name
    await page.waitForURL(url => url.searchParams.get('app') === target)
    await page.locator('.switcher select').waitFor()
    assert.equal(await page.locator('.switcher select').inputValue(), target)
    await panel.locator('.pa-app').waitFor()
  }
  return { page, panel, folder, field, click, press, choose }
}
function row(dir, sql, ...params) {
  const db = new DatabaseSync(join(dir, 'app.sqlite'), { readOnly: true })
  try {
    return { ...db.prepare(sql).get(...params) }
  } finally {
    db.close()
  }
}

test('all eight starters open from the top right, preserve a user row and fit narrow screens', async t => {
  const { page, panel, folder, field, press, click, choose } = await studio(t)
  await page.setViewportSize({ width: 360, height: 786 })
  await choose('任务清单')
  await field('任务').fill('站台等车')
  await press('添加任务')
  await panel.getByText('站台等车', { exact: true }).waitFor()
  for (const [name, heading] of [
    ['个人相册', '个人相册'],
    ['库存台账', '库存台账'],
    ['客户跟进', '客户跟进'],
    ['随手笔记', '随手笔记'],
    ['票据记账本', '收支概览'],
    ['照片工作室', '照片工作室'],
    ['旅行冲印社', '镰仓，慢一站'],
    ['任务清单', '我的任务'],
  ]) {
    await choose(name)
    await panel.getByRole('heading', { name: heading, exact: true }).first().waitFor()
    for (const element of [page.locator('header'), page.locator('nav'), panel.locator('.pa-app')])
      assert.ok(await element.evaluate(el => el.scrollWidth <= el.clientWidth), name)
    assert.equal(await panel.getByRole('alert').count(), 0)
  }
  await panel.getByText('站台等车', { exact: true }).waitFor()
  assert.equal(row(folder('任务清单'), 'SELECT count(*) AS n FROM tasks WHERE title=?', '站台等车').n, 1)
  await click('脚本')
  await page.getByText('这个应用还没有本地脚本。').waitFor()
  await click('模板')
  assert.match(await page.locator('.template-grid button[aria-current=true]').innerText(), /任务清单/)
  await page.keyboard.press('Escape')
  await page.locator('.templates').waitFor({ state: 'hidden' })
})
test('the default Chinese starter creates an empty trip without touching the sample', async t => {
  const { page, panel, click, press, field, folder } = await studio(t)
  await panel.getByRole('heading', { name: '镰仓，慢一站' }).waitFor()
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN')
  await click('新建应用')
  await page.getByLabel('文件夹名称').fill('我自己的行程')
  await page.getByLabel('初始内容').selectOption('travel')
  await page.getByLabel('带上示例记录和附件').uncheck()
  await click('创建应用')
  await panel.getByText(/还没有照片/).waitFor()
  const path = join(folder('旅行冲印社'), '..', '我自己的行程')
  assert.deepEqual(readdirSync(join(path, 'asset')), [])
  assert.deepEqual(readdirSync(join(path, 'Scripts')), ['poster.py'])
  await press('新增一站')
  await field('地点').fill('海边咖啡店')
  await field('旅行日期').fill('2026-06-18')
  await field('旅行照片').setInputFiles('docs/demos/travel/soda.jpg')
  await panel.getByRole('button', { name: '预览 旅行照片' }).waitFor()
  await press('保存行程')
  await panel.locator('.pa-tiles').getByText('海边咖啡店').waitFor()
  await press('编辑这一站')
  assert.equal(await field('地点').inputValue(), '海边咖啡店')
  await field('花费（元）').fill('7.75')
  await press('保存行程')
  await panel.locator('.pa-tiles').getByText('¥7.75').waitFor()
  assert.deepEqual(row(path, 'SELECT count(*) AS n,sum(cents) AS cents FROM stops'), { n: 1, cents: 775 })
  await page.reload()
  await press('编辑这一站')
  await press('移除这一站')
  await panel.getByText(/还没有照片/).waitFor()
  assert.equal(readdirSync(join(path, 'asset')).length, 1)
  assert.equal(row(folder('旅行冲印社'), 'SELECT count(*) AS n FROM stops').n, 3)
})
test('English template selection honors unsaved source and shows a read-only script picker', async t => {
  const { page, panel, click, choose, folder } = await studio(t, 'en')
  await choose('Travel prints')
  await panel.getByRole('heading', { name: 'A slow train to Kamakura' }).waitFor()
  await click('Source')
  const editor = page.getByLabel('Source code')
  const draft = (await editor.inputValue()) + '\n'
  await editor.fill(draft)
  page.once('dialog', d => d.dismiss())
  await click('Templates')
  await page.locator('.template-grid').getByRole('button', { name: 'Tasks' }).click()
  await page.keyboard.press('Escape')
  assert.equal(await editor.inputValue(), draft)
  await click('Scripts')
  await page.locator('pre.script-source').waitFor()
  const file = page.getByLabel('Script file')
  assert.equal(await file.inputValue(), 'Scripts/poster.py')
  assert.match(await page.locator('.script-bindings').innerText(), /@Run\(compose\)[\s\S]*frames/)
  const path = folder('Travel prints')
  assert.equal(
    await page.locator('.script-source code').textContent(),
    readFileSync(join(path, 'Scripts', 'poster.py'), 'utf8'),
  )
  writeFileSync(join(path, 'Scripts', 'helper.mjs'), "throw Error('<img onerror=alert(1)>')")
  await click('Refresh scripts')
  await file.selectOption('Scripts/helper.mjs')
  await page.getByText(/No saved action uses/).waitFor()
  assert.equal(await page.locator('.script-source img').count(), 0)
  assert.equal(
    await page.locator('.script-source code').textContent(),
    "throw Error('<img onerror=alert(1)>')",
  )
  await click('Source')
  assert.equal(await editor.inputValue(), draft)
})
test('notes retain an attachment, pin and export the exact selected text through Node', async t => {
  const { page, panel, choose, field, press, folder } = await studio(t)
  await choose('随手笔记')
  const path = folder('随手笔记')
  const title = '海风与潮声 <&>'
  const body = '小满的第一杯冷萃。\nNo sugar, please.'
  await field('标题').fill(title)
  await field('正文').fill(body)
  await field('附件').setInputFiles({
    name: 'note.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Photo notes'),
  })
  await panel.locator('.pa-attachment .pa-thumb').waitFor()
  await press('保存笔记')
  await panel.getByText(body, { exact: true }).last().waitFor()
  await press('置顶笔记')
  await panel.getByRole('button', { name: '取消置顶' }).waitFor()
  const note = row(path, 'SELECT title,body,pinned,attachment FROM notes WHERE title=?', title)
  assert.equal(note.pinned, 1)
  assert.equal(note.body, body)
  assert.equal(readFileSync(join(path, note.attachment), 'utf8'), 'Photo notes')
  await press('导出为文本')
  await panel.getByRole('dialog').waitFor()
  assert.equal(readdirSync(join(path, 'asset')).length, 1)
  await press('允许运行')
  const link = panel.getByRole('link', { name: '下载 TXT' })
  await link.waitFor()
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()])
  assert.equal(readFileSync(await download.path(), 'utf8'), title + '\n\n' + body + '\n')
  await page.reload()
  await field('搜索笔记').fill('no sugar')
  await panel.locator('.pa-records').getByText(title).waitFor()
  await panel.locator('.pa-records li').nth(1).waitFor({ state: 'detached' })
  assert.equal(await panel.locator('.pa-records li').count(), 1)
})
test('stock cannot go negative and the movement ledger survives a reload', async t => {
  const { page, panel, choose, field, press, folder } = await studio(t)
  await choose('库存台账')
  const path = folder('库存台账')
  const stock = () => row(path, 'SELECT qty FROM stock WHERE id=2').qty
  await field('变动数量').fill('6')
  await panel.getByText('库存不足，无法出库。').waitFor()
  assert.equal(await panel.getByRole('button', { name: '出库', exact: true }).count(), 0)
  assert.equal(stock(), 5)
  await field('原因').fill('仓库入库')
  await press('入库')
  await panel.getByText('仓库入库', { exact: true }).waitFor()
  assert.equal(stock(), 11)
  await field('变动数量').fill('2')
  await field('原因').fill('试饮摊位')
  await press('出库')
  await panel.getByText('试饮摊位', { exact: true }).waitFor()
  await page.reload()
  await panel.getByText('试饮摊位', { exact: true }).waitFor()
  assert.equal(stock(), 9)
  assert.deepEqual(row(path, 'SELECT delta,balance FROM movements ORDER BY id DESC LIMIT 1'), {
    delta: -2,
    balance: 9,
  })
})
test('two clients with the same name keep separate follow-up records and attachments', async t => {
  const { page, panel, choose, field, press, folder } = await studio(t)
  await choose('客户跟进')
  const path = folder('客户跟进')
  await field('客户名').fill('青叶咖啡')
  await field('联系方式').fill('珍 · sales@example.test')
  await field('预计金额（元）').fill('179.90')
  await press('添加客户')
  await panel.locator('.pa-records li.active').getByText('珍 · sales@example.test').waitFor()
  await field('本次进展').selectOption('已报价')
  await field('沟通记录').fill('追加春季拍摄场次')
  await field('跟进附件').setInputFiles({
    name: 'offer.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Offer'),
  })
  await panel.locator('.pa-attachment .pa-thumb').waitFor()
  await press('保存跟进')
  await panel.getByText('追加春季拍摄场次', { exact: true }).waitFor()
  await page.reload()
  await field('查找客户').fill('sales@example.test')
  await panel.locator('.pa-records').getByText('青叶咖啡').click()
  await panel.getByText('追加春季拍摄场次', { exact: true }).waitFor()
  const saved = row(path, "SELECT * FROM followups WHERE body='追加春季拍摄场次'")
  assert.notEqual(saved.client, 1)
  assert.equal(readFileSync(join(path, saved.attachment), 'utf8'), 'Offer')
  assert.deepEqual(row(path, 'SELECT stage,cents FROM pipeline WHERE id=?', saved.client), {
    stage: '已报价',
    cents: 17990,
  })
  assert.equal(row(path, 'SELECT stage FROM pipeline WHERE id=1').stage, '洽谈中')
})
