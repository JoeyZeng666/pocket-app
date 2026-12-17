import test from 'node:test'
import { browser } from '../browser.mjs'
import { temporary } from '../util.mjs'
import { photoFlow } from '../replay/photo-flow.mjs'
import { travelFlow } from '../replay/travel-flow.mjs'

test('button → Python/Pillow → JPEG preview → real SQLite history → reload', async t => {
  const dir = temporary(t)
  const chrome = await browser()
  t.after(() => chrome.close())
  await photoFlow(chrome, dir)
})
test('旅行冲印社 · select, upload, total, print twice and reopen the original after reload', async t => {
  const dir = temporary(t)
  const chrome = await browser()
  t.after(() => chrome.close())
  await travelFlow(chrome, dir)
})
