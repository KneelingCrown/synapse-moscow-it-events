import test from 'node:test'
import assert from 'node:assert/strict'
import { startTelegram } from '../src/api/telegram.ts'

test('В браузере и по ссылке на карточку вход не запрашивается', async (t) => {
  const send = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error()
  })
  for (const hash of ['', '#event/101']) await startTelegram({ location: { hash } })
  assert.equal(send.mock.callCount(), 0)
})

test('Mini App передаёт исходную строку на сервер с токеном CSRF', async (t) => {
  const raw = 'user=%7B%22id%22%3A1%7D&hash=test%2Babc'
  const send = t.mock.method(globalThis, 'fetch', async () => Response.json({ csrf_token: 'test' }))
  const ready = t.mock.fn()
  await startTelegram({
    location: { hash: '#tgWebAppData=test' },
    Telegram: { WebApp: { initData: raw, ready } },
  })
  assert.equal(ready.mock.callCount(), 1)
  assert.equal(send.mock.callCount(), 2)
  const [url, options] = send.mock.calls[1].arguments
  assert.equal(url, '/api/v1/auth/telegram/')
  assert.equal(options.method, 'POST')
  assert.equal(options.headers['X-CSRFToken'], 'test')
  assert.deepEqual(JSON.parse(options.body), { initData: raw })
})

test('Ошибка входа отделена от ошибки фильтров', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 403 }))
  await assert.rejects(
    startTelegram({
      location: { hash: '' },
      Telegram: { WebApp: { initData: 'bad', ready() {} } },
    }),
    /войти через Telegram/,
  )
})
