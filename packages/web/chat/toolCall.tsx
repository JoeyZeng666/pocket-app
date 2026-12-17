import { ChevronDown, Wrench } from 'lucide-react'
import { ui } from '../../ui/locale.js'
import { activity, label, type Run, type Step } from './run.js'

type Operation = Extract<Step, { type: 'tool' | 'context' | 'validate' | 'saving' }>
type Props = { step: Operation; next?: Step; result?: Run['result']; active: boolean }

// These are observed host operations. Only a provider event has a model tool ID.
function details({ step, next, result }: Props) {
  const failure = !next && result?.type === 'error' ? result.message : undefined
  switch (step.type) {
    case 'tool':
      return { name: step.name, input: step.input, output: step.output ?? failure, ms: step.durationMs }
    case 'context':
      return {
        name: 'read_context',
        input: ['app.oui', 'app.sqlite'],
        output: { sourceBytes: step.sourceBytes, tables: step.tables, tableNames: step.names },
        ms: step.durationMs,
      }
    case 'validate':
      return {
        name: 'check_app',
        input: { draftBytes: step.draftBytes },
        output:
          next?.type === 'saving'
            ? { queries: next.queries, mutations: next.mutations, scripts: next.scripts }
            : next?.type === 'repair'
              ? next.message
              : failure,
        ms: next?.type === 'saving' || next?.type === 'repair' ? next.validationMs : undefined,
      }
    case 'saving':
      return {
        name: 'apply_change',
        input: step.schema ? ['app.oui', 'app.sqlite'] : ['app.oui'],
        output: result?.type === 'done' ? { revision: result.revision } : failure,
        ms: result?.type === 'done' ? result.saveMs : undefined,
      }
  }
}

const print = (data: unknown) => (typeof data === 'string' ? data : JSON.stringify(data, null, 2))
export function ToolCall(props: Props) {
  const { step, next, active } = props
  const call = details(props)
  const model = step.type === 'tool'
  const status = model
    ? step.phase === 'error'
      ? ui('Failed', '失败')
      : step.phase === 'success'
        ? ui('Returned', '已返回')
        : props.result
          ? ui('Interrupted', '已中断')
          : activity(step)
    : active
      ? activity(step)
      : label(step, next)
  return (
    <details className="tool-call" data-tool={call.name} data-origin={model ? 'agent' : 'host'}>
      <summary>
        <span className="tool-head">
          <Wrench aria-hidden="true" />
          <span>{model ? ui('Tool call', '工具调用') : ui('Local', '本机')}</span>
          <code>{call.name}</code>
          {call.ms !== undefined && <small>{call.ms < 1 ? '<1' : Math.round(call.ms)} ms</small>}
          <ChevronDown aria-hidden="true" />
        </span>
        <span className="tool-status">{status}</span>
      </summary>
      {call.input !== undefined && (
        <>
          <b>{ui('Arguments', '调用参数')}</b>
          <pre tabIndex={0}>{print(call.input)}</pre>
        </>
      )}
      {call.output !== undefined && (
        <>
          <b>{ui('Result', '返回结果')}</b>
          <pre tabIndex={0}>{print(call.output)}</pre>
        </>
      )}
    </details>
  )
}
