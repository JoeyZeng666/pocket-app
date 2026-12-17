import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { browser } from '../browser.mjs'
import { check, init, startServer, Store } from '../../dist/runtime/index.js'

let chrome
before(async () => {
  chrome = await browser()
})
after(async () => {
  await chrome?.close()
})

function controls(page, dir) {
  const text = value => page.getByText(value, { exact: true })
  const item = title => page.locator('li').filter({ has: text(title) })
  return {
    page,
    dir,
    fill: (label, value) => page.getByLabel(label, { exact: true }).fill(value),
    select: (name, label) => page.getByRole('combobox', { name, exact: true }).selectOption({ label }),
    pick: title => item(title).locator('button[aria-pressed]').click(),
    click: name => page.getByRole('button', { name, exact: true }).click(),
    shown: value => text(value).waitFor(),
    gone: value => text(value).waitFor({ state: 'hidden' }),
    async record(title, ...values) {
      await item(title).waitFor()
      for (const value of values) await item(title).getByText(value, { exact: true }).waitFor()
    },
    async row(...cells) {
      let row = page.locator('tbody tr')
      for (const cell of cells) row = row.filter({ has: text(cell) })
      await row.waitFor()
    },
    metric: (label, value) =>
      page
        .locator('.pa-metric')
        .filter({ has: text(label) })
        .getByText(value, { exact: true })
        .waitFor(),
    sql(query, expected) {
      const db = new Store(join(dir, 'app.sqlite'))
      try {
        const rows = db.execute('query', query).rows.map(row => Object.values(row))
        assert.deepEqual(rows, expected)
      } finally {
        db.close()
      }
    },
  }
}

// Check live feedback, a hard reload and a cold start from a copied folder on a different origin.
function scenario(app, name, act, verify) {
  test(app + ' / ' + name, async () => {
    const temp = mkdtempSync(join(tmpdir(), 'pocket-reference-'))
    try {
      const original = init(join(temp, app))
      const fixture = new URL('./' + app + '/', import.meta.url)
      copyFileSync(new URL('app.oui', fixture), original.source)
      const db = new Store(original.db)
      try {
        db.migrate(readFileSync(new URL('schema.sql', fixture), 'utf8'))
      } finally {
        db.close()
      }
      const report = check(original.root)
      assert.deepEqual(report.errors, [])
      for (const dir of [original.root, join(temp, 'copy')]) {
        const first = dir === original.root
        if (!first) cpSync(original.root, dir, { recursive: true })
        const server = await startServer({ dir })
        const page = await chrome.newPage()
        const errors = []
        page.on('pageerror', err => errors.push(err.message))
        page.on('response', res => {
          if (res.status() >= 400) errors.push(res.status() + ' ' + res.url())
        })
        page.setDefaultTimeout(4500)
        const ui = controls(page, dir)
        try {
          await page.goto(server.url + '?lang=en')
          if (first) {
            await act(ui)
            await verify(ui)
            await page.reload()
          }
          await verify(ui)
          assert.deepEqual(errors, [])
        } catch (error) {
          error.message += '\n' + errors.join('\n') + '\n' + (await page.locator('body').innerText())
          throw error
        } finally {
          await page.close()
          await server.close()
        }
      }
    } finally {
      rmSync(temp, { recursive: true, force: true, maxRetries: 5 })
    }
  })
}

scenario(
  'contacts',
  'create with team',
  async u => {
    await u.fill('Name', 'Luna Ash')
    await u.fill('Email', 'luna@example.test')
    await u.select('Team', 'Field')
    await u.click('Add contact')
  },
  async u => {
    await u.record('Luna Ash', 'luna@example.test', 'Field')
    u.sql("SELECT email,team FROM contacts WHERE name='Luna Ash'", [['luna@example.test', 'Field']])
  },
)

scenario(
  'contacts',
  'edit only the selected email',
  async u => {
    await u.pick('Finn Lake')
    await u.fill('Email', 'lake@example.test')
    await u.click('Change selected email')
  },
  async u => {
    await u.record('Finn Lake', 'lake@example.test')
    u.sql('SELECT email FROM contacts ORDER BY id', [['ada@example.test'], ['lake@example.test']])
  },
)

// Exercise each filter again after reload and after relocation, including clearing it.
function filter(app, name, apply, clear, keep, hide, query, expected) {
  scenario(
    app,
    name,
    async () => {},
    async u => {
      await u.shown(hide)
      await apply(u)
      await u.gone(hide)
      await u.shown(keep)
      await clear(u)
      await u.shown(hide)
      u.sql(query, expected)
    },
  )
}
const contacts = [['Ada Moss'], ['Finn Lake']]
filter(
  'contacts',
  'search by email fragment',
  u => u.fill('Search', 'NN@EX'),
  u => u.fill('Search', ''),
  'Finn Lake',
  'Ada Moss',
  'SELECT name FROM contacts ORDER BY id',
  contacts,
)
filter(
  'contacts',
  'filter by group',
  u => u.select('Group', 'Studio'),
  u => u.select('Group', 'All'),
  'Ada Moss',
  'Finn Lake',
  'SELECT name FROM contacts ORDER BY id',
  contacts,
)

function stock(name, action, quantity, units) {
  scenario(
    'inventory',
    name,
    async u => {
      await u.pick('Ink')
      await u.fill('Quantity', quantity)
      await u.click(action)
      await u.page.waitForFunction(() => document.querySelector('input[type=number]').value === '')
    },
    async u => {
      await u.record('Ink', units + ' on hand')
      if (units <= 5) await u.row('Ink', String(units), '5')
      else await u.shown('All items above minimum')
      u.sql('SELECT item,units FROM stock ORDER BY id', [
        ['Ink', units],
        ['Paper', 8],
      ])
    },
  )
}
stock('receive a shipment', 'Receive', '9', 21)
stock('ship available units', 'Ship', '3', 9)
stock('reject underflow', 'Ship', '13', 12)
stock('flag low stock at the inclusive threshold', 'Ship', '7', 5)

scenario(
  'reading',
  'add an unread book',
  async u => {
    await u.fill('Title', 'Signal Hill')
    await u.fill('Pages', '305')
    await u.click('Add book')
  },
  async u => {
    await u.record('Signal Hill', '0 / 305')
    u.sql("SELECT current_page,pages FROM books WHERE title='Signal Hill'", [[0, 305]])
  },
)
const progress = page => async u => {
  await u.pick('Wild Atlas')
  await u.fill('Current page', page)
  await u.click('Save progress')
}
scenario('reading', 'update progress', progress('74'), async u => {
  await u.record('Wild Atlas', '74 / 180')
  u.sql('SELECT current_page FROM books ORDER BY id', [[74], [90]])
})
scenario(
  'reading',
  'rate a book',
  async u => {
    await u.pick('Ocean Maps')
    await u.select('Stars', '4')
    await u.click('Rate')
  },
  async u => {
    await u.record('Ocean Maps', '4 stars')
    u.sql('SELECT stars FROM books ORDER BY id', [[null], [4]])
  },
)
scenario('reading', 'recompute finished book count', progress('180'), async u => {
  await u.metric('Finished books', '2')
  u.sql('SELECT count(*) FROM books WHERE current_page=pages', [[2]])
})

scenario(
  'jobs',
  'add application with default stage',
  async u => {
    await u.fill('Company', 'Fern Works')
    await u.click('Add application')
  },
  async u => {
    await u.record('Fern Works', 'Applied')
    u.sql("SELECT stage FROM jobs WHERE company='Fern Works'", [['Applied']])
  },
)
const move = (company, stage) => async u => {
  await u.pick(company)
  await u.select('Stage', stage)
  await u.click('Move stage')
}
scenario('jobs', 'advance interview to offer', move('City Loom', 'Offer'), async u => {
  await u.record('City Loom', 'Offer')
  u.sql('SELECT stage FROM jobs ORDER BY id', [['Applied'], ['Offer']])
})
const resume = Buffer.from('Synthetic resume for Nova Labs')
scenario(
  'jobs',
  'upload and retrieve resume bytes',
  async u => {
    await u.pick('Nova Labs')
    await u.page
      .getByLabel('Resume', { exact: true })
      .setInputFiles({ name: 'resume.txt', mimeType: 'text/plain', buffer: resume })
    await u.shown('Replace file')
    await u.click('Attach resume')
  },
  async u => {
    const link = u.page.getByRole('link', { name: 'Open Nova Labs' })
    const url = new URL(await link.getAttribute('href'), u.page.url())
    const path = url.pathname.slice(1)
    assert.match(path, /^asset\/[\w-]+\.txt$/)
    u.sql('SELECT resume FROM jobs ORDER BY id', [[path], [null]])
    assert.deepEqual(readFileSync(join(u.dir, path)), resume)
    assert.deepEqual(await (await u.page.request.get(url.href)).body(), resume)
  },
)
scenario('jobs', 'count applications in interview stage', move('Nova Labs', 'Interview'), async u => {
  await u.metric('Interviews', '2')
  u.sql("SELECT count(*) FROM jobs WHERE stage='Interview'", [[2]])
})

scenario(
  'habits',
  'create with empty history',
  async u => {
    await u.fill('Habit', 'Stretch')
    await u.click('Create habit')
  },
  async u => {
    await u.record('Stretch', '0 visits', '0 day streak')
    u.sql("SELECT count(*) FROM habits WHERE name='Stretch'", [[1]])
  },
)
const visit = day => async u => {
  await u.pick('Piano')
  await u.fill('Day', day)
  await u.click('Check in')
  await u.page.waitForFunction(() => document.querySelector('input[type=date]').value === '')
}
scenario('habits', 'check in after a gap', visit('2030-05-08'), async u => {
  await u.record('Piano', '4 visits', '1 day streak')
  u.sql('SELECT max(day) FROM visits WHERE habit=1', [['2030-05-08']])
})
scenario('habits', 'prevent a duplicate day', visit('2030-05-04'), async u => {
  await u.record('Piano', '3 visits', '2 day streak')
  u.sql("SELECT count(*) FROM visits WHERE habit=1 AND day='2030-05-04'", [[1]])
})
scenario('habits', 'extend latest streak across consecutive days only', visit('2030-05-05'), async u => {
  await u.record('Piano', '4 visits', '3 day streak')
  u.sql('SELECT habit,count(*) FROM visits GROUP BY habit ORDER BY habit', [
    [1, 4],
    [2, 1],
  ])
})

scenario(
  'notes',
  'create with category',
  async u => {
    await u.fill('Title', 'Summit')
    await u.fill('Body', "Guide's map")
    await u.select('Category', 'Travel')
    await u.click('Create note')
  },
  async u => {
    await u.record('Summit', "Guide's map", 'Travel')
    u.sql("SELECT body,category FROM notes WHERE title='Summit'", [["Guide's map", 'Travel']])
  },
)
scenario(
  'notes',
  'edit body without changing category',
  async u => {
    await u.pick('Ideas')
    await u.fill('Body', 'Try blue ink')
    await u.click('Replace selected body')
  },
  async u => {
    await u.record('Ideas', 'Try blue ink', 'Design')
    u.sql('SELECT body FROM notes ORDER BY id', [['Bring a compass'], ['Try blue ink']])
  },
)
const notes = [['Grove'], ['Ideas']]
filter(
  'notes',
  'search inside body',
  u => u.fill('Search', 'CoMPass'),
  u => u.fill('Search', ''),
  'Grove',
  'Ideas',
  'SELECT title FROM notes ORDER BY id',
  notes,
)
filter(
  'notes',
  'filter by category',
  u => u.select('Show', 'Design'),
  u => u.select('Show', 'All'),
  'Ideas',
  'Grove',
  'SELECT title FROM notes ORDER BY id',
  notes,
)

scenario(
  'crm',
  'create customer',
  async u => {
    await u.fill('Customer', 'Forest Lane')
    await u.click('Create customer')
  },
  async u => {
    await u.record('Forest Lane')
    u.sql('SELECT name FROM customers ORDER BY id', [['North Mill'], ['Sun Harbor'], ['Forest Lane']])
  },
)
const follow = (customer, activity, channel) => async u => {
  await u.pick(customer)
  await u.fill('Activity', activity)
  await u.select('Channel', channel)
  await u.click('Log follow-up')
}
scenario(
  'crm',
  'log follow-up against selected customer',
  follow('North Mill', 'Share draft', 'Email'),
  async u => {
    await u.row('North Mill', 'Share draft', 'Email')
    u.sql("SELECT customer,channel FROM followups WHERE activity='Share draft'", [[1, 'Email']])
  },
)
scenario(
  'crm',
  'join the same activity to distinct customers',
  follow('Sun Harbor', 'Request samples', 'Call'),
  async u => {
    await u.row('Sun Harbor', 'Request samples', 'Call')
    await u.row('North Mill', 'Request samples', 'Call')
    u.sql("SELECT customer FROM followups WHERE activity='Request samples' ORDER BY customer", [[1], [2]])
  },
)
filter(
  'crm',
  'filter follow-ups by channel',
  u => u.select('Show', 'Email'),
  u => u.select('Show', 'All'),
  'Send quote',
  'Request samples',
  'SELECT channel FROM followups ORDER BY id',
  [['Call'], ['Email']],
)
