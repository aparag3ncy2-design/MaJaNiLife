import test from 'node:test'
import assert from 'node:assert/strict'
import { readGuestSheet } from '../src/service/guestWorkbook.ts'
import { planGuestImport, planRoomImport } from '../src/service/guestImport.mjs'

const csv = text => readGuestSheet(new File([text], 'example.csv'))
const demo = { id: '1', active: true, name: 'Guest One', room: '102', stay: { mobile: '+919000000001' } }

test('only explicit unique template columns are preselected, in any order', async () => {
  const file = await csv('\uFEFF\r\nRoom Number,Unused,Name,Phone Number\r\n001,=1,"Guest, Two",+919000000002')
  assert.equal(file.headerRow, 2)
  assert.deepEqual(file.suggested, { name: 2, mobile: 3, room: 0 })
  assert.deepEqual(file.read(file.suggested), [
    { row: 3, name: 'Guest, Two', mobile: '+919000000002', room: '001' },
  ])
  const repeated = await csv('Name,Name,Phone Number,Room Number\nA,B,9000000002,204')
  assert.equal(repeated.suggested.name, -1)
  assert.throws(() => repeated.read(repeated.suggested), /Choose a column/)
})

test('manual mapping handles custom headings and excludes unselected fields', async () => {
  const file = await csv('Contact,Your name,Suite,Notes\n9000000001,Guest One,102,Note\n9000000002,Guest Two,102,Note')
  assert.deepEqual(file.suggested, { name: -1, mobile: -1, room: -1 })
  assert.throws(() => file.read({ name: 1, mobile: 0, room: 1 }), /different column/)
  const rows = file.read({ name: 1, mobile: 0, room: 2 })
  assert.deepEqual(rows[1], { row: 3, name: 'Guest Two', mobile: '9000000002', room: '102' })
  const plan = planGuestImport(rows, [demo])
  assert.deepEqual(plan.errors, [])
  assert.deepEqual(plan.rows.map(r => r.status), ['match', 'add'])
  assert.deepEqual(plan.rows.map(r => r.room), ['102', '102'])
  const conflict = planGuestImport([{ ...rows[0], room: '104' }, rows[1]], [demo])
  assert.match(conflict.errors[0], /Room differs/)
  assert.equal(demo.room, '102')
})

test('ignoring a room column is explicit and never clears a prior assignment', async () => {
  const file = await csv('Name,Phone Number\nGuest One,9000000001\nGuest Two,9000000002')
  assert.throws(() => file.read(file.suggested), /No room column/)
  const rows = file.read({ ...file.suggested, room: -2 })
  const plan = planGuestImport(rows, [demo])
  assert.deepEqual(plan.rows.map(r => r.room), ['102', ''])
})

test('mapped formulas and oversized sheets cannot reach confirmation', async () => {
  const file = await csv('Name,Phone Number,Room Number\nGuest One,9000000001,=1')
  assert.throws(() => file.read(file.suggested), /Row 2 needs plain text/)
  await assert.rejects(csv('Name,Phone Number,Room Number\n' + 'Guest One,9000000001,101\n'.repeat(501)), /500/)
})

test('explicit grouped layouts expand each person and leave separators unassigned', async () => {
  const file = await csv('Cabin,First,Second,First contact,Second contact\n102,Guest One,Guest Two,9000000001,9000000002\n103,Guest Three,,9000000003,')
  const mapping = { name: 1, mobile: 3, room: 0 }
  const others = [{ name: 2, mobile: 4 }]
  assert.deepEqual(file.read(mapping, { others }), [
    { name: 'Guest One', room: '102', mobile: '9000000001', row: 2 },
    { name: 'Guest Two', room: '102', mobile: '9000000002', row: 2 },
    { name: 'Guest Three', room: '103', mobile: '9000000003', row: 3 },
  ])
  assert.throws(() => file.read(mapping, { others: [{ name: 1, mobile: 4 }] }), /different column/)
  const grouped = await csv('Name,Phone Number,Room Number\nGuest One,9000000001,101\nGuest Two,9000000002,\nGuest Three,9000000003,102')
  assert.deepEqual(grouped.read(grouped.suggested).map(r => r.room), ['101', '', '102'])
  assert.deepEqual(grouped.read(grouped.suggested, { repeatRoom: true }).map(r => r.room), ['101', '101', '102'])
  const gap = await csv('Name,Room Number\nGuest One,101\n\nGuest Two,')
  assert.throws(() => gap.read(gap.suggested, { repeatRoom: true, roomsOnly: true }), /row 4/)
})

test('event host assignments only fill rooms for unique existing guest names and ignore phones', async () => {
  const sheet = await csv('Name,Phone Number,Room Number\nGuest One,9000000001,102\nGuest Two,9000000002,102')
  const rows = sheet.read(sheet.suggested, { roomsOnly: true })
  assert.ok(rows.every(row => row.mobile === ''))
  const guests = [demo, { id: '2', name: 'Guest Two', room: '', active: true }]
  const result = planRoomImport(rows, guests)
  assert.deepEqual(result.rows.map(r => [r.id, r.status]), [['1', 'match'], ['2', 'assign']])
  assert.match(planRoomImport([rows[0], rows[0]], guests).errors[0], /more than once/)
  assert.match(planRoomImport(rows, [demo]).errors[0], /existing guest/)
  assert.match(planRoomImport(rows, [...guests, { ...demo, id: '3' }]).errors[0], /Multiple guests/)
  assert.match(planRoomImport([{ ...rows[0], room: '104' }], guests).errors[0], /Room differs/)
})
