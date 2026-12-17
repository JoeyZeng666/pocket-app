import { defineComponent } from '@openuidev/react-lang'
import { CalendarPlus } from 'lucide-react'
import { z } from 'zod'
import { ui } from './locale.js'

const event = z.object({
  id: z.string().regex(/^[\w.-]{1,128}$/),
  title: z.string().trim().min(1),
  start: z.string(),
  end: z.string(),
})
const encoder = new TextEncoder()

// RFC 5545 folds by UTF-8 octets. Never split a multibyte character.
function fold(line: string) {
  let size = 0
  let out = ''
  for (const char of line) {
    const bytes = encoder.encode(char).length
    if (size + bytes > 75) {
      out += '\r\n '
      size = 1
    }
    size += bytes
    out += char
  }
  return out
}

function time(value: string) {
  const date = new Date(value + ':00Z')
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 16) !== value)
    throw new Error('Expected YYYY-MM-DDTHH:mm')
  // Floating times follow the calendar's local wall clock, including across DST.
  return value.replace(/[-:]/g, '') + '00'
}

export function calendar(rows: unknown[], now = new Date()) {
  const stamp = now.toISOString().slice(0, 19).replace(/[-:]/g, '') + 'Z'
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PocketApp//Calendar//EN']
  const ids = new Set<string>()
  for (const row of rows) {
    const { id, title, start, end } = event.parse(row)
    if (start >= end || ids.has(id)) throw new Error('Invalid calendar event')
    ids.add(id)
    lines.push(
      'BEGIN:VEVENT',
      'UID:' + id + '@pocketapp.local',
      'DTSTAMP:' + stamp,
      'DTSTART:' + time(start),
      'DTEND:' + time(end),
      'SUMMARY:' + title.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/[\\,;]/g, '\\$&'),
      'END:VEVENT',
    )
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}

export const CalendarLink = defineComponent({
  name: 'CalendarLink',
  description:
    'Download local calendar events. Each row needs a stable string id, title, start and end in YYYY-MM-DDTHH:mm local time.',
  props: z.object({ rows: z.array(event), label: z.string() }),
  component: ({ props, bindSource }) => {
    if (!props.rows?.length) return null
    let data
    try {
      data = calendar(props.rows)
    } catch {
      return (
        <small role="alert">
          {ui('Check the event names, IDs and dates.', '请检查日程名称、编号和起止时间。')}
        </small>
      )
    }
    return (
      <a
        {...bindSource?.()}
        className="pa-button secondary pa-download"
        download="PocketApp.ics"
        href={'data:text/calendar;charset=utf-8,' + encodeURIComponent(data)}
      >
        <CalendarPlus aria-hidden />
        {props.label}
      </a>
    )
  },
})
