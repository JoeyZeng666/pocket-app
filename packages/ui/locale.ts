// Only translate built-in controls. Source text, data and SQL diagnostics
// retain their original wording. The preference travels with the local URL.
export let chineseUI =
  typeof location === 'undefined' || new URLSearchParams(location.search).get('lang') !== 'en'
export const ui = (en: string, zh: string) => (chineseUI ? zh : en)
export const withLanguage = (url: string) =>
  url + (url.includes('?') ? '&' : '?') + (chineseUI ? 'lang=zh' : 'lang=en')
export function selectLanguage(chinese: boolean) {
  const url = new URL(location.href)
  url.searchParams.set('lang', chinese ? 'zh' : 'en')
  window.history.replaceState(null, '', url)
  chineseUI = chinese
  document.documentElement.lang = chinese ? 'zh-CN' : 'en'
}
if (typeof document !== 'undefined') document.documentElement.lang = chineseUI ? 'zh-CN' : 'en'
