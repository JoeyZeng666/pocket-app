import { ui } from '../../ui/locale.js'
import type { SourceState } from './useSource.js'

export function Editor({ state }: { state: SourceState }) {
  const { app, changed, busy, edit, save, saved, source, conflict } = state
  if (!app) return null
  const scripts = app.scripts.length
  return (
    <section className="pane editor">
      <div className="row between">
        <h2>app.oui</h2>
        <div className="row">
          {changed && <button onClick={() => edit(app.source)}>{ui('Discard', '放弃修改')}</button>}
          <button className="solid" onClick={() => void save()} disabled={busy || !changed || conflict}>
            {saved && !changed ? ui('Saved', '已保存') : ui('Check & save', '校验并保存')}
          </button>
        </div>
      </div>
      {conflict && (
        <p role="alert">
          {ui(
            'The file changed on disk. Copy your draft before choosing Discard to load the latest version.',
            '文件已被其他工具修改。请先复制自己的草稿，再点“放弃修改”载入最新版本。',
          )}
        </p>
      )}
      <textarea
        readOnly={busy}
        spellCheck={false}
        aria-label={ui('Source code', '源码编辑器')}
        value={source}
        onChange={e => edit(e.target.value)}
        onKeyDown={e => {
          if ((e.ctrlKey || e.metaKey) && e.key === 's') {
            e.preventDefault()
            void save()
          }
        }}
      />
      <small>
        {source.split('\n').length} {ui('lines ·', '行 ·')} {app.statements.length}{' '}
        {ui('SQL statements', '条 SQL')}
        {scripts > 0 && (
          <>
            {' '}
            · {scripts} {ui(scripts === 1 ? 'script' : 'scripts', '个脚本')}
          </>
        )}
      </small>
    </section>
  )
}
