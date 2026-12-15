import { loginDemo } from '../src/api/demo.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { getEvents, getEvent, getFavorites, setFavorite } from '../src/api/catalog.ts'

test('Параметры передаются без потери повторных тем и нулевой цены', async (t) => {
  const send = t.mock.method(globalThis, 'fetch', async () => Response.json({ results: [] }))
  await getEvents(new URLSearchParams('tag=AI&tag=ML&price_max=0'))
  assert.equal(send.mock.calls[0].arguments[0], '/api/v1/events/?tag=AI&tag=ML&price_max=0')
})

test('Вход и удаление с новым CSRF после входа, пустой ответ 204', async (t) => {
  const replies = [
    Response.json({ csrf_token: 'a' }),
    Response.json({ display_name: 'Гор' }),
    Response.json({ csrf_token: 'b' }),
    new Response(null, { status: 204 }),
  ]
  const send = t.mock.method(globalThis, 'fetch', async () => replies.shift())
  await loginDemo('gor')
  assert.equal((await setFavorite(7, false)).is_favorite, false)
  const [url, init] = send.mock.calls[3].arguments
  assert.equal(url, '/api/v1/favorites/7/')
  assert.equal(init.method, 'DELETE')
  assert.equal(init.headers['X-CSRFToken'], 'b')
  assert.equal(init.credentials, 'include')
})

test('Ошибки API получают понятное сообщение даже при HTML-ответе', async (t) => {
  for (const [status, pattern] of [
    [401, /войти/],
    [403, /доступа/],
    [404, /не найдена/],
    [409, /изменились/],
  ]) {
    const fn = t.mock.method(globalThis, 'fetch', async () => new Response('', { status }))
    await assert.rejects(getEvent(101), pattern)
    fn.mock.restore()
  }
})

test('Избранное объединяет страницы в порядке сервера', async (t) => {
  const send = t.mock.method(globalThis, 'fetch', async (url) =>
    Response.json(
      url.endsWith('?page=2')
        ? { results: [{ id: 3 }], next: null }
        : { results: [{ id: 8 }], next: '?page=2' },
    ),
  )
  const data = await getFavorites()
  assert.deepEqual(data.results.map((item) => item.id), [8, 3])
  assert.equal(data.count, 2)
  assert.equal(send.mock.calls.length, 2)
})
