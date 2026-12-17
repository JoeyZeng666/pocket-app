import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync, backup } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { hash, type AppFiles } from './files.js'

export const home = () => resolve(process.env.POCKET_APP_HOME || join(homedir(), '.pocket-app'))

export async function snapshot(db: string, destination: string) {
  const connection = new DatabaseSync(db, { readOnly: true })
  try {
    await backup(connection, destination)
  } finally {
    connection.close()
  }
}

export function historyDir(app: Pick<AppFiles, 'root'>) {
  return join(home(), 'history', hash(app.root).slice(0, 20))
}

// Recovery must work even when app.oui, the database, or asset/ is missing.
export function listHistory(dir: string) {
  const folder = historyDir({ root: existsSync(dir) ? realpathSync(dir) : resolve(dir) })
  const snapshots = existsSync(folder)
    ? readdirSync(folder, { withFileTypes: true })
        .filter(
          e =>
            e.isDirectory() &&
            /^\d+-[a-f0-9]{8}$/.test(e.name) &&
            existsSync(join(folder, e.name, 'app.oui')),
        )
        .map(e => e.name)
        .sort()
        .reverse()
    : []
  return { folder, snapshots }
}

export async function saveSnapshot(app: AppFiles, database = true) {
  const base = historyDir(app)
  mkdirSync(base, { recursive: true, mode: 0o700 })
  const draft = mkdtempSync(join(base, '.pending-'))
  try {
    copyFileSync(app.source, join(draft, 'app.oui'))
    if (database) await snapshot(app.db, join(draft, 'app.sqlite'))
    const target = join(base, Date.now() + '-' + randomUUID().slice(0, 8))
    renameSync(draft, target)
    return target
  } catch (error) {
    rmSync(draft, { recursive: true, force: true })
    throw error
  }
}
