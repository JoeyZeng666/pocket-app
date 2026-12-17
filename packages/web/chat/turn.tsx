import { useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { ui } from '../../ui/locale.js'
import { activity, type Run } from './run.js'
import { Timeline } from './timeline.js'

function Elapsed({ run }: { run: Run }) {
  const [now, setNow] = useState(() => performance.now())
  const end = run.result?.ended
  useEffect(() => {
    if (end !== undefined) return
    const timer = window.setInterval(() => setNow(performance.now()), 1000)
    return () => clearInterval(timer)
  }, [end])
  const seconds = ((end ?? now) - run.started) / 1000
  return (
    <span className="elapsed">
      {end === undefined ? Math.floor(seconds) : seconds.toFixed(1)}
      {ui('s', ' 秒')}
    </span>
  )
}

export function Turn({ run, latest }: { run: Run; latest: boolean }) {
  const [expanded, setExpanded] = useState<boolean>()
  const open = expanded ?? latest
  const { result, steps } = run
  const status = result?.type ?? 'running'
  const stage = activity(steps.at(-1))
  const outcome = !result
    ? ui('Running', '运行中')
    : result.type === 'done'
      ? ui('Completed', '已完成')
      : result.type === 'error'
        ? ui('Failed', '失败')
        : ui('Stopped', '已停止')
  return (
    <article className="turn" data-status={status}>
      <p className="user-msg">{run.prompt}</p>
      {run.example && (
        <small className="usage">{ui('Local example · No model request', '本地示例 · 未调用模型')}</small>
      )}
      <button type="button" className="run-title" aria-expanded={open} onClick={() => setExpanded(!open)}>
        <strong>{ui('Run details', '运行过程')}</strong>
        <span>{outcome}</span>
        <Elapsed run={run} />
        <ChevronDown />
      </button>
      <div role="status" className={!open && !result ? 'current-stage' : 'sr-only'}>
        {!result ? stage : ''}
      </div>
      <Timeline run={run} open={open} />
      {result?.type === 'done' && (
        <>
          <p className="reply" role="status">
            {ui('Saved and checked app.oui and its SQL.', '已校验并保存 app.oui 和其中的 SQL。')}
            {result.attempts > 1 && ui(' One repair applied.', '已自动修复一次。')}
          </p>
          {open && (result.input > 0 || result.output > 0) && (
            <small className="usage">
              {ui('Input ', '输入 ')}
              {result.input} · {ui('Output ', '输出 ')}
              {result.output} tokens
            </small>
          )}
        </>
      )}
      {result?.type === 'error' && (
        <p role="alert" className="reply">
          {result.message}
        </p>
      )}
      {result?.type === 'stopped' && (
        <p role="status" className="reply">
          {ui('Generation stopped.', '已停止生成。')}
        </p>
      )}
    </article>
  )
}
