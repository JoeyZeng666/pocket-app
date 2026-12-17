// Optional paid check. An actual model must create and then upgrade a working receipt tracker.
import { mkdirSync, mkdtempSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { browser } from '../tests/browser.mjs'
import { receiptFlow, requests, requestsZh } from '../tests/replay/flow.mjs'
const chinese = process.argv.includes('--zh')
if (!process.argv.includes('--run')) {
  console.log(
    (chinese ? requestsZh : requests).join('\n\n') + '\n\nPass --run to call your configured model.',
  )
  process.exit(0)
}
if (!process.env.OPENAI_API_KEY || !process.env.OPENAI_MODEL)
  throw Error('Set OPENAI_API_KEY and OPENAI_MODEL first.')
const root = resolve('benchmarks', 'runs')
mkdirSync(root, { recursive: true })
const dir = mkdtempSync(join(root, 'receipt-'))
process.env.POCKET_APP_HOME = join(dir, 'Home')
const chrome = await browser()
try {
  console.log('Live receipt workflow in ' + dir)
  const { timings } = await receiptFlow(chrome, dir, {
    live: true,
    chinese,
    capture: (page, label) =>
      ['form', 'balance', 'reopened'].includes(label)
        ? page.screenshot({ path: join(dir, label + '.png') })
        : undefined,
  })
  console.log('Verified both turns, SQL data, receipt bytes, budget and copied folder.', timings)
} finally {
  await chrome.close()
}
