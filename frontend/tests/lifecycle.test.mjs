import test from 'node:test'
import assert from 'node:assert/strict'
import { stateOf, finished, mergeEvents, quickQueries } from '../src/lifecycle.ts'
import { changeFilter, savedFilters } from '../src/api/filters.ts'
import { getEvents } from '../src/api/catalog.ts'

const start = Date.parse('2026-12-15T18:00:00+03:00')
const event = {
  id: 1,
  starts_at: new Date(start).toISOString(),
  ends_at: new Date(start + 3600000).toISOString(),
}
test('В момент старта событие исчезает из выдачи, отметка доступна только после завершения', () => {
  assert.equal(stateOf(event, start - 1), '')
  assert.equal(stateOf(event, start), 'Идёт сейчас')
  assert.equal(finished(event, start), false)
  assert.equal(stateOf(event, start + 3600000), 'Завершено')
  assert.equal(finished(event, start + 3600000), true)
  assert.equal(stateOf({ ...event, ends_at: null }, start), 'Время окончания неизвестно')
  assert.equal(finished({ ...event, ends_at: null }, start), true)
  assert.equal(finished({ ...event, status: 'cancelled' }, start + 3600000), false)
  assert.equal(
    stateOf({ ...event, registration_deadline: new Date(start - 10).toISOString() }, start - 10),
    'Регистрация закрыта',
  )
})
test('ИЛИ для дат сохраняет остальные фильтры, снимает страницу и поддерживает повторный выбор', () => {
  const q = changeFilter('quick=today&tag=AI&page=2', 'quick', 'weekend', true)
  assert.deepEqual(savedFilters(q), { tag: ['AI'], quick: ['today', 'weekend'] })
  assert.deepEqual(
    quickQueries(q).map((p) => p.get('quick')),
    ['today', 'weekend'],
  )
  assert.equal(savedFilters(changeFilter(q.toString(), 'quick', 'today', true)).quick, 'weekend')
})
test('Масштаб, цена, популярность, дубли и закрытая регистрация', () => {
  const a = { ...event, price: 0, plans_count: 1 },
    b = { ...event, id: 2, price: 20, expected_attendance: 500, plans_count: 4 }
  const input = [
    [a, b],
    [b, { ...event, id: 3, registration: 'closed' }],
  ]
  for (const [sort, ids] of [
    ['scale', [2, 1]],
    ['popularity', [2, 1]],
    ['price', [1, 2]],
  ])
    assert.deepEqual(
      mergeEvents(input, sort, start - 1).map((e) => e.id),
      ids,
    )
})
test('Пагинация после объединения с фильтрами исключает дубли и закрытые события', async (t) => {
  const rows = Array.from({ length: 23 }, (_, id) => ({
    id,
    starts_at: '2099-01-01T00:00Z',
    plans_count: id,
    registration: id === 1 ? 'closed' : 'open',
  }))
  t.mock.method(globalThis, 'fetch', async (url) => {
    const p = new URL(url, 'https://local').searchParams
    assert.equal(p.get('tag'), 'AI')
    assert.equal(p.get('sort'), 'popularity')
    assert.equal(p.getAll('quick').length, 1)
    if (p.get('quick') === 'tomorrow') return Response.json({ results: rows.slice(19), next: null })
    return Response.json(
      p.has('page')
        ? { results: rows.slice(20), next: null }
        : { results: rows.slice(0, 20), next: '?page=2' },
    )
  })
  const data = await getEvents(
    new URLSearchParams('tag=AI&quick=tomorrow&quick=weekend&sort=popularity&page=2'),
  )
  assert.equal(data.count, 22)
  assert.equal(data.next, null)
  assert.deepEqual(
    data.results.map((e) => e.id),
    [2, 0],
  )
})
