import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { fixture, serve, valid } from '../util.mjs'
import { browser } from '../browser.mjs'
import { applyChange, currentRevision } from '../../dist/runtime/index.js'
let chrome
before(async () => {
  chrome = await browser()
})
after(async () => {
  await chrome?.close()
})
async function visit(t, options = {}) {
  const app = fixture(t)
  const { url } = await serve(t, app.root, { studio: true, ...options })
  const page = await chrome.newPage({ viewport: { width: 1280, height: 820 } })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', msg => {
    if (msg.type() === 'error' && !msg.text().includes('422')) errors.push(msg.text().slice(0, 220))
  })
  t.after(async () => {
    await page.close()
    assert.deepEqual(errors, [])
  })
  await page.goto(url + '?lang=en')
  const panel = page.frameLocator('iframe')
  await panel.getByText('First').waitFor()
  const click = name => page.getByRole('button', { name, exact: true }).click()
  return { page, panel, click, app }
}
test('an external agent refreshes Studio while unsaved edits survive conflicting versions', async t => {
  const { click, page, panel, app } = await visit(t)
  const field = page.getByLabel('Source code')
  const external = valid.replace('Title', 'Outside')
  await applyChange(app, currentRevision(app), external)
  await panel.getByLabel('Outside').waitFor()
  await click('Source')
  assert.equal(await field.inputValue(), external)
  const unsaved = valid.replace('Title', 'Private draft')
  await field.fill(unsaved)
  const latest = valid.replace('Title', 'Another edit')
  await applyChange(app, currentRevision(app), latest)
  await page.getByText(/file changed on disk/).waitFor()
  assert.equal(await field.inputValue(), unsaved)
  assert.equal(await page.getByRole('button', { name: 'Check & save' }).isDisabled(), true)
  await click('Discard')
  await page.waitForFunction(
    value => document.querySelector('[aria-label="Source code"]').value === value,
    latest,
  )
  assert.equal(readFileSync(app.source, 'utf8'), latest)
})
test('Chinese navigation on a small screen preserves the open app and source draft', async t => {
  const { click, page, panel } = await visit(t)
  await page.setViewportSize({ width: 360, height: 760 })
  await page.reload()
  await panel.getByText('First').waitFor()
  await click('Source')
  await page.getByLabel('Source code').fill(valid + '\n')
  await click('简体中文')
  assert.equal(await page.getByLabel('源码编辑器').inputValue(), valid + '\n')
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN')
  assert.match(page.url(), /lang=zh/)
  assert.ok(await page.locator('header').evaluate(el => el.scrollWidth <= el.clientWidth))
  await click('放弃修改')
  await click('数据库')
  await page.getByRole('cell', { name: 'First' }).waitFor()
  await click('预览')
  await panel.getByLabel('Title').waitFor()
  await click('新建应用')
  await page.getByLabel('文件夹名称').fill('新的记录')
  await page.getByLabel('初始内容').selectOption('health')
  await click('创建应用')
  await panel.getByRole('heading', { name: '健康打卡' }).waitFor()
  assert.equal(await page.getByLabel('打开应用', { exact: true }).inputValue(), '新的记录')
  assert.match(page.url(), /lang=zh/)
  await click('English')
  await page.getByRole('button', { name: 'Database', exact: true }).waitFor()
  assert.doesNotMatch(page.url(), /lang=zh/)
})
test('source save and live preview', async t => {
  const { click, page, panel, app } = await visit(t)
  await click('Source')
  await page.getByLabel('Source code').fill(valid.replace('Title', 'Details'))
  await click('Check & save')
  await page.getByText('Saved', { exact: true }).waitFor()
  await click('Preview')
  await panel.getByLabel('Details').waitFor()
  assert.match(readFileSync(app.source, 'utf8'), /Details/)
})
test('database pane runs real queries and asset manager lists uploads', async t => {
  const { click, page } = await visit(t)
  await click('Database')
  await page.getByRole('cell', { name: 'First' }).waitFor()
  await page.getByLabel('SQL query').fill('SELECT COUNT(*) AS count FROM items')
  await click('Run query')
  await page.getByRole('columnheader', { name: 'count' }).waitFor()
  await click('Assets')
  await page
    .getByLabel('Upload asset')
    .setInputFiles({ name: 'Notes.txt', mimeType: 'text/plain', buffer: Buffer.from('A note') })
  await page.getByText(/\.txt$/).waitFor()
  page.on('dialog', dialog => dialog.accept())
  await click('Delete asset')
  await page.getByText('Attachments will appear here.').waitFor()
})
test('create app from template and open it without Studio', async t => {
  const { page, panel, click } = await visit(t)
  await click('New app')
  await page.getByLabel('Folder name').fill('Training')
  await page.getByLabel('Start from').selectOption('health')
  await page.getByRole('dialog').getByRole('button', { name: 'Create app' }).click()
  await panel.getByRole('heading', { name: '健康打卡' }).waitFor()
  const opened = page.waitForEvent('popup')
  await page.getByRole('link', { name: 'Open app' }).click()
  const popup = await opened
  await popup.getByRole('heading', { name: '健康打卡' }).waitFor({ timeout: 6000 })
  assert.equal(await popup.locator('.studio').count(), 0)
  await popup.close()
})
test('a streamed draft is inert until publication', async t => {
  let finish
  const gate = new Promise(resolve => {
    finish = resolve
  })
  const { page, click, panel, app } = await visit(t, {
    complete: async (s, p, emit) => {
      emit(
        '===SQL===\n===UI===\nroot = App([Text("Live draft"), btn])\nbtn = Button("Save", Action([@Run(del)]))\ndel = Mutation("DELETE FROM items", {})',
      )
      await gate
      emit('\n')
      return { input: 2, output: 4 }
    },
  })
  try {
    await page.getByLabel('Ask Pi').fill('Build')
    await click('Send')
    await panel.getByText('Live draft').waitFor()
    assert.equal(await panel.locator('[inert]').count(), 1)
    assert.equal(readFileSync(app.source, 'utf8'), valid)
    finish()
    await page.getByText(/Saved and checked/).waitFor()
    await panel.locator('.pa-app button:enabled').waitFor()
    assert.match(readFileSync(app.source, 'utf8'), /Live draft/)
  } finally {
    finish()
  }
})
test('stop cancels generation without modifying files', async t => {
  const { page, click, app } = await visit(t, {
    complete: async (s, p, emit, signal) => {
      emit('===SQL===\n===UI===\nroot = Text("Partial")')
      await delay(1200, undefined, { signal })
      return { input: 1, output: 1 }
    },
  })
  await page.getByLabel('Ask Pi').fill('Build')
  await click('Send')
  await page.getByText('Rendering draft…').first().waitFor()
  await page.locator('.activity button').click()
  await page.getByText('Generation stopped.').waitFor()
  assert.equal(await page.locator('.build-light,iframe[inert]').count(), 0)
  await page.frameLocator('iframe').getByLabel('Title').fill('Editable again')
  assert.equal(await page.locator('.messages article').getAttribute('data-status'), 'stopped')
  assert.equal(await page.locator('.messages [aria-current="step"]').count(), 0)
  assert.equal(await page.locator('.messages [data-step="saving"]').count(), 0)
  await delay(1400)
  assert.equal(readFileSync(app.source, 'utf8'), valid)
})

test('chat shows real SQL and UI deltas before save and keeps each turn separately', async t => {
  const ui = Promise.withResolvers(),
    rest = Promise.withResolvers(),
    save = Promise.withResolvers()
  const sql = 'ALTER TABLE items ADD COLUMN note TEXT;'
  const next = valid.replace('Title', 'Recipe')
  let n = 0
  const { page, click, app, panel } = await visit(t, {
    complete: async (_, __, emit) => {
      if (!n++) {
        emit('===SQL===\n' + sql)
        await ui.promise
        emit('\n===UI===\nroot = App([input,addButton,table])\n')
        await rest.promise
        for (const c of next.slice(next.indexOf('\n') + 1)) emit(c)
        await save.promise
      } else emit('===SQL===\n===UI===\n' + valid)
      return { input: 72, output: 51 }
    },
  })
  try {
    const ask = async prompt => {
      await page.getByLabel('Ask Pi').fill(prompt)
      await click('Send')
    }
    await ask('Add a note and rename the title')
    const first = page.locator('.messages article').first()
    const step = name => first.locator('[data-step="' + name + '"]')
    await step('schema').getByText(sql).waitFor()
    assert.match(await step('context').innerText(), /1 table/)
    assert.equal(await step('schema').getAttribute('aria-current'), 'step')
    await step('schema').getByRole('button').click()
    ui.resolve()
    await step('preview').getByText('app.oui').waitFor()
    assert.equal(await step('schema').locator('pre').textContent(), sql)
    await step('preview').getByRole('button').click()
    assert.equal(
      await step('preview').locator('pre').textContent(),
      'root = App([input,addButton,table])\n',
    )
    rest.resolve()
    await step('preview').locator('pre').filter({ hasText: 'Table(list.rows)' }).waitFor()
    assert.equal(await step('preview').count(), 1)
    assert.equal(await step('preview').locator('pre').textContent(), next)
    await panel.getByLabel('Recipe').waitFor()
    assert.equal(readFileSync(app.source, 'utf8'), valid)
    assert.equal(await step('saving').count(), 0)
    save.resolve()
    await first.getByText(/Saved and checked/).waitFor()
    assert.equal(await first.getAttribute('data-status'), 'done')
    assert.match(await first.innerText(), /1 query · 1 mutation/)
    assert.match(await first.innerText(), /Input 72 · Output 51 tokens/)
    assert.equal(await step('saving').locator('.tool-status').innerText(), 'Save UI and schema')
    assert.equal(await first.locator('[data-origin=host]').count(), 3)
    await step('saving').locator('summary').click()
    assert.match(await step('saving').innerText(), /revision/)
    assert.equal(readFileSync(app.source, 'utf8'), next)
    await ask('Use the original title')
    const second = page.locator('.messages article').nth(1)
    await second.getByText(/Saved and checked/).waitFor()
    assert.equal(await first.locator('ol').isVisible(), false)
    assert.equal(await second.locator('ol').isVisible(), true)
    assert.equal(await second.locator('[data-step="schema"]').count(), 0)
    await first.getByRole('button', { name: /Run details/ }).click()
    assert.equal(await step('preview').locator('pre').innerText(), next)
    assert.equal(await second.locator('[data-step="saving"] .tool-status').innerText(), 'Save app.oui')
    await click('简体中文')
    assert.match(await first.innerText(), /界面和 SQL 校验通过/)
    await click('收起助手')
    await click('展开助手')
    assert.equal(await page.locator('.messages article').count(), 2)
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0)
  } finally {
    ui.resolve()
    rest.resolve()
    save.resolve()
  }
})

test('mobile chat stays open through retry, rejected schema and a separate corrected draft', async t => {
  const retry = Promise.withResolvers(),
    resume = Promise.withResolvers()
  let n = 0
  const { page, click, app } = await visit(t, {
    complete: async (_, __, emit, _signal, wait, reconnect) => {
      if (!n++) {
        wait(3000)
        await retry.promise
        reconnect()
        await resume.promise
        emit('===SQL===\nDROP TABLE items;\n===UI===\nroot = App([Text("不应发布")])\n')
      } else emit('===SQL===\n===UI===\n' + valid.replace('Title', '新标题'))
      return { input: 20, output: 12 }
    },
  })
  try {
    await page.setViewportSize({ width: 360, height: 730 })
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
    await page.reload()
    await click('简体中文')
    await click('展开助手')
    await page.getByLabel('向 Pi 提问').fill('换成中文标题')
    await click('发送')
    const chat = page.locator('.messages')
    const current = chat.locator('[aria-current="step"]')
    await current.getByText(/3 秒后重试/).waitFor()
    assert.match(await chat.getByRole('status').innerText(), /3 秒后重试/)
    retry.resolve()
    await current.getByText('正在重新连接 Pi…').waitFor()
    resume.resolve()
    await chat.getByText(/已自动修复一次/).waitFor()
    assert.equal(await chat.locator('[data-step="preview"]').count(), 2)
    assert.equal(await chat.locator('[data-step="saving"]').count(), 1)
    assert.match(await chat.innerText(), /输入 40 · 输出 24 tokens/)
    await chat.getByText('查看原因').click()
    await chat.locator('[data-step="repair"] details pre').waitFor()
    for (const btn of await chat.locator('.artifact').all()) await btn.click()
    assert.match(await chat.innerText(), /不应发布/)
    assert.match(await chat.innerText(), /新标题/)
    assert.equal(await chat.evaluate(el => el.scrollWidth <= el.clientWidth), true)
    assert.equal(await chat.locator('[aria-current="step"]').count(), 0)
    assert.equal(readFileSync(app.source, 'utf8'), valid.replace('Title', '新标题'))
  } finally {
    retry.resolve()
    resume.resolve()
  }
})

test('failure stays in the chat, preserves redaction and never claims a save', async t => {
  const { page, click, app } = await visit(t, {
    complete: async (_, __, emit) => {
      emit('===SQL===\n===UI===\nroot = App([Text("Partial")])')
      throw Error('Stream ended unexpectedly sk-' + 'fictional')
    },
  })
  await page.getByLabel('Ask Pi').fill('Make a change')
  await click('Send')
  const chat = page.locator('.messages')
  await chat.getByRole('alert').waitFor()
  assert.match(await chat.innerText(), /unexpectedly \[redacted\]/)
  assert.doesNotMatch(await chat.innerText(), /fictional|Saved and checked/)
  assert.equal(await chat.locator('[data-status="error"]').count(), 1)
  assert.equal(await chat.locator('[aria-current="step"]').count(), 0)
  assert.equal(readFileSync(app.source, 'utf8'), valid)
  assert.equal(await page.locator('.build-light,iframe[inert]').count(), 0)
  await page.frameLocator('iframe').getByLabel('Title').fill('Editable again')
})

test('the full preview is view-only from Send through incremental UI, then accepts one real write', async t => {
  const title = Promise.withResolvers(),
    fields = Promise.withResolvers(),
    publish = Promise.withResolvers()
  const { page, panel, click, app } = await visit(t, {
    complete: async (_, __, emit) => {
      emit('===SQL===\n')
      await title.promise
      emit(
        '===UI===\nroot = App([heading, editor, image, go, results])\nheading = Text("Building a library","title")\n',
      )
      await fields.promise
      emit(
        '$title = ""\n$file = ""\neditor = Input("Book title",$title)\nimage = Upload("Book cover",$file)\n',
      )
      emit('go = Button("Save book",Action([@Run(add),@Run(list)]))\nresults = Table(list.rows)\n')
      emit(
        'list = Query("SELECT id,title FROM items ORDER BY id",{}, {rows:[]})\nadd = Mutation("INSERT INTO items(title) VALUES (:title)", {title:$title})\n',
      )
      await publish.promise
      return { input: 10, output: 20 }
    },
  })
  const requests = []
  page.on('request', req => {
    if (/\/api\/(execute|upload)/.test(req.url())) requests.push(req.url())
  })
  try {
    await page.getByLabel('Ask Pi').fill('Build books')
    await click('Send')
    const overlay = page.locator('.build-light')
    await overlay.waitFor()
    const view = page.locator('.preview')
    assert.deepEqual(await overlay.boundingBox(), await view.boundingBox())
    assert.equal(await page.locator('iframe').evaluate(el => el.inert), true)
    assert.equal(await page.locator('.launch').getAttribute('href'), null)
    assert.equal(
      await overlay.evaluate(el => getComputedStyle(el, '::after').animationName),
      'studio-sweep',
    )
    assert.equal(
      await page.locator('.studio').evaluate(el => getComputedStyle(el, '::after').pointerEvents),
      'none',
    )
    const hit = async el => {
      const { x, y, width, height } = await el.boundingBox()
      await page.mouse.click(x + width / 2, y + height / 2)
    }
    await hit(panel.locator('input').first())
    await page.keyboard.type('Ignore this')
    assert.equal(await panel.locator('input').first().inputValue(), '')
    title.resolve()
    await panel.locator('[inert]').getByText('Building a library').waitFor()
    assert.equal(await panel.locator('input').count(), 0)
    fields.resolve()
    const editor = panel.locator('input[type=text]')
    await editor.waitFor()
    await panel.locator('[inert]').getByText('Save book').waitFor()
    assert.equal(
      await editor.evaluate(el => {
        el.focus()
        return el === document.activeElement
      }),
      false,
    )
    await hit(editor)
    await page.keyboard.type('Do not save')
    await hit(panel.locator('[inert]').getByText('Save book'))
    await overlay.dispatchEvent('drop')
    assert.equal(await editor.inputValue(), '')
    assert.deepEqual(requests, [])
    assert.equal(readFileSync(app.source, 'utf8'), valid)
    await page.setViewportSize({ width: 360, height: 740 })
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' })
    assert.equal(await overlay.evaluate(el => getComputedStyle(el, '::after').animationName), 'none')
    const chat = await page.locator('.messages').boundingBox(),
      live = await overlay.boundingBox()
    assert.ok(live.height > 160 && live.y + live.height <= chat.y)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.setViewportSize({ width: 1260, height: 810 })
    publish.resolve()
    await page.getByText(/Saved and checked/).waitFor()
    await overlay.waitFor({ state: 'detached' })
    assert.equal(await page.locator('iframe').evaluate(el => el.inert), false)
    await panel.getByLabel('Book title').fill('After publication')
    await panel.getByRole('button', { name: 'Save book' }).click()
    await panel.getByText('After publication').waitFor()
    await page.reload()
    await panel.getByText('After publication').waitFor()
    assert.equal(await panel.getByText('After publication').count(), 1)
  } finally {
    title.resolve()
    fields.resolve()
    publish.resolve()
  }
})
