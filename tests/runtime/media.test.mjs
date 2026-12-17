import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync, truncateSync } from 'node:fs'
import { join } from 'node:path'
import 'tsx/esm'
import { fixture, serve } from '../util.mjs'
import { saveAsset, check } from '../../dist/runtime/index.js'
const { calendar } = await import('../../packages/ui/calendar.tsx')
const row = { id: 'event-123', title: '训练', start: '2028-02-29T23:45', end: '2028-03-01T00:15' }

test('calendar download preserves floating times, UTC creation time and stable IDs', () => {
  const text = calendar([row, { ...row, id: 'extra' }], new Date('2026-05-08T06:01:35Z'))
  assert.equal(text.match(/BEGIN:VEVENT/g).length, 2)
  assert.equal(text.match(/DTSTAMP:20260508T060135Z/g).length, 2)
  assert.match(text, /DTSTART:20280229T234500\r\nDTEND:20280301T001500\r\n/)
  assert.match(text, /UID:event-123@pocketapp\.local\r\n/)
  assert.match(text, /END:VCALENDAR\r\n$/)
  assert(!text.replaceAll('\r\n', '').includes('\n'))
})
test('calendar escapes text without letting a title inject new properties, and folds on code point boundaries', () => {
  const title = '快走 ☁️'.repeat(16) + ',慢跑;拉伸\\恢复\r\nBEGIN:VEVENT'
  const data = calendar([{ ...row, title }])
  assert(data.split('\r\n').every(line => Buffer.byteLength(line) <= 75))
  assert.equal(data.match(/\r\nBEGIN:VEVENT/g).length, 1)
  const summary = data.replaceAll('\r\n ', '').split('SUMMARY:')[1].split('\r\n')[0]
  assert.equal(summary, '快走 ☁️'.repeat(16) + '\\,慢跑\\;拉伸\\\\恢复 BEGIN:VEVENT')
})
test('calendar rejects ambiguous keys, duplicate IDs, non-dates and reversed intervals', () => {
  assert.throws(() => calendar([row, row]))
  for (const bad of [
    { title: ' ' },
    { id: 'a\nb' },
    { start: '2027-02-29T12:00' },
    { end: row.start },
    { start: row.end },
    { start: '2028-02-29T08:00Z' },
  ])
    assert.throws(() => calendar([{ ...row, ...bad }]))
})
test('the compiler checks aliases for a calendar just like a chart', t => {
  const app = fixture(t)
  writeFileSync(
    app.source,
    'root = App([CalendarLink(events.rows,"Schedule")])\nevents = Query("SELECT id,title FROM items",{},{rows:[]})',
  )
  const report = check(app.root)
  assert.equal(report.ok, false)
  assert.match(JSON.stringify(report.errors), /start|end/)
})

const head = Buffer.from('000000206674797069736f6d0000020069736f6d69736f32617663316d703431', 'hex')
test('MP4 handles normal, open, suffix, clamped and impossible ranges and HEAD', async t => {
  const a = fixture(t)
  const { url } = await serve(t, a.root)
  const { path } = saveAsset(a.assets, 'clip.mp4', head)
  const bytes = await fetch(url + path)
  assert.equal(bytes.status, 200)
  assert.equal(bytes.headers.get('content-type'), 'video/mp4')
  assert.equal(bytes.headers.get('content-disposition'), null)
  assert.deepEqual(Buffer.from(await bytes.arrayBuffer()), head)
  const metadata = await fetch(url + path, { method: 'HEAD' })
  assert.equal(metadata.headers.get('content-length'), '32')
  assert.equal(metadata.headers.get('accept-ranges'), 'bytes')
  assert.equal((await metadata.arrayBuffer()).byteLength, 0)
  for (const [range, start, end] of [
    ['0-1', 0, 1],
    ['16-', 16, 31],
    ['-4', 28, 31],
    ['29-500', 29, 31],
    ['-500', 0, 31],
  ]) {
    const resp = await fetch(url + path, { headers: { range: 'bytes=' + range } })
    assert.equal(resp.status, 206)
    assert.equal(resp.headers.get('content-range'), 'bytes ' + start + '-' + end + '/32')
    assert.deepEqual(Buffer.from(await resp.arrayBuffer()), head.subarray(start, end + 1))
  }
  for (const value of ['-', '64-', '-0', '1-0', '0-1,4-7', 'bogus']) {
    const resp = await fetch(url + path, { headers: { range: 'bytes=' + value } })
    assert.equal(resp.status, 416)
    assert.equal(resp.headers.get('content-range'), 'bytes */32')
  }
})
test('video playback checks the file header, path and size and keeps the upload limit', async t => {
  const a = fixture(t)
  const { url } = await serve(t, a.root)
  assert.throws(() => saveAsset(a.assets, 'clip.mp4', Buffer.from('html')), { code: 'BAD_CONTENT' })
  assert.throws(() => saveAsset(a.assets, 'clip.mp4', Buffer.alloc(12 * 1024 * 1024 + 1)), {
    code: 'FILE_LIMIT',
  })
  const path = join(a.assets, 'clip.mp4')
  writeFileSync(path, 'broken')
  assert.equal((await fetch(url + 'asset/clip.mp4')).status, 400)
  assert.notEqual((await fetch(url + 'asset/..%2fclip.mp4')).status, 200)
  writeFileSync(path, head)
  truncateSync(path, 13 * 1024 * 1024)
  const tail = await fetch(url + 'asset/clip.mp4', { headers: { range: 'bytes=-4' } })
  assert.equal(tail.status, 206)
  assert.deepEqual(Buffer.from(await tail.arrayBuffer()), Buffer.alloc(4))
})
