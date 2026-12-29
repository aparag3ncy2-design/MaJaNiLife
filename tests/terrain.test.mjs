import test from 'node:test'
import assert from 'node:assert/strict'
import { Mesh, Raycaster, Vector3 } from 'three'
import { landmarks, meterPerPixel, nodes, route } from '../src/geo.ts'
import {
  gardenEdge, gardenLevel, groundHeight, terrace, terraceFront, terraceHeight, world,
} from '../src/flight/registration.ts'
import { between, cottageOrigin } from '../src/flight/cottages.ts'
import { outline } from '../src/flight/contours.ts'
import { W, H } from '../src/flight/soil.ts'
import { resortTerrain } from '../src/flight/terrain.ts'

// Probe the actual triangulated surface. A smooth grade function alone
// cannot catch a gap at the curved edge or a shifted survey texture.
const ground = new Mesh(resortTerrain())
ground.rotation.x = -Math.PI / 2
ground.position.z = world([640, H / 2])[1]
ground.updateMatrixWorld()
function sample(x, z) {
  const ray = new Raycaster(new Vector3(x, gardenLevel + 1, z), new Vector3(0, -1, 0))
  const [hit] = ray.intersectObject(ground)
  assert.ok(hit, `Missing ground at ${x}, ${z}`)
  assert.ok(Math.abs(hit.uv.x * W - (640 + x / meterPerPixel)) < 0.001)
  assert.ok(Math.abs((1 - hit.uv.y) * H - (830 + z / meterPerPixel)) < 0.001)
  return hit.point.y
}

test('the gate and parking grades meet the actual drive mesh', () => {
  assert.ok(ground.geometry.attributes.position.count < 65536)
  for (const [start, stop] of [
    ['gate', 'reception'], ['approach', 'parkingThree'], ['turn', 'parkingTwo'],
    ['parkingBend', 'parkingOne'], ['gate', 'busParking'],
  ]) {
    const { path } = route(start, stop)
    for (let i = 1; i < path.length; i++) {
      for (let j = 0; j <= 8; j++) {
        const [x, z] = world(between(path[i - 1], path[i], j / 8))
        const gap = Math.abs(groundHeight(x, z) - sample(x, z))
        assert.ok(gap < 0.055, `${stop} segment ${i}, sample ${j} gap ${gap}`)
      }
    }
  }
})

test('the entire curved rear of the cottage walk meets the upper garden', () => {
  // Follow the exposed garden edge. The return through the two stair
  // openings lies inside the buildings and is supported by masonry.
  for (let i = 1; i < gardenEdge.length; i++) {
    for (let j = 0; j <= 10; j++) {
      const [x, z] = world(between(gardenEdge[i - 1], gardenEdge[i], j / 10))
      assert.equal(groundHeight(x, z), gardenLevel)
      const clearance = gardenLevel - sample(x, z)
      assert.ok(clearance >= 0 && clearance < 0.025, `Seam at ${i} / ${j}: ${clearance}`)
    }
  }
})

test('both cottage road entrances meet the paving across the full opening', () => {
  const walk = outline(terrace, cottageOrigin)
  const [u, v] = world(cottageOrigin)
  const north = terraceFront.length - 1
  for (const [start, end] of [[-3, 3.5], [north, north + 5]]) {
    for (let i = start * walk.steps; i <= end * walk.steps; i++) {
      const { x, z } = walk.station((walk.count + i) / walk.steps)
      const gap = terraceHeight - sample(u + x, v + z)
      assert.ok(gap >= 0 && gap < 0.003, `Cottage paving gap at ${i} is ${gap} m`)
    }
  }
})

test('guest directions follow the road surface at the north junction', () => {
  for (const start of [nodes.palmTurn, nodes.southWest]) {
    const road = [start, nodes.lawn, nodes.cottageApproach, nodes.cottageEntry]
    for (let i = 1; i < road.length; i++) {
      for (let j = 0; j <= 12; j++) {
        const point = world(between(road[i - 1], road[i], j / 12))
        assert.ok(Math.abs(groundHeight(...point) - sample(...point)) < 0.05)
      }
    }
  }
})

test('the spa and rounded cottage drives stay level across a car width', () => {
  // Survey stations and transverse directions on the curved paving.
  for (const [u, v, dx, dz] of [
    [611, 858, 1, 0], [615, 889, 1, -0.41], [626, 906, 1, -0.85],
    [636, 917, 1, -1.12], [645, 925, 0.61, -1], [655, 930, 0.4, -1],
    [618, 911, 0.7, 1], [611, 917, 1, 0.75], [608, 924, 1, 0.3], [605, 932, 1, 0],
    [305, 1106, 1, 0], [310, 1091, 55, 10], [315, 1083, 50, 18],
    [325, 1073, 40, 28], [340, 1062, 25, 39],
  ]) {
    const [x, z] = world([u, v])
    const offset = 1.5 / Math.hypot(dx, dz)
    const levels = [-offset, 0, offset].map(k => sample(x + k * dx, z + k * dz))
    const tilt = Math.max(...levels) - Math.min(...levels)
    assert.ok(tilt < 0.12, 'Road tilts ' + tilt + ' m across the lane at ' + [u, v])
  }
})

test('the lawn, turning circle and rear lane stay level while the pool stays below', () => {
  for (const point of [
    landmarks.gardenWest, nodes.gardenWest, nodes.laneRear, nodes.laneEast,
    [519, 907], [504, 968], [475, 1021], [408, 1010],
  ]) {
    const [x, z] = world(point)
    assert.equal(groundHeight(x, z), gardenLevel)
    assert.ok(Math.abs(sample(x, z) - gardenLevel) < 0.025)
  }
  for (const point of [nodes.terraceFoot, nodes.south, landmarks.pool]) {
    const [x, z] = world(point)
    assert.ok(Math.abs(sample(x, z)) < 0.001)
  }
})

test('the road descends from the patio toward Santorini without a break at the cottage', () => {
  const lane = ['forecourtWest', 'laneJunction', 'restTurn', 'gardenLane', 'westPool', 'gardenCurve']
  let last = terraceHeight
  for (let i = 1; i < lane.length; i++) {
    for (let j = 0; j <= 24; j++) {
      const p = world(between(nodes[lane[i - 1]], nodes[lane[i]], j / 24))
      const height = sample(...p)
      assert.ok(Math.abs(height - groundHeight(...p)) < 0.04)
      assert.ok(height <= last + 0.001 && last - height < 0.2)
      last = height
    }
  }
  assert.ok(last < 0.001)
})
