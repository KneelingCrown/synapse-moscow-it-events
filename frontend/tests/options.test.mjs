import { test } from 'node:test'
import assert from 'node:assert/strict'
import { goals, subscriptions, variants } from '../src/options.ts'
import locations from '../src/moscow.json' with { type: 'json' }
test('Анкета и подписки не зависят от временной выдачи', () => {
  assert.equal(Object.keys(goals).length, 7)
  assert.deepEqual(variants(subscriptions.level, ['junior', 'middle'], []), [
    'beginner',
    'junior',
    'middle',
    'senior',
  ])
  assert.deepEqual(variants(['AI'], ['ai', 'Rust'], ['Ai', 'Old']), ['Ai', 'Rust', 'Old'])
  assert.deepEqual(variants([], ['AI'], []), ['AI'])
})
test('Справочники Радара поддерживают будущие совпадения и пользовательские значения', () => {
  for (const values of Object.values(locations)) {
    assert.equal(new Set(values).size, values.length)
    assert.ok(values.every((v) => v.trim() === v && v.length > 0 && v.length <= 100))
  }
  assert.ok(locations.metro.includes('Бауманская'))
  assert.ok(locations.district.includes('Басманный'))
  assert.ok(variants(['Аэропорт'], locations.metro, ['Новая станция']).includes('Новая станция'))
})
