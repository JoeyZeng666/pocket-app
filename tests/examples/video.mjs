import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync, cpSync, symlinkSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { create } from '../../dist/runtime/index.js'
import { temporary, serve } from '../util.mjs'
import { browser, waitForOutput } from '../browser.mjs'

const python = process.env.POCKET_PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
const photo = key => readFileSync('examples/health/asset/' + key + '.jpg')
function rows(app, sql) {
  const db = new DatabaseSync(app.db, { readOnly: true })
  try {
    return db
      .prepare(sql)
      .all()
      .map(row => ({ ...row }))
  } finally {
    db.close()
  }
}

// Independently decode the output, even on Chromium builds without an H.264 player.
// Compare the actual image area of each slide to the corresponding original.
const verifyFilm = `
import imageio_ffmpeg, sys
from PIL import Image, ImageChops, ImageStat
movie, *photos = sys.argv[1:]
frames = imageio_ffmpeg.read_frames(movie, pix_fmt="rgb24")
meta=next(frames)
assert meta['codec']=='h264' and meta['size']==(1152,720), meta
assert meta['fps']==12 and abs(meta['duration']-2*len(photos)) < 0.05, meta
count=0
for pixels in frames:
    if count%24==12:
        frame=Image.frombytes('RGB',meta['size'],pixels)
        with Image.open(photos[count//24]) as src:
            src.thumbnail((544,680))
            x,y=292-src.width//2,360-src.height//2
            crop=frame.crop((x,y,x+src.width,y+src.height))
            delta=ImageChops.difference(crop.resize((32,40)),src.convert('RGB').resize((32,40)))
            assert max(ImageStat.Stat(delta).mean)<8, (count,ImageStat.Stat(delta).mean)
    count+=1
assert count==24*len(photos), count
`

test(
  'Chrome uploads → ordered SQLite selection → approved script → playable, portable MP4',
  { timeout: 90000 },
  async t => {
    const app = create(join(temporary(t), '变化视频'), 'health', { sampleData: false })
    const { url } = await serve(t, app.root)
    const chrome = await browser()
    t.after(() => chrome.close())
    const page = await chrome.newPage({ acceptDownloads: true })
    page.setDefaultTimeout(12000)
    const calls = []
    page.on('request', req => {
      if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/execute') {
        const body = req.postDataJSON()
        if (body.id === 'encode') calls.push(body.params.frames)
      }
    })
    await page.goto(url)
    const canPlay = await page.evaluate(() =>
      document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"'),
    )
    const click = name => page.getByRole('button', { name, exact: true }).click()
    const field = name => page.getByLabel(name, { exact: true })
    for (const [day, weight, key] of [
      ['2026-12-01', '61.8', 'coast'],
      ['2026-11-25', '62.2'],
      ['2026-11-17', '62.4', 'park'],
      ['2026-11-03', '62.8', 'track'],
    ]) {
      await field('体重（kg）').fill(weight)
      await field('记录日期').fill(day)
      if (key) {
        await field('状态照片').setInputFiles({
          name: 'photo.jpg',
          mimeType: 'image/jpeg',
          buffer: photo(key),
        })
        await page.locator('.pa-field .pa-thumb img').waitFor()
      }
      await click('保存记录')
      await page.waitForFunction(() => document.querySelector('input[type=number]')?.value === '')
    }
    const frames = rows(
      app,
      'SELECT day,weight,photo FROM measurements WHERE photo IS NOT NULL ORDER BY day,id',
    )
    assert.deepEqual(
      frames.map(row => row.weight),
      [62.8, 62.4, 61.8],
    )
    await click('变化视频')
    await click('生成变化视频')
    await page.getByRole('button', { name: '允许运行' }).waitFor()
    assert.deepEqual(calls, [frames])
    assert.equal(readdirSync(app.assets).length, 3)
    await click('允许运行')
    const link = page.getByRole('link', { name: '下载视频' })
    page.setDefaultTimeout(38000)
    if (canPlay) await waitForOutput(page, link)
    else await link.waitFor()
    assert.deepEqual(calls, [frames, frames])
    const videos = rows(app, 'SELECT path,photos FROM videos')
    assert.equal(videos.length, 1)
    assert.equal(videos[0].photos, 3)
    const output = join(app.root, videos[0].path)
    const bytes = readFileSync(output)
    assert.equal(bytes.toString('ascii', 4, 8), 'ftyp')
    const files = frames.map(({ photo }) => join(app.root, photo))
    for (const [index, key] of ['track', 'park', 'coast'].entries())
      assert.deepEqual(readFileSync(files[index]), photo(key))
    execFileSync(python, ['-c', verifyFilm, output, ...files], { windowsHide: true, timeout: 20000 })
    if (canPlay) {
      const result = await page.locator('video').evaluate(async element => {
        await element.play()
        element.currentTime = 4.25
        await new Promise(resolve => element.addEventListener('seeked', resolve, { once: true }))
        element.pause()
        return [element.duration, element.videoWidth, element.videoHeight]
      })
      assert.deepEqual(result, [6, 1152, 720])
    }
    const clip = await fetch(new URL(videos[0].path, url), { headers: { Range: 'bytes=128-2047' } })
    assert.equal(clip.status, 206)
    assert.deepEqual(Buffer.from(await clip.arrayBuffer()), bytes.subarray(128, 2048))
    await page.reload()
    await click('变化视频')
    await link.waitFor()
    const copy = join(app.root, '..', 'moved')
    cpSync(app.root, copy, { recursive: true })
    const moved = await serve(t, copy)
    await page.goto(moved.url)
    await click('变化视频')
    const [download] = await Promise.all([page.waitForEvent('download'), link.click()])
    assert.deepEqual(readFileSync(await download.path()), bytes)
    assert.equal(calls.length, 2)
  },
)

function encode(cwd, frames) {
  return spawnSync(python, ['Scripts/video.py'], {
    cwd,
    input: JSON.stringify({ frames }),
    encoding: 'utf8',
    env: { ...process.env, PYTHONUTF8: '1' },
    timeout: 15000,
    windowsHide: true,
  })
}

test('a parent alias is portable but the asset directory itself cannot be redirected', t => {
  const root = temporary(t)
  const dir = join(root, 'actual')
  const app = create(join(dir, 'journal'), 'health')
  const mode = process.platform === 'win32' ? 'junction' : 'dir'
  const alias = join(root, 'alias')
  symlinkSync(dir, alias, mode)
  const frames = [{ day: '2028-02-29', weight: 62, photo: 'asset/track.jpg' }]
  const result = encode(join(alias, 'journal'), frames)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).photos, 1)

  const linked = create(join(root, 'linked'), 'health', { sampleData: false })
  rmdirSync(linked.assets)
  symlinkSync(app.assets, linked.assets, mode)
  const before = readdirSync(app.assets)
  const rejected = encode(linked.root, frames)
  assert.equal(rejected.status, 1)
  assert.match(rejected.stderr, /附件目录/)
  assert.deepEqual(readdirSync(app.assets), before)
})

test('bad dates, weights, references and damaged photos leave no partial exports', t => {
  const app = create(join(temporary(t), 'invalid'), 'health')
  writeFileSync(join(app.assets, 'bad.jpg'), 'not an image')
  const before = readdirSync(app.assets)
  const good = { day: '2028-02-29', weight: 62, photo: 'asset/track.jpg' }
  for (const frames of [
    [],
    [null],
    [{ ...good, day: '2027-02-29' }],
    [{ ...good, weight: true }],
    [{ ...good, weight: 0 }],
    [{ ...good, photo: 'asset/../track.jpg' }],
    [{ ...good, photo: 'asset/missing.jpg' }],
    [good, { ...good, photo: 'asset/bad.jpg' }],
  ]) {
    const result = encode(app.root, frames)
    assert.equal(result.status, 1, result.error?.message)
    assert.equal(result.stdout, '')
    assert.ok(result.stderr.trim())
    assert.doesNotMatch(result.stderr, /Traceback/)
    assert.deepEqual(readdirSync(app.assets), before)
  }
})
