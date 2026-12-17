import { Check, CircleAlert, CircleStop, LoaderCircle, RotateCw } from 'lucide-react'
import { ui } from '../../ui/locale.js'
import { activity, label, type Run, type Step } from './run.js'
import { Artifact } from './artifact.js'
import { ToolCall } from './toolCall.js'

const icons = {
  problem: CircleAlert,
  stopped: CircleStop,
  active: LoaderCircle,
  retry: RotateCw,
  complete: Check,
}
function stepStatus(step: Step, next: Step | undefined, result: Run['result']) {
  if (step.type === 'tool') {
    if (step.phase === 'error') return 'problem'
    if (step.phase === 'success') return 'complete'
    if (result) return result.type === 'error' ? 'problem' : 'stopped'
    return 'active'
  }
  if (step.type === 'validate' && next?.type === 'repair') return 'problem'
  if (step.type === 'repair' || (!next && result?.type === 'error')) return 'problem'
  if (!next && result?.type === 'stopped') return 'stopped'
  if (!next && !result) return 'active'
  if (step.type === 'retry' || next?.type === 'retry') return 'retry'
  return 'complete'
}

export function Timeline({ run, open }: { run: Run; open: boolean }) {
  return (
    <ol className="steps" hidden={!open}>
      {run.steps.map((step, i) => {
        const next = run.steps[i + 1]
        const status = stepStatus(step, next, run.result)
        const active = status === 'active'
        const Icon = icons[status]
        return (
          <li
            key={i}
            data-step={step.type}
            aria-current={active ? 'step' : undefined}
            className={status === 'complete' ? '' : status}
          >
            <Icon aria-hidden="true" />
            <div>
              {step.type === 'tool' ||
              step.type === 'context' ||
              step.type === 'validate' ||
              step.type === 'saving' ? (
                <ToolCall step={step} next={next} result={run.result} active={active} />
              ) : step.type === 'schema' || step.type === 'preview' ? (
                <Artifact step={step} active={active} />
              ) : run.example && step.type === 'start' ? (
                ui('Load local example', '读取本地示例')
              ) : active ? (
                activity(step)
              ) : (
                label(step, next)
              )}
              {step.type === 'repair' && (
                <details>
                  <summary>{ui('Show diagnostic', '查看原因')}</summary>
                  <pre tabIndex={0}>{step.message}</pre>
                </details>
              )}
              {step.type === 'validate' && next?.type === 'saving' && (
                <small>
                  {next.queries}
                  {ui(next.queries === 1 ? ' query · ' : ' queries · ', ' 条查询 · ')}
                  {next.mutations}
                  {ui(next.mutations === 1 ? ' mutation' : ' mutations', ' 条写入')}
                  {next.scripts > 0 && (
                    <>
                      {' '}
                      · {next.scripts}
                      {ui(next.scripts === 1 ? ' script' : ' scripts', ' 个脚本')}
                    </>
                  )}
                </small>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
