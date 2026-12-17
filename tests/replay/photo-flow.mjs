// Optional integration for an agent-provisioned Python + Pillow environment.
import assert from 'node:assert/strict'
import { copyFileSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { waitForOutput } from '../browser.mjs'
import { applyChange, currentRevision, init, startServer } from '../../dist/runtime/index.js'

export async function photoFlow(chrome, dir, capture = async () => {}) {
  const app = init(join(dir, '照片 工作室'))
  const demo = new URL('../../examples/photo/', import.meta.url)
  const read = name => readFileSync(new URL(name, demo), 'utf8')
  copyFileSync(new URL('Scripts/crop.py', demo), join(app.scripts, 'crop.py'))
  await applyChange(app, currentRevision(app), read('app.oui'), read('seed.sql'))
  const host = await startServer({ dir: app.root, studio: true, workspace: join(dir, 'Workspace') })
  const page = await chrome.newPage({ viewport: { width: 1376, height: 1016 }, colorScheme: 'light' })
  try {
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(7000)
    const frame = page.frameLocator('iframe')
    await page.goto(host.url + '?lang=zh')
    const upload = fileURLToPath(new URL('../../docs/demos/cat-festival/posters/moon.png', demo))
    await frame.getByText('照片工作室', { exact: true }).first().waitFor()
    await capture(page, 'empty', 0.75)
    await frame.locator('input[type=file]').setInputFiles(upload)
    const click = name => frame.getByRole('button', { name, exact: true }).click()
    await frame.getByRole('button', { name: '预览 原图预览' }).waitFor()
    assert.equal(readdirSync(app.assets).length, 1)
    await click('裁剪并压缩')
    const dialog = frame.getByRole('dialog', { name: '运行本机脚本？' })
    await dialog.waitFor()
    assert.match(await dialog.innerText(), /Scripts\/crop.py/)
    assert.equal(readdirSync(app.assets).length, 1)
    await capture(page, 'review', 1.7)
    await click('允许运行')
    const records = frame.locator('.pa-records li')
    for (const [i, ratio] of ['4:3', '16:9', '1:1', '9:16', '3:2'].entries()) {
      if (i) {
        await frame.getByLabel('裁剪比例').selectOption(ratio)
        await click('裁剪并压缩')
      }
      await waitForOutput(frame, records.nth(i))
      assert.equal(await dialog.count(), 0)
      const db = new DatabaseSync(app.db, { readOnly: true })
      const row = db.prepare('SELECT * FROM exports ORDER BY id DESC LIMIT 1').get()
      db.close()
      assert.equal(row.ratio, ratio)
      assert.equal(row.quality, 85)
      const [w, h] = ratio.split(':').map(Number)
      assert.equal(row.width * h, row.height * w)
      const output = join(app.root, row.path)
      assert.equal(statSync(output).size, row.bytes)
      assert.deepEqual([...readFileSync(output).subarray(0, 3)], [255, 216, 255])
      assert.deepEqual(readFileSync(join(app.root, row.original)), readFileSync(upload))
      const preview = frame.getByRole('button', { name: '预览 导出预览' }).getByRole('img')
      await preview.evaluate(img => img.decode())
      assert.deepEqual(await preview.evaluate(img => [img.naturalWidth, img.naturalHeight]), [
        row.width,
        row.height,
      ])
      await frame.locator('button:enabled').filter({ hasText: '裁剪并压缩' }).waitFor()
      await capture(page, 'crop-' + i, i === 0 ? 1.7 : 0.95)
      if (!i) {
        await preview.click()
        await capture(page, 'inspect', 1.15)
        const download = page.waitForEvent('download')
        await frame.getByRole('link', { name: '下载图片' }).click()
        assert.deepEqual(readFileSync(await (await download).path()), readFileSync(output))
        await click('关闭预览')
      }
    }
    await frame.getByLabel('JPEG 质量').fill('150')
    await click('裁剪并压缩')
    await frame.getByRole('alert').filter({ hasText: /95/ }).waitFor()
    assert.equal(readdirSync(app.assets).length, 6)
    await page.reload()
    await records.nth(4).waitFor()
    assert.equal(await records.count(), 5)
    await records.first().getByRole('button').last().click()
    await frame
      .getByRole('button', { name: '预览 历史成片' })
      .getByRole('img')
      .evaluate(img => img.decode())
    await capture(page, 'archive', 1.7)
    assert.deepEqual(errors, [])
    return { app }
  } finally {
    await page.close()
    await host.close()
  }
}
