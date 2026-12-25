import assert from 'node:assert/strict'
import test from 'node:test'
import feed from '../public/events.json' with { type: 'json' }
import { occurrences } from '../src/events.ts'
import { highlights, martHours, pageFromHash } from '../src/guide.ts'

const items = occurrences(feed)
const at = (day, time) => Date.parse('2027-02-' + day + 'T' + time + ':00+05:30')
test('the invitation, Haldi, Sangeet and departures follow Udaipur time', () => {
  assert.equal(highlights(items, at(14, '23:59')).before, true)
  const morning = highlights(items, at(15, '10:29'))
  assert.equal(morning.before, false)
  assert.equal(morning.next.id, 'haldi')
  const haldi = highlights(items, at(15, '10:30'))
  assert.equal(haldi.live.id, 'haldi')
  assert.equal(haldi.next.id, 'sangeet')
  assert.equal(haldi.next.start, at(15, '19:00'))
  assert.equal(highlights(items, at(15, '19:00')).live.id, 'sangeet')
  assert.equal(highlights(items, at(16, '09:01')).live.id, 'mahima-baraat')
  assert.equal(highlights(items, at(17, '06:00')).next.id, 'farewell-breakfast')
  assert.equal(highlights(items, at(18, '00:00')).after, true)
})
test('planner changes shift the guest view and an explicit end takes precedence', () => {
  const changes = items.map((e) =>
    e.id === 'sangeet' ? { ...e, timeLabel: '7:30 PM', endLabel: '10:00 PM' } : e,
  )
  const events = occurrences({ ...feed, events: changes })
  assert.equal(highlights(events, at(15, '19:05')).next.id, 'sangeet')
  assert.equal(highlights(events, at(15, '21:59')).live.id, 'sangeet')
  assert.equal(highlights(events, at(15, '22:00')).live, undefined)
})
test('MJ Mart shows split-midnight delivery hours, scheduled slots and pauses', () => {
  const settings = { martOpen: '22:30', martClose: '04:30' }
  assert.equal(martHours(settings, at(15, '22:29')).closed, true)
  assert.equal(martHours(settings, at(15, '22:30')).closed, false)
  assert.equal(martHours(settings, at(16, '04:29')).closed, false)
  assert.equal(martHours(settings, at(16, '04:30')).closed, true)
  assert.equal(martHours({ ...settings, martPaused: true }, at(16, '03:30')).closed, true)
})
test('old links and the QR sign-in route work independently', () => {
  assert.equal(pageFromHash('#invite'), 'invite')
  assert.equal(pageFromHash('#service'), 'mart')
  assert.equal(pageFromHash('#meals'), 'meals')
  assert.equal(pageFromHash('#explore'), 'map')
  assert.equal(pageFromHash('#directory'), 'stay')
  assert.equal(pageFromHash('#bad'), 'home')
})
