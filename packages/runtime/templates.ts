import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { exportTemplate } from './change.js'
import { AppError } from './errors.js'
import { openApp, init, withStore } from './files.js'

export const examples = [
  'travel',
  'expense',
  'photo',
  'todo',
  'inventory',
  'clients',
  'notes',
  'gallery',
] as const
export type TemplateOptions = { locale?: 'zh' | 'en'; sampleData?: boolean }
export function create(
  dir: string,
  template = 'blank',
  { locale = 'zh', sampleData = true }: TemplateOptions = {},
) {
  if (template === 'blank') return init(dir, locale)
  if (!examples.some(id => id === template)) throw new AppError('BAD_EXAMPLE', 'Unknown example.')
  if (existsSync(dir)) throw new AppError('EXISTS', 'Choose a new folder.', 409)
  const folder = fileURLToPath(new URL('./seeds/' + template + '/', import.meta.url))
  function variant(name: string, english: string) {
    const path = join(folder, english)
    return locale === 'en' && existsSync(path) ? path : join(folder, name)
  }
  const seed = readFileSync(variant('seed.sql', 'seed.en.sql'), 'utf8')
  const parent = dirname(resolve(dir))
  mkdirSync(parent, { recursive: true })
  const draft = mkdtempSync(join(parent, '.pocket-init-'))
  try {
    const app = init(draft)
    // Dates use the current local month at creation, even years after downloading.
    withStore(app.db, db => db.migrate(seed))
    cpSync(variant('app.oui', 'app.en.oui'), app.source)
    const assets = variant('asset', 'asset.en')
    const scripts = join(folder, 'Scripts')
    if (sampleData && existsSync(assets)) cpSync(assets, app.assets, { recursive: true })
    if (existsSync(scripts)) cpSync(scripts, app.scripts, { recursive: true })
    if (existsSync(dir)) throw new AppError('EXISTS', 'Choose a new folder.', 409)
    if (sampleData) renameSync(draft, dir)
    else exportTemplate(app, dir)
    return openApp(dir)
  } finally {
    rmSync(draft, { recursive: true, force: true })
  }
}
