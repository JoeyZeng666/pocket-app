import { useEffect, useRef, useState } from 'react'
import { Check, Copy, File, Paperclip, Trash2 } from 'lucide-react'
import { ui } from '../../ui/locale.js'
import { api, assetURL, upload, type Asset } from '../api.js'

export function AssetsView() {
  const [items, setItems] = useState<Asset[]>([])
  const [issue, setIssue] = useState('')
  const [copied, setCopied] = useState('')
  const refresh = () =>
    api<Asset[]>('assets')
      .then(setItems)
      .catch(e => setIssue(e.message))
  useEffect(() => {
    void refresh()
  }, [])
  const choose = useRef<HTMLInputElement>(null)
  const change = async (work: () => Promise<unknown>, reload = true) => {
    setIssue('')
    try {
      await work()
      if (reload) await refresh()
    } catch (e) {
      setIssue((e as Error).message)
    }
  }
  return (
    <div className="pane">
      <div className="row between">
        <h2>asset/</h2>
        <button className="solid" onClick={() => choose.current?.click()}>
          <Paperclip /> {ui('Add file', '添加文件')}
        </button>
      </div>
      <input
        aria-label={ui('Upload asset', '上传附件')}
        ref={choose}
        hidden
        type="file"
        onChange={e => {
          const file = e.target.files?.[0]
          if (file) void change(() => upload(file))
          e.target.value = ''
        }}
      />
      {issue && <p role="alert">{issue}</p>}
      {!items.length && <p>{ui('Attachments will appear here.', '上传的文件会显示在这里。')}</p>}
      <div className="asset-grid">
        {items.map(item => (
          <div key={item.path}>
            <a href={assetURL(item.path)} target="_blank" rel="noreferrer">
              {item.type.startsWith('image/') ? (
                <img src={assetURL(item.path)} alt={item.path} />
              ) : (
                <File />
              )}
            </a>
            <p title={item.path}>{item.path.slice(6)}</p>
            <div className="row between">
              <small>{(item.size / 1024).toFixed(1)} KB</small>
              <div className="row">
                <button
                  aria-label={ui('Copy asset path', '复制附件路径')}
                  title={ui('Copy path', '复制路径')}
                  onClick={() =>
                    void change(async () => {
                      await navigator.clipboard.writeText(item.path)
                      setCopied(item.path)
                    }, false)
                  }
                >
                  {copied === item.path ? <Check /> : <Copy />}
                </button>
                <button
                  aria-label={ui('Delete asset', '删除附件')}
                  title={ui('Delete file', '删除文件')}
                  onClick={() => {
                    if (
                      confirm(
                        ui(
                          'Move this file to local recovery storage? Existing records that use it will lose their attachment.',
                          '将该文件移到本地恢复目录？原来使用这个文件的记录将无法显示附件。',
                        ),
                      )
                    )
                      void change(() => api('remove', { name: item.path.slice(6) }))
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
