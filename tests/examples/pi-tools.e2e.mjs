import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { browser } from '../browser.mjs'
import { fixture, serve, valid } from '../util.mjs'

for (const name of ['OPENAI_API_KEY', 'OPENAI_BASE_URL', 'OPENAI_MODEL']) delete process.env[name]

// Only the provider is simulated. The SDK parses tool deltas and executes
// actual Studio lookups before asking the provider for its next message.
test('Pi tool arguments, results and errors are visible before the streamed UI is saved', async t => {
  const calls = []
  const resume = Promise.withResolvers()
  const completeArguments = Promise.withResolvers()
  const request = Promise.withResolvers()
  const credential = randomUUID()
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    calls.push(JSON.parse(Buffer.concat(chunks).toString()))
    const i = calls.length
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const part = (delta, finish_reason = null) =>
      res.write(
        'data: ' +
          JSON.stringify({
            id: 'turn' + i,
            object: 'chat.completion.chunk',
            created: 1700000000,
            model: 'demo',
            choices: [{ index: 0, delta, finish_reason }],
          }) +
          '\n\n',
      )
    const tool = async (name, first, second) => {
      part({
        tool_calls: [{ index: 0, id: 'tool' + i, type: 'function', function: { name, arguments: first } }],
      })
      if (i === 1) await completeArguments.promise
      part({ tool_calls: [{ index: 0, function: { arguments: second } }] })
      part({}, 'tool_calls')
    }
    part({ role: 'assistant', reasoning_content: 'private scratchpad' })
    if (i === 1) {
      part({ content: 'Checking the definition.' })
      await tool('inspect_table', '{"nam', 'e":"items"}')
    } else if (i === 2) {
      await tool('describe_component', '{"name":"Rec', 'ords"}')
    } else if (i === 3) {
      await tool('inspect_table', '{"name":"', credential + '"}')
    } else {
      request.resolve()
      await resume.promise
      part({ content: '===SQ' })
      part({ content: 'L===\n===UI===\n' + valid.replace('Title', 'After tools') })
      part({}, 'stop')
    }
    res.end('data: [DONE]\n\n')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    resume.resolve()
    server.close()
    server.closeAllConnections()
  })
  const app = fixture(t)
  const { url, api } = await serve(t, app.root, { studio: true })
  await api('api/provider', {
    apiKey: credential,
    model: 'local-fixture',
    baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1',
  })
  const chrome = await browser()
  t.after(() => chrome.close())
  const page = await chrome.newPage()
  page.setDefaultTimeout(8000)
  try {
    await page.goto(url + '?lang=en')
    await page.getByLabel('Ask Pi').fill('Check the table and rename the input')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    const chat = page.locator('.messages')
    const tools = chat.locator('[data-origin=agent]')
    await tools.first().getByText('Preparing tool call…', { exact: true }).waitFor()
    assert.equal(await tools.first().getAttribute('data-tool'), 'inspect_table')
    assert.equal(calls.length, 1)
    completeArguments.resolve()
    await tools.nth(2).waitFor()
    await Promise.race([request.promise, requestDeadline(5000)])
    assert.equal(calls.length, 4)
    assert.deepEqual(calls[0].tools.map(t => t.function.name).sort(), [
      'describe_component',
      'inspect_table',
    ])
    for (const i of [1, 2, 3])
      assert.equal(
        calls[i].messages.some(m => m.role === 'tool'),
        true,
      )
    assert.equal(await tools.count(), 3)
    for (const tool of await tools.all()) await tool.locator('summary').click()
    assert.match(await tools.first().innerText(), /items/)
    assert.match(await tools.first().innerText(), /title/)
    assert.match(await tools.nth(1).innerText(), /Records/)
    assert.match(await tools.nth(1).innerText(), /properties/)
    assert.match(await tools.last().innerText(), /Failed/)
    assert.match(await tools.last().innerText(), /redacted/)
    assert.doesNotMatch(await chat.textContent(), /private scratchpad|Checking the definition|First/)
    assert.ok(!(await chat.textContent()).includes(credential))
    assert.equal(readFileSync(app.source, 'utf8'), valid)
    resume.resolve()
    await chat.getByText(/Saved and checked/).waitFor()
    await page.frameLocator('iframe').getByLabel('After tools').waitFor()
    assert.equal(await tools.count(), 3)
    assert.equal(await chat.locator('[data-origin=host]').count(), 3)
    assert.equal(await page.locator('.build-light').count(), 0)
  } catch (e) {
    throw new Error(
      e.message +
        ' after ' +
        calls.length +
        ' provider requests. ' +
        (await page.locator('.messages').innerText()).replaceAll(credential, '[redacted]').slice(-700),
    )
  } finally {
    completeArguments.resolve()
    resume.resolve()
  }
})
function requestDeadline(ms) {
  return new Promise((_, reject) => {
    setTimeout(() => reject(Error('Missing follow-up request')), ms).unref()
  })
}
