import { useEffect, useRef, useState } from 'react'
import { generate } from '../api.js'
import { advance, type Run } from './run.js'
import type { SourceState } from '../studio/useSource.js'

export function useGeneration() {
  const [runs, setRuns] = useState<Run[]>([])
  const controller = useRef<AbortController | null>(null)
  const latest = runs.at(-1)
  const running = !!latest && !latest.result
  const stop = () => controller.current?.abort()
  useEffect(
    () => () => {
      controller.current?.abort()
      controller.current = null
    },
    [],
  )
  async function start(
    prompt: string,
    revision: string,
    { post, refresh }: Pick<SourceState, 'post' | 'refresh'>,
    example?: string,
  ) {
    if (controller.current) return
    const control = (controller.current = new AbortController())
    let run: Run = { prompt, example, started: performance.now(), steps: [] }
    const show = () => setRuns([...runs, run])
    show()
    let scheduled = 0
    let preview: string | undefined
    function flush() {
      scheduled = 0
      if (control.signal.aborted) return
      show()
      if (preview !== undefined) {
        post('draft', preview)
        preview = undefined
      }
    }
    try {
      await generate(
        prompt,
        revision,
        event => {
          if (control.signal.aborted) return
          run = advance(run, event)
          if (event.type === 'schema' || event.type === 'preview') {
            // Batch chat and preview together, even for a token-at-a-time relay.
            const step = run.steps.at(-1)
            if (step?.type === 'preview') preview = step.text
            if (!scheduled) scheduled = requestAnimationFrame(flush)
          } else {
            cancelAnimationFrame(scheduled)
            scheduled = 0
            if (event.type === 'repair') preview = ''
            if (event.type !== 'done') flush()
          }
        },
        control.signal,
        example,
      )
    } catch (e) {
      if (!control.signal.aborted) run = advance(run, { type: 'error', message: (e as Error).message })
    } finally {
      cancelAnimationFrame(scheduled)
      if (control.signal.aborted) run = advance(run, { type: 'stopped' })
      if (controller.current === control) {
        post('reset')
        await refresh()
        controller.current = null
        show()
      }
    }
  }

  return { runs, latest, running, start, stop }
}
export type Generation = ReturnType<typeof useGeneration>
