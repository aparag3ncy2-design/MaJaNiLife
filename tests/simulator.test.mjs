import test from 'node:test'
import assert from 'node:assert/strict'
import { distance, grid, inside, meterPerPixel } from '../src/geo.ts'
import {
  along,
  coordinates,
  nearestStop,
  parsePin,
  paths,
  resortPin,
  sample,
} from '../src/simulator/path.ts'

test('all six model walks round-trip through phone coordinates inside coverage', () => {
  assert.equal(paths.length, 6)
  for (const path of paths) {
    assert.ok(path.length > 0)
    assert.deepEqual(along(path, 0), path.stops[0].point)
    assert.deepEqual(along(path, path.length), path.stops.at(-1).point)
    for (let metres = 0; metres <= path.length; metres += 0.1) {
      const point = along(path, metres)
      const fix = grid(...coordinates(point))
      assert.ok(inside(fix), path.name + ' at ' + metres)
      assert.ok(distance(point, fix) * meterPerPixel < 1e-5)
    }
  }
})

test('coordinate mode reproduces the supplied resort pin and rejects invalid input', () => {
  const point = parsePin(resortPin.join(', '))
  const stop = nearestStop(point)
  assert.ok(inside(point))
  assert.equal(stop.name, 'Reception')
  assert.equal(stop.metres.toFixed(1), '6.7')
  for (const text of ['', '24,', '91,20', '24,185', 'latitude, longitude']) {
    assert.equal(parsePin(text), undefined)
  }
})

test('clear, drifting, weak and Mumbai inputs are different and reproducible', () => {
  const truth = along(paths[0], 7)
  const read = (mode) => sample(truth, mode, 4, true)
  const offset = ({ latitude, longitude }) =>
    distance(truth, grid(latitude, longitude)) * meterPerPixel
  assert.ok(offset(read('clear')) < 1e-5)
  assert.ok(offset(read('drift')) > 3)
  assert.deepEqual(read('drift'), read('drift'))
  assert.ok(read('weak').accuracy > 60)
  const { latitude, longitude } = read('outside')
  assert.equal(inside(grid(latitude, longitude)), false)
})
