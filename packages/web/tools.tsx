import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FileCode2 } from 'lucide-react'
import type { ScriptResponse } from '../server/actions.js'
import { ui } from '../ui/locale.js'
import { api, type Current } from './api.js'

type Review = Extract<ScriptResponse, { review: unknown }>['review']

function ScriptReview({ review, decide }: { review: Review; decide: (allow: boolean) => void }) {
  const modal = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    modal.current?.showModal()
  }, [])
  return (
    <dialog
      className="script-review"
      ref={modal}
      aria-labelledby="script-heading"
      onCancel={() => decide(false)}
    >
      <h2 id="script-heading">
        <FileCode2 aria-hidden="true" />
        {ui('Run local script?', '运行本机脚本？')}
      </h2>
      <p>
        {ui(
          'This program and its dependencies run with your user permissions. They can read or change files and access the network. Only approve an app you trust.',
          '脚本及其依赖将以你的系统权限运行，可以读写文件、访问网络。请先确认你信任这个应用。',
        )}
      </p>
      <strong>{review.file}</strong>
      <pre tabIndex={0}>{review.source}</pre>
      <small>
        {ui(
          'Approval lasts for this server session. Changing the entry script or app revision requires a new review.',
          '本次服务关闭后授权失效。脚本入口或应用版本改变时会重新确认。',
        )}
      </small>
      <div>
        <button autoFocus onClick={() => decide(false)}>
          {ui('Cancel', '取消')}
        </button>
        <button onClick={() => decide(true)}>{ui('Allow and run', '允许运行')}</button>
      </div>
    </dialog>
  )
}

// A tool is identified by the literal in Query / Mutation. Keep a stable map
// while a dialog is open so the renderer does not restart the action plan.
export function useTools(app: Current) {
  const [review, setReview] = useState<Review>()
  const answer = useRef<((approved: boolean) => void) | undefined>(undefined)
  const control = useMemo(() => new AbortController(), [app.revision])
  useEffect(
    () => () => {
      control.abort()
      answer.current?.(false)
    },
    [control],
  )
  const confirm = useCallback(
    (value: Review) =>
      new Promise<boolean>(resolve => {
        if (answer.current) return resolve(false)
        answer.current = resolve
        setReview(value)
      }),
    [],
  )
  function decide(ok: boolean) {
    answer.current?.(ok)
    answer.current = undefined
    setReview(undefined)
  }
  const tools = useMemo(() => {
    const execute = <T,>(id: string, params: Record<string, unknown>, approval?: string) =>
      api<T>('execute', { id, params, revision: app.revision, approval }, control.signal)
    const entries = new Map<string, (params: Record<string, unknown>) => Promise<unknown>>()
    for (const { id, sql } of app.statements) {
      if (!entries.has(sql)) entries.set(sql, params => execute(id, params))
    }
    for (const { id, file } of app.scripts) {
      if (entries.has(file)) continue
      entries.set(file, async params => {
        let response = await execute<ScriptResponse>(id, params)
        while ('review' in response) {
          control.signal.throwIfAborted()
          if (!(await confirm(response.review)))
            throw new Error(ui('Script cancelled.', '已取消运行脚本。'))
          response = await execute<ScriptResponse>(id, params, response.review.approval)
        }
        return response.data
      })
    }
    return Object.fromEntries(entries)
  }, [app, control, confirm])
  return { tools, dialog: review && <ScriptReview review={review} decide={decide} /> }
}
