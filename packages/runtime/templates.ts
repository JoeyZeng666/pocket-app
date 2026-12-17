import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AppError } from './errors.js'
import { openApp, init, withStore } from './files.js'

export const examples = ['health'] as const
export type TemplateOptions = { locale?: 'zh' | 'en'; sampleData?: boolean }

function exampleDir(template: string) {
  if (!examples.some(id => id === template)) throw new AppError('BAD_EXAMPLE', 'Unknown example.')
  return fileURLToPath(new URL('./seeds/' + template + '/', import.meta.url))
}

export function exampleSource(template: string) {
  const folder = exampleDir(template)
  return {
    sql: readFileSync(join(folder, 'schema.sql'), 'utf8'),
    source: readFileSync(join(folder, 'app.oui'), 'utf8'),
  }
}

export function create(dir: string, template = 'blank', options: TemplateOptions = {}) {
  if (template === 'blank') return init(dir, options.locale)
  return stageExample(dir, template, options.sampleData === false ? 'empty' : 'sample')
}

// A streamed build starts with only the trusted script entries. Studio publishes
// the SQL and page together through the same checks used for model output.
export function stageExample(dir: string, template: string, mode: 'scripts' | 'empty' | 'sample') {
  const folder = exampleDir(template)
  if (existsSync(dir)) throw new AppError('EXISTS', 'Choose a new folder.', 409)
  const parent = dirname(resolve(dir))
  mkdirSync(parent, { recursive: true })
  const draft = mkdtempSync(join(parent, '.pocket-init-'))
  try {
    const app = init(draft)
    const scripts = join(folder, 'Scripts')
    if (existsSync(scripts)) cpSync(scripts, app.scripts, { recursive: true })
    if (mode !== 'scripts') {
      withStore(app.db, db => {
        db.evolve(readFileSync(join(folder, 'schema.sql'), 'utf8'))
        if (mode === 'sample') db.migrate(readFileSync(join(folder, 'seed.sql'), 'utf8'))
      })
      cpSync(join(folder, 'app.oui'), app.source)
      const assets = join(folder, 'asset')
      if (mode === 'sample' && existsSync(assets)) cpSync(assets, app.assets, { recursive: true })
    }
    if (existsSync(dir)) throw new AppError('EXISTS', 'Choose a new folder.', 409)
    renameSync(draft, dir)
    return openApp(dir)
  } finally {
    rmSync(draft, { recursive: true, force: true })
  }
}
