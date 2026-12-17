// Record only the local demo workflows linked from the documentation.
import { mkdtempSync, copyFileSync, writeFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { browser } from '../tests/browser.mjs'
import { festival } from '../tests/replay/festival.mjs'
import { photoFlow } from '../tests/replay/photo-flow.mjs'
import { travelFlow } from '../tests/replay/travel-flow.mjs'

const demos = new Map([
  ['travel', { run: travelFlow, images: { travel: 'travel', picker: 'picker', scripts: 'scripts' } }],
  ['cat-festival', { run: festival, images: { upgraded: 'cat-festival', 'inspect-tool': 'tool-call' } }],
  ['photo-studio', { run: photoFlow, images: { 'crop-1': 'photo-studio' } }],
])
const name = process.argv[2] ?? 'travel'
const demo = demos.get(name)
if (!demo) throw Error('Choose ' + [...demos.keys()].join(', '))
const media = resolve('docs/media')
const dir = mkdtempSync(join(tmpdir(), 'pocket-docs-'))
process.env.POCKET_APP_HOME = join(dir, 'home')
delete process.env.OPENAI_API_KEY
delete process.env.OPENAI_MODEL

let chrome
try {
  chrome = await browser()
  const frames = []
  const result = await demo.run(chrome, dir, async (page, step, seconds) => {
    const file = step + '.png'
    await page.waitForTimeout(55)
    await page.screenshot({
      path: join(dir, file),
      animations: demo.run === festival ? 'allow' : 'disabled',
      caret: 'hide',
    })
    frames.push("file '" + file + "'\nduration " + seconds)
  })
  writeFileSync(join(dir, 'frames.txt'), [...frames, frames.at(-1).split('\n')[0]].join('\n') + '\n')
  const gif = name + '.gif'
  execFileSync(
    process.env.FFMPEG || 'ffmpeg',
    [
      '-v',
      'error',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      'frames.txt',
      '-filter_complex',
      'fps=6,scale=960:-2:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=152:stats_mode=full[p];[s1][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
      '-loop',
      '0',
      gif,
    ],
    { cwd: dir, stdio: 'inherit' },
  )
  copyFileSync(join(dir, gif), join(media, gif))
  for (const [step, target] of Object.entries(demo.images))
    copyFileSync(join(dir, step + '.png'), join(media, target + '.png'))
  if (demo.run === travelFlow)
    copyFileSync(join(result.app.root, result.second.path), join(media, 'travel-poster.jpg'))
  console.log('Updated docs/media/' + gif)
} finally {
  await chrome?.close()
  rmSync(dir, { recursive: true, force: true, maxRetries: 4 })
}
