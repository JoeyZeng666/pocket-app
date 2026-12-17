import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'

let input = ''
for await (const chunk of process.stdin.setEncoding('utf8')) input += chunk
const { id, title, body } = JSON.parse(input)
if (!Number.isSafeInteger(id) || typeof title !== 'string' || typeof body !== 'string') {
  throw new Error('请先保存笔记，再导出文本。')
}
const path = 'asset/' + randomUUID() + '.txt'
writeFileSync(path, title + '\n\n' + body + '\n', { flag: 'wx' })
console.log(JSON.stringify({ id, title, body, path }))
