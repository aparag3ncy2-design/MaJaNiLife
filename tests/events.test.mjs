import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { occurrences, calendarText, eventTime, reminderTitle } from '../src/events.ts'

const feed = JSON.parse(readFileSync(new URL('../public/events.json', import.meta.url), 'utf8'))
const entries = occurrences(feed)
const base = feed.events[0]

test('cards, details and outfit pages only show an end time when supplied', () => {
  assert.equal(eventTime(base), '10:30 AM onwards')
  assert.equal(eventTime({ ...base, endLabel: '12:30 PM' }), '10:30 AM – 12:30 PM')
  assert.equal(eventTime({ timeLabel: 'Post Dinner' }), 'Post Dinner')
})

test('all event and meal reminders fit the compact notification title', () => {
  for (const event of entries) {
    const title = reminderTitle(event, 10)
    assert.ok(title.length <= 22, title)
    assert.doesNotMatch(title, /[\r\n]/)
    assert.match(title, / · 10m$/)
  }
  assert.equal(reminderTitle(base, 10), 'Haldi · 10m')
  assert.equal(reminderTitle(entries.find((e) => e.id === 'mahima-baraat'), 5), 'Mahima Ki Baraat · 5m')
})

test('the complete itinerary stays in host order for 15–17 February only', () => {
  const expected = {
    '2027-02-15': ['haldi', 'mexican-lunch', 'getting-ready', 'sangeet', 'dinner', 'retire'],
    '2027-02-16': [
      'breakfast',
      'mahima-baraat',
      'jay-baraat',
      'lunch',
      'welcome',
      'varmala',
      'pheras',
      'wedding-dinner',
      'after-party',
      'after-after-party',
    ],
    '2027-02-17': ['farewell-breakfast', 'checkout'],
  }
  assert.deepEqual(
    entries.map((e) => [e.date, e.id]),
    Object.entries(expected).flatMap(([day, ids]) => ids.map((id) => [day, id])),
  )
  assert.equal(entries.filter((e) => e.kind === 'event').length, 12)
  assert.deepEqual(
    entries.filter((e) => e.kind === 'meal').map((e) => e.id),
    ['mexican-lunch', 'dinner', 'breakfast', 'lunch', 'wedding-dinner', 'farewell-breakfast'],
  )
})

test('the six printed start times are interpreted in IST and only timed entries can be exported', () => {
  assert.deepEqual(
    entries.filter((e) => e.start !== undefined).map((e) => [e.id, e.start, e.timeLabel]),
    [
      ['haldi', Date.parse('2027-02-15T05:00:00Z'), '10:30 AM onwards'],
      ['sangeet', Date.parse('2027-02-15T13:30:00Z'), '7:00 PM onwards'],
      ['mahima-baraat', Date.parse('2027-02-16T03:30:00Z'), '9:00 AM onwards'],
      ['jay-baraat', Date.parse('2027-02-16T09:00:00Z'), '2:30 PM onwards'],
      ['pheras', Date.parse('2027-02-16T10:00:00Z'), '3:30 PM onwards'],
      ['after-party', Date.parse('2027-02-16T18:00:00Z'), '11:30 PM onwards'],
    ],
  )
  for (const e of entries.filter((e) => e.start === undefined)) {
    assert.throws(() => calendarText(e), /confirmed time/)
  }
  const lunch = entries.find((e) => e.id === 'lunch')
  assert.equal(lunch.placeId, '')
  assert.equal(lunch.venue, 'Imperial Hall / Grand Ballroom / Banquet — To be confirmed')
  assert.equal(entries.find((e) => e.id === 'after-after-party').timeLabel, 'Post After-Party')
  assert.equal(entries.find((e) => e.id === 'mexican-lunch').timeLabel, 'During Haldi')
})

test('each illustrated invitation has the matching event and a readable dress code', () => {
  assert.deepEqual(
    entries.filter((e) => e.dressCode).map((e) => [e.id, e.title, e.dressCode.split(' · ')[0]]),
    [
      ['haldi', 'Fiesta de Haldi', 'Bold Tropical Prints'],
      ['sangeet', 'Aaina-e-Ishq', 'Super-Glam Mirrors'],
      ['mahima-baraat', 'Mahima Ki Baraat', 'Traditional Indian Wear'],
      ['jay-baraat', 'Jay Ki Baraat', 'Traditional Indian Wear'],
      ['pheras', 'The Ever After', 'Traditional Indian Couture'],
      ['after-party', 'Denim After Dark', 'White Denim & Bling'],
      ['after-after-party', 'Bas Ab So Jao', 'Nightwear & Pyjamas'],
    ],
  )
  assert.match(entries.find((e) => e.id === 'pheras').dressCode, /avoid plain, white or ivory/i)
})

test('newly confirmed times handle midnight, noon and evening in Udaipur', () => {
  for (const [timeLabel, utc] of [
    ['12:00 AM', '2027-02-14T18:30:00Z'],
    ['12:00 PM', '2027-02-15T06:30:00Z'],
    ['8:15 PM', '2027-02-15T14:45:00Z'],
  ]) {
    const [event] = occurrences({ sample: false, events: [{ ...base, timeLabel }] })
    assert.equal(event.start, Date.parse(utc))
  }
})

test('invalid times, dates, duplicate IDs and sample schedules are rejected', () => {
  for (const bad of [
    { timeLabel: '24:00' },
    { timeLabel: '13:00 PM' },
    { timeLabel: '9:60 AM' },
    { timeLabel: '' },
    { date: '2027-02-29' },
    { date: undefined },
    { kind: 'other' },
    { id: 'bad\nname' },
  ]) {
    assert.throws(() => occurrences({ sample: false, events: [{ ...base, ...bad }] }))
  }
  assert.throws(() => occurrences({ sample: false, events: [base, base] }))
  assert.throws(() => occurrences({ sample: true, events: [base] }))
})

test('calendar exports escape UTF-8, include a ten-minute alarm and leave duration open', () => {
  const description = 'Folk, dance; live\n' + 'संगीत'.repeat(10)
  const ics = calendarText({ ...entries[0], description })
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75)
  assert.ok(
    ics.replace(/\r\n /g, '').includes('DESCRIPTION:Folk\\, dance\\; live\\n' + 'संगीत'.repeat(10)),
  )
  assert.ok(ics.includes('SUMMARY:Fiesta de Haldi\r\n'))
  assert.ok(ics.includes('DTSTART:20270215T050000Z\r\n'))
  assert.doesNotMatch(ics, /DTEND|DURATION/)
  assert.ok(ics.includes('BEGIN:VALARM\r\nTRIGGER:-PT10M'))
})
