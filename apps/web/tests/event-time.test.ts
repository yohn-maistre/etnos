import test from 'node:test'
import assert from 'node:assert/strict'
import { eventDay, eventClock, eventWhen, witParts, eventAsk } from '../src/features/events/event-time.ts'

const start = Date.parse('2026-12-05T08:00:00Z') // Saturday 5 December 2026, 17.00 WIT
const now = Date.parse('2026-12-04T01:00:00Z')

test('event times read in WIT whatever the device zone', () => {
  assert.equal(eventClock(start), '17.00')
  assert.deepEqual(eventDay(start), { weekday: 'Sab', day: '5', month: 'Des' })
  assert.equal(eventWhen(start, start + 4 * 3600000, now), 'Sabtu, 5 Desember · 17.00 sampai 21.00 WIT')
  assert.equal(eventWhen(start, null, now), 'Sabtu, 5 Desember · 17.00 WIT')
  assert.match(eventWhen(Date.parse('2027-01-03T01:00:00Z'), null, now), /2027/)
  // 20.00 UTC on Friday is already Saturday 05.00 in Jayapura.
  assert.deepEqual(witParts(Date.parse('2026-12-04T20:00:00Z')), { date: '2026-12-05', time: '05:00' })
})

test('the composer hint knows an event ask only when Aksara is mentioned', () => {
  assert.equal(eventAsk('@aksara tolong bikin acaranya'), 'draft')
  assert.equal(eventAsk('@Aksara hari ini ada acara apa?'), 'list')
  assert.equal(eventAsk('hari ini ada acara apa?'), null)
  assert.equal(eventAsk('@aksara siapa nama danau ini?'), null)
})
