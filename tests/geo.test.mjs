import test from 'node:test'
import assert from 'node:assert/strict'
import { grid, inside, landmarks, position, nodes, route, distance } from '../src/geo.ts'
import { passageEast, passageWest } from '../src/flight/passagePlan.ts'
import { seatingTiers } from '../src/flight/amphitheatre.ts'
import { gardenLevel, groundHeight, roomFountains, terraceHeight, world } from '../src/flight/registration.ts'

test('supplied pin and landmarks stay on the same north-up grid', () => {
  const p = grid(24.4941136, 73.654232)
  assert.ok(distance(p, [704, 474.515]) < 0.1 && inside(p))
  for (const [id, point] of Object.entries(landmarks)) {
    assert.equal(point.length, 2)
    assert.deepEqual(position(id), point)
    assert.ok(point.every(Number.isFinite), id)
  }
})
test('coverage excludes other locations', () => {
  assert.equal(inside(grid(19.08, 72.88)), false)
  assert.equal(inside(grid(24.4941136, 73.6528)), false)
  for (const [name, point] of Object.entries(landmarks)) assert.ok(inside(point), name)
  assert.ok(inside([902, 520]), 'Gate 2')
  assert.ok(inside([963, 663]), 'Gate 3')
})
test('all outdoor paths are connected, symmetrical and end at the selected stop', () => {
  for (const a of Object.keys(nodes))
    for (const b of Object.keys(nodes)) {
      const result = route(a, b)
      assert.ok(Number.isFinite(result.meters))
      assert.deepEqual(result.path[0], nodes[a])
      assert.deepEqual(result.path.at(-1), nodes[b])
      assert.equal(result.meters, route(b, a).meters)
    }
})
test('live tracks start on a nearby path without drawing through buildings', () => {
  const { gap, meters, path } = route([624, 1094], 'reception')
  assert.ok(gap < 1 && meters > 120 && meters < 260)
  assert.deepEqual(path.at(-1), nodes.reception)
})
test('the walk from reception follows the west perimeter of Aravali Lawn', () => {
  const { path } = route('reception', 'lawn')
  for (const [x, y] of [
    [612, 612],
    [578, 683],
    [588, 753],
    [614, 814],
    [611, 858],
  ]) {
    assert.ok(path.some((p) => distance(p, [x, y]) < 5))
  }
})

// Sample between turns too. Two points can both be on a path while the
// straight line between them passes through a stair flight or water feature.
function checkWalk(start, stop, verify) {
  const { path } = route(start, stop)
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i]
    const steps = Math.ceil(distance(a, b))
    for (let j = 0; j <= steps; j++) {
      const point = a.map((value, k) => value + ((b[k] - value) * j) / steps)
      assert.ok(inside(point))
      verify(point)
    }
  }
}

test('both cottage stairs connect the promenade and garden in both directions', () => {
  for (const [start, stair] of [['cottage', passageEast], ['car', passageWest]]) {
    const { path } = route(start, 'gardenWest')
    const i = path.indexOf(stair[0])
    assert.ok(i >= 0)
    assert.deepEqual(path.slice(i, i + stair.length), stair)
    assert.deepEqual(route('gardenWest', start).path, [...path].reverse())
    checkClimb(start, terraceHeight)
  }
  assert.ok(route('reception', 'gardenWest').path.includes(passageEast[0]))
  assert.ok(route('path', 'gardenWest').path.includes(nodes.cottageRear))
  checkClimb('path', terraceHeight)
})

function checkClimb(start, initial, stop = 'gardenWest', end = gardenLevel) {
  let previous = initial
  checkWalk(start, stop, (point) => {
    const height = groundHeight(...world(point))
    assert.ok(height >= previous && height - previous < 0.15, 'Uneven grade at ' + point)
    previous = height
  })
  assert.equal(previous, end)
}

test('the outer lane climbs gradually from the west junction to the upper garden', () => {
  const { path } = route('laneStart', 'gardenWest')
  assert.ok(path.includes(nodes.laneWest))
  checkClimb('laneStart', terraceHeight)
})

test('the wood-side road joins the cottage forecourt on the level', () => {
  for (const start of ['gardenLane', 'laneJunction', nodes.laneJunction]) {
    const { path } = route(start, 'path')
    assert.deepEqual(path.slice(-4), [nodes.laneJunction, nodes.forecourtWest, nodes.cottageFork, nodes.path])
    assert.notDeepEqual(path[0], path[1], 'A fix on the junction must not create a zero-length leg')
    let last = groundHeight(...world(path[0]))
    checkWalk(start, 'path', (point) => {
      const level = groundHeight(...world(point))
      assert.ok(Math.abs(level - last) < 0.15, 'Abrupt change at ' + point)
      last = level
    })
    assert.equal(last, terraceHeight)
  }
})

test('walking from the spa to the cottages goes around the terrace wall', () => {
  for (const start of ['spa', nodes.spa]) {
    const { path } = route(start, 'cottage')
    assert.ok(path.includes(nodes.roomTurn))
    assert.ok(path.includes(nodes.cottageEntry))
  }
  checkWalk('spa', 'south', (point) => assert.equal(groundHeight(...world(point)), 0))
})

test('both arms of the lawn road meet the 1101 walk without a step', () => {
  for (const start of ['palm', 'south']) {
    assert.deepEqual(route(start, 'cottageBend').path.slice(-4),
      [nodes.lawn, nodes.cottageApproach, nodes.cottageEntry, nodes.cottageBend])
    checkClimb(start, 0, 'cottageBend', terraceHeight)
  }
})

test('the spa and room-block approaches clear both entrance fountains', () => {
  assert.ok(distance(nodes.spa, landmarks.spa) < 60)
  assert.ok(route('pool', 'fountain').path.includes(nodes.blockB))
  for (const stop of ['fountain', 'blockAEntry', 'blockBEntry']) {
    checkWalk('spa', stop, (point) => {
      assert.equal(groundHeight(...world(point)), 0)
      for (const [x, y, r] of roomFountains) assert.ok(distance(point, [x, y]) > r + 5)
    })
  }
  for (const [stop, entrance] of [
    ['blockAEntry', landmarks.northWing],
    ['blockBEntry', landmarks.endWing],
  ]) {
    const { path } = route('reception', stop)
    assert.ok(distance(path.at(-1), entrance) < 30)
  }
})

test('the two Block B exits lead around opposite sides of the fountain to the same road', () => {
  const [x, y, radius] = roomFountains[1]
  for (const [stop, branch, side] of [['pool', 'blockBPool', -1], ['end', 'fountain', 1]]) {
    const { path } = route('blockBEntry', stop)
    assert.ok(path.includes(nodes[branch]))
    assert.deepEqual(route(stop, 'blockBEntry').path, [...path].reverse())
    checkWalk('blockBEntry', branch, (point) => {
      assert.ok(distance(point, [x, y]) > radius + 6, 'Keep clear of the fountain steps')
      if (Math.abs(point[0] - x) < 6) assert.ok(side * (point[1] - y) > 16)
    })
  }
  const road = route('pool', 'end').path
  assert.ok(road.includes(nodes.blockB) && !road.includes(nodes.blockBEntry))
})

test('Santorini and the crescent share the clearing south of the pool', () => {
  const seating = seatingTiers()[0]
  assert.ok(landmarks.amphitheatre[0] < landmarks.fountain[0])
  assert.ok(landmarks.fountain[1] > landmarks.pool[1])
  assert.ok(distance(nodes.santorini, landmarks.fountain) < 25)
  for (const start of ['gardenLane', 'blockBEntry']) {
    for (const stop of ['santorini', 'amphitheatre']) {
      checkWalk(start, stop, (point) => {
        assert.ok(distance(point, landmarks.fountain) > 17)
        for (const seat of seating)
          assert.ok(distance(point, seat) > 4, 'Keep the walk over a metre clear of the seating')
      })
    }
  }
  assert.deepEqual(route('woodlandPatio', 'seating').path.slice(0, 3),
    [nodes.woodlandPatio, nodes.patioEntry, nodes.forecourtWest])
})

test('one level joins the cobbled fork, cottage walk and woodland entrance', () => {
  for (const end of ['cottageTip', 'woodlandPatio']) {
    checkWalk('lawn', end, point => {
      const height = groundHeight(...world(point))
      assert.ok(Math.abs(height - terraceHeight) < 0.003, 'Grade break at ' + point + ' height ' + height)
    })
  }
})
