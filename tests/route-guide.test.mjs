import test from 'node:test'
import assert from 'node:assert/strict'
import { distance, nodes, route } from '../src/geo.ts'
import { guideDirection, previewWalk, walkedPart } from '../src/flight/routeGuide.ts'
import { perspective } from '../src/flight/projection.ts'

function length(points) {
  return points.slice(1).reduce((sum, point, i) => sum + distance(points[i], point), 0)
}

test('the preview arrow splits each walk in half without dropping bends or stair landings', () => {
  for (const stop of ['pool', 'gardenWest', 'blockAEntry', 'blockBEntry', 'busParking', 'spa']) {
    const { path } = route('gate', stop)
    const { behind, ahead } = previewWalk(path)
    assert.deepEqual([...behind, ...ahead.slice(1)], path)
    assert.ok(Math.abs(length([...behind, ahead[0]]) - length(ahead)) < 1e-6)
    assert.deepEqual(
      previewWalk(path.toReversed()).ahead[0].map(Math.round),
      ahead[0].map(Math.round),
    )
  }
})

test('only completed edges of the original live walk turn solid, with no connector on a reroute', () => {
  const plan = route(nodes.gate, 'pool').path
  const step = route([627, 244], 'pool').path
  const walked = walkedPart(plan, step)
  assert.deepEqual(walked, [nodes.gate, nodes.drive, nodes.approach])
  assert.ok(Math.abs(length([...walked, ...step]) - length(plan)) < 1e-6)
  assert.deepEqual(walkedPart(plan, route(nodes.busParking, 'pool').path), [])
  assert.deepEqual(walkedPart(plan, route(nodes.gate, 'spa').path), [])
  assert.deepEqual(walkedPart([], step), [])
})

test('the arrow follows the projected way out and never points back through the camera', () => {
  const view = { w: 736, h: 981, fov: 57, offsetX: 0, offsetY: 0 }
  for (const yaw of [0, 45, 90, 185, 270]) {
    const screen = perspective(view, { x: 0, z: 0, distance: 60, pitch: 38, yaw })
    const here = screen(0, 0)
    const end = screen(20, 0)
    const points = [here, here, screen(0, 0.1), end, screen(0, 20)]
    assert.equal(guideDirection(points, 30), Math.atan2(end.y - here.y, end.x - here.x))
    assert.equal(guideDirection([here, here], 30), undefined)
    assert.equal(guideDirection([{ ...here, depth: -1 }, end], 30), undefined)
  }
})
