import type { EventSummary } from './api/events.ts'

const zone = { timeZone: 'Europe/Moscow' }
const day = new Intl.DateTimeFormat('sv-SE', zone)
const clock = new Intl.DateTimeFormat('ru-RU', { ...zone, hour: '2-digit', minute: '2-digit' })
const dated = new Intl.DateTimeFormat('ru-RU', {
  ...zone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
})

export function moscowDay(value: string) {
  return day.format(new Date(value))
}

export type PlanTime = Pick<EventSummary, 'starts_at' | 'ends_at'> & { end_unknown: boolean }

export function endLabel(start: string, end?: string | null) {
  if (!end || Date.parse(end) <= Date.parse(start)) return ''
  const fmt = moscowDay(start) === moscowDay(end) ? clock : dated
  return '–' + fmt.format(new Date(end))
}

export function overlap(a: PlanTime, b: PlanTime) {
  if (a.end_unknown || b.end_unknown || !a.ends_at || !b.ends_at) return ''
  const start = Math.max(Date.parse(a.starts_at), Date.parse(b.starts_at))
  const end = Math.min(Date.parse(a.ends_at), Date.parse(b.ends_at))
  if (!(end > start)) return ''
  const fmt = day.format(start) === day.format(end) && day.format(start) === moscowDay(a.starts_at)
    ? clock : dated
  return fmt.format(start) + '–' + fmt.format(end)
}
