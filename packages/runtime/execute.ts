import { fork, type ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { AppError } from './errors.js'
import type { Store } from './storage.js'
import type { Kind } from './sql-policy.js'

export type Job = {
  root: string
  revision: string
  kind: Kind
  sql: string
  params: Record<string, unknown>
}
type Result = ReturnType<Store['execute']>
export type WorkerReply = { result: Result } | { error: string }

/**
 * A separate process keeps a runaway recursive CTE from freezing the browser
 * and local server. Serialize statements in arrival order, even across tabs.
 */
export class Executor {
  private process?: ChildProcess
  private queue: Promise<unknown> = Promise.resolve()
  private closed = false
  serialize<T>(work: () => Promise<T>): Promise<T> {
    const task = this.queue.then(work)
    this.queue = task.catch(() => {})
    return task
  }
  execute(job: Job): Promise<Result> {
    return this.serialize(() => this.dispatch(job))
  }
  close() {
    this.closed = true
    this.process?.kill()
  }
  private dispatch(job: Job) {
    if (this.closed) throw new Error('Statement executor has stopped.')
    if (!this.process?.connected || this.process.killed) {
      this.process = fork(fileURLToPath(new URL('./sql-worker.js', import.meta.url)), [], {
        env: {
          SystemRoot: process.env.SystemRoot,
          PATH: process.env.PATH,
          TZ: process.env.TZ,
          TEMP: process.env.TEMP,
          TMP: process.env.TMP,
        },
        execArgv: ['--max-old-space-size=192', '--disable-warning=ExperimentalWarning'],
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      })
    }
    const child = this.process
    const uncertain = job.kind === 'mutation' ? ' Verify your changes before retrying.' : ''
    return new Promise<Result>((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill()
        cleanup()
        reject(new AppError('SQL_TIMEOUT', 'Statement exceeded the 8 second limit.' + uncertain, 408))
      }, 8000)
      function cleanup() {
        clearTimeout(timer)
        child.off('message', done)
        child.off('exit', failed)
        child.off('error', failed)
      }
      function failed() {
        cleanup()
        reject(new AppError('SQL_STOPPED', 'SQLite worker stopped unexpectedly.' + uncertain, 500))
      }
      function done(message: WorkerReply) {
        cleanup()
        if ('error' in message) reject(new AppError('SQL_ERROR', message.error, 422))
        else resolve(message.result)
      }
      child.once('exit', failed)
      child.once('error', failed)
      child.once('message', done)
      child.send(job)
    })
  }
}
