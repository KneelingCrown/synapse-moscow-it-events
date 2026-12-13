import test from 'node:test'
import assert from 'node:assert/strict'
import { getEvents, getEvent, setFavorite } from '../src/api/events.ts'
import { formatPrice } from '../src/price.ts'

test('Каталог возвращает независимую копию данных', async () => {
  const { results } = await getEvents()
  assert.equal(results[0].title, 'AI Lab')
  results[0].tags.length = 0
  assert.deepEqual((await getEvent(101)).tags, ['AI'])
})

test('Повторное добавление не снимает отметку', async () => {
  await setFavorite(101, true)
  await setFavorite(101, true)
  assert.equal((await getEvents()).results[0].is_favorite, true)
  await setFavorite(101, false)
  assert.equal((await getEvent(101)).is_favorite, false)
})

test('Неизвестное событие нельзя открыть или сохранить', async () => {
  await assert.rejects(getEvent(-1), /не найдено/)
  await assert.rejects(setFavorite(-1, true), /не найдено/)
})

test('Бесплатное, платное и без цены', () => {
  assert.equal(formatPrice(0), 'Бесплатно')
  assert.equal(formatPrice(500), '500 ₽')
  assert.equal(formatPrice(null), 'Цена не указана')
})
