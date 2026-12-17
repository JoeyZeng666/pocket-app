import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { browser } from '../browser.mjs'
import { serve, temporary } from '../util.mjs'
import { init, check } from '../../dist/runtime/index.js'

let chrome
before(async () => {
  chrome = await browser()
})
after(async () => chrome?.close())

async function home(t, options = {}, width = 1280) {
  const workspace = join(temporary(t), 'apps')
  const { url } = await serve(t, undefined, { studio: true, workspace, ...options })
  const page = await chrome.newPage({ viewport: { width, height: 880 } })
  page.setDefaultTimeout(11000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  t.after(async () => {
    await page.close()
    assert.deepEqual(errors, [])
  })
  const prompt = page.getByLabel('描述你的应用')
  await page.goto(url)
  await prompt.waitFor()
  return { page, prompt, workspace, app: page.frameLocator('iframe') }
}

test('Studio opens on one field, ignores IME confirmation and Shift+Enter, then opens an existing folder', async t => {
  const { page, prompt, workspace, app } = await home(t)
  assert.equal(await page.locator('aside,dialog,iframe,.workspace').count(), 0)
  assert.deepEqual(readdirSync(workspace), [])
  assert.equal(await page.locator('textarea').count(), 1)
  await prompt.fill('我的记录')
  await prompt.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  await prompt.press('Shift+Enter')
  assert.equal(await prompt.inputValue(), '我的记录\n')
  assert.deepEqual(readdirSync(workspace), [])
  init(join(workspace, '已有记录'))
  await page.reload()
  await prompt.waitFor()
  assert.equal(await page.locator('iframe').count(), 0)
  await page.getByLabel('打开应用', { exact: true }).selectOption('已有记录')
  await app.getByText('从这里开始').waitFor()
  await page.getByRole('button', { name: '回到首页' }).click()
  await prompt.waitFor()
  assert.deepEqual(readdirSync(workspace), ['已有记录'])
})

test('Enter starts the local example from a fresh folder without a provider call and leaves the preview inert until publication', async t => {
  let calls = 0
  const { page, workspace, prompt, app } = await home(t, {
    complete: async () => {
      calls++
      throw Error('local only')
    },
  })
  const requests = []
  page.on('request', req => {
    if (req.url().includes('/api/execute')) requests.push(req.postDataJSON().id)
  })
  await page.getByRole('button', { name: /健康打卡/ }).click()
  assert.match(await prompt.inputValue(), /体脂率/)
  assert.deepEqual(readdirSync(workspace), [])
  await prompt.press('Enter')
  await page.locator('.studio[data-entering] iframe[inert]').waitFor()
  const target = join(workspace, '健康打卡')
  await app.locator('[inert] .pa-app h1').filter({ hasText: '健康打卡' }).waitFor()
  assert.equal(await page.locator('.turn .user-msg').count(), 1)
  assert.match(await page.locator('.turn').innerText(), /本地示例/)
  assert.equal(requests.length, 0)
  assert(!readFileSync(join(target, 'app.oui'), 'utf8').includes('measurements'))
  await page.locator('.turn[data-status="done"]').waitFor()
  await app.getByLabel('状态照片', { exact: true }).waitFor({ state: 'attached' })
  assert.equal(await page.locator('iframe[inert]').count(), 0)
  assert.equal(calls, 0)
  assert.deepEqual(readdirSync(workspace), ['健康打卡'])
  assert.equal(
    readFileSync(join(target, 'app.oui'), 'utf8').trim(),
    readFileSync('examples/health/app.oui', 'utf8').trim(),
  )
  assert.deepEqual(check(target).warnings, [])
  assert.deepEqual(readdirSync(join(target, 'asset')), [])
  await page.getByRole('button', { name: '脚本', exact: true }).click()
  await page.locator('.scripts pre').filter({ hasText: 'def make_video' }).waitFor()
  assert.deepEqual(readdirSync(join(target, 'asset')), [])
  await page.reload()
  await app.getByText('添加记录', { exact: true }).waitFor()
  assert.equal(await page.locator('aside .turn').count(), 0)
  await page.goBack()
  await prompt.waitFor()
  assert.deepEqual(readdirSync(workspace), ['健康打卡'])
})

test('editing the example prompt routes the exact request to the configured adapter without using the template', async t => {
  const sent = []
  const { page, prompt, workspace, app } = await home(t, {
    complete: async (system, input, emit) => {
      sent.push(input)
      emit('===SQL===\n===UI===\nroot = App([Text("自定义完成")])\n')
      return { input: 1, output: 2 }
    },
  })
  await page.getByRole('button', { name: /健康打卡/ }).click()
  const request = (await prompt.inputValue()) + ' 支持备注。'
  await prompt.fill(request)
  await prompt.press('Enter')
  await page.locator('.turn[data-status=done]').waitFor()
  await app.getByText('自定义完成').waitFor()
  assert.equal(sent.length, 1)
  assert(sent[0].endsWith(request))
  assert(!decodeURIComponent(page.url()).includes('备注'))
  assert.deepEqual(readdirSync(join(workspace, '我的应用', 'Scripts')), [])
  assert.equal(await page.getByRole('dialog').count(), 0)
})

test('unconfigured custom prompts survive closing setup without creating a folder', async t => {
  const original = { model: process.env.OPENAI_MODEL, key: process.env.OPENAI_API_KEY }
  delete process.env.OPENAI_MODEL
  delete process.env.OPENAI_API_KEY
  t.after(() => {
    if (original.key !== undefined) process.env.OPENAI_API_KEY = original.key
    if (original.model !== undefined) process.env.OPENAI_MODEL = original.model
  })
  const { page, prompt, workspace } = await home(t, {}, 360)
  await prompt.fill('记录每周步数')
  await prompt.press('Enter')
  await page.getByRole('dialog', { name: '配置 Pi' }).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await prompt.inputValue(), '记录每周步数')
  assert.equal(await page.locator('iframe').count(), 0)
  assert.deepEqual(readdirSync(workspace), [])
})

test('small screens reveal both panels while building, then give the saved application the full width', async t => {
  const { page, prompt, app } = await home(t, {}, 360)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: /健康打卡/ }).click()
  await prompt.press('Enter')
  await page.locator('.build-light').waitFor()
  const visible = await page
    .locator('aside,.workspace')
    .evaluateAll(parts => parts.map(el => el.getBoundingClientRect().height))
  assert.equal(visible.length, 2)
  assert(visible.every(px => px > 140))
  await app.locator('[inert] .pa-app h1').waitFor()
  await page.locator('.studio:not([data-building]) .workspace').waitFor()
  await page.locator('aside').waitFor({ state: 'hidden' })
  await app.getByLabel('体重（kg）').waitFor()
  assert(await app.locator('body').evaluate(el => el.scrollWidth <= el.clientWidth))
})
