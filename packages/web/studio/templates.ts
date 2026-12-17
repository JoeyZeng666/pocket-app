import { chineseUI, ui, withLanguage } from '../../ui/locale.js'
import { api, type Session } from '../api.js'

type Template = Session['examples'][number]

const examples: Record<Template, { title: string; prompt: string }> = {
  health: {
    title: '健康打卡',
    prompt:
      '做一个健康打卡应用，记录体重、体脂率和状态照片。生成一周训练计划，能打卡、加到日历，还能把所有照片做成体重变化视频。',
  },
}

export const templateTitle = (id: Template) => examples[id].title
export const templatePrompt = (id: Template) => examples[id].prompt
export const locale = () => (chineseUI ? 'zh' : 'en')

export async function createApp(name: string, template: string, sampleData = true) {
  const result = await api<{ name: string }>('create', { name, template, sampleData, locale: locale() })
  openApp(result.name)
}

export const studioURL = (name: string) => withLanguage('/?app=' + encodeURIComponent(name))
export function openApp(name: string) {
  location.assign(studioURL(name))
}

export async function startApp(prompt: string, template?: Template) {
  const title = template ? templateTitle(template) : ui('My app', '我的应用')
  const { name, folder, revision } = await api<{ name: string; folder: string; revision: string }>(
    'start',
    {
      title,
      locale: locale(),
      example: template,
    },
  )
  return { name, folder, revision, prompt, example: template }
}

export type FirstTurn = Awaited<ReturnType<typeof startApp>>
