import { useEffect, useState } from 'react'
import { Check, Copy, FileCode2, RefreshCw } from 'lucide-react'
import { ui } from '../../ui/locale.js'
import { api, type Current } from '../api.js'
import './scripts.css'

type Script = { source: string; digest: string }
type Bindings = Current['scripts']

function ScriptSource({ file, bindings }: { file: string; bindings: Bindings }) {
  const [code, setCode] = useState<Script>()
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    void api<Script>('script', { file }, controller.signal)
      .then(setCode)
      .catch(e => {
        if (!controller.signal.aborted) setError(e.message)
      })
    return () => controller.abort()
  }, [file])
  if (!code) return error ? <p role="alert">{error}</p> : <div className="loading" />
  const count = code.source.replace(/\n$/, '').split('\n').length
  return (
    <>
      <div className="script-meta row between wrap">
        <div className="row wrap">
          <b>{file.endsWith('.py') ? 'Python' : 'Node.js'}</b>
          <small>
            {count} {ui('lines', '行')}
          </small>
          <small title={'SHA-256 ' + code.digest}>{code.digest.slice(0, 10)}</small>
          <small>{ui('Read only', '只读')}</small>
        </div>
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(code.source)
              setCopied(true)
              setError('')
            } catch {
              setError(ui('Select the code to copy it manually.', '请选中代码手动复制。'))
            }
          }}
        >
          {copied ? <Check /> : <Copy />}
          {copied ? ui('Copied', '已复制') : ui('Copy code', '复制代码')}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <pre className="script-source" tabIndex={0} aria-label={file}>
        <span aria-hidden="true">{Array.from({ length: count }, (_, i) => i + 1).join('\n')}</span>
        <code>{code.source}</code>
      </pre>
      <div className="script-bindings">
        {bindings.map(({ id, params }) => (
          <div className="row wrap" key={id}>
            <code>@Run({id})</code>
            <small>{ui('Inputs', '入参')}</small>
            <code>{'{ ' + params.join(', ') + ' }'}</code>
          </div>
        ))}
        {!bindings.length && (
          <p>{ui('No saved action uses this entry yet.', '已保存的界面还没有绑定这个脚本。')}</p>
        )}
      </div>
    </>
  )
}

export function ScriptsView({ bindings }: { bindings: Bindings }) {
  const [files, setFiles] = useState<string[]>()
  const [file, setFile] = useState('')
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setFiles(undefined)
    setError('')
    void api<string[]>('scripts', undefined, controller.signal)
      .then(items => {
        setFiles(items)
        setFile(previous => (items.includes(previous) ? previous : (items[0] ?? '')))
      })
      .catch(e => {
        if (!controller.signal.aborted) setError(e.message)
      })
    return () => controller.abort()
  }, [version])
  return (
    <div className="pane scripts">
      <div className="row between">
        <div className="row script-picker">
          <FileCode2 />
          {files?.length ? (
            <select
              aria-label={ui('Script file', '脚本文件')}
              value={file}
              onChange={e => setFile(e.target.value)}
            >
              {files.map(name => (
                <option key={name}>{name}</option>
              ))}
            </select>
          ) : (
            <h2>Scripts/</h2>
          )}
        </div>
        <button
          title={ui('Refresh scripts', '刷新脚本')}
          aria-label={ui('Refresh scripts', '刷新脚本')}
          onClick={() => setVersion(n => n + 1)}
        >
          <RefreshCw />
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {files &&
        (file ? (
          <ScriptSource key={file} file={file} bindings={bindings.filter(b => b.file === file)} />
        ) : (
          <>
            <h3>{ui('This app has no local scripts yet.', '这个应用还没有本地脚本。')}</h3>
            <p>
              {ui(
                'Let your agent test a .py, .mjs, .js or .cjs file in Scripts/ and bind it to a button in app.oui.',
                '让 Agent 在 Scripts/ 中写好并测试 .py、.mjs、.js 或 .cjs 脚本，再在 app.oui 中绑定按钮。',
              )}
            </p>
            <pre>
              {
                'tool = Mutation("Scripts/label.mjs", {title:$title})\nrun = Button("Run", Action([@Run(tool)]))'
              }
            </pre>
            <p>
              {ui(
                'Try the travel or photo template to inspect a working example.',
                '可从右上角切到旅行冲印社或照片工作室，查看完整示例。',
              )}
            </p>
          </>
        ))}
    </div>
  )
}
