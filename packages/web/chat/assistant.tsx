import { useState } from 'react'
import { ArrowUp, BookOpen, Braces, ChevronDown, PanelLeft, Plus, Square } from 'lucide-react'
import { ui } from '../../ui/locale.js'
import type { Session } from '../api.js'
import { Logo } from '../studio/brand.js'
import { Turn } from './turn.js'
import type { Generation } from './useGeneration.js'
import { useFollow } from './useFollow.js'

function Welcome({
  existing,
  assistant,
  setPrompt,
}: {
  existing: boolean
  assistant: Session['assistant']
  setPrompt: (value: string) => void
}) {
  if (assistant)
    return (
      <>
        <div className="intro-icon">
          <Logo />
        </div>
        <h1>{assistant.name}</h1>
        <p>{assistant.greeting}</p>
      </>
    )
  const tips = existing
    ? [
        ui('Add a search box', '增加搜索框'),
        ui('Summarize this month', '汇总本月数据'),
        ui('Add a category filter', '增加分类筛选'),
      ]
    : [
        ui('Build a receipt tracker', '做一个带票据照片的记账本'),
        ui('Create a reading list', '做一个读书清单'),
        ui('Make a photo gallery', '做一个相册'),
      ]

  return (
    <>
      <div className="intro-icon">
        <Logo />
      </div>
      <h1>
        {existing
          ? ui('What would you like to change?', '想改进哪些地方？')
          : ui('What would you like to build?', '想做一个什么应用？')}
      </h1>
      <p>
        {ui(
          'Describe a change or edit the source directly. Your app runs on this device.',
          '描述你的需求，也可以直接编辑源码。应用在本机运行。',
        )}
      </p>
      <div className="tips">
        {tips.map(t => (
          <button key={t} onClick={() => setPrompt(t)}>
            {t}
            <Plus />
          </button>
        ))}
      </div>
    </>
  )
}

type AssistantProps = {
  session: Session
  existing: boolean
  visible: boolean
  hide: () => void
  busy: boolean
  chat: Generation
  ask: (prompt: string) => boolean
  open: (dialog: 'guide' | 'setup') => void
}
export function Assistant({ session, existing, visible, hide, busy, chat, ask, open }: AssistantProps) {
  const { runs, stop, running } = chat
  const [prompt, setPrompt] = useState(session.assistant?.prompt ?? '')
  const scroll = useFollow<HTMLDivElement>(runs, visible ? runs.length : null)
  function submit() {
    if (prompt.trim() && !busy && ask(prompt)) setPrompt('')
  }
  if (!visible) return null
  return (
    <aside>
      <div className="sidebar-head row between">
        <strong>{ui('Assistant', '助手')}</strong>
        <button
          aria-label={ui('Hide assistant', '收起助手')}
          title={ui('Hide assistant', '收起助手')}
          onClick={hide}
        >
          <PanelLeft />
        </button>
      </div>
      <div className="messages" {...scroll}>
        {!runs.length && (
          <Welcome existing={existing} assistant={session.assistant} setPrompt={setPrompt} />
        )}
        {runs.map((run, i) => (
          <Turn key={i} run={run} latest={i === runs.length - 1} />
        ))}
      </div>
      <form
        className="composer"
        onSubmit={e => {
          e.preventDefault()
          submit()
        }}
      >
        <textarea
          value={prompt}
          onChange={e => setPrompt(e.target.value)}
          aria-label={
            session.assistant ? ui('Ask the assistant', '向助手提问') : ui('Ask Pi', '向 Pi 提问')
          }
          placeholder={ui('Ask for a change…', '描述你想做的修改…')}
          maxLength={12000}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
        />
        <div className="row between">
          <button
            type="button"
            className="model"
            disabled={busy}
            onClick={() => open('setup')}
            title={session.model || ui('Connect a model', '连接模型')}
          >
            <Braces /> {session.configured ? session.model || 'Pi' : ui('Set up Pi', '配置 Pi')}
            <ChevronDown />
          </button>
          {running ? (
            <button type="button" className="solid" aria-label={ui('Stop', '停止')} onClick={stop}>
              <Square />
            </button>
          ) : (
            <button className="solid" aria-label={ui('Send', '发送')} disabled={busy || !prompt.trim()}>
              <ArrowUp />
            </button>
          )}
        </div>
      </form>
      <button className="guide" onClick={() => open('guide')}>
        <BookOpen /> {ui('Use your own agent', '使用自己的 Agent')}
      </button>
    </aside>
  )
}
