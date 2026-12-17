import { AppError } from './errors.js'
import { hash, identity, inspectStore, openApp, readSource, type AppFiles } from './files.js'

// A revision binds a UI to one database and schema. Row edits intentionally
// leave it stable, so a long-running edit can preserve concurrent inserts.
export function revisionOf(app: AppFiles, source: string, schemaVersion: number) {
  return hash(JSON.stringify([identity(app.db), schemaVersion, source]))
}

export function currentRevision(app: AppFiles) {
  return inspectStore(app.db, db => revisionOf(app, readSource(app), db.schemaVersion()))
}

export function requireRevision(actual: string, expected: string) {
  if (actual !== expected) throw new AppError('CONFLICT', 'The app changed. Reload and try again.', 409)
}

export function assertCurrent(app: AppFiles, expected: string) {
  const latest = openApp(app.root)
  requireRevision(currentRevision(latest), expected)
}
