import test from 'node:test'
import assert from 'node:assert/strict'
import { demoEvents, filterEvents } from '../src/api/local.ts'

const start = Date.parse('2026-12-13T16:00:00Z')
const data = demoEvents(start)
const search = (s, now = start) => filterEvents(data, new URLSearchParams(s), now)
test('Темы объединяются, формат и цена сужают выдачу', () => {
  assert.deepEqual(
    search('tag=AI&tag=ML&format=online&price_max=0').map((e) => e.tags[0]),
    ['ML'],
  )
  assert.equal(search('q=++aI++&date_to=2026-12-14').length, 1)
  assert.equal(search('tag=UI%2FUX&price_max=0').length, 0)
  assert.equal(search('sort=price').at(-1).price, null)
})
test('Даты по Москве, включая текущие выходные и исключение прошедших', () => {
  assert.equal(search('quick=weekend').length, 0)
  assert.equal(search('quick=tomorrow').length, 1)
  assert.equal(search('quick=today', Date.parse('2026-12-13T21:01:00Z')).length, 1)
  assert.equal(search('quick=weekend', Date.parse('2026-12-19T12:59:59Z')).length, 2)
  assert.equal(search('quick=weekend', Date.parse('2026-12-19T13:00:00Z')).length, 1)
  assert.equal(search('quick=tomorrow&quick=weekend', Date.parse('2026-12-19T16:59:00Z')).length, 1)
  assert.equal(
    search('quick=today&quick=tomorrow&quick=weekend', Date.parse('2026-12-13T21:01:00Z')).length,
    4,
  )
  assert.equal(search('quick=weekend', Date.parse('2026-12-20T11:00:00Z')).length, 1)
  assert.throws(() => search('date_from=2026-12-20&date_to=2026-12-15'))
})
