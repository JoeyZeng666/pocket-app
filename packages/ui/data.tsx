import { defineComponent, reactive, useStateField } from '@openuidev/react-lang'
import { Check } from 'lucide-react'
import { z } from 'zod'
import { Asset, LocalImage } from './assets.js'
import { Empty, Visualization } from './chart.js'
import { ui } from './locale.js'
import { optional, scalar } from './props.js'

export const Image = defineComponent({
  name: 'Image',
  description: 'Preview an asset or open a file.',
  props: z.object({ path: z.string(), alt: optional }),
  component: ({ props, bindSource }) => (
    <div {...bindSource?.()} className="pa-image">
      <Asset path={props.path} alt={props.alt ?? undefined} />
    </div>
  ),
})
export const Table = defineComponent({
  name: 'Table',
  description: 'Tabular results with ordered column keys.',
  props: z.object({
    rows: z.array(z.record(z.string(), z.unknown())),
    columns: z.array(z.string()).nullish(),
    empty: optional,
  }),
  component: ({ props, bindSource }) => {
    const first = props.rows?.[0]
    if (!first) return <Empty message={props.empty ?? ui('No rows yet', '暂无数据')} />
    const columns = props.columns ?? Object.keys(first)
    return (
      <div
        {...bindSource?.()}
        className="pa-table"
        tabIndex={0}
        role="region"
        aria-label={ui('Table results', '表格数据')}
      >
        <table>
          <thead>
            <tr>
              {columns.map(key => (
                <th key={key} scope="col">
                  {key}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {props.rows.map((row, i) => (
              <tr key={i}>
                {columns.map(key => (
                  <td key={key}>{String(row[key] ?? '')}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  },
})
export const Records = defineComponent({
  name: 'Records',
  description: 'Choose a record by ID. The selection retains its string or number type.',
  props: z.object({
    rows: z.array(
      z.object({
        id: scalar,
        title: z.string(),
        subtitle: optional,
        value: scalar.nullish(),
        image: optional,
        badge: optional,
      }),
    ),
    // reactive marks the schema in place. Keep display values unmarked.
    selected: reactive(scalar.clone()),
    empty: optional,
    layout: z.enum(['list', 'tiles']).nullish(),
  }),
  component: function RecordList({ props, bindSource }) {
    const selected = useStateField('selected', props.selected)
    if (!props.rows?.length) return <Empty message={props.empty ?? ui('No records yet', '还没有记录')} />
    const tiles = props.layout === 'tiles'
    return (
      <ul {...bindSource?.()} className={tiles ? 'pa-tiles' : 'pa-records'}>
        {props.rows.map(row => {
          const active = selected.value === row.id
          return (
            <li key={`${typeof row.id}-${row.id}`} className={active ? 'active' : undefined}>
              {!tiles && row.image && <Asset path={row.image} alt={row.title} />}
              <button type="button" aria-pressed={active} onClick={() => selected.setValue(row.id)}>
                {tiles && <LocalImage path={row.image} />}
                <span>
                  <strong>{row.title}</strong>
                  {row.subtitle && <small>{row.subtitle}</small>}
                </span>
                {row.badge && <span className="pa-badge">{row.badge}</span>}
                {row.value != null && <strong>{row.value}</strong>}
                {active && <Check aria-hidden />}
              </button>
            </li>
          )
        })}
      </ul>
    )
  },
})
export const Chart = defineComponent({
  name: 'Chart',
  description: 'Chart of numeric values grouped by label.',
  props: z.object({
    type: z.enum(['donut', 'bar', 'line']),
    rows: z.array(z.object({ label: z.string(), value: z.number() })),
    title: optional,
  }),
  component: ({ props }) => <Visualization {...props} />,
})
