import test from 'node:test'
import assert from 'node:assert/strict'
import { routeBearing } from '../src/flight/routeGuide.ts'
import { perspective } from '../src/flight/projection.ts'
import { screenAngle } from '../src/walk.ts'

test('an idle guest on a route sees the first visible leg from the start at every bearing', () => {
  const view = { w: 736, h: 981, fov: 57, offsetX: 0, offsetY: 0 }
  for (const yaw of [0, 45, 90, 185, 270]) {
    const screen = perspective(view, { x: 0, z: 0, distance: 60, pitch: 38, yaw })
    const here = screen(0, 0)
    const end = screen(20, 0)
    const path = [here, here, screen(0, 0.1), end, screen(0, 20)]
    assert.equal(routeBearing(here, path), screenAngle(here.x, here.y, end.x, end.y))
    assert.equal(routeBearing(here, [here]), undefined)
    assert.equal(routeBearing({ ...here, depth: -1 }, path), undefined)
  }
})
