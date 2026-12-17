import { useRef, useState } from 'react'
import { Activity, ArrowUp, ArrowUpRight, ChevronDown, Cpu, Monitor } from 'lucide-react'
import { ui } from '../../ui/locale.js'
import type { Session } from '../api.js'
import { Setup } from './dialogs.js'
import { startApp, templatePrompt, templateTitle, type FirstTurn } from './templates.js'
import './home.css'

export function Home({
  session,
  update,
  enter,
}: {
  session: Session
  update: (session: Session) => void
  enter: (turn: FirstTurn, session: Session) => Promise<void>
}) {
  const [prompt, setPrompt] = useState('')
  const [connect, setConnect] = useState<'settings' | 'submit'>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const example = session.examples.find(id => templatePrompt(id) === prompt.trim())

  async function submit(current: Session) {
    if (!prompt.trim() || busy) return
    if (!example && !current.configured) {
      setConnect('submit')
      return
    }
    setBusy(true)
    setError('')
    try {
      const app = await startApp(prompt.trim(), example)
      await enter(app, current)
    } catch (e) {
      setBusy(false)
      setError((e as Error).message)
    }
  }

  return (
    <main className="welcome">
      <section>
        <h1>{ui('What would you like to build?', '今天想做个什么应用？')}</h1>
        <form
          className="start-form"
          onSubmit={e => {
            e.preventDefault()
            void submit(session)
          }}
        >
          <textarea
            ref={field}
            autoFocus
            rows={3}
            maxLength={12000}
            value={prompt}
            aria-label={ui('Describe your app', '描述你的应用')}
            placeholder={ui('Describe an app and press Enter…', '写下你的想法，按回车开始…')}
            disabled={busy}
            onChange={e => {
              setPrompt(e.target.value)
              setError('')
            }}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                e.preventDefault()
                if (!e.repeat) void submit(session)
              }
            }}
          />
          <div className="row between">
            {example ? (
              <span className="row local-build">
                <Monitor />
                {ui('Local example · No API key', '本地示例 · 无需密钥')}
              </span>
            ) : (
              <button
                disabled={busy}
                className="provider"
                type="button"
                onClick={() => setConnect('settings')}
              >
                <Cpu />
                <span>{session.configured ? session.model || 'Pi' : ui('Set up Pi', '配置 Pi')}</span>
                <ChevronDown />
              </button>
            )}
            <button className="solid" aria-label={ui('Send', '发送')} disabled={busy || !prompt.trim()}>
              <ArrowUp />
            </button>
          </div>
        </form>
        {error && <p role="alert">{error}</p>}
        {session.examples.map(id => (
          <button
            className="try"
            type="button"
            key={id}
            disabled={busy}
            onClick={() => {
              setError('')
              setPrompt(templatePrompt(id))
              field.current?.focus()
            }}
          >
            <Activity />
            <span>{ui('Try the example', '试试示例')}</span>
            <strong>{templateTitle(id)}</strong>
            <ArrowUpRight />
          </button>
        ))}
      </section>
      {connect && (
        <Setup
          session={session}
          close={() => {
            setConnect(undefined)
            field.current?.focus()
          }}
          update={next => {
            update(next)
            if (connect === 'submit' && next.configured) void submit(next)
          }}
        />
      )}
    </main>
  )
}
