import { useEffect, useState, useRef } from 'react'
import { Database, Play } from 'lucide-react'
import { ui } from '../../ui/locale.js'
import { api, type Schema, type Rows } from '../api.js'

export function DatabaseView() {
  const [schema, setSchema] = useState<Schema>([])
  const [sql, setSql] = useState('')
  const [rows, setRows] = useState<Rows['rows']>([])
  const [issue, setIssue] = useState('')
  const sequence = useRef(0)
  const run = async (query: string) => {
    const request = ++sequence.current
    setIssue('')
    try {
      const result = await api<Rows>('read', { sql: query })
      if (request === sequence.current) setRows(result.rows)
    } catch (e) {
      if (request !== sequence.current) return
      setIssue((e as Error).message)
      setRows([])
    }
  }
  const table = (name: string) => {
    const query = 'SELECT * FROM "' + name.replaceAll('"', '""') + '" LIMIT 100'
    setSql(query)
    void run(query)
  }
  useEffect(() => {
    void api<Schema>('schema')
      .then(data => {
        setSchema(data)
        if (!sequence.current && data[0]) table(data[0].name)
      })
      .catch(e => setIssue(e.message))
  }, [])
  const fields = Object.keys(rows[0] || {})
  return (
    <div className="pane data-pane">
      <div className="row between">
        <h2>app.sqlite</h2>
        <small>{ui('Read only', '只读')}</small>
      </div>
      <div className="row wrap">
        {schema.map(t => (
          <button className="chip" key={t.name} onClick={() => table(t.name)}>
            <Database />
            {t.name}
          </button>
        ))}
        {!schema.length && <span>{ui('No tables yet', '还没有数据表')}</span>}
      </div>
      <details>
        <summary>{ui('Tables and views', '表与视图定义')}</summary>
        <pre>{schema.map(t => t.sql).join(';\n')}</pre>
      </details>
      <textarea
        aria-label={ui('SQL query', 'SQL 查询')}
        spellCheck={false}
        value={sql}
        onChange={e => {
          sequence.current++
          setSql(e.target.value)
        }}
      />
      <div className="row between">
        <small>
          {rows.length} {ui('rows', '行')}
        </small>
        <button className="solid" disabled={!sql.trim()} onClick={() => void run(sql)}>
          <Play /> {ui('Run query', '运行查询')}
        </button>
      </div>
      {issue && <p role="alert">{issue}</p>}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {fields.map(f => (
                <th key={f}>{f}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {fields.map(f => (
                  <td key={f}>{String(row[f])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
