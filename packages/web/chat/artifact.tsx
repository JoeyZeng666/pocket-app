import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { ui } from '../../ui/locale.js'
import { label, type Step } from './run.js'
import { useFollow } from './useFollow.js'

export function Artifact({
  step,
  active,
}: {
  step: Extract<Step, { type: 'preview' | 'schema' }>
  active: boolean
}) {
  const [open, setOpen] = useState(false)
  const scroll = useFollow<HTMLPreElement>(step.text, open, active)
  const content = step.text.trimEnd().split('\n')
  const lines = content.length
  return (
    <>
      <button type="button" className="artifact" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{label(step)}</span>
        <small>
          {lines}
          {ui(lines === 1 ? ' line' : ' lines', ' 行')}
        </small>
        <ChevronDown />
      </button>
      {open ? (
        <pre {...scroll} tabIndex={0} aria-label={label(step)}>
          {step.text}
        </pre>
      ) : (
        active && (
          <div className="code-tail" aria-hidden="true">
            {content.slice(-2).join('\n')}
          </div>
        )
      )}
    </>
  )
}
