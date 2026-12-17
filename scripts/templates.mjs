// Localize the bundled starters once, during the build. Generated apps contain
// ordinary OpenUI and SQL. Studio never translates a user's saved program.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

function translate(dictionary, source, seed) {
  const unused = new Set(Object.keys(dictionary))
  function literal(text) {
    if (!Object.hasOwn(dictionary, text)) return text
    unused.delete(text)
    return dictionary[text]
  }
  const sql = text =>
    text.replace(
      /'((?:[^']|'')*)'/g,
      (_, s) => "'" + literal(s.replaceAll("''", "'")).replaceAll("'", "''") + "'",
    )
  const program = source.replace(/"(?:[^"\\\n]|\\.)*"/g, (quoted, index) => {
    const text = JSON.parse(quoted)
    const tool = /(?:Query|Mutation)\(\s*$/.test(source.slice(Math.max(0, index - 32), index))
    return JSON.stringify(tool ? sql(text) : literal(text))
  })
  const schema = sql(seed)
  if (unused.size) throw Error('Unused template translations: ' + [...unused].join(', '))
  return { program, schema }
}

export function buildTemplates(dest) {
  for (const name of readdirSync('examples')) {
    const src = join('examples', name)
    const out = join(dest, name)
    mkdirSync(out, { recursive: true })
    const read = file => readFileSync(join(src, file), 'utf8')
    const seed = read('seed.sql')
    const source = read('app.oui')
    const { program, schema } = translate(JSON.parse(read('en.json')), source, seed)
    writeFileSync(join(out, 'app.en.oui'), program)
    if (schema !== seed) writeFileSync(join(out, 'seed.en.sql'), schema)
    for (const file of ['app.oui', 'seed.sql', 'asset', 'asset.en', 'Scripts']) {
      const path = join(src, file)
      if (existsSync(path)) cpSync(path, join(out, file), { recursive: true })
    }
  }
}
