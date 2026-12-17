import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { browser } from '../browser.mjs'
import { fixture, serve, valid } from '../util.mjs'
import { Store, saveAsset } from '../../dist/runtime/index.js'

// This file runs in its own node:test process. Never connect to a developer's real provider.
for (const key of ['OPENAI_API_KEY', 'OPENAI_MODEL', 'OPENAI_BASE_URL']) delete process.env[key]

test('Studio connects to a loopback Chat Completions endpoint, streams via Pi and forgets the key', async t => {
  const credential = randomUUID()
  const calls = []
  const relay = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    calls.push({
      url: req.url,
      authorization: req.headers.authorization,
      body: JSON.parse(Buffer.concat(chunks).toString()),
    })
    if (calls.length === 2) {
      res.writeHead(400, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          error: {
            message: 'This model does not support tools',
            type: 'invalid_request_error',
            param: 'tools',
          },
        }),
      )
      return
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const part = (delta, finish_reason = null) =>
      res.write(
        'data: ' +
          JSON.stringify({
            id: 'test',
            object: 'chat.completion.chunk',
            created: 1700000000,
            model: 'demo',
            choices: [{ index: 0, delta, finish_reason }],
          }) +
          '\n\n',
      )
    part({ role: 'assistant', reasoning_content: 'not part of the app' })
    part({ content: '===SQL===\n===UI===\n' })
    part({ content: valid.replace('Title', calls.length === 1 ? 'Recipe' : 'Ingredients') })
    part({}, 'stop')
    res.end('data: [DONE]\n\n')
  })
  relay.listen(0, '127.0.0.1')
  await once(relay, 'listening')
  t.after(() => {
    relay.close()
    relay.closeAllConnections()
  })
  const app = fixture(t)
  const privateData = randomUUID()
  const store = new Store(app.db)
  try {
    store.execute('mutation', 'INSERT INTO items(title) VALUES (:title)', { title: privateData })
  } finally {
    store.close()
  }
  const asset = saveAsset(app.assets, 'private.txt', Buffer.from(privateData))
  const { url, api } = await serve(t, app.root, { studio: true })
  const chrome = await browser()
  t.after(() => chrome.close())
  const page = await chrome.newPage()
  page.setDefaultTimeout(12000)
  const click = name => page.getByRole('button', { name, exact: true }).click()
  await page.goto(url + '?lang=en')
  await click('Set up Pi')
  await page.getByLabel('API base URL').fill('http://127.0.0.1:' + relay.address().port + '/v1/')
  await page.getByLabel('Model', { exact: true }).fill('recipe-assistant')
  await page.getByLabel('API key').fill(credential)
  await click('Use for this session')
  await page.getByRole('button', { name: 'recipe-assistant' }).waitFor()
  const session = await api('api/session')
  assert.equal(session.configured, true)
  assert.equal(JSON.stringify(session).includes(credential), false)
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0)
  await page.getByLabel('Ask Pi').fill('Rename this field')
  await click('Send')
  await page.getByText(/Saved and checked/).waitFor()
  const chat = page.locator('.messages')
  await chat.locator('[data-step=preview] button').click()
  assert.match(await chat.innerText(), /Recipe/)
  assert.doesNotMatch(await chat.innerText(), /not part of the app/)
  for (const secret of [privateData, credential, asset.path]) {
    assert.equal((await chat.textContent()).includes(secret), false)
  }
  await page.frameLocator('iframe').getByLabel('Recipe').waitFor()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, '/v1/chat/completions')
  assert.equal(calls[0].authorization, 'Bearer ' + credential)
  assert.equal(calls[0].body.model, 'recipe-assistant')
  assert.equal(calls[0].body.stream, true)
  const body = JSON.stringify(calls[0].body.messages)
  assert.ok(body.includes('Rename this field'))
  assert.ok(body.includes('CREATE TABLE items'))
  assert.ok(!body.includes(privateData))
  assert.ok(!body.includes(asset.path))
  assert.ok(!body.includes(credential))
  assert.equal(readFileSync(app.source, 'utf8').includes(credential), false)
  await page.getByLabel('Ask Pi').fill('Rename it again')
  await click('Send')
  await chat.getByText('Endpoint declined tools. Used text only.').waitFor()
  await page.frameLocator('iframe').getByLabel('Ingredients').waitFor()
  assert.equal(calls.length, 3)
  assert.equal(calls[1].body.tools.length, 2)
  assert.equal(calls[2].body.tools, undefined)
  assert.equal(await chat.locator('[data-origin="agent"]').count(), 0)
  await click('recipe-assistant')
  await click('Disconnect')
  await page.getByRole('button', { name: 'Set up Pi' }).waitFor()
  assert.equal((await api('api/session')).configured, false)
})
