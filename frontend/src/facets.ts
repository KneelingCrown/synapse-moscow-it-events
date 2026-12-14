import type { EventDetail } from './api/events.ts'
import { stateOf } from './lifecycle.ts'

export const maxChoices = 20
export function choices(values: string[]) {
  const frequency = new Map<string, number>()
  const distinct = new Map<string, string>()
  for (const value of values) {
    const key = value.trim().toLowerCase()
    frequency.set(key, (frequency.get(key) || 0) + 1)
    if (key && !distinct.has(key)) distinct.set(key, value.trim())
  }
  return [...distinct.values()].sort(
    (a, b) =>
      frequency.get(b.toLowerCase())! - frequency.get(a.toLowerCase())! || a.localeCompare(b, 'ru'),
  )
}
export function facets(events: EventDetail[], now: number) {
  const active = events.filter((e) => !stateOf(e, now))
  const day = (time: number) => Math.floor((time + 10800000) / 86400000)
  const today = day(now)
  const weekday = new Date(today * 86400000).getUTCDay()
  const saturday = today + (weekday === 0 ? -1 : 6 - weekday)
  const days = new Set(active.map((e) => day(Date.parse(e.starts_at))))
  const quick = new Set<string>()
  if (days.has(today)) quick.add('today')
  if (days.has(today + 1)) quick.add('tomorrow')
  if (days.has(saturday) || days.has(saturday + 1)) quick.add('weekend')
  return {
    quick,
    tag: choices(active.flatMap((e) => e.tags)),
    type: choices(active.map((e) => e.type)),
    format: choices(active.map((e) => e.format || '')),
    registration: choices(active.map((e) => e.registration)),
    metro: choices(active.map((e) => e.metro || '')),
    district: choices(active.map((e) => e.district || '')),
    level: choices(active.flatMap((e) => e.levels || [])).filter((v) => v.toLowerCase() !== 'any'),
    goals: choices(active.flatMap((e) => e.goals || [])),
    team: active.some((e) => e.team_min != null || e.team_max != null),
    free: active.some((e) => e.price === 0),
  }
}
