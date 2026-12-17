import { ChevronDown, ExternalLink, FolderOpen, Plus } from 'lucide-react'
import { ui, withLanguage } from '../../ui/locale.js'
import { appURL, type Session } from '../api.js'
import { Logo } from './brand.js'
import { openApp } from './templates.js'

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
  const home = !session.name
  const open = ui('Open app', '打开应用')
  const add = ui('New app', '新建应用')
  const brand = (
    <>
      <Logo />
      <span>PocketApp</span>
    </>
  )
  const switcher = (
    <div className={'switcher' + (home ? ' library' : '')}>
      {home && (
        <>
          <FolderOpen />
          <span>{open}</span>
        </>
      )}
      <select
        aria-label={open}
        value={session.name}
        disabled={busy}
        onChange={e => {
          if (e.target.value && canLeave()) openApp(e.target.value)
        }}
      >
        {home && (
          <option value="" disabled>
            {open}
          </option>
        )}
        {session.apps.map(n => (
          <option key={n}>{n}</option>
        ))}
      </select>
      <ChevronDown />
    </div>
  )
  const newApp = (
    <button
      className="new"
      aria-label={add}
      title={add}
      disabled={busy}
      onClick={() => {
        if (canLeave()) create()
      }}
    >
      <Plus />
      {home && <span>{add}</span>}
    </button>
  )
  return (
    <header className="mast row between">
      <div className="row">
        {home ? (
          <div className="brand">{brand}</div>
        ) : (
          <button
            className="brand"
            aria-label={ui('Home', '回到首页')}
            disabled={busy}
            onClick={() => {
              if (canLeave()) location.assign(withLanguage('/?home=1'))
            }}
          >
            {brand}
          </button>
        )}
        {!home && (
          <>
            <span className="separator">/</span>
            {switcher}
            {newApp}
          </>
        )}
      </div>
      <div className="row">
        {home ? (
          <>
            {session.apps.length > 0 && switcher}
            {newApp}
          </>
        ) : (
          <small className="local">
            <i /> {ui('Local', '本机运行')}
          </small>
        )}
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
        {!home && (
          <a
            className="launch"
            href={busy ? undefined : appURL(session.name)}
            aria-disabled={busy || undefined}
            target="_blank"
            rel="noreferrer"
          >
            {open} <ExternalLink />
          </a>
        )}
      </div>
    </header>
  )
}
