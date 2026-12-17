import assert from 'node:assert/strict'
import { cpSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { applyChange, check, currentRevision, init, startServer, Store } from '../../dist/runtime/index.js'
import { assistant, films, prompt, playChange } from '../../docs/demos/cat-festival/play.mjs'

const files = new URL('../../docs/demos/cat-festival/', import.meta.url)
const read = name => readFileSync(new URL(name, files), 'utf8')

// A scripted editing turn, using the same streaming, validation and publication
// path as a live completion. No provider credentials or network are needed.
export async function festival(chrome, dir, capture) {
  const app = init(join(dir, '电影节现场'))
  await applyChange(app, currentRevision(app), read('first.oui'), read('first.sql'))
  const query = sql => {
    const db = new Store(app.db)
    try {
      return db.execute('query', sql).rows
    } finally {
      db.close()
    }
  }
  const first = join(dir, '猫猫电影节 · 首轮')
  const runoff = join(dir, '猫猫电影节 · 加赛')
  const page = await chrome.newPage({ viewport: { width: 1360, height: 1030 }, colorScheme: 'light' })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const frame = page.frameLocator('iframe')
  const button = (scope, name) => scope.getByRole('button', { name, exact: true })
  const shot = async (name, duration = 1) => {
    if (capture) {
      await page.waitForTimeout(120)
      await capture(page, name, duration)
    }
  }
  const names = ['汤圆', '柚子', '墨墨']
  const checkImages = async scope => {
    for (const [title] of films)
      await scope
        .locator('.pa-image button')
        .getByRole('img', { name: title, exact: true })
        .evaluate(img => img.decode())
  }
  let called = 0
  const complete = async (...args) => {
    assert.equal(++called, 1)
    assert.ok(args[1].includes(prompt))
    assert.ok(!args[1].includes('午夜侦探'))
    return playChange(...args)
  }
  const host = await startServer({
    dir: app.root,
    studio: true,
    workspace: join(dir, 'workspace'),
    complete,
    assistant,
  })
  let standalone
  try {
    await page.goto(host.url + '?lang=zh')
    await frame.getByText('报名参展', { exact: true }).waitFor()
    for (const [title, star, key] of films) {
      await frame.getByLabel('片名').fill(title)
      await frame.getByLabel('主演').fill(star)
      await frame
        .locator('input[type=file]')
        .setInputFiles(fileURLToPath(new URL('posters/' + key + '.png', files)))
      await frame.locator('.pa-attachment .pa-thumb img').waitFor()
      if (key === 'moon') await shot('upload', 1.1)
      await button(frame, '送去参展').click()
      await frame.getByRole('heading', { name: title, exact: true }).waitFor()
      if (key !== 'night')
        await frame.getByLabel('片名').evaluate(el => el.scrollIntoView({ block: 'center' }))
    }
    await checkImages(frame)
    await frame.getByText('谁能拿下金爪奖？', { exact: true }).waitFor()
    const posters = query('SELECT poster FROM films ORDER BY id').map(r => r.poster)
    function verifyFiles(root) {
      assert.equal(readdirSync(join(root, 'asset')).length, 3)
      posters.forEach((path, i) =>
        assert.deepEqual(
          readFileSync(join(root, path)),
          readFileSync(new URL('posters/' + films[i][2] + '.png', files)),
        ),
      )
    }
    verifyFiles(app.root)
    await shot('lineup', 1.5)
    for (const [i, n] of [0, 1, 2, 0, 1].entries()) {
      await button(frame, '投给' + names[n]).click()
      await frame.getByText('首轮共 ' + (i + 1) + ' 票', { exact: false }).waitFor()
      await shot('vote-' + i, i === 4 ? 1.6 : 0.42)
    }
    await frame.getByText('汤圆、柚子 并列第一', { exact: true }).waitFor()
    cpSync(app.root, first, { recursive: true })
    assert.equal(await page.getByLabel('向助手提问').inputValue(), prompt)
    await shot('prompt', 1.7)
    const calls = []
    page.on('request', r => {
      if (r.url().includes('/api/execute')) calls.push(r.url())
    })
    await button(page, '发送').click()
    const call = page.locator('[data-tool=inspect_table]')
    await call.locator('summary').click()
    await call.getByText(/film_id/).waitFor()
    assert.equal(await page.locator('.preview iframe').evaluate(el => el.inert), true)
    if (capture) await capture(page, 'inspect-tool', 1.2)
    await call.locator('summary').click()
    await page.locator('[data-step=schema]').waitFor()
    if (capture) {
      await page.locator('[data-step=schema] button').click()
      await shot('schema', 0.95)
      await page.locator('[data-step=schema] button').click()
    }
    await frame.locator('[inert]').waitFor()
    const last = frame.locator('[inert] .pa-card').nth(2)
    if (capture) {
      for (let n = 0; n < 38 && !(await last.isVisible()); n++) await capture(page, 'stream-' + n, 0.13)
    }
    await last.waitFor()
    assert.equal(await frame.locator('[inert]').getByText('报名参展').count(), 0)
    assert.match(await frame.locator('[inert]').innerText(), /首轮 2 票/)
    assert.equal(calls.length, 0, 'no draft SQL or script execution')
    assert.deepEqual(
      query('SELECT film_id FROM ballots ORDER BY id').map(r => r.film_id),
      [1, 2, 3, 1, 2],
    )
    if (capture) await capture(page, 'stream-cards', 0.65)
    await page
      .locator('.turn[data-status]')
      .filter({ has: page.locator('.reply') })
      .waitFor({ timeout: 15000 })
    assert.equal(
      await page.locator('.turn').getAttribute('data-status'),
      'done',
      await page.locator('.turn').innerText(),
    )
    await button(frame, '开启加赛').waitFor()
    await checkImages(frame)
    assert.equal(called, 1)
    assert.deepEqual(check(app.root).warnings, [])
    assert.deepEqual(
      query('SELECT film_id FROM ballots ORDER BY id').map(r => r.film_id),
      [1, 2, 3, 1, 2],
    )
    verifyFiles(app.root)
    cpSync(app.root, runoff, { recursive: true })
    await shot('upgraded', 1.7)
    // Hold the updated lineup until the new headline has rendered. First-round
    // rows must never label the two qualifying contestants as eliminated.
    const gate = Promise.withResolvers()
    const endpoint = '**/api/execute*'
    const holdLineup = async route => {
      if (route.request().postDataJSON().id === 'lineup') await gate.promise
      await route.continue()
    }
    await page.route(endpoint, holdLineup)
    try {
      await button(frame, '开启加赛').click()
      await frame.getByText('加赛中 · 谁先拿到两票？', { exact: true }).waitFor()
      assert.equal(await frame.getByText('止步首轮', { exact: true }).count(), 0)
      assert.equal(await button(frame, '投给汤圆').count(), 0)
    } finally {
      gate.resolve()
      await page.unrouteAll({ behavior: 'wait' })
    }
    await frame.getByText('止步首轮', { exact: true }).waitFor()
    await button(frame, '加赛投给汤圆').waitFor()
    await button(frame, '加赛投给柚子').waitFor()
    assert.equal(await button(frame, '加赛投给墨墨').count(), 0)
    assert.equal(await button(frame, '投给汤圆').count(), 0)
    assert.deepEqual(
      query('SELECT film_id FROM finalists ORDER BY film_id').map(r => r.film_id),
      [1, 2],
    )
    const attempt = (id, params) => {
      const stmt = check(app.root).statements.find(s => s.id === id)
      const db = new Store(app.db)
      try {
        assert.equal(db.execute('mutation', stmt.sql, params).changes, 0)
      } finally {
        db.close()
      }
    }
    attempt('extra3', { id: 3 })
    attempt('ballot1', { id: 1 })
    attempt('qualify', {})
    await shot('finalists', 1.25)
    for (const [i, n] of [0, 1, 0].entries()) {
      await button(frame, '加赛投给' + names[n]).click()
      await frame.getByText('加赛共 ' + (i + 1) + ' 票', { exact: false }).waitFor()
      await shot('extra-' + i, i === 2 ? 1.7 : 0.6)
    }
    await frame.getByText('汤圆 获得金爪奖！', { exact: true }).waitFor()
    attempt('extra2', { id: 2 })
    assert.deepEqual(
      query('SELECT film_id FROM encore ORDER BY id').map(r => r.film_id),
      [1, 2, 1],
    )
    assert.deepEqual(
      query('SELECT film_id FROM ballots ORDER BY id').map(r => r.film_id),
      [1, 2, 3, 1, 2],
    )
    assert.equal((await frame.locator('[role=alert]').allTextContents()).length, 0)
    await page.goto('about:blank')
    const copy = join(dir, '电影节留念')
    cpSync(app.root, copy, { recursive: true })
    verifyFiles(copy)
    standalone = await startServer({ dir: copy })
    await page.goto(standalone.url + '?lang=zh')
    await page.getByText('汤圆 获得金爪奖！', { exact: true }).waitFor()
    await checkImages(page)
    await shot('winner', 2)
    await page.setViewportSize({ width: 360, height: 780 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert.deepEqual(errors, [])
    return { first, runoff }
  } finally {
    await page.close()
    if (standalone) await standalone.close()
    await host.close()
  }
}
