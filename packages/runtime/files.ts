import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { AppError } from './errors.js'
import { Store } from './storage.js'
import { DatabaseSync } from 'node:sqlite'

export const sourceLimit = 256 * 1024
const starterEn = `root = App([heading, help], "PocketApp")
heading = Text("Your app starts here", "title")
help = Text("Edit app.oui or describe what you want to build in Studio.", "muted")
`

const starter = `root = App([heading, help], "我的应用")
heading = Text("从这里开始", "title")
help = Text("在左侧告诉助手想做什么，也可以直接编辑 app.oui。", "muted")
`
export function isStarter(source: string) {
  return source === starter || source === starterEn
}

export function hash(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}

export function validateName(name: string): string {
  if (
    !/^[\p{L}\p{N}_-][\p{L}\p{N} _·.-]{0,79}$/u.test(name) ||
    /[. ]$|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)
  ) {
    throw new AppError(
      'INVALID_NAME',
      'Use 1–80 letters, numbers, spaces, dots, middle dots, underscores or hyphens.',
    )
  }
  return name
}

function verifyIfPresent(file: string, directory = false) {
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return
  if (stat.isSymbolicLink() || (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1)) {
    throw new AppError(
      'UNSAFE_PATH',
      'Expected a regular ' + (directory ? 'directory' : 'file') + ': ' + basename(file),
    )
  }
  return stat
}

export function verifyPath(file: string, directory = false) {
  const stat = verifyIfPresent(file, directory)
  if (!stat) throw new AppError('MISSING_FILE', 'Missing ' + basename(file), 404)
  return stat
}

export function appFiles(dir: string) {
  const root = resolve(dir)
  return {
    root,
    source: join(root, 'app.oui'),
    db: join(root, 'app.sqlite'),
    assets: join(root, 'asset'),
    scripts: join(root, 'Scripts'),
  }
}
export type AppFiles = ReturnType<typeof appFiles>
const sidecars = (db: string) => ['-journal', '-wal', '-shm'].map(ext => db + ext)

export function identity(path: string) {
  const stat = lstatSync(path, { bigint: true })
  return stat.dev + '/' + stat.ino
}

export function openApp(dir: string): AppFiles {
  verifyPath(dir, true)
  const app = appFiles(realpathSync(dir))
  if (verifyPath(app.source).size > sourceLimit)
    throw new AppError('SOURCE_LIMIT', 'app.oui exceeds 256 KiB.')
  verifyPath(app.assets, true)
  // Folders created before the script bridge still open without modification.
  verifyIfPresent(app.scripts, true)
  verifyPath(app.db)
  // SQLite may remove a journal between two stats while another tab commits.
  for (const path of sidecars(app.db)) verifyIfPresent(path)
  return app
}

export function init(dir: string, locale: 'zh' | 'en' = 'zh'): AppFiles {
  if (!dir.trim()) throw new AppError('MISSING_ARGUMENT', 'Provide an app folder.')
  const app = appFiles(dir)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  verifyPath(dir, true)
  for (const file of [app.source, app.db, app.assets, app.scripts, ...sidecars(app.db)]) {
    if (lstatSync(file, { throwIfNoEntry: false }))
      throw new AppError('EXISTS', 'Refusing to overwrite ' + basename(file), 409)
  }
  const created: string[] = []
  try {
    writeFileSync(app.source, locale === 'en' ? starterEn : starter, { flag: 'wx' })
    created.push(app.source)
    writeFileSync(app.db, '', { flag: 'wx' })
    created.push(app.db)
    const database = new DatabaseSync(app.db)
    try {
      database.exec('PRAGMA user_version=0')
    } finally {
      database.close()
    }
    mkdirSync(app.assets)
    created.push(app.assets)
    mkdirSync(app.scripts)
    created.push(app.scripts)
    return openApp(dir)
  } catch (error) {
    for (const file of created.reverse()) {
      if (file === app.assets || file === app.scripts) rmdirSync(file)
      else rmSync(file, { force: true })
    }
    throw error
  }
}

export function withStore<T>(path: string, use: (db: Store) => T, options?: { readOnly: boolean }): T {
  const store = new Store(path, options)
  try {
    return use(store)
  } finally {
    store.close()
  }
}

export function inspectStore<T>(path: string, use: (db: Store) => T): T {
  return withStore(path, use, { readOnly: true })
}

export function readSource(app: AppFiles) {
  return readFileSync(app.source, 'utf8').replace(/^\uFEFF/, '')
}
export function atomicWrite(path: string, data: Uint8Array | string) {
  const temp = path + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(temp, data, { flag: 'wx', flush: true, mode: 0o600 })
    renameSync(temp, path)
  } finally {
    rmSync(temp, { force: true })
  }
}
