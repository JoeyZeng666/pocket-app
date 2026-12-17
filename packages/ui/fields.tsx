import { useContext, useRef, useState } from 'react'
import {
  action,
  defineComponent,
  reactive,
  useIsStreaming,
  useStateField,
  useTriggerAction,
  type ActionPlan,
} from '@openuidev/react-lang'
import { ChevronDown, LoaderCircle } from 'lucide-react'
import { z } from 'zod'
import { AssetContext, Uploader } from './assets.js'
import { ui } from './locale.js'
import { optional } from './props.js'

export const Button = defineComponent({
  name: 'Button',
  description: 'Trigger an Action plan.',
  props: z.object({
    label: z.string(),
    action: action(),
    variant: z.enum(['primary', 'secondary', 'danger', 'ghost']).nullish(),
  }),
  component: function ActionButton({ props, bindSource }) {
    const trigger = useTriggerAction()
    const streaming = useIsStreaming()
    const { uploading } = useContext(AssetContext)
    const plan = props.action as ActionPlan | typeof props.action
    const writes =
      plan && 'steps' in plan && plan.steps.some(step => step.type === 'run' && step.refType === 'mutation')
    const lock = useRef(false)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    async function run() {
      if (lock.current) return
      // The renderer can return void, even when the action starts a write.
      const release = writes ? new Promise<void>(resolve => setTimeout(resolve, 375)) : undefined
      lock.current = true
      setBusy(true)
      setError('')
      try {
        await trigger(props.label, undefined, props.action)
      } catch (e) {
        setError(e instanceof Error ? e.message : ui('Action failed. Try again.', '执行失败，请重试。'))
      } finally {
        if (release) await release
        setBusy(false)
        lock.current = false
      }
    }
    return (
      <div {...bindSource?.()} className="pa-action">
        <button
          type="button"
          className={`pa-button ${props.variant ?? 'primary'}`}
          disabled={streaming || busy || !props.action || (uploading && writes)}
          aria-busy={busy}
          onClick={run}
        >
          {busy && <LoaderCircle className="pa-spinner" />}
          {props.label}
        </button>
        {error && <small role="alert">{error}</small>}
      </div>
    )
  },
})
export const Input = defineComponent({
  name: 'Input',
  description: 'Input bound to a string variable, including numeric and date fields.',
  props: z.object({
    label: z.string(),
    value: reactive(z.string()),
    type: z
      .enum(['text', 'number', 'date', 'time', 'month', 'search', 'email', 'password', 'textarea'])
      .nullish(),
    placeholder: optional,
  }),
  component: function Field({ props, bindSource }) {
    const field = useStateField(props.label, props.value)
    return (
      <label {...bindSource?.()} className="pa-field">
        {props.label}
        {props.type === 'textarea' ? (
          <textarea
            rows={4}
            placeholder={props.placeholder ?? undefined}
            value={field.value ?? ''}
            onChange={e => field.setValue(e.target.value)}
          />
        ) : (
          <input
            type={props.type ?? 'text'}
            step={props.type === 'number' ? 'any' : undefined}
            placeholder={props.placeholder ?? undefined}
            value={field.value ?? ''}
            onChange={e => field.setValue(e.target.value)}
          />
        )}
      </label>
    )
  },
})
export const Select = defineComponent({
  name: 'Select',
  description: 'Choose a string option.',
  props: z.object({ label: z.string(), value: reactive(z.string()), options: z.array(z.string()) }),
  component: function Choice({ props, bindSource }) {
    const field = useStateField(props.label, props.value)
    const options = props.options ?? []
    return (
      <label {...bindSource?.()} className="pa-field">
        {props.label}
        <span className="pa-select">
          <select
            aria-label={props.label}
            value={field.value ?? ''}
            onChange={e => field.setValue(e.target.value)}
          >
            {!options.includes(field.value) && (
              <option value="" disabled>
                {ui('Choose…', '请选择…')}
              </option>
            )}
            {options.map(option => (
              <option key={option}>{option}</option>
            ))}
          </select>
          <ChevronDown aria-hidden />
        </span>
      </label>
    )
  },
})
export const Upload = defineComponent({
  name: 'Upload',
  description: 'Upload an image, PDF or text file and bind its asset path.',
  props: z.object({
    label: z.string(),
    value: reactive(z.string()),
    kind: z.enum(['photo', 'file']).nullish(),
  }),
  component: function FilePicker({ props }) {
    const field = useStateField(props.label, props.value)
    return (
      <Uploader
        label={props.label}
        value={field.value}
        setValue={field.setValue}
        photosOnly={props.kind === 'photo'}
      />
    )
  },
})
