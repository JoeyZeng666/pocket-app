import type { AgentEvent, AgentTool } from '@earendil-works/pi-agent-core'
import { componentDefinition } from '../runtime/program.js'
import type { TurnContext, ToolEvent } from './events.js'

// Both lookups are bounded by data already available to Studio. The model
// cannot run an app action, read rows, open files or access credentials.
export function lookupTools(tables: TurnContext['tables']): AgentTool[] {
  function lookup(name: string, description: string, find: (key: string) => unknown): AgentTool {
    return {
      name,
      label: name,
      description,
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['name'],
        properties: { name: { type: 'string', minLength: 1, maxLength: 128 } },
      },
      async execute(_, params) {
        const key = (params as { name: string }).name
        const found = find(key)
        if (!found) throw Error('No matching definition in the current app or component library.')
        const text = JSON.stringify(found, null, 2)
        return { content: [{ type: 'text', text }], details: { text } }
      },
    }
  }
  return [
    lookup(
      'inspect_table',
      'Look up columns, types and constraints of an existing table or view by exact name. No rows.',
      name => {
        const table = tables.find(t => t.name === name)
        return table && { name: table.name, columns: table.columns }
      },
    ),
    lookup(
      'describe_component',
      'Look up the definition of an OpenUI component such as Records, Input or Chart.',
      componentDefinition,
    ),
  ]
}

// Never serialize raw SDK events. They can carry the model transcript,
// authorization details or private reasoning alongside a tool event.
export function toolTrace(send: TurnContext['onTool'], apiKey: string) {
  const calls = new Map<string, ToolEvent>()
  let sequence = 0
  const clean = (text: string) =>
    text
      .replaceAll(apiKey, '[redacted]')
      .replace(/\bsk-[\w-]{8,}/gi, '[redacted]')
      .slice(0, 4096)
  function record(key: string, name: string, update: Partial<ToolEvent>) {
    const prior = calls.get(key)
    const event: ToolEvent = {
      type: 'tool',
      id: prior?.id ?? String(++sequence),
      name: clean(name).slice(0, 100),
      phase: 'preparing',
      ...prior,
      ...update,
    }
    if (event.phase === 'success' || event.phase === 'error') calls.delete(key)
    else calls.set(key, event)
    send(event)
  }
  return (event: AgentEvent) => {
    if (event.type === 'message_update') {
      const delta = event.assistantMessageEvent
      if (delta.type !== 'toolcall_start' && delta.type !== 'toolcall_delta') return
      const tool = delta.partial.content[delta.contentIndex]
      if (tool?.type === 'toolCall' && tool.id && tool.name && !calls.has(tool.id))
        record(tool.id, tool.name, {})
      return
    }
    if (event.type === 'tool_execution_start') {
      const key = event.args?.name
      const input = typeof key === 'string' ? clean(JSON.stringify({ name: key })) : '{}'
      record(event.toolCallId, event.toolName, { phase: 'running', input })
    } else if (event.type === 'tool_execution_update') {
      const text = event.partialResult?.details?.text
      if (typeof text === 'string')
        record(event.toolCallId, event.toolName, { phase: 'running', output: clean(text) })
    } else if (event.type === 'tool_execution_end') {
      const text = event.result?.details?.text
      const output = typeof text === 'string' ? clean(text) : 'No matching definition or invalid arguments.'
      record(event.toolCallId, event.toolName, {
        phase: event.isError ? 'error' : 'success',
        output,
        durationMs: event.durationMs,
      })
    }
  }
}
