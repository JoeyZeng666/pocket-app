import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { browser } from '../browser.mjs'

// Render the two synthetic point-of-sale receipts used by the example ledger.
const items = {
  六月咖啡: [
    ['馥芮白', 475],
    ['杏仁可颂', 550],
    ['燕麦奶', 125],
  ],
  港湾市场: [
    ['酸面包', 725],
    ['时蔬拼盘', 2640],
    ['鲜切三文鱼', 3170],
    ['杂粮组合', 2750],
  ],
}
const root = 'examples/expense'
const db = new DatabaseSync(':memory:')
db.exec(readFileSync(join(root, 'seed.sql'), 'utf8'))
const chrome = await browser()
try {
  const page = await chrome.newPage({ viewport: { width: 560, height: 700 } })
  const rows = db.prepare('SELECT title,amount_cents,receipt FROM expenses WHERE receipt IS NOT NULL').all()
  assert.equal(rows.length, 2)
  for (const { title, amount_cents, receipt } of rows) {
    const lines = items[title]
    assert.match(receipt, /^asset\/[0-9a-f]{32}\.png$/)
    assert.equal(
      lines.reduce((sum, [, cents]) => sum + cents, 0),
      amount_cents,
    )
    const price = cents => '¥' + (cents / 100).toFixed(2)
    await page.setContent(
      '<html lang="zh-CN"><style>' +
        '*{box-sizing:border-box;margin:0}body{background:#dde9e3;padding:40px;color:#123f38;font:21px/1.4 "Microsoft YaHei",sans-serif}' +
        'article{height:620px;padding:40px;background:#fffef8;box-shadow:0 15px 40px #23482722;text-align:center}' +
        'b{letter-spacing:.4em;font-size:16px}h1{font-size:38px;letter-spacing:.12em;margin:16px auto 26px}' +
        'main{border-block:2px dashed #87a398;padding:22px 0;min-height:208px}' +
        'p,h2{display:flex;justify-content:space-between;padding:6px 0}span{font-family:Consolas,monospace}h2{margin:18px 0;font-size:25px}' +
        'footer{font-size:18px;letter-spacing:4px}i{display:block;width:250px;height:46px;margin:32px auto 18px;background:repeating-linear-gradient(90deg,#123 0 3px,transparent 3px 5px,#123 5px 6px,transparent 6px 10px,#123 10px 17px,transparent 17px 19px)}' +
        '</style><article><b>示例小票</b><h1>' +
        title +
        '</h1><main>' +
        lines.map(([item, cents]) => '<p>' + item + '<span>' + price(cents) + '</span></p>').join('') +
        '</main><h2>合计<span>' +
        price(amount_cents) +
        '</span></h2><i></i><footer>谢谢惠顾</footer></article></html>',
    )
    await page.screenshot({ path: join(root, receipt) })
  }
} finally {
  db.close()
  await chrome.close()
}
