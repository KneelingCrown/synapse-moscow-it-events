import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canRemindDeadline, upcomingReminders, validReminderTime } from '../src/reminders.ts'
import { changeFilter, savedFilters } from '../src/api/filters.ts'

const now = Date.parse('2026-12-15T10:00:00+03:00')

test('Срок регистрации доступен только для избранного с будущим дедлайном', () => {
  const event = { registration: 'open', is_favorite: true, registration_deadline: '2026-12-15T11:00:00+03:00' }
  assert.ok(canRemindDeadline(event, now))
  for (const patch of [
    { registration_deadline: null },
    { registration_deadline: new Date(now).toISOString() },
    { registration: 'closed' },
    { status: 'cancelled' },
    { is_favorite: false },
  ]) assert.equal(canRemindDeadline({ ...event, ...patch }, now), false)
})

test('Запланированные напоминания идут по времени без отменённых и прошедших', () => {
  const items = [2, -1, 0, 1, 3].map((hours) => ({
    scheduled_at: new Date(now + hours * 3600000).toISOString(),
    state: hours === 3 ? 'cancelled' : 'pending',
  }))
  assert.deepEqual(upcomingReminders(items, now), [items[3], items[0]])
})

test('Время напоминания строго между текущим временем и событием', () => {
  assert.equal(validReminderTime('1h', '2026-12-15T11:00:00+03:00', now), false)
  assert.ok(validReminderTime('1h', '2026-12-15T11:01:00+03:00', now))
  assert.equal(validReminderTime('morning', '2026-12-16T09:00:00+03:00', now), false)
  assert.ok(validReminderTime('morning', '2026-12-16T09:01:00+03:00', now))
})

test('Сброс станций сохраняет прежний район до его явного удаления', () => {
  let params = new URLSearchParams({ district: 'Басманный', q: 'AI' })
  const stations = Array.from({ length: 15 }, (_, i) => 'Станция ' + i)
  for (const station of stations) params = changeFilter(params.toString(), 'metro', station, true)
  assert.deepEqual(savedFilters(params).metro, stations)
  params = changeFilter(params.toString(), 'metro', '')
  assert.deepEqual(savedFilters(params), { district: ['Басманный'], q: 'AI' })
  assert.deepEqual(savedFilters(changeFilter(params.toString(), 'district', '')), { q: 'AI' })
})
