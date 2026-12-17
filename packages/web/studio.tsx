import { useEffect, useState } from 'react'
import { ui, chineseUI, selectLanguage } from '../ui/locale.js'
import { api, appURL, type Session } from './api.js'
import { Assistant } from './chat/assistant.js'
import { useGeneration } from './chat/useGeneration.js'
import { AssetsView } from './studio/assets.js'
import { DatabaseView } from './studio/database.js'
import { Guide, NewApp, Setup } from './studio/dialogs.js'
import { Editor } from './studio/editor.js'
import { Header } from './studio/header.js'
import { Navigation, type View } from './studio/navigation.js'
import { Status } from './studio/status.js'
import { ScriptsView } from './studio/scripts.js'
import { useSource } from './studio/useSource.js'
import './studio/build.css'

export function Studio() {
  const [zh, setZh] = useState(chineseUI)
  const [session, setSession] = useState<Session>()
  const [view, setView] = useState<View>('Preview')
  const [dialog, setDialog] = useState<'new' | 'setup' | 'guide' | null>(null)
  const [phone, setPhone] = useState(false)
  const [sidebar, setSidebar] = useState(() => !matchMedia('(max-width: 800px)').matches)

  const chat = useGeneration()
  useEffect(() => {
    if (chat.running) return
    const screen = matchMedia('(max-width: 800px)')
    const sync = () => setSidebar(!screen.matches)
    screen.addEventListener('change', sync)
    return () => screen.removeEventListener('change', sync)
  }, [chat.running])
  const state = useSource(chat.running)
  const { app, busy, changed, frame, error, setError } = state
  useEffect(() => {
    void api<Session>('session')
      .then(setSession)
      .catch(e => setError(e.message))
  }, [setError])

  if (!session || !app)
    return error ? (
      <p role="alert" className="runtime-alert">
        {error}
      </p>
    ) : (
      <div className="loading" />
    )

  const close = () => setDialog(null)
  const show = () => setSidebar(true)
  function ask(prompt: string) {
    if (!session?.configured) {
      setDialog('setup')
      return false
    }
    if (!app || busy) return false
    if (changed) {
      setError(ui('Save or discard source edits before generating.', '请先保存或放弃未保存的源码修改。'))
      return false
    }
    setError('')
    setView('Preview')
    void chat.start(prompt, app.revision, state)
    return true
  }
  return (
    <div className="studio" data-building={chat.running || undefined}>
      <Header
        session={session}
        busy={busy}
        changed={changed}
        zh={zh}
        toggleLanguage={() => {
          selectLanguage(!zh)
          setZh(!zh)
        }}
        create={() => setDialog('new')}
      />
      <main>
        <Assistant
          session={session}
          existing={!!(app.statements.length || app.scripts.length)}
          visible={sidebar}
          hide={() => setSidebar(false)}
          busy={busy}
          chat={chat}
          ask={ask}
          open={setDialog}
        />
        <div className="workspace">
          <Navigation
            sidebar={sidebar}
            show={show}
            view={view}
            select={label => {
              setView(label)
              setError('')
            }}
            busy={busy}
            phone={phone}
            togglePhone={() => setPhone(!phone)}
            reload={state.reload}
          />
          <Status
            error={error}
            dismiss={() => setError('')}
            saving={state.saving}
            chat={chat}
            sidebar={sidebar}
            show={show}
          />
          <div
            className={'preview' + (phone ? ' phone' : '')}
            hidden={view !== 'Preview'}
            aria-busy={chat.running}
          >
            <iframe
              ref={frame}
              inert={chat.running}
              title={ui('App preview', '应用预览')}
              src={appURL(session.name)}
            />
            {chat.running && (
              <div
                aria-hidden="true"
                className="build-light"
                onWheel={e => frame.current?.contentWindow?.scrollBy(e.deltaX, e.deltaY)}
                onDragOver={e => e.preventDefault()}
                onDrop={e => e.preventDefault()}
              />
            )}
          </div>

          {view === 'Source' && <Editor state={state} />}
          {view === 'Database' && <DatabaseView />}
          {view === 'Assets' && <AssetsView />}
          {view === 'Scripts' && <ScriptsView bindings={app.scripts} />}
        </div>
      </main>
      {dialog === 'new' && <NewApp session={session} close={close} />}
      {dialog === 'setup' && <Setup session={session} close={close} update={setSession} />}
      {dialog === 'guide' && <Guide session={session} close={close} />}
    </div>
  )
}
