import { setTimeout as pause } from 'node:timers/promises'

// Replay a read-only schema lookup against the current app, never its rows.
function inspect({ turn, table, column }) {
  const tool = {
    type: 'tool',
    name: 'inspect_table',
    id: 'check-' + table,
    input: JSON.stringify({ name: table }),
  }
  turn.onTool({ ...tool, phase: 'running' })
  const started = performance.now()
  const columns = turn.tables.find(t => t.name === table)?.columns
  const ok = columns?.some(c => c.name === column)
  turn.onTool({
    ...tool,
    phase: ok ? 'success' : 'error',
    durationMs: performance.now() - started,
    output: JSON.stringify(columns ?? [], null, 2),
  })
  if (!ok) throw Error('找不到 ' + table + '.' + column + '，请重新开始演示。')
}

export async function streamChange(emit, signal, sql, source, lookup) {
  if (lookup) {
    inspect(lookup)
    await pause(1050, undefined, { signal })
  }
  for (const [label, text, interval] of [
    ['SQL', sql, 170],
    ['UI', source, 115],
  ]) {
    emit('===' + label + '===\n')
    for (const line of text.trimEnd().split('\n')) {
      emit(line + '\n')
      await pause(interval, undefined, { signal })
    }
  }
  return { input: 0, output: 0 }
}
