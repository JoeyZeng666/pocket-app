import { useEffect, useRef, useState, type ReactNode } from 'react'
import { FolderOpen, X } from 'lucide-react'
import { ui } from '../../ui/locale.js'
import { api, type Session } from '../api.js'
import { createApp, templateTitle } from './templates.js'

function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog ref={ref} className="dialog" aria-label={title} onCancel={close}>
      <div className="row between">
        <h2>{title}</h2>
        <button aria-label={ui('Close', '关闭')} onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  )
}
export function NewApp({ session, close }: { session: Session; close: () => void }) {
  const [template, setTemplate] = useState('blank')
  const [name, setName] = useState('')
  const [sampleData, setSampleData] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const add = async () => {
    setBusy(true)
    try {
      await createApp(name, template, sampleData)
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <Modal title={ui('Create app', '创建应用')} close={close}>
      <form
        onSubmit={e => {
          e.preventDefault()
          void add()
        }}
      >
        <label>
          {ui('Folder name', '文件夹名称')}
          <input
            required
            autoFocus
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder={ui('My new app', '我的应用')}
            maxLength={80}
          />
        </label>
        <label>
          {ui('Start from', '初始内容')}
          <select value={template} onChange={e => setTemplate(e.target.value)}>
            <option value="blank">{ui('Blank app', '空白应用')}</option>
            {session.examples.map(name => (
              <option key={name} value={name}>
                {templateTitle(name)}
              </option>
            ))}
          </select>
        </label>
        {template !== 'blank' && (
          <label className="sample-data">
            <input type="checkbox" checked={sampleData} onChange={e => setSampleData(e.target.checked)} />
            {ui('Include sample records and attachments', '带上示例记录和附件')}
          </label>
        )}
        <p className="path">
          <FolderOpen />
          {session.workspace}
        </p>
        {error && <p role="alert">{error}</p>}
        <button className="solid" disabled={!name.trim() || busy}>
          {ui('Create app', '创建应用')}
        </button>
      </form>
    </Modal>
  )
}

export function Setup({
  session,
  close,
  update,
}: {
  session: Session
  close: () => void
  update: (value: Session) => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const apply = async (data: unknown) => {
    setError('')
    setBusy(true)
    try {
      await api('provider', data)
      update(await api<Session>('session'))
      close()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  if (session.assistant)
    return (
      <Modal title={session.assistant.name} close={close}>
        <p>{session.assistant.greeting}</p>
      </Modal>
    )
  return (
    <Modal title={ui('Set up Pi', '配置 Pi')} close={close}>
      {session.configured ? (
        <>
          <p>
            {ui('Using', '正在使用')} <strong>{session.model || 'Pi'}</strong>.{' '}
            {session.fixed
              ? ui('The server manages this connection.', '此连接由服务端管理。')
              : ui(
                  'The key stays in memory for this Studio session.',
                  '密钥仅在本次工作台会话的内存中保存。',
                )}
          </p>
          {!session.fixed && (
            <button className="chip" disabled={busy} onClick={() => void apply({ clear: true })}>
              {ui('Disconnect', '断开连接')}
            </button>
          )}
        </>
      ) : (
        <form
          autoComplete="off"
          onSubmit={e => {
            e.preventDefault()
            const form = e.currentTarget
            const data = new FormData(form)
            const key = form.elements.namedItem('apiKey') as HTMLInputElement
            key.value = ''
            void apply(Object.fromEntries(data))
          }}
        >
          <p>
            {ui(
              'Connect an OpenAI-compatible Chat Completions endpoint. Use a provider you trust.',
              '请使用可信的服务商，接口需兼容 OpenAI Chat Completions。',
            )}
          </p>
          <label>
            {ui('API base URL', 'API 基础地址')}
            <input
              name="baseUrl"
              type="url"
              required
              defaultValue="https://api.openai.com/v1"
              maxLength={2048}
            />
          </label>
          <label>
            {ui('Model', '模型')}
            <input
              name="model"
              required
              defaultValue={session.model}
              placeholder={ui('Your model ID', '填写模型 ID')}
              maxLength={200}
            />
          </label>
          <label>
            {ui('API key', 'API 密钥')}
            <input name="apiKey" required type="password" autoComplete="off" maxLength={8192} />
          </label>
          <small>
            {ui(
              'This local server keeps the key in memory until you disconnect or stop Studio. All apps in the session share this connection.',
              '本地服务只在内存中保存密钥，直到你断开连接或关闭服务。本次会话中的所有应用共用该连接。',
            )}
          </small>
          <button className="solid" disabled={busy}>
            {ui('Use for this session', '本次会话使用')}
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      <small>
        {ui(
          'Pi sends your prompt, app.oui and table definitions to this provider. Database rows and attachments stay local.',
          'Pi 会向模型服务发送你的需求、app.oui 和表定义。数据库记录和附件留在本机。',
        )}
      </small>
      <details>
        <summary>{ui('Configure on the server', '通过服务端环境变量配置')}</summary>
        <pre>{'OPENAI_BASE_URL=https://…/v1\nOPENAI_API_KEY=…\nOPENAI_MODEL=…'}</pre>
      </details>
    </Modal>
  )
}

export function Guide({ session, close }: { session: Session; close: () => void }) {
  return (
    <Modal title={ui('Build with any agent', '使用其他 Agent 开发')} close={close}>
      <p>
        {ui(
          'From the PocketApp directory, install the skill in your coding project. Replace codex with claude for Claude Code.',
          '在 PocketApp 目录执行以下命令，将 Skill 安装到你的项目里。Claude Code 用户将 codex 换成 claude。',
        )}
      </p>
      <pre>node dist/cli/main.js skill codex &lt;project-dir&gt;</pre>
      <p>
        {ui(
          'Give your agent the folder below. Ask it to inspect the schema, edit app.oui and check the result.',
          '把下面的文件夹路径交给 Agent。让它先检查表结构，再修改 app.oui 并验证结果。',
        )}
      </p>
      <p className="path">
        <FolderOpen />
        {session.folder}
      </p>
      <pre>node dist/cli/main.js check "{session.folder}" --json</pre>
      <details>
        <summary>{ui('Connect a local script', '把本地脚本接到按钮')}</summary>
        <p>
          {ui(
            'Ask your agent to test a trusted Node.js or Python entry in Scripts/ first. It reads one JSON object on stdin and returns one on stdout. Review the entry and its dependencies before running it.',
            '让 Agent 先在 Scripts/ 里用 Node.js 或 Python 跑通脚本。标准输入和输出各传一个 JSON 对象。运行前请检查脚本和它的依赖。',
          )}
        </p>
        <pre>
          {
            'tool = Mutation("Scripts/label.mjs", {title:$title})\nrun = Button("Run", Action([@Run(tool)]))'
          }
        </pre>
      </details>
      <small>
        {ui(
          'The preview reloads when app.oui changes. You can also edit the Source tab directly.',
          '当 app.oui 变化时，预览会自动刷新。你也可以在源码标签页中编辑。',
        )}
      </small>
    </Modal>
  )
}
