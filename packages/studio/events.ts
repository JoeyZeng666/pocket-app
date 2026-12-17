import type { Store } from '../runtime/storage.js'

/** A provider tool can report progress more than once with the same call ID. */
export type ToolEvent = {
  type: 'tool'
  id: string
  name: string
  phase: 'preparing' | 'running' | 'success' | 'error'
  input?: string
  output?: string
  durationMs?: number
}

/** A read-only snapshot of the same context supplied to the text adapter. */
export type TurnContext = {
  request: string
  source: string
  tables: ReturnType<Store['schema']>
  onTool: (event: ToolEvent) => void
  onTextOnly?: () => void
}

export type GenerationEvent =
  | { type: 'context'; tables: number; names: string[]; sourceBytes: number; durationMs: number }
  | { type: 'start'; attempt: number }
  | { type: 'retry'; waitMs: number }
  | { type: 'resume' }
  | { type: 'text_only' }
  | ToolEvent
  | { type: 'schema'; text: string }
  | { type: 'preview'; text: string }
  | { type: 'validate'; draftBytes: number }
  | { type: 'repair'; message: string; validationMs: number }
  | {
      type: 'saving'
      queries: number
      mutations: number
      scripts: number
      schema: boolean
      validationMs: number
    }
  | { type: 'done'; attempts: number; input: number; output: number; revision: string; saveMs: number }
  | { type: 'error'; message: string }
