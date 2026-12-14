import test from 'node:test'
import assert from 'node:assert/strict'
import { endLabel, moscowDay, overlap } from '../src/scheduleTime.ts'

const event = (start, end) => ({
  starts_at: '2026-12-19T' + start + ':00+03:00',
  ends_at: end && '2026-12-19T' + end + ':00+03:00',
  end_unknown: !end,
})

test('Время совпадения одинаково в обеих карточках', () => {
  const a = event('17:15', '19:15')
  const b = event('18:00', '20:00')
  assert.equal(overlap(a, b), '18:00–19:15')
  assert.equal(overlap(b, a), overlap(a, b))
  assert.equal(endLabel(a.starts_at, a.ends_at), '–19:15')
})

test('Не показываем интервал для стыка, раздельных событий и неизвестного окончания', () => {
  const a = event('17:15', '19:15')
  assert.equal(overlap(a, event('19:15', '20:00')), '')
  assert.equal(overlap(a, event('19:30', '20:00')), '')
  assert.equal(overlap(a, event('18:00')), '')
  assert.equal(overlap({ ...a, end_unknown: true }, a), '')
})

test('Московская дата и ночной интервал на границе года', () => {
  const a = { starts_at: '2026-12-31T20:45:00Z', ends_at: '2026-12-31T21:30:00Z', end_unknown: false }
  assert.equal(moscowDay(a.ends_at), '2027-01-01')
  assert.match(overlap(a, a), /31.*23:45–1.*00:30/)
})
