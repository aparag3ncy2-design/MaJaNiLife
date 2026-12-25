import assert from 'node:assert/strict'
import test from 'node:test'
import { roomLocation, roomPin } from '../src/roomLocations.ts'
import { meterPerPixel, nodes, route } from '../src/geo.ts'
import { cottageBlocks, cottageOrigin, curves } from '../src/flight/cottages.ts'
import { gardenLevel, groundHeight, terraceHeight, world } from '../src/flight/registration.ts'

test('the same room series starts one floor higher in Block B', () => {
  const floors = ['Ground floor', 'First floor', 'Second floor', 'Third floor']
  for (let series = 1; series <= 3; series++) {
    for (let unit = 1; unit <= 31; unit++) {
      const room = String(series * 100 + unit)
      const location = roomLocation(room, 'rooms')
      assert.deepEqual(roomLocation('Room ' + room), location)
      if (unit === 13) {
        assert.deepEqual(location, { id: 'rooms' })
        continue
      }
      assert.equal(location.title, 'Room ' + room)
      assert.equal(location.id, unit <= 12 ? 'blockA' : 'blockB')
      assert.equal(location.floor, floors[unit <= 12 ? series - 1 : series])
      assert.deepEqual(location.point, roomLocation(String(100 + unit)).point)
    }
  }
})

test('the plan has exactly 118 labelled units with distinct floor and point pairs', () => {
  const units = []
  for (let n = 100; n < 10000; n++) {
    const place = roomLocation(String(n))
    assert.deepEqual(roomPin(String(n)), place.id === 'rooms' ? undefined : place)
    if (place.id === 'rooms') continue
    assert.equal(place.point.length, 2)
    assert.ok(place.point.every(Number.isFinite))
    assert.ok(place.title.endsWith(' ' + n))
    assert.ok(place.section)
    units.push(place)
  }
  assert.equal(units.length, 118)
  assert.equal(new Set(units.map((p) => [p.floor, ...p.point].join(','))).size, 118)
  assert.deepEqual(
    units.filter((p) => p.title.startsWith('Suite')).map((p) => p.title),
    ['Suite 1111', 'Suite 2222', 'Suite 3333'],
  )
})

test('each wing follows the plan from the spa, including the rear of Block B', () => {
  for (const [start, end] of [
    [101, 112],
    [114, 125],
    [126, 131],
  ]) {
    for (let n = start; n <= end; n++) {
      const {
        point: [x, y],
      } = roomLocation(String(n))
      if (n > start) assert.ok(y > roomLocation(String(n - 1)).point[1])
      if (n < 126) continue
      const [otherX, otherY] = roomLocation(String(n - 6)).point
      // Each pair is perpendicular to B's angled centreline, even at its
      // widest return. The rear pin is below the second row of solar panels.
      assert.ok(x > otherX)
      assert.ok(Math.abs((x - otherX) * 33 - (y - otherY) * 216) < 1e-8)
      assert.ok(Math.abs(Math.hypot(x - otherX, y - otherY) * meterPerPixel - 15.5) < 0.01)
    }
  }
  for (const [suite, left, right] of [
    [2222, 122, 123],
    [3333, 124, 125],
  ]) {
    const location = roomLocation(String(suite))
    assert.equal(location.id, 'blockB')
    assert.equal(location.floor, 'Ground floor')
    assert.ok(location.point[1] > roomLocation(String(left)).point[1])
    assert.ok(location.point[1] < roomLocation(String(right)).point[1])
  }
})

test('each cottage pin lies inside the corresponding curved 3D roof', () => {
  const groups = [
    [1108, 1109, 1110, 1111, 1112, 1114],
    [1104, 1105, 1106, 1107, 1115, 1116, 1117, 1118, 1124, 1125, 1126, 1127],
    [1102, 1103, 1119, 1120, 1122, 1123],
    [1101, 1121],
  ]
  groups.forEach((numbers, index) => {
    const curve = curves(cottageBlocks[index])
    const roof = Array.from({ length: curve.count }, (_, i) => curve.station(i / curve.steps))
    for (const number of numbers) {
      const location = roomLocation('Cottage ' + number)
      assert.equal(location.id, 'cottages')
      const [x, z] = location.point.map((v, i) => (v - cottageOrigin[i]) * meterPerPixel)
      let inside = false
      for (let i = 0, j = roof.length - 1; i < roof.length; j = i++) {
        const a = roof[i],
          b = roof[j]
        if (a.z > z !== b.z > z && x < a.x + ((b.x - a.x) * (z - a.z)) / (b.z - a.z))
          inside = !inside
      }
      assert.ok(inside, String(number))
    }
  })
  assert.deepEqual(roomLocation('Cottage 1113'), { id: 'rooms' })
})

test('garden-side gates lead to the upper walk and pool-side gates to the promenade', () => {
  const upper = {
    laneEast: [1111],
    westCourts: [1112, 1114],
    middleWest: [1115, 1116],
    middleEast: [1117, 1118],
    eastCourts: [1119, 1120],
  }
  for (const [stop, rooms] of Object.entries({
    ...upper,
    cottageBend: [1101, 1121],
    cottageTurn: [1102, 1103, 1122, 1123],
    cottageSouth: [1104, 1105, 1124, 1125],
    deck: [1106, 1107, 1126, 1127],
    car: [1108, 1109],
    path: [1110],
  })) {
    for (const room of rooms) assert.equal(roomLocation(String(room)).cottage.stop, stop)
    const point = route('reception', stop).path.at(-1)
    assert.deepEqual(point, nodes[stop])
    assert.equal(groundHeight(...world(point)), stop in upper ? gardenLevel : terraceHeight)
  }
})

test('explicit assignments win without displaying a conflicting floor', () => {
  assert.deepEqual(roomLocation('114', 'blockA'), { id: 'blockA' })
  assert.deepEqual(roomLocation('212', 'cottages'), { id: 'cottages' })
  assert.deepEqual(roomLocation('115', 'blockB'), roomLocation('115'))
  for (const id of [
    '',
    '0111',
    '100',
    '132',
    '332',
    '413',
    '1128',
    'Suite 42',
    '203A',
    '111 / 222',
    'B-204',
    'A-114',
    'A-1111',
    'B 1127',
    'Cottage 114',
    'A-2222',
    'B-313',
    '-204',
  ]) {
    assert.deepEqual(roomLocation(id, 'reception'), { id: 'rooms' }, id)
    assert.equal(roomPin(id), undefined, id)
  }
})

test('explicit room prefixes and suite names resolve to the same bay as the number', () => {
  for (const label of [
    'A-204',
    'a204',
    'Room A 204',
    'B 114',
    'Suite 1111',
    'Suite Room 2222',
    'Suite Room - 3333',
    ' #3333 ',
    'Villa 1104',
  ]) {
    assert.deepEqual(roomLocation(label), roomLocation(label.match(/\d+/)[0]), label)
  }
  assert.equal(roomLocation('Suite 307').title, 'Suite 307')
})
