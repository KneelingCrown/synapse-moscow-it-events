import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calendar, documentText } from '../src/exportPlans.ts'
const event = {
  id: 3,
  title: 'Событие, тест; ' + 'Ю'.repeat(60) + '🎉\nEND:VEVENT',
  starts_at: '2026-12-16T18:00:00+03:00',
}
test('ICS folds UTF-8 lines, escapes event text and defaults to one hour', () => {
  const text = calendar([event])
  assert.ok(text.split('\r\n').every((line) => Buffer.byteLength(line) <= 75))
  assert.ok(text.includes('DTSTART:20261216T150000Z\r\nDTEND:20261216T160000Z'))
  assert.ok(text.replaceAll('\r\n ', '').includes('🎉\\nEND:VEVENT'))
  assert.ok(text.includes('Событие\\, тест\\;'))
  assert.equal(text.split('\r\nEND:VEVENT').length, 2)
})
test('Export includes all plans with stable identifiers and cancellations', () => {
  const events = [
    event,
    { ...event, id: 4, status: 'cancelled', title: 'Митап', ends_at: '2026-12-16T20:00:00+03:00' },
  ]
  const text = calendar(events)
  assert.equal(text.match(/BEGIN:VEVENT/g).length, 2)
  assert.ok(text.includes('UID:event-4@synapse.local'))
  assert.ok(text.includes('DTEND:20261216T170000Z'))
  assert.ok(text.includes('STATUS:CANCELLED'))
  assert.ok(documentText(events).includes('Митап (отменено)'))
})
