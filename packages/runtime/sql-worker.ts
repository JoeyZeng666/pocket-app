import { withStore, openApp, readSource } from './files.js'
import { revisionOf } from './revision.js'
import { describe } from './errors.js'
import type { Job, WorkerReply } from './execute.js'

process.on('message', ({ root, revision, kind, sql, params }: Job) => {
  try {
    const app = openApp(root)
    const result = withStore(
      app.db,
      db => {
        if (root !== app.root || revisionOf(app, readSource(app), db.schemaVersion()) !== revision) {
          throw new Error('App changed while the statement was queued. Reload to continue.')
        }
        return db.execute(kind, sql, params)
      },
      { readOnly: kind === 'query' },
    )
    process.send?.({ result } satisfies WorkerReply)
  } catch (error) {
    process.send?.({ error: describe(error) } satisfies WorkerReply)
  }
})
process.on('disconnect', () => process.exit(0))
