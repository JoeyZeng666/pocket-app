import { existsSync, mkdirSync, readdirSync, realpathSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { AppError } from './errors.js'
import { home } from './history.js'
import { type AppFiles, openApp, validateName, verifyPath } from './files.js'
import { create, stageExample, type TemplateOptions } from './templates.js'

/** The browser gets names only. A folder outside this workspace must be opened via CLI. */
export class Workspace {
  readonly root?: string
  readonly first: string
  private readonly selected?: AppFiles
  constructor(dir?: string, studio = false, workspace?: string) {
    if (dir) this.selected = openApp(dir)
    if (studio) {
      const path = resolve(workspace || join(home(), 'apps'))
      mkdirSync(path, { recursive: true })
      verifyPath(path, true)
      this.root = realpathSync(path)
    }
    if (!this.selected && !this.root) throw new AppError('NO_APP', 'Provide an app folder.')
    this.first = this.selected ? basename(this.selected.root) : ''
  }
  list(): string[] {
    const names = new Set<string>()
    if (this.selected) names.add(basename(this.selected.root))
    if (this.root)
      for (const entry of readdirSync(this.root, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        try {
          openApp(join(this.root, validateName(entry.name)))
          names.add(entry.name)
        } catch {
          /* Ignore unrelated directories. */
        }
      }
    return [...names]
  }
  get(name = this.first): AppFiles {
    if (!name) throw new AppError('NO_APP', 'Choose an app first.', 404)
    if (this.selected && name === basename(this.selected.root)) return openApp(this.selected.root)
    if (this.root) return openApp(join(this.root, validateName(name)))
    throw new AppError('NOT_FOUND', 'No such app.', 404)
  }
  start(title: string, locale: 'zh' | 'en', example?: string) {
    if (!this.root) throw new AppError('STUDIO_ONLY', 'Open Studio to create apps.', 403)
    // Name conflicts include unrelated folders and simultaneous starts from other tabs.
    const base = validateName(title)
    let name = base
    let index = 2
    while (existsSync(join(this.root, name)) || name === this.first) name = base + ' ' + index++
    const dir = join(this.root, validateName(name))
    const app = example ? stageExample(dir, example, 'scripts') : create(dir, 'blank', { locale })
    return { name, folder: app.root }
  }
  add(name: string, template: string, options?: TemplateOptions) {
    if (!this.root) throw new AppError('STUDIO_ONLY', 'Open Studio to create apps.', 403)
    const dest = join(this.root, validateName(name))
    if (existsSync(dest) || this.list().includes(name))
      throw new AppError('EXISTS', 'That name is already in use.', 409)
    return create(dest, template, options)
  }
}
