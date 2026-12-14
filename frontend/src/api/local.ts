import { stateOf } from '../lifecycle.ts'
import example from './events.json' with { type: 'json' }
import type { EventDetail } from './events.ts'

// В автономном демо все даты привязаны к московскому дню открытия.
const dayMs = 86400000
function moscowDay(ms: number) {
  return new Date(ms + 3 * 3600000).toISOString().slice(0, 10)
}
export function demoEvents(now: number): EventDetail[] {
  const first = example.results[0]
  const topics: [string, string, string, number | null, string][] = [
    [first.title, first.tags[0], first.format, first.price, first.type],
    ['Python после пар', 'Backend', 'offline', 0, 'meetup'],
    ['Открытый ML-воркшоп', 'ML', 'online', 0, 'workshop'],
    ['Frontend Day', 'Frontend', 'hybrid', 2000, 'conference'],
    ['Хакатон городских сервисов', 'Backend', 'offline', 0, 'hackathon'],
    ['Практика по UX', 'UI/UX', 'offline', null, 'workshop'],
    ['Клуб тестировщиков', 'QA', 'hybrid', 0, 'meetup'],
    ['AI Lab: набор в команды', 'AI', 'offline', 0, 'hackathon'],
    ['Данные и аналитика', 'Data', 'offline', 1200, 'conference'],
    ['Введение в AppSec', 'Security', 'online', 0, 'webinar'],
    ['DevOps вечером', 'DevOps', 'offline', 0, 'meetup'],
    ['Mobile Meetup', 'Mobile', 'hybrid', null, 'meetup'],
    ['ИТ-форум студентов', 'Product', 'offline', 0, 'forum'],
    ['Data Lab', 'Data', 'online', 0, 'meetup'],
  ]
  return topics.map(([title, tag, format, price, type], i) => {
    const day = moscowDay(now + (i + 1) * dayMs)
    const closed = i === topics.length - 1
    return {
      ...first,
      id: first.id + i,
      title,
      tags: [tag],
      format,
      price,
      type,
      starts_at: day + 'T18:00:00+03:00',
      ends_at: day + 'T20:00:00+03:00',
      venue: format === 'online' ? null : first.venue,
      metro: format === 'online' ? null : first.metro,
      description: 'Учебная запись для проверки каталога SYNAPSE.',
      team_min: type === 'hackathon' ? 3 : null,
      team_max: type === 'hackathon' ? 5 : null,
      registration: closed ? 'closed' : i === 5 ? 'unknown' : 'open',
      registration_deadline: closed ? null : day + 'T16:00:00+03:00',
      registration_url: closed ? null : 'https://example.com/',
      verified_at: new Date(now).toISOString(),
      sources: [{ name: 'Учебный источник', url: 'https://example.com/' }],
    }
  })
}
export function filterEvents(events: EventDetail[], params: URLSearchParams, now: number) {
  const q = (params.get('q') || '').trim().toLowerCase()
  const topics = params.getAll('tag')
  const formats = params.getAll('format')
  const max = params.get('price_max')
  const from = params.get('date_from'),
    to = params.get('date_to')
  if (from && to && from > to) throw new Error('Проверьте параметры поиска.')
  const quick = params.getAll('quick')
  const today = moscowDay(now)
  const weekDay = new Date(today).getUTCDay()
  const saturday = now + (weekDay === 0 ? -1 : 6 - weekDay) * dayMs
  const sort = params.get('sort')
  function score(e: EventDetail) {
    if (sort === 'price') return e.price ?? Infinity
    if (sort === 'deadline')
      return e.registration_deadline ? Date.parse(e.registration_deadline) : Infinity
    return Date.parse(e.starts_at)
  }
  return events
    .filter((e) => {
      const day = moscowDay(Date.parse(e.starts_at))
      if (stateOf(e, now)) return false
      if (
        quick.length &&
        !quick.some((q) =>
          q === 'today'
            ? day === today
            : q === 'tomorrow'
              ? day === moscowDay(now + dayMs)
              : day >= moscowDay(saturday) && day <= moscowDay(saturday + dayMs),
        )
      )
        return false
      if ((from && day < from) || (to && day > to)) return false
      if (formats.length && !formats.includes(e.format || '')) return false
      if (topics.length && !e.tags.some((t) => topics.includes(t))) return false
      if (max !== null && (e.price === null || e.price > Number(max))) return false
      return [e.title, ...e.tags].some((s) => s.toLowerCase().includes(q))
    })
    .sort((a, b) => score(a) - score(b) || Date.parse(a.starts_at) - Date.parse(b.starts_at))
}
