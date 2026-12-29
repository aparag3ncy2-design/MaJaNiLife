import assert from 'node:assert/strict'
import test from 'node:test'
import { Mesh, Raycaster, Vector3 } from 'three'
import { nodes, route } from '../src/geo.ts'
import { lawnRise, lawnRun, lawnStair } from '../src/flight/aravali.ts'
import { lawnSteps } from '../src/flight/lawnSteps.ts'
import { groundHeight, world } from '../src/flight/registration.ts'
import { resortTerrain } from '../src/flight/terrain.ts'
import { H } from '../src/flight/soil.ts'

test('Aravali directions use the nearest opening, never a shortcut across the lawn', () => {
  for (const [from, entrance] of [
    ['parkingOne', 'lawnParking'],
    ['hallTurn', 'lawnReception'],
    ['hall', 'lawnImperial'],
    ['spa', 'lawnSpaWest'],
    ['southEast', 'lawnSpaEast'],
  ]) {
    const result = route(from, 'aravali')
    assert.equal(result.path.at(-1), nodes[entrance])
    assert.deepEqual(route('aravali', from).path, result.path.toReversed())
    assert.equal(route(nodes[from], 'aravali').path.at(-1), nodes[entrance])
    assert.equal(route(nodes[entrance], 'aravali').meters, 0)
  }
  const through = route('hall', 'spa').path
  assert.ok(through.includes(nodes.gardenEast))
  assert.ok(!through.includes(nodes.lawnImperial))
})

function ground() {
  const soil = new Mesh(resortTerrain())
  soil.rotation.x = -Math.PI / 2
  soil.position.z = world([640, H / 2])[1]
  soil.updateMatrixWorld()
  return soil
}

test('two five-step runs on each side descend from a level lawn to the road', () => {
  const mesh = lawnSteps()
  const soil = ground()
  for (const x of [680, 702]) {
    const levels = new Set()
    let previous = lawnRise
    for (let d = 0.25; d < lawnRun; d += 0.5) {
      const [u, v] = world(lawnStair(x, d))
      const ray = new Raycaster(new Vector3(u, 10, v), new Vector3(0, -1, 0))
      const step = ray.intersectObject(mesh)[0].point.y
      assert.ok(step <= previous + 0.001)
      previous = step
      assert.ok(step > ray.intersectObject(soil)[0].point.y)
      assert.ok(Math.abs(groundHeight(u, v) - step) < 0.14)
      if (d > 10 && d < 15) assert.ok(Math.abs(step - lawnRise / 2) < 0.001)
      levels.add(step.toFixed(3))
    }
    assert.equal(levels.size, 10)
    assert.equal(groundHeight(...world(lawnStair(x, lawnRun))), 0)
    assert.equal(groundHeight(...world(lawnStair(x, 0))), lawnRise)
    assert.equal(groundHeight(...world([x, 900])), lawnRise)
  }
})

test('the paired approaches fan out around the central ledge and have rounded returns', () => {
  const mesh = lawnSteps()
  const soil = ground()
  function height(x, d) {
    const [u, v] = world(lawnStair(x, d))
    const ray = new Raycaster(new Vector3(u, 10, v), new Vector3(0, -1, 0))
    const stone = ray.intersectObject(mesh)[0]?.point.y
    if (stone !== undefined) assert.ok(stone > ray.intersectObject(soil)[0].point.y)
    return stone
  }
  assert.ok(nodes.lawnStairWest[0] < nodes.lawnSpaWest[0])
  assert.ok(nodes.lawnStairEast[0] > nodes.lawnSpaEast[0])
  assert.ok(Math.abs(height(691, 8) - lawnRise) < 0.001)
  assert.ok(Math.abs(height(691, 19) - lawnRise / 2) < 0.001)
  for (const x of [673, 709]) assert.ok(Math.abs(height(x, 10.3) - lawnRise / 2) < 0.001)
  for (const x of [671, 711]) {
    assert.equal(height(x, 8), undefined)
    assert.ok(Math.abs(height(x, 15) - lawnRise / 2) < 0.001)
    assert.equal(height(x, 21.5), undefined)
  }
})
