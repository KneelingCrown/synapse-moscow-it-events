import test from 'node:test'
import assert from 'node:assert/strict'
import { catalogParams, changeFilter, savedFilters } from '../src/api/filters.ts'
import { ApiError, list, nextPage } from '../src/api/catalog.ts'

test('Радар сохраняет списки, нулевой бюджет и запрос без служебных полей', () => {
  const q = new URLSearchParams(
    'q=SQL&price_max=0&tag=AI&tag=QA&format=online&page=2&name=X&edit=2&tgWebAppVersion=9',
  )
  assert.deepEqual(savedFilters(q), {
    tag: ['AI', 'QA'],
    format: ['online'],
    q: 'SQL',
    price_max: '0',
  })
  assert.equal(catalogParams(q).get('page'), '2')
  assert.equal(catalogParams(q).has('tgWebAppVersion'), false)
})
test('Быстрая дата снимает ограничения после пар и пагинацию', () => {
  const p = changeFilter(
    'date_from=2026-12-15&class_end=16:30&travel_minutes=45&page=2&tag=QA',
    'quick',
    'today',
  )
  assert.equal(p.toString(), 'tag=QA&quick=today')
  assert.equal(changeFilter(p.toString(), 'tag', 'QA', true).toString(), 'quick=today')
})
test('Станции передаются по отдельности без пустых значений', () => {
  const p = changeFilter('metro=X', 'metro', 'Аэропорт, Сокол, ,Сокол')
  assert.deepEqual(savedFilters(p).metro, ['Аэропорт', 'Сокол'])
})
test('Вторая страница загружается с текущего сервера, зацикленный next не повторяется', async (t) => {
  const send = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ results: [1], next: 'https://example.org/teams/?page=2' }),
  )
  assert.deepEqual(await list('teams/'), [1, 1])
  assert.equal(send.mock.calls[1].arguments[0], '/api/v1/teams/?page=2')
  assert.equal(nextPage('?page=-1'), null)
})
test('Ошибки ссылки и занятого времени дают разные инструкции', () => {
  for (const status of [404, 409])
    assert.match(
      new ApiError(status, status === 404 ? 'invite_invalid' : 'invite_unavailable').message,
      /новую ссылку/,
    )
  assert.match(new ApiError(409, 'reminder_exists').message, /другое/)
})
