import assert from 'node:assert/strict'
import test from 'node:test'
import { Line3, Vector3 } from 'three'
import { meterPerPixel, nodes, route } from '../src/geo.ts'
import { outline } from '../src/flight/contours.ts'
import {
  columnInset, columnStations, doorStation, spaCanopy, spaGarden, spaOrigin, spaRoof, spaWater,
} from '../src/flight/pavilion.ts'
import { terrace, terraceFront } from '../src/flight/registration.ts'

function point([u, v]) {
  return new Vector3((u - spaOrigin[0]) * meterPerPixel, 0, (v - spaOrigin[1]) * meterPerPixel)
}

function boundary(plan, end = plan.length) {
  const curve = outline(plan, spaOrigin)
  return Array.from({ length: end * curve.steps + 1 }, (_, i) => {
    const { x, z } = curve.station(i / curve.steps)
    return new Vector3(x, 0, z)
  })
}

function distanceToPath(path, p) {
  return Math.min(...path.slice(1).map((end, i) =>
    new Line3(path[i], end).closestPointToPoint(p, true, new Vector3()).distanceTo(p),
  ))
}

test('the spa eaves, pavilion and basin stay outside the curved terrace rail', () => {
  const rail = boundary(terrace, terraceFront.length - 1)
  for (const [plan, lip] of [[spaRoof, 0.055], [spaCanopy, 0.036], [spaWater, 0.21], [spaGarden, 0.18]]) {
    for (const p of boundary(plan)) assert.ok(distanceToPath(rail, p) > lip + 0.2)
  }
})

test('the spa basin leaves a green edge and the road skirts the full canopy', () => {
  const verge = boundary(spaGarden)
  for (const p of boundary(spaWater)) assert.ok(distanceToPath(verge, p) > 0.21)
  const lane = route('steps', 'roomApproach').path.map(point)
  for (const p of boundary(spaCanopy)) assert.ok(distanceToPath(lane, p) > 1.2)
})

test('the spa walk reaches the glazed doors between the columns and clear of water', () => {
  const path = route('terraceFoot', 'spa').path.map(point)
  const canopy = outline(spaCanopy, spaOrigin)
  for (const t of columnStations) {
    const { x, z, yaw } = canopy.station(t)
    const post = new Vector3(x - columnInset * Math.sin(yaw), 0, z - columnInset * Math.cos(yaw))
    assert.ok(distanceToPath(path, post) > 1)
  }
  for (const p of boundary(spaWater)) assert.ok(distanceToPath(path, p) > 1.2)
  for (const p of boundary(spaGarden)) assert.ok(distanceToPath(path, p) > 0.8)
  const { x, z, yaw } = outline(spaRoof, spaOrigin).station(doorStation)
  const threshold = new Vector3(x + Math.sin(yaw), 0, z + Math.cos(yaw))
  assert.ok(path.at(-1).equals(point(nodes.spa)))
  assert.ok(path.at(-1).distanceTo(threshold) < 0.2)
})
