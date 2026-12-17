import { useEffect, useRef, useState } from 'react'
import { api, type Current } from '../api.js'

export function useSource(running: boolean) {
  const [app, setApp] = useState<Current>()
  const [draft, setDraft] = useState<string>()
  const [onDisk, setOnDisk] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const frame = useRef<HTMLIFrameElement>(null)
  const preview = useRef<string | null>(null)
  const request = useRef(0)
  const busy = running || saving
  const source = draft ?? app?.source ?? ''
  const changed = !!app && source !== app.source
  const conflict = changed && !!onDisk && onDisk !== app?.revision

  function edit(value: string) {
    // An in-flight refresh must not replace input typed after it began.
    request.current++
    setDraft(value)
    setSaved(false)
  }

  async function refresh() {
    const id = ++request.current
    try {
      const data = await api<Current>('current')
      if (id !== request.current) return
      setApp(data)
      setDraft(undefined)
      setOnDisk(data.revision)
      setSaved(false)
      document.title = data.name + ' · PocketApp'
    } catch (e) {
      if (id === request.current) setError((e as Error).message)
      return false
    }
    return true
  }

  useEffect(() => {
    void refresh()
    return () => {
      request.current++
    }
  }, [])
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow) return
      if (event.data?.type === 'ready' && typeof event.data.revision === 'string') {
        setOnDisk(event.data.revision)
        // The iframe may have finished booting after the first streamed chunks.
        if (preview.current !== null) post('draft', preview.current)
      }
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [])

  // External edits are announced by the same-origin preview. A dirty editor
  // keeps its draft and shows a conflict until the user discards it.
  useEffect(() => {
    if (!app || busy || changed || !onDisk || onDisk === app.revision) return
    void refresh()
    return () => {
      request.current++
    }
  }, [app, busy, changed, onDisk])

  function post(type: 'draft' | 'reset', text = '') {
    preview.current = type === 'draft' ? text : null
    frame.current?.contentWindow?.postMessage({ type, text }, location.origin)
  }
  const save = async () => {
    if (!app || busy || conflict || !changed) return
    setError('')
    setSaving(true)
    try {
      await api('source', { source, revision: app.revision })
      if (await refresh()) {
        post('reset')
        setSaved(true)
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  function reload() {
    frame.current?.contentWindow?.location.reload()
    if (!changed) void refresh()
  }
  return {
    app,
    frame,
    post,
    refresh,
    reload,
    source,
    edit,
    changed,
    conflict,
    save,
    saving,
    saved,
    error,
    setError,
    busy,
  }
}

export type SourceState = ReturnType<typeof useSource>
