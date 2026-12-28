import assert from 'node:assert/strict'
import test from 'node:test'
import { meterPerPixel } from '../src/geo.ts'
import { fixTime, glide, stationary, walkingFix } from '../src/walk.ts'

const sample = (east, at, accuracy = 4) => ({
  point: [615 + east / meterPerPixel, 1200],
  accuracy,
  at,
})
const start = stationary(sample(0, 0))

test('sub-metre jitter stays put but successive small steps add up', () => {
  let fix = start
  for (let i = 1; i <= 3; i++) {
    fix = walkingFix(fix, sample(0.4 * i, 1000 * i), null, null)
    assert.equal(fix.point, start.point)
    assert.equal(fix.heading, undefined)
  }
  const next = walkingFix(fix, sample(1.6, 4000), null, null)
  assert.equal(next.heading, Math.PI / 2)
  assert.ok(next.duration > 0)
  assert.equal(walkingFix(next, sample(4, 1000), null, null), next)
})

test('the course is used only with sufficient speed, including zero degrees north', () => {
  const north = walkingFix(start, sample(1, 800), 1.25, 0)
  assert.equal(north.heading, 0)
  const fallback = walkingFix(start, sample(1, 800), 1.25, NaN)
  assert.equal(fallback.heading, Math.PI / 2)
  const paused = walkingFix(north, sample(1.2, 1800), 0, 30)
  assert.equal(paused.point, north.point)
  assert.equal(paused.duration, 0)
  assert.equal(paused.heading, undefined)
})

test('poor fixes and long gaps clear movement after a walk', () => {
  let fix = start
  for (let i = 1; i <= 8; i++) fix = walkingFix(fix, sample(i, i * 1000), 1, null)
  for (const reading of [sample(10, 22000), sample(95, 9000), sample(40, 9000, 26)]) {
    assert.deepEqual(walkingFix(fix, reading, 1, 45), stationary(reading))
  }
})

test('WebKit simulator and phone timestamps agree and motion ends at the exact fix', () => {
  const ms = 1797497986614
  assert.equal(fixTime(ms * 1000), fixTime(ms))
  const a = [12.8, 15]
  const b = [20.6, -2]
  assert.deepEqual(glide(a, b, -0.25), a)
  assert.ok(glide(a, b, 0.5)[0] > a[0] && glide(a, b, 0.5)[0] < b[0])
  assert.equal(glide(a, b, 1), b)
  assert.equal(glide(a, b, 1.4), b)
})

test('a reliable first moving fix can already supply a direction', () => {
  assert.equal(walkingFix(undefined, sample(0, 0), 1.1, 0).heading, 0)
  assert.equal(walkingFix(undefined, sample(0, 0), 1.1, 90).heading, Math.PI / 2)
  assert.equal(walkingFix(undefined, sample(0, 0), 0, 90).heading, undefined)
  assert.equal(walkingFix(undefined, sample(0, 0, 26), 1.1, 90).heading, undefined)
  assert.equal(walkingFix(undefined, sample(0, 0), 1.1, null).heading, undefined)
})
