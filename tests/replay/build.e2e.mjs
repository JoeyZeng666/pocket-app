import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { check, openApp, readSource, Store } from '../../dist/runtime/index.js'
import { startDemo } from '../../docs/demos/build.mjs'
import { browser } from '../browser.mjs'
import { temporary } from '../util.mjs'

for (const [name, title] of [
  ['travel', '旅行冲印社'],
  ['expense', '票据记账本'],
  ['photo', '照片工作室'],
]) {
  test(title + ' · build the actual template from an empty app without running any scripts', async t => {
    const dir = temporary(t)
    const host = await startDemo(name, dir)
    t.after(() => host.close())
    const app = openApp(join(dir, title))
    const chrome = await browser()
    t.after(() => chrome.close())
    const page = await chrome.newPage()
    page.setDefaultTimeout(18000)
    const frame = page.frameLocator('iframe')
    await page.goto(host.url)
    await frame.getByText('从这里开始').waitFor()
    const prompt = page.getByLabel('向助手提问')
    const initialRequest = await prompt.inputValue()
    const send = page.getByRole('button', { name: '发送', exact: true })
    async function build() {
      await send.click()
      await frame.locator('[inert]').waitFor()
      const turn = page.locator('.turn').last()
      await turn.locator('.reply').waitFor()
      assert.equal(await turn.getAttribute('data-status'), 'done', await turn.innerText())
      await frame.locator('[inert]').waitFor({ state: 'detached' })
    }
    await build()
    if (name === 'travel') {
      const image = readFileSync('docs/demos/travel/soda.jpg')
      await frame.getByLabel('地点').fill('江之岛')
      await frame.getByLabel('花费（元）').fill('28.40')
      await frame.getByLabel('旅行照片').setInputFiles('docs/demos/travel/soda.jpg')
      await frame.getByRole('button', { name: '保存行程' }).click()
      await frame.locator('.pa-tiles').getByText('江之岛').waitFor()
      await prompt.fill('冲印')
      await build()
      await frame.getByRole('button', { name: '生成旅行海报' }).waitFor()
      await frame
        .locator('.pa-cover')
        .getByText(/¥28\.40/)
        .waitFor()
      const db = new Store(app.db, { readOnly: true })
      try {
        const [row] = db.execute('query', 'SELECT photo, cents FROM stops').rows
        assert.equal(row.cents, 2840)
        assert.deepEqual(readFileSync(join(app.root, row.photo)), image)
        assert.deepEqual(db.execute('query', 'SELECT * FROM prints').rows, [])
      } finally {
        db.close()
      }
    } else if (name === 'expense') {
      const file = 'examples/expense/asset/161dfc057024420595ce3e34d04000f3.png'
      await frame.getByLabel('名称').fill('六月咖啡')
      await frame.getByLabel('金额', { exact: true }).fill('11.50')
      await frame.getByLabel('票据照片').setInputFiles(file)
      await frame.locator('.pa-attachment .pa-thumb img').waitFor()
      await frame.getByRole('button', { name: '记一笔' }).click()
      const row = frame.locator('.pa-records li').filter({ hasText: '六月咖啡' })
      await row.waitFor()
      await prompt.fill('预算')
      await build()
      await frame.getByLabel('本月预算').fill('100')
      await frame.getByRole('button', { name: '保存预算' }).click()
      await frame.getByText('¥88.50 可用').waitFor()
      await page.reload()
      await frame.getByText('¥88.50 可用').waitFor()
      await row.locator('.pa-thumb img').evaluate(image => image.decode())
    } else await frame.getByLabel('裁剪比例').waitFor()
    assert.equal(readSource(app), readFileSync('examples/' + name + '/app.oui', 'utf8'))
    const report = check(app.root)
    assert.equal(report.ok, true)
    assert.equal(report.scripts.length, name === 'expense' ? 0 : 1)
    assert.equal(readdirSync(app.assets).length, name === 'photo' ? 0 : 1)
    // Replaying the first step again must never overwrite a working page.
    const saved = readSource(app)
    await prompt.fill(initialRequest)
    await send.click()
    await page.locator('.turn[data-status=error]').waitFor()
    assert.equal(readSource(app), saved)
  })
}
