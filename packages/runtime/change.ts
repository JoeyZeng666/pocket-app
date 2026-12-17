import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { AppError, describe } from './errors.js'
import { checkSource, validated, type Check } from './check.js'
import { atomicWrite, inspectStore, openApp, readSource, withStore, type AppFiles } from './files.js'
import { saveSnapshot, snapshot } from './history.js'
import { assertCurrent, requireRevision, revisionOf } from './revision.js'
import { entryName, readScript } from './scripts.js'

/**
 * Check schema changes against an isolated SQLite backup. Commit additive DDL
 * to the live DB, never replace it with the stale backup from generation time.
 */
export async function applyChange(
  app: AppFiles,
  revision: string,
  source: string,
  sql = '',
  signal?: AbortSignal,
  review?: (report: Check) => void,
) {
  assertCurrent(app, revision)
  const oldSource = readSource(app)
  signal?.throwIfAborted()
  const temp = mkdtempSync(join(tmpdir(), 'pocket-draft-'))
  try {
    const staged = join(temp, 'draft.sqlite')
    await snapshot(app.db, staged)
    const check = withStore(staged, db => {
      if (sql.trim()) {
        const wasValid = checkSource(oldSource, db, app).ok
        try {
          db.evolve(sql)
        } catch (error) {
          throw new AppError('INVALID_SCHEMA', describe(error), 422)
        }
        if (wasValid) validated(checkSource(oldSource, db, app))
      }
      return validated(checkSource(source, db, app))
    })
    review?.(check)
    signal?.throwIfAborted()
    assertCurrent(app, revision)
    const saved = await saveSnapshot(app, !!sql.trim())
    signal?.throwIfAborted()
    assertCurrent(app, revision)
    // A failed rename rolls back the live DDL. If SQLite cannot commit, restore
    // the previous source. The snapshot also survives process or power failure.
    if (sql.trim()) {
      const next = app.source + '.' + randomUUID() + '.tmp'
      let published = false
      try {
        writeFileSync(next, source, { flag: 'wx', flush: true, mode: 0o600 })
        withStore(app.db, db => {
          const schemaBefore = db.schemaVersion()
          db.evolve(sql, () => {
            // The current connection owns the schema lock. Use its pre-edit
            // version and re-read file identity and source before the rename.
            requireRevision(revisionOf(openApp(app.root), readSource(app), schemaBefore), revision)
            check.revision = revisionOf(app, source, db.schemaVersion())
            renameSync(next, app.source)
            published = true
          })
        })
      } catch (error) {
        if (published) atomicWrite(app.source, oldSource)
        throw error
      } finally {
        rmSync(next, { force: true })
      }
    } else {
      check.revision = inspectStore(app.db, db => revisionOf(app, source, db.schemaVersion()))
      atomicWrite(app.source, source)
    }
    return { check, saved }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

/** Keep declarations and referenced script entries, excluding customer rows and attachments. */
export function exportTemplate(app: AppFiles, dest: string) {
  const target = resolve(dest)
  if (existsSync(target)) throw new AppError('EXISTS', 'Choose a new folder for the template.')
  const sql = inspectStore(app.db, db =>
    db
      .execute(
        'query',
        "SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*' ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'view' THEN 2 ELSE 3 END, rowid",
      )
      .rows.map(t => t.sql + ';')
      .join('\n'),
  )
  const source = readSource(app)
  mkdirSync(dirname(target), { recursive: true })
  const draft = mkdtempSync(join(dirname(target), '.pocket-template-'))
  try {
    mkdirSync(join(draft, 'asset'))
    const scripts = join(draft, 'Scripts')
    mkdirSync(scripts)
    writeFileSync(join(draft, 'app.oui'), source)
    withStore(join(draft, 'app.sqlite'), db => {
      if (sql) db.migrate(sql)
      const report = validated(checkSource(source, db, app))
      for (const file of new Set(report.scripts.map(script => script.file)))
        writeFileSync(join(scripts, entryName(file)), readScript(app, file).source, { flag: 'wx' })
    })
    if (existsSync(target)) throw new AppError('EXISTS', 'Choose a new folder for the template.')
    renameSync(draft, target)
  } finally {
    rmSync(draft, { recursive: true, force: true })
  }
}
