import { useLayoutEffect, useRef, type UIEvent } from 'react'

// Follow streamed content until the reader scrolls away from the end.
// A new turn or reopening an active artifact starts following again.
export function useFollow<T extends HTMLElement>(content: unknown, reset: unknown, enabled = true) {
  const ref = useRef<T>(null)
  const following = useRef(true)
  useLayoutEffect(() => {
    following.current = enabled
  }, [reset])
  useLayoutEffect(() => {
    const el = ref.current
    if (el && following.current) el.scrollTop = el.scrollHeight
  }, [content, reset])
  function onScroll(event: UIEvent<T>) {
    const el = event.currentTarget
    following.current = el.scrollHeight - el.clientHeight - el.scrollTop < 24
  }
  return { ref, onScroll }
}
