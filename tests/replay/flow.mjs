import assert from 'node:assert/strict'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { init, Store, startServer } from '../../dist/runtime/index.js'

export const requests = [
  'Create a personal receipt tracker in English with real SQLite storage. Include a text input "Title", a number input "Amount", a category selector "Category" with Food and Travel, a month input "Month" as a filter defaulting to the current month when empty, and a file upload "Receipt". A button "Add expense" records the expense in the selected month. Save the amount in cents. Use a prominent "Total spent" metric in dollars, a donut chart by category and clickable records with the title and a receipt thumbnail. Keep the interface simple, warm, well organized.',
  'Add an optional monthly budget. Keep existing app features and field labels. Add a number input "Budget" in dollars and a button "Save budget". Show how much remains for the selected month in a "Remaining" metric with two decimal places, a progress bar and an overspend warning. Preserve all current records and attachments.',
]
export const requestsZh = [
  '做一个中文的个人记账本。用一个 SQLite 表保存账目，金额按整数分存。表单有文本框“名称”、数字输入框“金额”、下拉框“分类”（餐饮和出行），月份筛选框“月份”（留空时用当月），还有文件上传“票据”。点击“记一笔”将支出记在所选月份。顶部用指标显示本月累计的美元金额，保留两位小数。用环形图展示分类汇总，用可点击的列表展示名称、金额和票据缩略图。界面简洁，尽量紧凑。',
  '给现有记账本加每月预算，不改动已有表单标签和功能。保留全部记录、票据和统计。加一个以美元为单位的数字输入框“预算”和一个按钮“保存预算”，把所选月份的预算按整数分存到单独的表里。用指标显示剩余额度，保留两位小数。再加一条进度条，超支时提示。',
]
const read = name => readFileSync(new URL(name, import.meta.url), 'utf8')
const receipt = readFileSync(
  new URL('../../examples/expense/asset/161dfc057024420595ce3e34d04000f3.png', import.meta.url),
)

function stored(app) {
  const db = new Store(app.db)
  try {
    return db
      .schema()
      .flatMap(t =>
        db
          .execute('query', 'SELECT * FROM "' + t.name.replaceAll('"', '""') + '"')
          .rows.flatMap(Object.values),
      )
  } finally {
    db.close()
  }
}

// The two complete .oui definitions come from the live run. The setup SQL
// recovers its table definitions from sqlite_schema, with IF NOT EXISTS.
export async function receiptFlow(
  chrome,
  dir,
  { live = false, chinese = false, capture = async () => {} } = {},
) {
  const prompts = chinese ? requestsZh : requests
  const labels = chinese
    ? {
        title: '名称',
        amount: '金额',
        category: '分类',
        food: '餐饮',
        item: '六月咖啡',
        add: '记一笔',
        budget: '预算',
        save: '保存预算',
      }
    : {
        title: 'Title',
        amount: 'Amount',
        category: 'Category',
        food: 'Food',
        item: 'June Coffee',
        add: 'Add expense',
        budget: 'Budget',
        save: 'Save budget',
      }
  const app = init(join(dir, chinese ? '票据记账本' : 'Receipt book'))
  const timings = [],
    issues = []
  const page = await chrome.newPage({
    viewport: { width: 1344, height: 900 },
    locale: 'en-US',
    colorScheme: 'light',
  })
  const shot = (name, seconds) => capture(page, name, seconds)
  page.setDefaultTimeout(8000)
  page.on('pageerror', err => issues.push(err.message))
  const frame = page.frameLocator('iframe')
  const button = (scope, name) => scope.getByRole('button', { name, exact: true })
  const scroll = async target =>
    target.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  let turn = 0
  const replay = async (_system, request, emit) => {
    const file = (chinese ? 'zh-' : '') + ['first', 'second'][turn]
    assert.ok(turn < 2 && request.includes(prompts[turn++]))
    emit('===SQL===\n' + read(file + '.sql') + '\n===UI===\n')
    const lines = read(file + '.oui')
      .trimEnd()
      .split('\n')
    for (let i = 0; i < lines.length; i += 4) {
      emit(lines.slice(i, i + 4).join('\n') + '\n')
      await page.waitForTimeout(80)
      if (i === 4) await frame.locator('[inert] .pa-app').waitFor()
      await shot(file + '-stream-' + i, 0.23)
    }
    return { input: 0, output: 0 }
  }
  const server = await startServer({
    dir: app.root,
    studio: true,
    workspace: join(dir, 'Workspace'),
    complete: live ? undefined : replay,
  })
  async function ask(index) {
    const prompt = prompts[index]
    const field = page.getByLabel(chinese ? '向 Pi 提问' : 'Ask Pi')
    for (const offset of [45, 112, prompt.length]) {
      await field.fill(prompt.slice(0, offset))
      await shot('prompt-' + index + '-' + offset, offset === prompt.length ? 0.7 : 0.28)
    }
    const start = Date.now()
    await button(page, chinese ? '发送' : 'Send').click()
    let draft = false
    for (;;) {
      const issue = page.locator('.notice, .turn [role="alert"]').first()
      if (await issue.count()) throw Error(await issue.innerText())
      if (await frame.locator('[inert] .pa-app').count()) draft = true
      if (
        (await page.getByText(chinese ? /已校验并保存/ : /Saved and checked/).count()) === index + 1 &&
        !(await page.locator('.activity').count())
      )
        break
      if (Date.now() - start > 185000) throw Error('Generation timed out')
      await page.waitForTimeout(60)
    }
    timings.push({ milliseconds: Date.now() - start, draft })
    assert.equal(draft, true, 'The UI should stream while the draft is inert')
    await frame.locator('[inert]').waitFor({ state: 'detached' })
    await frame.getByLabel(index === 0 ? labels.title : labels.budget, { exact: true }).waitFor()
  }
  let standalone
  try {
    await page.goto(server.url + (chinese ? '?lang=zh' : '?lang=en'))
    await frame.locator('.pa-app').waitFor()
    await shot('start', 0.85)
    await ask(0)
    await shot('form', 1.3)
    await frame.getByLabel(labels.title, { exact: true }).fill(labels.item)
    await shot('title', 0.45)
    await frame.getByLabel(labels.amount, { exact: true }).fill('11.50')
    await frame.getByRole('combobox', { name: labels.category }).selectOption(labels.food)
    await shot('amount', 0.55)
    await frame
      .locator('input[type=file]')
      .setInputFiles({ name: 'coffee.png', mimeType: 'image/png', buffer: receipt })
    await frame.locator('.pa-attachment .pa-thumb img').waitFor()
    await shot('upload', 1.05)
    await button(frame, labels.add).click()
    const record = frame.locator('.pa-records li').filter({ hasText: labels.item })
    await record.waitFor()
    await frame.locator('.pa-donut').waitFor()
    await frame.locator('.pa-metric').filter({ hasText: '11.50' }).first().waitFor()
    await scroll(record)
    await shot('persisted', 1.45)
    await record.locator('.pa-thumb').click()
    await frame.locator('dialog[open] img').waitFor()
    await shot('proof', 1.55)
    await button(frame, chinese ? '关闭预览' : 'Close preview').click()
    const values = stored(app)
    assert.ok(values.includes(1150))
    const path = values.find(v => typeof v === 'string' && v.startsWith('asset/'))
    assert.ok(path)
    assert.deepEqual(readFileSync(join(app.root, path)), receipt)
    writeFileSync(join(dir, 'first.oui'), readFileSync(app.source))
    await button(page, chinese ? '数据库' : 'Database').click()
    await page.getByRole('cell', { name: labels.item, exact: true }).waitFor()
    await shot('sqlite', 1.6)
    await button(page, chinese ? '附件' : 'Assets').click()
    await page.locator('.asset-grid img').waitFor()
    await shot('assets', 1.1)
    await button(page, chinese ? '预览' : 'Preview').click()
    await ask(1)
    const budget = frame.getByLabel(labels.budget, { exact: true })
    await scroll(budget)
    await shot('budget', 0.85)
    await budget.fill('100')
    await shot('limit', 0.7)
    await button(frame, labels.save).click()
    const balance = frame.locator('.pa-metric').filter({ hasText: '88.50' }).first()
    await balance.waitFor()
    await scroll(budget)
    await button(frame, labels.save)
      .filter({ visible: true })
      .evaluate(el => el.blur())
    await frame.locator('button[aria-busy="true"]').waitFor({ state: 'detached' })
    await shot('balance', 2.1)
    assert.ok(stored(app).includes(10000))
    await page.reload()
    await balance.waitFor()
    await record.waitFor()
    assert.deepEqual(readFileSync(join(app.root, path)), receipt)
    await server.close()
    const moved = join(dir, 'Reopened')
    cpSync(app.root, moved, { recursive: true })
    standalone = await startServer({ dir: moved })
    await page.goto(standalone.url + (chinese ? '?lang=zh' : '?lang=en'))
    await page.locator('.pa-metric').filter({ hasText: '88.50' }).first().waitFor()
    const saved = page.locator('.pa-records li').filter({ hasText: labels.item })
    await saved.waitFor()
    await scroll(page.getByLabel(labels.budget, { exact: true }))
    await shot('standalone', 1.45)
    await scroll(saved)
    await saved.locator('.pa-thumb img').evaluate(img => img.decode())
    await shot('reopened', 1.6)
    assert.deepEqual(readFileSync(join(moved, path)), receipt)
    assert.deepEqual(issues, [])
    return { app, timings }
  } finally {
    await page.close()
    if (standalone) await standalone.close()
    else await server.close().catch(() => {})
  }
}
