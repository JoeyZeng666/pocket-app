import { ChevronDown, ExternalLink, Plus } from 'lucide-react'
import { ui } from '../../ui/locale.js'
import { appURL, type Session } from '../api.js'
import { Logo } from './brand.js'
import { Templates, openApp } from './templates.js'

export function Header({
  session,
  busy,
  changed,
  zh,
  toggleLanguage,
  create,
}: {
  session: Session
  busy: boolean
  changed: boolean
  zh: boolean
  toggleLanguage: () => void
  create: () => void
}) {
  const canLeave = () =>
    !changed || confirm(ui('Discard unsaved source changes?', '放弃尚未保存的源码修改？'))
  return (
    <header className="mast row between">
      <div className="row">
        <div className="brand">
          <Logo />
          <span>PocketApp</span>
        </div>
        <span className="separator">/</span>
        <div className="switcher">
          <select
            aria-label={ui('Open app', '打开应用')}
            value={session.name}
            disabled={busy}
            onChange={e => {
              if (canLeave()) openApp(e.target.value)
            }}
          >
            {session.apps.map(n => (
              <option key={n}>{n}</option>
            ))}
          </select>
          <ChevronDown />
        </div>
        <button
          className="new"
          aria-label={ui('New app', '新建应用')}
          title={ui('New app', '新建应用')}
          disabled={busy}
          onClick={() => {
            if (canLeave()) create()
          }}
        >
          <Plus />
        </button>
      </div>
      <div className="row">
        <small className="local">
          <i /> {ui('Local', '本机运行')}
        </small>
        <Templates session={session} disabled={busy} canLeave={canLeave} />
        <button
          className="language"
          type="button"
          disabled={busy}
          aria-label={zh ? 'English' : '简体中文'}
          title={zh ? 'Switch to English' : '切换为简体中文'}
          onClick={toggleLanguage}
        >
          {zh ? 'EN' : '中文'}
        </button>
        <a
          className="launch"
          href={busy ? undefined : appURL(session.name)}
          aria-disabled={busy || undefined}
          target="_blank"
          rel="noreferrer"
        >
          {ui('Open app', '打开应用')} <ExternalLink />
        </a>
      </div>
    </header>
  )
}
