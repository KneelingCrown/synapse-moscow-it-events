import type { EventSummary } from './api/events.ts'

export function stateOf(e: EventSummary, now: number) {
  if (e.status === 'cancelled') return 'Отменено'
  if (Date.parse(e.starts_at) <= now) {
    if (!e.ends_at) return 'Время окончания неизвестно'
    return Date.parse(e.ends_at) <= now ? 'Завершено' : 'Идёт сейчас'
  }
  if (
    e.registration === 'closed' ||
    (e.registration_deadline && Date.parse(e.registration_deadline) <= now)
  )
    return 'Регистрация закрыта'
  return ''
}
export function finished(e: EventSummary, now: number) {
  return e.status !== 'cancelled' && Date.parse(e.ends_at || e.starts_at) <= now
}
export function quickQueries(params: URLSearchParams) {
  const copy = new URLSearchParams(params)
  copy.delete('page')
  const dates = [...new Set(copy.getAll('quick'))]
  return dates.length < 2
    ? [copy]
    : dates.map((d) => {
        const q = new URLSearchParams(copy)
        q.set('quick', d)
        return q
      })
}
export function mergeEvents(groups: EventSummary[][], sort: string | null, now: number) {
  const events = [...new Map(groups.flat().map((e) => [e.id, e])).values()].filter(
    (e) => !stateOf(e, now),
  )
  if (groups.length < 2) return events
  function rank(e: EventSummary) {
    switch (sort) {
      case 'scale':
        return -(e.expected_attendance ?? -Infinity)
      case 'popularity':
        return -(e.plans_count || 0)
      case 'price':
        return e.price ?? Infinity
      case 'registration_deadline':
      case 'deadline':
        return e.registration_deadline ? Date.parse(e.registration_deadline) : Infinity
      default:
        return 0
    }
  }
  return events.sort(
    (a, b) => rank(a) - rank(b) || Date.parse(a.starts_at) - Date.parse(b.starts_at) || a.id - b.id,
  )
}
