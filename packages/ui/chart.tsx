import { ui } from './locale.js'
import { useState, type CSSProperties } from 'react'
import { ChartNoAxesColumn, ChevronLeft, ChevronRight, Inbox } from 'lucide-react'

export function Empty({ message }: { message?: string | null }) {
  return (
    <div className="pa-empty">
      {message ? <Inbox /> : <ChartNoAxesColumn />}
      {message || ui('No data yet', '暂无数据')}
    </div>
  )
}

type Point = { label: string; value: number }
const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })
const decimal = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })
const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 })
const color = (i: number) => (i < 6 ? `var(--pa-series-${i})` : `hsl(${(i * 137) % 360} 52% 57%)`)

function Donut({ data }: { data: Point[] }) {
  const total = data.reduce((sum, p) => sum + p.value, 0)
  const numbers = data.some(p => !Number.isInteger(p.value)) ? decimal : format
  const formatted = numbers.format(total)
  let offset = 0
  return (
    <div className="pa-donut">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle cx="60" cy="60" r="49" fill="none" stroke="var(--pa-soft)" strokeWidth="16" />
        {total > 0 &&
          data.map(({ value }, i) => {
            const share = (value / total) * 100
            const start = offset
            offset += share
            const gap = share === 100 ? 0 : Math.min(share / 4, 0.8)
            return (
              <circle
                key={i}
                transform="rotate(-90 60 60)"
                cx="60"
                cy="60"
                r="49"
                pathLength="100"
                fill="none"
                stroke={color(i)}
                strokeWidth="16"
                strokeDasharray={`${share - gap} 100`}
                strokeDashoffset={-start}
              />
            )
          })}
        <text x="60" y="58" textAnchor="middle" fontSize={formatted.length > 7 ? 13 : 15} fontWeight="650">
          {formatted.length > 9 ? compact.format(total) : formatted}
        </text>
        <text x="60" y="73" textAnchor="middle" fontSize="9" fill="var(--pa-muted)">
          {ui('Total', '总计')}
        </text>
      </svg>
      <ul aria-label={ui('Total ', '总计 ') + formatted}>
        {data.map(({ label, value }, i) => (
          <li key={i}>
            <i style={{ background: color(i) }} />
            <span>{label}</span>
            <small>
              {value > 0 && value / total < 0.001 ? '<0.1%' : percent.format(total ? value / total : 0)}
            </small>
            <strong>{numbers.format(value)}</strong>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Plot({ data, line, title }: { data: Point[]; line: boolean; title: string }) {
  const [selection, select] = useState<number>()
  const dense = data.length > 7
  const numbers = data.some(p => !Number.isInteger(p.value)) ? decimal : format
  const low = data.reduce((acc, p) => Math.min(acc, p.value), Infinity)
  const high = data.reduce((acc, p) => Math.max(acc, p.value), -Infinity)
  const current = Math.min(
    selection ?? (line ? data.length - 1 : data.findIndex(p => p.value === high)),
    data.length - 1,
  )
  const point = data[current]
  if (!point) return <Empty />
  const readout = `${point.label} · ${numbers.format(point.value)}`
  const min = line && high > low ? low : Math.min(0, low)
  const max = line && high > low ? high : Math.max(0, high)
  const y = (v: number) => 126 - ((v - min) / (max - min || 1)) * 112
  const baseline = y(Math.min(max, Math.max(min, 0)))
  const width = 320 / data.length
  const x = (i: number) => width * (i + 0.5)
  const points = data.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')
  return (
    <div
      className={`pa-plot${dense ? ' dense' : ''}`}
      style={{ '--pa-chart-width': dense ? '0px' : `${68 * data.length}px` } as CSSProperties}
      tabIndex={dense ? undefined : 0}
      role="region"
      aria-label={title}
    >
      <div className="pa-graph">
        <svg aria-hidden="true" viewBox="0 0 320 140" preserveAspectRatio="none">
          {[14, 42, 70, 98, 126].map(v => (
            <path key={v} d={`M0 ${v}h320`} stroke="var(--pa-border)" strokeDasharray="3 4" />
          ))}
          <path d={`M0 ${baseline}h320`} stroke="var(--pa-border)" />
          {line && (
            <>
              <polygon
                points={`${x(0)},${baseline} ${points} ${x(data.length - 1)},${baseline}`}
                opacity=".09"
              />
              <polyline
                points={points}
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </>
          )}
          {data.map(({ label, value }, i) => (
            <g key={i}>
              <title>
                {label} · {numbers.format(value)}
              </title>
              {line ? (
                <ellipse
                  cx={x(i)}
                  cy={y(value)}
                  rx={dense ? 1.45 : 2.5}
                  ry={dense ? 2 : 3}
                  stroke="var(--pa-paper)"
                />
              ) : (
                <rect
                  x={x(i) - width * 0.29}
                  width={width * 0.58}
                  y={Math.min(y(value), y(0))}
                  height={Math.abs(y(value) - y(0))}
                  rx="2"
                  fill={value < 0 ? color(1) : color(0)}
                />
              )}
            </g>
          ))}
          {dense && (
            <g stroke="currentColor">
              <path d={`M${x(current)} 5v130`} strokeDasharray="3 3" />
              <ellipse
                cx={x(current)}
                cy={y(point.value)}
                rx="3.5"
                ry="5"
                stroke="var(--pa-paper)"
                strokeWidth="2"
              />
            </g>
          )}
        </svg>
        {dense && (
          <input
            type="range"
            min={0}
            max={data.length - 1}
            value={current}
            aria-label={title + ui(' data point', '数据点')}
            aria-valuetext={readout}
            onChange={event => select(event.target.valueAsNumber)}
          />
        )}
      </div>
      {dense ? (
        <>
          <div className="pa-ticks" aria-hidden="true">
            {[0, Math.floor(data.length / 2), data.length - 1].map(i => (
              <span key={i}>{data[i]?.label}</span>
            ))}
          </div>
          <div className="pa-readout">
            <button
              type="button"
              aria-label={ui('Previous data point', '上一个数据点')}
              disabled={!current}
              onClick={() => select(current - 1)}
            >
              <ChevronLeft />
            </button>
            <output>{readout}</output>
            <button
              type="button"
              aria-label={ui('Next data point', '下一个数据点')}
              disabled={current === data.length - 1}
              onClick={() => select(current + 1)}
            >
              <ChevronRight />
            </button>
          </div>
        </>
      ) : (
        <div className="pa-values">
          {data.map(({ label, value }, i) => (
            <span key={i}>
              <strong>{numbers.format(value)}</strong>
              {label}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

export function Visualization({
  type,
  rows,
  title,
}: {
  type: 'bar' | 'line' | 'donut'
  rows: Point[]
  title?: string | null
}) {
  const data = (rows ?? []).filter(
    row => row && Number.isFinite(row.value) && (type !== 'donut' || row.value >= 0),
  )
  return (
    <figure className="pa-chart">
      {title && <figcaption>{title}</figcaption>}
      {!data.length ? (
        <Empty />
      ) : type === 'donut' ? (
        <Donut data={data} />
      ) : (
        <Plot
          data={data}
          line={type === 'line'}
          title={title || (type === 'line' ? ui('Line chart', '折线图') : ui('Bar chart', '柱状图'))}
        />
      )}
    </figure>
  )
}
