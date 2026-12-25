import test from 'node:test'
import assert from 'node:assert/strict'
import { CatmullRomCurve3, Mesh, Raycaster, Vector3 } from 'three'
import { distance, meterPerPixel } from '../src/geo.ts'
import { outline } from '../src/flight/contours.ts'
import { cottagePassages } from '../src/flight/cottagePassages.ts'
import { passageEast, passageRise, passageWest, passages as passagePlans } from '../src/flight/passagePlan.ts'
import { terrace } from '../src/flight/registration.ts'
import {
  advance,
  between,
  cottageBlocks,
  cottageOrigin,
  curves,
  poolRim,
  row,
} from '../src/flight/cottages.ts'

const outlinePoints = (curve) =>
  Array.from({ length: curve.count }, (_, i) => {
    const { x, z } = curve.station(i / curve.steps)
    return [x, z]
  })
const walk = outlinePoints(outline(terrace, cottageOrigin))
const groups = cottageBlocks.flatMap((block, i) =>
  ['front', 'rear'].map((side) => ({
    label: 'Block ' + (i + 1) + ' ' + side,
    side,
    courts: row(curves(block), block[side]),
  })),
)

function inside([x, z], points) {
  let hit = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [a, b] = points[i],
      [c, d] = points[j]
    if (b > z !== d > z && x < ((c - a) * (z - b)) / (d - b) + a) hit = !hit
  }
  return hit
}
function gap(p, a, b) {
  const t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / distance(a, b) ** 2
  return distance(p, between(a, b, Math.min(1, Math.max(0, t))))
}
function clearance(p, points) {
  return (
    Math.min(...points.map((q, i) => gap(p, q, points[(i + 1) % points.length]))) *
    (inside(p, points) ? 1 : -1)
  )
}
test('every pair of adjacent cottages shares a divider with independent doors', () => {
  let count = 0
  for (const { label, courts } of groups) {
    count += courts.length
    courts.forEach((c, j) => {
      if (j > 0) {
        const prev = courts[j - 1]
        assert.ok(distance(c.front(0), prev.front(1)) < 1e-6, label)
        assert.ok(distance(c.facade(0), prev.facade(1)) < 1e-6, label)
      }
      for (const u of [0.51, 0.51 - 1.48 / c.span]) {
        for (const side of [0, 1]) {
          const margin = gap(c.facade(u), c.front(side), c.facade(side))
          assert.ok(margin > 0.83, label + ' room ' + j + ' window or door clearance ' + margin)
        }
      }
    })
  }
  assert.equal(count, 17)
})
test('only the four spa-end patios are dry and the remaining pools clear the walls and gates', () => {
  const count = { front: 0, rear: 0 }
  const dry = []
  for (const { courts, label, side } of groups) {
    for (const c of courts) {
      if (c.dryRoom !== undefined) {
        dry.push([label, c.dryRoom])
        continue
      }
      count[side]++
      const walls = [...c.rear, c.front(1), c.front(0)]
      for (const p of poolRim(c, side)) {
        const margin = clearance(p, walls)
        assert.ok(margin > 0.23, label + ' wall clearance ' + margin)
        assert.ok(gap(p, c.facade(0.51), c.gate) > 0.44, label + ' blocked path')
      }
    }
  }
  assert.deepEqual(dry, [
    ['Block 3 front', 1103], ['Block 3 front', 1102],
    ['Block 4 front', 1101], ['Block 4 rear', 1121],
  ])
  assert.deepEqual(count, { front: 7, rear: 6 })
})
test('courtyard walls, stair treads and planters stay on the terrace', () => {
  for (const { courts, label } of groups)
    for (const c of courts) {
      for (const point of [
        c.front(0),
        c.front(1),
        advance(c.gate, c.yaw, 1.7, 0.85),
        ...[-0.76, 0.76].map((x) => advance(c.gate, c.yaw, x, 0.9)),
      ]) {
        const margin = clearance(point, walk)
        assert.ok(margin > 0.48, label + ' terrace clearance ' + margin)
      }
    }
})

const passages = cottagePassages()
test('both cottage stairs climb from the promenade to the garden with the drawn landings', () => {
  const paving = new Mesh(passages.nosings)
  const edges = new Mesh(passages.steps)
  const down = new Vector3(0, -1, 0)
  for (const [path, count, landings] of [
    [passageWest, 29, [16]],
    [passageEast, 39, [10, 21, 31]],
  ]) {
    const line = new CatmullRomCurve3(
      path.map(([x, z]) => new Vector3(
        (x - cottageOrigin[0]) * meterPerPixel,
        0,
        (z - cottageOrigin[1]) * meterPerPixel,
      )),
    )
    // Probe both edges, including the flare beside 1107 and 1108.
    const { width } = passagePlans.find((plan) => plan.path === path)
    if (path === passageWest) {
      assert.ok(width(0) > width(1))
      assert.ok(width(1) > width(0.56))
    } else assert.equal(width(0), 5 * 0.3048)
    const samples = Math.ceil(line.getLength() / 0.04)
    const spacing = line.getLength() / samples
    const runs = new Map()
    let previous = 0
    const visibleEdges = []
    let onEdge = false
    for (let i = 0; i < samples; i++) {
      const t = (i + 0.5) / samples
      const { x, z } = line.getTangentAt(t)
      const centre = line.getPointAt(t)
      const offset = width(t) / 2 - 0.03
      for (const d of [-offset, 0, offset]) {
        const from = new Vector3(centre.x - z * d, passageRise + 1, centre.z + x * d)
        const [hit] = new Raycaster(from, down).intersectObjects([paving, edges])
        assert.ok(hit, `Gap at ${t} on stair with ${count} risers`)
        if (d !== 0) continue
        const step = Math.round((hit.point.y * count) / passageRise)
        if (hit.object === edges && !onEdge) visibleEdges.push(step)
        onEdge = hit.object === edges
        assert.ok(Math.abs(hit.point.y - (step * passageRise) / count) < 1e-5)
        assert.ok(step === previous || step === previous + 1)
        previous = step
        runs.set(step, (runs.get(step) ?? 0) + spacing)
      }
    }
    assert.equal(runs.size, count)
    assert.equal(previous, count)
    assert.deepEqual(visibleEdges, [...runs.keys()], 'One visible edge per riser from above')
    assert.deepEqual([...runs.keys()].filter((i) => runs.get(i) > 0.8), landings)
  }
})

test('stair walls stay outside the curved cottage overhangs and courtyard partitions', () => {
  const plans = cottageBlocks.map((block) => outlinePoints(curves(block)))
  const partitions = groups.flatMap(({ courts }) =>
    courts.map((c) => [c.facade(0), c.front(0), c.front(1), c.facade(1)]),
  )
  const { position } = passages.walls.attributes
  for (let i = 0; i < position.count; i++) {
    if (position.getY(i) !== 0) continue
    const p = [position.getX(i), position.getZ(i)]
    for (const plan of plans) assert.ok(clearance(p, plan) < -0.29, 'Soffit clips stair at ' + p)
    for (const court of partitions)
      assert.ok(clearance(p, court) < -0.16, 'Partition clips stair at ' + p)
  }
})
