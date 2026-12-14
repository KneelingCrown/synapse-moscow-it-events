import type { EventDetail } from './api/events.ts'

function stamp(ms: number) {
  return new Date(ms)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '')
}
function escapeText(value: string) {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n?|\n/g, '\\n')
    .replace(/[,;]/g, '\\$&')
}
function fold(line: string) {
  const encoder = new TextEncoder()
  let result = '',
    bytes = 0
  for (const char of line) {
    const size = encoder.encode(char).length
    if (bytes + size > 75) {
      result += '\r\n '
      bytes = 1
    }
    result += char
    bytes += size
  }
  return result
}
export function calendar(events: EventDetail[]) {
  const now = stamp(Date.now())
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SYNAPSE//Plans//RU',
    ...events.flatMap((e) => {
      const start = Date.parse(e.starts_at)
      return [
        'BEGIN:VEVENT',
        'UID:event-' + e.id + '@synapse.local',
        'DTSTAMP:' + now,
        'DTSTART:' + stamp(start),
        'DTEND:' + stamp(e.ends_at ? Date.parse(e.ends_at) : start + 3600000),
        'SUMMARY:' + escapeText(e.title),
        'LOCATION:' + escapeText(e.venue || e.online_url || ''),
        ...(e.status === 'cancelled' ? ['STATUS:CANCELLED'] : []),
        'END:VEVENT',
      ]
    }),
    'END:VCALENDAR',
    '',
  ]
    .map(fold)
    .join('\r\n')
}
export function documentText(events: EventDetail[]) {
  const date = (x: string) =>
    new Date(x).toLocaleString('ru-RU', {
      timeZone: 'Europe/Moscow',
      dateStyle: 'long',
      timeStyle: 'short',
    })
  return (
    'Мои планы · МСК\n\n' +
    events
      .map((e) =>
        [
          e.title + (e.status === 'cancelled' ? ' (отменено)' : ''),
          date(e.starts_at) + (e.ends_at ? ' — ' + date(e.ends_at) : ' · конец неизвестен'),
          e.venue,
          e.online_url,
          e.registration_url,
        ]
          .filter(Boolean)
          .join('\n'),
      )
      .join('\n\n')
  )
}
