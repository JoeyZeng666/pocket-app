import { setTimeout as delay } from 'node:timers/promises'
import { AppError } from '../runtime/errors.js'
import { isStarter } from '../runtime/files.js'
import { exampleSource } from '../runtime/templates.js'
import type { Completion } from './pi.js'

// This is an explicit local build, never a fallback for a failed provider request.
export function localExample(name: string): Completion {
  return async (_, __, emit, signal, _retry, _resume, context) => {
    if (!context || context.tables.length || !isStarter(context.source))
      throw new AppError('NOT_BLANK', 'Local examples require a blank app.', 409)
    const { sql, source } = exampleSource(name)
    // Send complete assignments at a readable pace, including forward references.
    for (const line of ['===SQL===', ...sql.split('\n'), '===UI===', ...source.split('\n')]) {
      signal.throwIfAborted()
      emit(line + '\n')
      if (line.trim()) await delay(42, undefined, { signal })
    }
    return { input: 0, output: 0 }
  }
}
