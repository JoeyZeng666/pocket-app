import type { GenerationEvent } from '../../studio/events.js'
import { ui } from '../../ui/locale.js'

export type Step = Exclude<GenerationEvent, { type: 'done' | 'error' }>
type Result = Extract<GenerationEvent, { type: 'done' | 'error' }> | { type: 'stopped' }
export type Run = {
  prompt: string
  example?: string
  started: number
  steps: Step[]
  result?: Result & { ended: number }
}

// Keep one expandable artifact per phase, even if the transport sends one
// character per chunk. A correction starts fresh and leaves the old draft visible.
export function advance(run: Run, event: GenerationEvent | { type: 'stopped' }): Run {
  if (run.result) return run
  if (event.type === 'done' || event.type === 'error' || event.type === 'stopped')
    return { ...run, result: { ...event, ended: performance.now() } }
  const steps = run.steps.slice()
  const last = steps.at(-1)
  if (event.type === 'tool') {
    const at = steps.findIndex(step => step.type === 'tool' && step.id === event.id)
    if (at < 0) steps.push(event)
    else steps[at] = event
  } else if ((event.type === 'preview' || event.type === 'schema') && last?.type === event.type) {
    steps[steps.length - 1] = { ...event, text: last.text + event.text }
  } else {
    steps.push(event)
  }
  return { ...run, steps }
}

export function activity(step?: Step) {
  switch (step?.type) {
    case 'tool':
      if (step.phase === 'preparing') return ui('Preparing tool call…', '正在准备工具调用…')
      if (step.phase === 'running') return ui('Running ', '正在运行 ') + step.name
      return ui('Waiting for a draft…', '等待草稿…')
    case 'start':
      return step.attempt > 1
        ? ui('Repairing draft…', '正在修复草稿…')
        : ui('Waiting for a draft…', '等待草稿…')
    case 'retry':
      return ui('Retrying in ', '模型暂不可用，') + Math.ceil(step.waitMs / 1000) + ui('s…', ' 秒后重试…')
    case 'resume':
      return ui('Reconnecting to Pi…', '正在重新连接 Pi…')
    case 'text_only':
      return ui('Endpoint declined tools. Retrying with text…', '接口不支持工具，正在以文本模式继续…')
    case 'schema':
      return ui('Writing schema SQL…', '正在生成表结构 SQL…')
    case 'preview':
      return ui('Rendering draft…', '正在预览草稿…')
    case 'validate':
      return ui('Checking UI and SQL…', '正在校验界面和 SQL…')
    case 'repair':
      return ui('Validation issue', '校验未通过')
    case 'saving':
      return ui('Saving changes…', '正在保存修改…')
    default:
      return ui('Reading app…', '正在读取应用…')
  }
}

export function label(step: Step, next?: Step) {
  switch (step.type) {
    case 'tool':
      return step.name
    case 'context':
      return ui(
        'Read app.oui · ' + step.tables + (step.tables === 1 ? ' table' : ' tables'),
        '读取 app.oui · ' + step.tables + ' 张表',
      )
    case 'start':
      return step.attempt > 1 ? ui('Repair draft', '自动修复草稿') : ui('Request draft', '请求草稿')
    case 'retry':
      return ui('Retry delay · ', '等待重试 · ') + Math.ceil(step.waitMs / 1000) + ui('s', ' 秒')
    case 'resume':
      return ui('Retry request', '重新请求模型')
    case 'text_only':
      return ui('Endpoint declined tools. Used text only.', '接口不支持工具，已改用文本模式')
    case 'schema':
      return ui('Schema SQL', '表结构 SQL')
    case 'preview':
      return 'app.oui'
    case 'validate':
      return next?.type === 'saving'
        ? ui('Checked UI and SQL', '界面和 SQL 校验通过')
        : ui('Check UI and SQL', '校验界面和 SQL')
    case 'repair':
      return ui('Validation issue', '校验未通过')
    case 'saving':
      return step.schema ? ui('Save UI and schema', '保存界面和表结构') : ui('Save app.oui', '保存 app.oui')
  }
}
