import test from 'node:test'
import assert from 'node:assert/strict'
import { facets, choices } from '../src/facets.ts'
import { changeFilter, savedFilters } from '../src/api/filters.ts'
const now = Date.parse('2026-12-15T12:00:00Z')
const event = {
  starts_at: '2026-12-16T12:00:00Z',
  registration: 'open',
  tags: ['AI'],
  format: 'offline',
  type: 'meetup',
}
test('Только доступные события дают варианты анкеты и каталога', () => {
  const old = { ...event, tags: ['QA'], goals: ['career'], levels: ['senior'], price: 0 }
  const f = facets(
    [
      event,
      { ...old, registration: 'closed' },
      { ...old, status: 'cancelled' },
      { ...old, registration_deadline: new Date(now).toISOString() },
      { ...old, starts_at: new Date(now).toISOString() },
    ],
    now,
  )
  assert.deepEqual(f.tag, ['AI'])
  assert.deepEqual(f.level, [])
  assert.deepEqual(f.goals, [])
  assert.equal(f.free, false)
  assert.equal(f.team, false)
})
test('Новые данные источников видны без правки списка на клиенте', () => {
  const f = facets(
    [
      {
        ...event,
        tags: ['Rust', 'UI'],
        goals: ['research'],
        levels: ['any', 'expert'],
        metro: 'Лубянка',
        team_min: 2,
        price: 0,
      },
      { ...event, tags: ['rust'] },
    ],
    now,
  )
  assert.deepEqual(f.tag, ['Rust', 'UI'])
  assert.deepEqual(f.level, ['expert'])
  assert.deepEqual(f.goals, ['research'])
  assert.deepEqual(f.metro, ['Лубянка'])
  assert.equal(f.free, true)
  assert.equal(f.team, true)
  assert.deepEqual(choices([' ', 'AI', ' ML ', 'ml']), ['ML', 'AI'])
})
test('Метро из источника выбирается целиком в том числе с запятой', () => {
  const first = changeFilter('', 'metro', 'А, Б', true)
  const both = changeFilter(first.toString(), 'metro', 'В', true)
  assert.deepEqual(savedFilters(both).metro, ['А, Б', 'В'])
  assert.deepEqual(changeFilter(both.toString(), 'metro', 'В', true).getAll('metro'), ['А, Б'])
})

test('Быстрые даты рассчитываются по Москве и исчезают после старта', () => {
  const saturday = Date.parse('2026-12-19T20:59:00Z')
  const sunday = { ...event, starts_at: '2026-12-19T21:01:00Z' }
  assert.deepEqual([...facets([sunday], saturday).quick], ['tomorrow', 'weekend'])
  assert.deepEqual([...facets([sunday], saturday + 60000).quick], ['today', 'weekend'])
  assert.equal(facets([sunday], saturday + 120000).quick.size, 0)
})
