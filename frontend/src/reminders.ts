import type { EventDetail } from './api/events'

export type Reminder = {
  id: number
  event_id: number
  preset: string
  kind: string
  state: string
  scheduled_at: string
  needs_review: boolean
}

export function canRemindDeadline(event: EventDetail, now: number) {
  return event.is_favorite && event.registration !== 'closed' && event.status !== 'cancelled' &&
    Date.parse(event.registration_deadline || '') > now
}

export function upcomingReminders(items: Reminder[], now: number) {
  return items
    .filter((r) => r.state === 'pending' && Date.parse(r.scheduled_at) > now)
    .sort((a, b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at))
}

export function validReminderTime(key: string, target: string, now: number) {
  const at = Date.parse(target)
  const hours: Record<string, number> = { week: 168, day: 24, '3h': 3, '1h': 1 }
  if (key === 'custom') return at > now
  const ms =
    key === 'morning'
      ? Date.parse(target.slice(0, 10) + 'T09:00:00+03:00')
      : at - hours[key] * 3600000
  return ms > now && ms < at
}
