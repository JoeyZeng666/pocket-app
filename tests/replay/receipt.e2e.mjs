import test from 'node:test'
import { browser } from '../browser.mjs'
import { temporary } from '../util.mjs'
import { receiptFlow } from './flow.mjs'

for (const chinese of [false, true])
  test(
    (chinese ? 'Chinese' : 'English') +
      ' Pi definitions stream, save a receipt, gain a budget, then open as a copied standalone app',
    async t => {
      const chrome = await browser()
      t.after(() => chrome.close())
      await receiptFlow(chrome, temporary(t), { chinese })
    },
  )
