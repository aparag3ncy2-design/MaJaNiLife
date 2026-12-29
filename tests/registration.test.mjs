import test from 'node:test'
import assert from 'node:assert/strict'
import { distance, grid, landmarks, nodes, position, route } from '../src/geo.ts'
import { spaRoofHeight } from '../src/flight/pavilion.ts'
import { entranceLevel } from '../src/flight/arrival.ts'
import {
  gardenLevel, groundHeight, lawnDrop, markerHeight, roundGarden, terraceHeight, world,
} from '../src/flight/registration.ts'

test('north-up grid matches the model origin, scale and building centres', () => {
  assert.deepEqual(world([640, 830]), [0, 0])
  assert.deepEqual(world([641, 829]), [0.271711, -0.271711])
  assert.ok(distance(world(position('lobby')), [27.442811, -81.785011]) < 1e-6)
  assert.ok(distance(world(position('pool')), [-24.45399, 93.740295]) < 1e-6)
})

test('GPS fixes and snapped routes keep subpixel precision and distances in metres', () => {
  const fix = grid(24.4941136, 73.654232)
  assert.ok(distance(world(fix), [17.386957, -96.589079]) < 1e-5)
  for (const stop of Object.keys(nodes)) {
    const { path, gap, meters } = route(fix, stop)
    const points = path.map(world)
    assert.ok(Math.abs(distance(world(fix), points[0]) - gap) < 1e-8)
    const length = points.slice(1).reduce((sum, p, i) => sum + distance(points[i], p), 0)
    assert.equal(Math.round(length), meters)
    assert.deepEqual(points.at(-1), world(nodes[stop]))
    for (const [x, z] of points)
      assert.ok(groundHeight(x, z) >= entranceLevel && groundHeight(x, z) <= gardenLevel)
  }
})

test('landmark pins clear the model surface while GPS stays at ground level', () => {
  const tops = {
    gate: entranceLevel + 3.51,
    spa: spaRoofHeight,
    parking: groundHeight(...world(landmarks.parking)) + 1.49,
    parkingThree: groundHeight(...world(landmarks.parkingThree)) + 2.9,
    lobby: 14.21,
    dining: 6.9,
    cafe: 9.31,
    roof: 13.25,
    hall: 12.48,
    lawnNorth: 1.48,
    cottages: terraceHeight + 10.84,
    villasWest: terraceHeight + 10.84,
    wing: 16.6,
    northWing: 17,
    endWing: 20.8,
    recreation: 16.6,
    emeraldHall: 16.6,
    entryWing: 1.44,
    bend: 4.39,
  }
  for (const id of Object.keys(landmarks)) {
    const [x, z] = world(position(id))
    assert.ok(Number.isFinite(x) && Number.isFinite(z))
    assert.ok(markerHeight(id) > groundHeight(x, z), id)
    if (id in tops) assert.ok(markerHeight(id) > tops[id], id)
  }
  assert.ok(markerHeight('pool') > 0.095 && markerHeight('pool') < 1)
  assert.ok(markerHeight('lawn') < 1)
  // Amangiri's pin sits in the clearing, below the trees lining the drive.
  assert.equal(groundHeight(...world(position('gardenWest'))), gardenLevel)
  assert.equal(markerHeight('gardenWest'), gardenLevel + 0.5)
})

test('the cottage walk and pool deck are projected at their own elevations', () => {
  for (const key of ['cottageEntry', 'cottageBend', 'cottageTurn', 'cottageSouth', 'deck', 'car', 'path'])
    assert.equal(groundHeight(...world(nodes[key])), terraceHeight)
  assert.equal(groundHeight(...world(landmarks.gate)), entranceLevel)
  for (const key of ['lobby', 'pool', 'lawn', 'wing', 'fountain'])
    assert.equal(groundHeight(...world(position(key))), 0)
  assert.equal(groundHeight(...world(nodes.cottage)), terraceHeight)
  assert.equal(groundHeight(...world(nodes.terraceFoot)), 0)
})

test('Necklace Garden is on the circular lawn with access via its north steps', () => {
  assert.deepEqual(position('necklace'), roundGarden)
  for (const start of ['reception', 'pool', 'woodlandPatio']) {
    assert.deepEqual(route(start, 'necklace').path.slice(-2),
      [nodes.necklaceEntry, position('necklace')])
  }
  assert.equal(groundHeight(...world(nodes.necklaceEntry)), terraceHeight)
  assert.equal(markerHeight('necklace'), terraceHeight - lawnDrop + 0.5)
  assert.deepEqual(roundGarden, [471, 1169])
  assert.equal(groundHeight(...world(roundGarden)), terraceHeight - lawnDrop)
})

test('the spa stays at deck level while the west road meets the terrace', () => {
  for (const point of [[389, 1168], nodes.forecourtWest, nodes.woodlandPatio])
    assert.equal(groundHeight(...world(point)), terraceHeight)
  for (const point of [[601, 1055], [610, 1058], nodes.gardenCurve]) {
    assert.equal(groundHeight(...world(point)), 0)
  }
})
