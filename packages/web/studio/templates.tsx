import { useId, useRef, useState } from 'react'
import {
  ArrowUpRight,
  BookOpenText,
  Check,
  ChevronDown,
  ContactRound,
  Crop,
  Images,
  LayoutGrid,
  ListChecks,
  LoaderCircle,
  Package,
  TrainFront,
  WalletCards,
  type LucideIcon,
} from 'lucide-react'
import { chineseUI, ui, withLanguage } from '../../ui/locale.js'
import { api, type Session } from '../api.js'
import './templates.css'

type Template = Session['examples'][number]
type Entry = {
  name: [string, string]
  description: [string, string]
  icon: LucideIcon
  color: string
}

const catalog: Record<Template, Entry> = {
  travel: {
    name: ['Travel prints', '旅行冲印社'],
    description: ['Photos, costs and printed posters', '行程、花费与旅行海报'],
    icon: TrainFront,
    color: '#00776d',
  },
  expense: {
    name: ['Receipt book', '票据记账本'],
    description: ['Track spending and budgets', '拍票据、查支出、设预算'],
    icon: WalletCards,
    color: '#ac641a',
  },
  photo: {
    name: ['Photo studio', '照片工作室'],
    description: ['Crop and compress photos', '按比例裁剪并压缩照片'],
    icon: Crop,
    color: '#7955aa',
  },
  todo: {
    name: ['Tasks', '任务清单'],
    description: ['Plan and finish tasks', '记录待办，追踪完成进度'],
    icon: ListChecks,
    color: '#316ab0',
  },
  inventory: {
    name: ['Inventory', '库存台账'],
    description: ['Stock moves and low levels', '出入库与补货提醒'],
    icon: Package,
    color: '#a64c38',
  },
  clients: {
    name: ['Contacts', '客户跟进'],
    description: ['Deals and follow-up notes', '跟进商机，记录沟通进展'],
    icon: ContactRound,
    color: '#147b83',
  },
  notes: {
    name: ['Notes', '随手笔记'],
    description: ['Pin, search and attach files', '附件、置顶与全文搜索'],
    icon: BookOpenText,
    color: '#916327',
  },
  gallery: {
    name: ['Gallery', '个人相册'],
    description: ['Keep an album on disk', '收藏照片，随时回看'],
    icon: Images,
    color: '#a14f72',
  },
}

export const templateTitle = (id: Template) => ui(...catalog[id].name)

export async function createApp(name: string, template: string, sampleData = true) {
  const result = await api<{ name: string }>('create', {
    name,
    template,
    sampleData,
    locale: chineseUI ? 'zh' : 'en',
  })
  openApp(result.name)
}
export function openApp(name: string) {
  location.assign(withLanguage('/?app=' + encodeURIComponent(name)))
}

export function Templates({
  session,
  disabled,
  canLeave,
}: {
  session: Session
  disabled: boolean
  canLeave: () => boolean
}) {
  const id = useId()
  const popover = useRef<HTMLDivElement>(null)
  const [opening, setOpening] = useState<Template>()
  const [error, setError] = useState('')
  const label = ui('Templates', '模板')
  async function choose(template: Template, name: string) {
    if (opening || disabled) return
    if (session.name === name) {
      popover.current?.hidePopover()
      return
    }
    if (!canLeave()) return
    setError('')
    setOpening(template)
    try {
      if (session.apps.includes(name)) openApp(name)
      else await createApp(name, template)
    } catch (e) {
      setError((e as Error).message)
      setOpening(undefined)
    }
  }
  return (
    <>
      <button
        aria-label={label}
        popoverTarget={id}
        className="templates-trigger"
        disabled={disabled || !!opening}
      >
        <LayoutGrid />
        {label}
        <ChevronDown />
      </button>
      <div className="templates" ref={popover} id={id} popover="auto" aria-label={label} role="group">
        <h2>{ui('App templates', '应用模板')}</h2>
        <p>
          {ui(
            'Opens a local copy. Come back anytime to resume.',
            '首次打开会创建本地副本，切回来时保留你的修改。',
          )}
        </p>
        <div className="template-grid">
          {session.examples.map(key => {
            const { icon: Icon, color, description } = catalog[key]
            const title = templateTitle(key)
            const name = ui('Sample · ', '示例 · ') + title
            const active = session.name === name
            return (
              <button
                type="button"
                key={key}
                aria-label={title}
                aria-current={active || undefined}
                disabled={disabled || !!opening}
                onClick={() => void choose(key, name)}
              >
                <i style={{ color }}>
                  <Icon />
                </i>
                <span>
                  <strong>{title}</strong>
                  <small>{ui(...description)}</small>
                </span>
                {opening === key ? (
                  <LoaderCircle />
                ) : active ? (
                  <Check />
                ) : session.apps.includes(name) ? (
                  <ArrowUpRight />
                ) : null}
              </button>
            )
          })}
        </div>
        {error && <p role="alert">{error}</p>}
        <small>
          {ui('Use + for a new copy with its own name.', '想要另一份？点左上角 + 新建并命名。')}
        </small>
      </div>
    </>
  )
}
