// Reject unreviewed template data or extra uploads before a build or npm pack.
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'

const expected = JSON.parse(readFileSync('scripts/fixtures.json', 'utf8'))
for (const dir of ['examples', 'docs/demos'])
  for (const entry of readdirSync(dir, { recursive: true })) {
    const file = dir + '/' + entry.replaceAll('\\', '/')
    const stat = lstatSync(file)
    if (stat.isDirectory()) continue
    if (!stat.isFile()) throw Error('Unsupported example entry ' + file)
    if (dir === 'docs/demos' && file.endsWith('/README.md')) continue
    if (createHash('sha256').update(readFileSync(file)).digest('hex') !== expected[file]) {
      throw Error('Review changes to ' + file + ' before distribution. Only ship synthetic fixtures.')
    }
    delete expected[file]
  }
if (Object.keys(expected).length) throw Error('Missing fixtures: ' + Object.keys(expected).join(', '))
