import test from 'node:test'
import { browser } from '../browser.mjs'
import { temporary } from '../util.mjs'
import { festival } from './festival.mjs'

test('cat festival preserves five votes and posters, limits a runoff to the leaders and reopens the winner', async t => {
  const dir = temporary(t)
  const chrome = await browser()
  t.after(() => chrome.close())
  await festival(chrome, dir)
})
