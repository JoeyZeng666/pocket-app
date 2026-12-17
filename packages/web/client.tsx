import { ui } from '../ui/locale.js'
import './policy.js'
import './style.css'
import { createRoot } from 'react-dom/client'
import { useState, useEffect, useCallback, Component, type ReactNode } from 'react'
import { Renderer, type OpenUIError } from '@openuidev/react-lang'
import { library, AssetContext } from '../ui/index.js'
import { api, upload, assetURL, type Current } from './api.js'
import { Studio } from './studio.js'
import { useTools } from './tools.js'
import './chat/style.css'
import './review.css'
import '../ui/theme.css'
import '../ui/media.css'

type BoundaryProps = { children: ReactNode; draft?: string | null }
class Boundary extends Component<BoundaryProps, { error?: string }> {
  override state: { error?: string } = {}
  static getDerivedStateFromError(error: Error) {
    return { error: error.message }
  }
  override componentDidUpdate(previous: BoundaryProps) {
    if (this.state.error && previous.draft !== this.props.draft) this.setState({ error: undefined })
  }
  override render() {
    return this.state.error ? (
      <div className="runtime-alert" role="alert">
        {this.state.error}
      </div>
    ) : (
      this.props.children
    )
  }
}

const previewAssets = {
  url: assetURL,
  async upload(): Promise<never> {
    throw new Error(ui('View only', '只读预览'))
  },
}
// OpenUI keeps its last query snapshot while streaming if a provider remains
// mounted. This empty map exposes no callable SQL or scripts to a draft.
const noActions: Record<string, never> = Object.freeze(Object.create(null))
function AppView({ app, draft }: { app: Current; draft: string | null }) {
  const [message, setMessage] = useState('')
  const [uploads, setUploads] = useState(0)
  const assets = {
    url: assetURL,
    uploading: uploads > 0,
    async upload(file: File) {
      setUploads(n => n + 1)
      try {
        return await upload(file)
      } finally {
        setUploads(n => n - 1)
      }
    },
  }
  const onError = useCallback((errors: OpenUIError[]) => {
    setMessage(
      errors
        .filter(e => e.severity !== 'warning')
        .map(e => e.message)
        .join(' · ')
        .slice(0, 400),
    )
  }, [])
  const { tools, dialog } = useTools(app)
  if (draft === null && !app.ok)
    return (
      <section className="runtime-alert" role="alert">
        <b>{ui('Check app.oui', '请检查 app.oui')}</b>
        {app.errors.map((e, i) => (
          <p key={i}>
            {e.line ? ui('Line ', '行号 ') + e.line + ' · ' : ''}
            {e.message}
          </p>
        ))}
      </section>
    )
  return (
    <AssetContext.Provider value={draft === null ? assets : previewAssets}>
      {dialog}
      {message && draft === null && (
        <button className="runtime-alert" role="alert" onClick={() => setMessage('')}>
          {message} ×
        </button>
      )}
      <div inert={draft !== null}>
        <Renderer
          response={draft || app.source}
          library={library}
          isStreaming={draft !== null}
          toolProvider={draft === null ? tools : noActions}
          onError={onError}
          publishObservability={false}
        />
      </div>
    </AssetContext.Provider>
  )
}

function Runtime() {
  const [app, setApp] = useState<Current>()
  const [error, setError] = useState('')
  const [draft, setDraft] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    let rev = ''
    const load = async (clearDraft = false) => {
      try {
        const data = await api<Current>('current')
        if (active) {
          setApp(data)
          setError('')
          rev = data.revision
          if (clearDraft) setDraft(null)
          document.title = data.name
          if (window.parent !== window)
            window.parent.postMessage({ type: 'ready', revision: data.revision }, location.origin)
        }
      } catch (e) {
        if (active) setError((e as Error).message)
      }
    }
    void load()
    const timer = setInterval(async () => {
      if (document.hidden) return
      try {
        const data = await api<{ revision: string }>('revision')
        if (data.revision !== rev) await load()
      } catch {
        /* Retry after a transient disconnect. */
      }
    }, 1800)
    const receive = (e: MessageEvent) => {
      if (window.parent === window || e.origin !== location.origin || e.source !== window.parent) return
      if (e.data?.type === 'draft' && typeof e.data?.text === 'string') setDraft(e.data.text)
      if (e.data?.type === 'reset') void load(true)
    }
    window.addEventListener('message', receive)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener('message', receive)
    }
  }, [])
  if (error)
    return (
      <p className="runtime-alert" role="alert">
        {error}
      </p>
    )
  if (!app) return <div className="loading" />
  return (
    <Boundary key={app.revision} draft={draft}>
      <AppView app={app} draft={draft} />
    </Boundary>
  )
}
createRoot(document.getElementById('root')!).render(
  <Boundary>{document.body.dataset.mode === 'studio' ? <Studio /> : <Runtime />}</Boundary>,
)
