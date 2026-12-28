import assert from 'node:assert/strict'
import test from 'node:test'
import { Line3, Vector3 } from 'three'
import { meterPerPixel, nodes, route } from '../src/geo.ts'
import { outline } from '../src/flight/contours.ts'
import {
  columnInset, columnStations, doorStation, spaCanopy, spaGarden, spaOrigin, spaRoof, spaSeam,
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

test('the spa eaves, pavilion and lawn stay outside the curved terrace rail', () => {
  const rail = boundary(terrace, terraceFront.length - 1)
  for (const [plan, lip] of [[spaRoof, 0.055], [spaCanopy, 0.036], [spaGarden, 0.14]]) {
    for (const p of boundary(plan)) assert.ok(distanceToPath(rail, p) > lip + 0.2)
  }
})

test('the white roof, canopy joint and tapered green follow the registered top view', () => {
  // Pixel checks on the supplied 908 px detail, anchored on the separate
  // Block A fountain. Allow half a metre for the soft satellite edges.
  const angle = Math.PI / 10
  function trace([x, y]) {
    const east = (x - 664) / 7.07, south = (y - 1165) / 7.07
    return point([646 + east * Math.cos(angle) - south * Math.sin(angle),
      1098 + east * Math.sin(angle) + south * Math.cos(angle)])
  }
  for (const [path, pixels] of [
    [boundary(spaRoof), [[333,232],[255,327],[236,372],[191,452],[185,690],[339,631],[407,528],[421,477],[322,391]]],
    [boundary(spaCanopy), [[428,222],[555,388],[591,462],[519,684],[532,825],[482,879],[409,791],[267,719]]],
    [spaSeam.map(point), [[190,696],[331,639],[476,682],[542,749]]],
    [boundary(spaGarden), [[219,730],[339,748],[455,842],[378,975],[267,1080]]],
  ]) {
    for (const pixel of pixels) assert.ok(distanceToPath(path, trace(pixel)) < 0.5, pixel.join(','))
  }
})

test('the road skirts the full spa canopy', () => {
  const lane = route('steps', 'roomApproach').path.map(point)
  for (const p of boundary(spaCanopy)) assert.ok(distanceToPath(lane, p) > 1.2)
})

test('the spa walk reaches the glazed doors between the columns and clear of the green', () => {
  const path = route('terraceFoot', 'spa').path.map(point)
  const canopy = outline(spaCanopy, spaOrigin)
  const lawn = boundary(spaGarden)
  for (const t of columnStations) {
    const { x, z, yaw } = canopy.station(t)
    const post = new Vector3(x - columnInset * Math.sin(yaw), 0, z - columnInset * Math.cos(yaw))
    assert.ok(distanceToPath(path, post) > 1)
    assert.ok(distanceToPath(lawn, post) > 0.3)
  }
  for (const p of lawn) assert.ok(distanceToPath(path, p) > 0.8)
  const { x, z, yaw } = outline(spaRoof, spaOrigin).station(doorStation)
  const threshold = new Vector3(x + Math.sin(yaw), 0, z + Math.cos(yaw))
  assert.ok(path.at(-1).equals(point(nodes.spa)))
  assert.ok(path.at(-1).distanceTo(threshold) < 0.2)
})
