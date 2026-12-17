import {
  LayoutDashboard,
  Code2,
  Database,
  ImageIcon,
  FileCode2,
  PanelLeft,
  Monitor,
  Smartphone,
  RefreshCw,
} from 'lucide-react'
import { ui } from '../../ui/locale.js'

const views = [
  ['Preview', '预览', LayoutDashboard],
  ['Source', '源码', Code2],
  ['Database', '数据库', Database],
  ['Assets', '附件', ImageIcon],
  ['Scripts', '脚本', FileCode2],
] as const
export type View = (typeof views)[number][0]

export function Navigation({
  sidebar,
  show,
  view,
  select,
  busy,
  phone,
  togglePhone,
  reload,
}: {
  sidebar: boolean
  show: () => void
  view: View
  select: (view: View) => void
  busy: boolean
  phone: boolean
  togglePhone: () => void
  reload: () => void
}) {
  return (
    <nav className="row between">
      <div className="row">
        {!sidebar && (
          <button
            aria-label={ui('Show assistant', '展开助手')}
            title={ui('Show assistant', '展开助手')}
            onClick={show}
          >
            <PanelLeft />
          </button>
        )}
        {views.map(([label, translated, Icon]) => (
          <button
            key={label}
            aria-label={ui(label, translated)}
            title={ui(label, translated)}
            aria-pressed={view === label}
            disabled={busy}
            onClick={() => select(label)}
          >
            <Icon />
            <span>{ui(label, translated)}</span>
          </button>
        ))}
      </div>
      {view === 'Preview' && (
        <div className="row controls">
          <button
            aria-label={ui('Toggle phone preview', '切换手机预览')}
            title={ui('Toggle phone preview', '切换手机预览')}
            aria-pressed={phone}
            onClick={togglePhone}
          >
            {phone ? <Monitor /> : <Smartphone />}
          </button>
          <button
            aria-label={ui('Refresh', '刷新')}
            disabled={busy}
            title={ui('Refresh', '刷新')}
            onClick={reload}
          >
            <RefreshCw />
          </button>
        </div>
      )}
    </nav>
  )
}
