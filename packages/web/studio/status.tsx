import { Eye, X } from 'lucide-react'
import { ui } from '../../ui/locale.js'
import { activity } from '../chat/run.js'
import type { Generation } from '../chat/useGeneration.js'

export function Status({
  error,
  dismiss,
  saving,
  chat,
  sidebar,
  show,
}: {
  error: string
  dismiss: () => void
  saving: boolean
  chat: Generation
  sidebar: boolean
  show: () => void
}) {
  const { latest: lastRun, running, stop } = chat
  return (
    <>
      {error && (
        <div className="notice" role="alert">
          <span>{error}</span>
          <button aria-label={ui('Dismiss', '忽略')} onClick={dismiss}>
            <X />
          </button>
        </div>
      )}
      {(saving || running) && (
        <div className="activity">
          <i />
          <span>{saving ? ui('Saving…', '正在保存…') : activity(lastRun?.steps.at(-1))}</span>
          {running && (
            <span className="view-only">
              <Eye aria-hidden="true" />
              {ui('View only', '只读预览')}
            </span>
          )}
          {running && (
            <button aria-label={ui('Stop generation', '停止生成')} onClick={stop}>
              {ui('Stop', '停止')}
            </button>
          )}
        </div>
      )}
      {!sidebar && lastRun?.result?.type === 'error' && !error && (
        <div className="notice" role="alert">
          <span>{lastRun.result.message}</span>
          <button onClick={show}>{ui('Run details', '运行过程')}</button>
        </div>
      )}
    </>
  )
}
