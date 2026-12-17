import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'
import { crc32, deflateSync } from 'node:zlib'

export function listTasks() {
  const root = new URL('../tasks/', import.meta.url)
  return readdirSync(root)
    .filter(f => f.endsWith('.json'))
    .sort()
    .flatMap(f => JSON.parse(readFileSync(new URL(f, root), 'utf8')))
}

const timeout = 4500
async function eventually(check) {
  const end = Date.now() + timeout
  for (;;) {
    try {
      return await check()
    } catch (error) {
      if (Date.now() >= end) throw error
      await delay(80)
    }
  }
}

// Only read small benchmark databases. Inspect scalar values across all user tables.
function values(dir) {
  const db = new DatabaseSync(join(dir, 'app.sqlite'), { readOnly: true })
  try {
    const cells = new Set()
    for (const { name } of db
      .prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*'")
      .all()) {
      const rows = db.prepare('SELECT * FROM "' + name.replaceAll('"', '""') + '"')
      rows.setReadBigInts(true)
      for (const row of rows.iterate()) {
        for (const cell of Object.values(row)) if (cell != null) cells.add(String(cell))
      }
    }
    return cells
  } finally {
    db.close()
  }
}

// Two distinct, lossless single-pixel PNGs. No fixture downloads or browser canvas needed.
function payload(key, seed) {
  if (key.startsWith('txt')) return Buffer.from('Synthetic document ' + seed + key)
  const uint = n => {
    const b = Buffer.alloc(4)
    b.writeUInt32BE(n)
    return b
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    return Buffer.concat([uint(data.length), body, uint(crc32(body))])
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.from('00000001000000010802000000', 'hex')),
    chunk('IDAT', deflateSync(Buffer.from([0, key.endsWith('A') ? 50 : 200, 97, 150]))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const record = (page, title) => page.locator('li').filter({ has: page.getByText(title, { exact: true }) })

async function asset(page, dir, seed, title, ext, key) {
  const expected = payload(ext + key, seed)
  const paths = [...values(dir)].filter(
    path => /^asset\/[\w.-]+\.(png|txt)$/i.test(path) && readFileSync(join(dir, path)).equals(expected),
  )
  assert.ok(paths.length, 'No stored asset reference matching the uploaded bytes')
  const item = record(page, title)
  if (ext === 'txt') {
    const text = await item.innerText({ timeout: 800 })
    assert.ok(
      paths.some(path => text.includes(path)),
      'Missing saved document path in record',
    )
  } else {
    const img = item.locator('img:visible').first()
    await img.scrollIntoViewIfNeeded({ timeout: 800 })
    const src = await img.evaluate(el => (el.complete && el.naturalWidth > 0 ? el.currentSrc : ''), null, {
      timeout: 800,
    })
    assert.ok(
      paths.some(path => decodeURIComponent(src).includes(path.slice(6))),
      'Missing, broken or mismatched thumbnail',
    )
  }
}

async function fill(page, fields, seed) {
  for (const [key, value] of Object.entries(fields)) {
    const [type, label] = key.includes(':') ? key.split(':') : ['text', key]
    const input =
      type === 'select'
        ? page.getByRole('combobox', { name: label, exact: true })
        : page.getByLabel(label, { exact: true }).and(page.locator('input, textarea'))
    const actual = await input.evaluate(el => (el.tagName === 'SELECT' ? 'select' : el.type), null, {
      timeout,
    })
    assert.equal(actual, type, 'Wrong control type for ' + label)
    if (type === 'select') await input.selectOption({ label: value }, { timeout })
    else if (type === 'file') {
      const ext = value.slice(0, 3)
      await input.setInputFiles(
        {
          name: seed + value + '.' + ext,
          mimeType: ext === 'png' ? 'image/png' : 'text/plain',
          buffer: payload(value, seed),
        },
        { timeout },
      )
      await eventually(async () => assert.ok(await input.isEnabled(), 'Upload still pending'))
    } else await input.fill(value, { timeout })
  }
}

async function view(page, present, absent = [], order) {
  const texts = await page.locator('td:visible, li strong:visible').allInnerTexts()
  const names = texts.map(s => s.trim())
  let last = -1
  for (const value of present) {
    const index = names.indexOf(value)
    assert.ok(index >= 0, 'Missing displayed value ' + value)
    if (order) assert.ok(index > last, 'Unexpected order ' + names.join(', '))
    last = index
  }
  for (const value of absent) assert.ok(!names.includes(value), 'Still displayed ' + value)
}

async function table(page, op, cells) {
  const rows = await page
    .locator('tbody tr:visible')
    .evaluateAll(nodes => nodes.map(tr => [...tr.cells].map(td => td.innerText.trim())))
  if (op === 'summary') {
    const [group, amount] = cells
    const matches = rows.filter(row => row.length === 2 && row[0] === group)
    assert.equal(matches.length, 1, 'Expected one summary row for ' + group)
    assert.equal(Number(matches[0][1]), Number(amount), 'Wrong summary for ' + group)
  } else {
    assert.ok(
      rows.some(row => cells.every(cell => row.includes(cell))),
      'Missing associated table cells ' + cells.join(', '),
    )
  }
}

async function run(page, task, dir, phase) {
  const seed = createHash('sha256').update(task.id).digest('hex').slice(0, 7)
  const steps = JSON.parse(JSON.stringify(task[phase]).replaceAll('#', seed))
  for (const [index, step] of steps.entries()) {
    const [op, a, b, c] = step
    try {
      switch (op) {
        case 'fill':
          await fill(page, a, seed)
          break
        case 'submit':
        case 'click':
          if (b) await fill(page, b, seed)
          await page.getByRole('button', { name: a, exact: true }).click({ timeout })
          break
        case 'pick': {
          const button = record(page, a).locator('button[aria-pressed]')
          await button.click({ timeout })
          await eventually(async () =>
            assert.equal(await button.getAttribute('aria-pressed', { timeout }), 'true'),
          )
          break
        }
        case 'reload':
          await page.reload({ waitUntil: 'domcontentloaded', timeout: 10000 })
          break
        case 'view':
          await eventually(() => view(page, a, b, c))
          break
        case 'row':
        case 'summary':
          await eventually(() => table(page, op, step.slice(1)))
          break
        case 'record':
          await record(page, a).getByText(b, { exact: true }).waitFor({ state: 'visible', timeout })
          break
        case 'without': {
          const item = record(page, a)
          await item.waitFor({ state: 'visible', timeout })
          assert.equal(
            await item.getByText(b, { exact: true }).count(),
            0,
            'Another record was also changed',
          )
          break
        }
        case 'asset':
          await eventually(() => asset(page, dir, seed, a, b, c))
          break
        case 'db': {
          const stored = values(dir)
          for (const v of a) assert.ok(stored.has(v), 'Missing SQLite value ' + v)
          for (const v of b ?? []) assert.ok(!stored.has(v), 'Stale SQLite value ' + v)
          break
        }
        default:
          throw new Error('Unknown scoring operation ' + op)
      }
    } catch (cause) {
      throw new Error(
        task.id + ' ' + phase + ' #' + (index + 1) + ' ' + JSON.stringify(step) + ' — ' + cause.message,
        { cause },
      )
    }
  }
}

export async function prepareBase(page, task, appDir) {
  assert.ok(task.baseSteps, 'Expected an incremental task')
  await run(page, task, appDir, 'baseSteps')
}

export async function score(page, task, appDir) {
  await run(page, task, appDir, 'steps')
}
