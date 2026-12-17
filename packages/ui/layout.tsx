import { defineComponent } from '@openuidev/react-lang'
import { z } from 'zod'
import { optional, scalar } from './props.js'

const children = z.array(z.unknown())
export const App = defineComponent({
  name: 'App',
  description: 'Top-level application surface.',
  props: z.object({ children, eyebrow: optional }),
  component: ({ props, renderNode, bindSource }) => (
    <div {...bindSource?.()} className="pa-app">
      {props.eyebrow && <div className="pa-eyebrow">{props.eyebrow}</div>}
      {renderNode(props.children)}
    </div>
  ),
})
export const Stack = defineComponent({
  name: 'Stack',
  description: 'Group content in a column or wrapping row.',
  props: z.object({ children, direction: z.enum(['column', 'row']).nullish() }),
  component: ({ props, renderNode, bindSource }) => (
    <div {...bindSource?.()} className={`pa-stack ${props.direction ?? 'column'}`}>
      {renderNode(props.children)}
    </div>
  ),
})
export const Grid = defineComponent({
  name: 'Grid',
  description: 'Responsive equal columns.',
  props: z.object({ children, columns: z.number().int().positive().nullish() }),
  component: ({ props, renderNode, bindSource }) => (
    <div
      {...bindSource?.()}
      className="pa-grid"
      style={{ gridTemplateColumns: `repeat(${props.columns ?? 2}, minmax(0, 1fr))` }}
    >
      {renderNode(props.children)}
    </div>
  ),
})
export const Card = defineComponent({
  name: 'Card',
  description: 'Surface with optional title and supporting text.',
  props: z.object({ children, title: optional, subtitle: optional }),
  component: ({ props, renderNode, bindSource }) => (
    <section {...bindSource?.()} className="pa-card">
      {(props.title || props.subtitle) && (
        <header>
          {props.title && <h2>{props.title}</h2>}
          {props.subtitle && <p className="muted">{props.subtitle}</p>}
        </header>
      )}
      {renderNode(props.children)}
    </section>
  ),
})
export const Text = defineComponent({
  name: 'Text',
  description: 'Plain text, heading, or status.',
  props: z.object({
    text: scalar,
    variant: z.enum(['body', 'muted', 'title', 'heading', 'danger', 'success']).nullish(),
  }),
  component: ({ props, bindSource }) => {
    const Tag = props.variant === 'title' ? 'h1' : props.variant === 'heading' ? 'h2' : 'p'
    return (
      <Tag {...bindSource?.()} className={props.variant ?? 'body'}>
        {props.text}
      </Tag>
    )
  },
})
export const Metric = defineComponent({
  name: 'Metric',
  description: 'Prominent value with a label and caption.',
  props: z.object({
    label: z.string(),
    value: scalar,
    caption: optional,
    tone: z.enum(['plain', 'accent', 'warm']).nullish(),
  }),
  component: ({ props, bindSource }) => (
    <div {...bindSource?.()} className={`pa-metric ${props.tone ?? 'plain'}`}>
      <span>{props.label}</span>
      <strong>{props.value}</strong>
      {props.caption && <small>{props.caption}</small>}
    </div>
  ),
})
export const Progress = defineComponent({
  name: 'Progress',
  description: 'Linear progress toward a maximum.',
  props: z.object({ value: z.number(), max: z.number(), label: optional }),
  component: ({ props, bindSource }) => {
    const percent = props.max > 0 ? Math.min(100, Math.max(0, (props.value / props.max) * 100)) : 0
    return (
      <label {...bindSource?.()} className="pa-progress">
        <span>
          {props.label}
          <strong>{Math.round(percent)}%</strong>
        </span>
        <progress value={percent} max="100" aria-label={props.label || 'Progress'} />
      </label>
    )
  },
})
