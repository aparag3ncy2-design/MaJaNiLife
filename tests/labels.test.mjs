import test from 'node:test'
import assert from 'node:assert/strict'
import { labelCenter } from '../src/labels.ts'

test('a callout stays inside a compact screen with its leader under the label', () => {
  for (const x of [20, 120, 300]) {
    const center = labelCenter(x, 180, 65, 320, [])
    assert.ok(center >= 73 && center <= 247)
    assert.ok(Math.abs(center - x) < 65)
  }
})

test('shift the next label away from an existing one and hide it if no space remains', () => {
  const visible = [{ x: 110, y: 140, center: 110, r: 50 }]
  assert.ok(labelCenter(200, 150, 50, 390, visible) >= 217)
  assert.equal(labelCenter(160, 140, 50, 390, visible), null)
  assert.equal(labelCenter(110, 210, 50, 390, visible), 110)
})

test('leave the live dot clear of both the venue and the elevated place name', () => {
  const gps = { x: 120, y: 160 }
  assert.equal(labelCenter(125, 158, 50, 390, [], gps), null)
  assert.equal(labelCenter(125, 218, 50, 390, [], gps), null)
  assert.equal(labelCenter(120, 235, 50, 390, [], gps), 120)
})

test('wide map lettering fits beside reception without losing the Imperial Hall pin', () => {
  const reception = { x: 157, y: 212, center: 157, r: 60 }
  const hall = labelCenter(243, 240, 72, 390, [reception])
  assert.ok(hall >= reception.center + reception.r + 72 + 7)
  assert.ok(hall - 72 < 243 && hall + 72 <= 382)
})

test('labels move clear of the buggy and download buttons while panning', () => {
  const tools = { left: 327, bottom: 172 }
  assert.equal(labelCenter(338, 155, 58, 390, [], undefined, tools), null)
  const shifted = labelCenter(282, 140, 58, 390, [], undefined, tools)
  assert.ok(shifted !== null && shifted + 58 < tools.left)
  assert.equal(labelCenter(308, 240, 58, 390, [], undefined, tools), 308)
})

test('measured Blair label widths leave room for both reception and the hall', () => {
  for (const [w, x, y, hallX, hallY] of [
    [390, 157, 212, 243, 240],
    [360, 145, 180, 222, 205],
  ]) {
    const next = { x: hallX, y: hallY, r: 77.5 }
    const center = labelCenter(x, y, 64.5, w, [], undefined, undefined, next)
    const hall = labelCenter(hallX, hallY, next.r, w, [{ x, y, center, r: 64.5 }])
    assert.ok(center !== null && hall !== null && hall - center >= 149)
  }
})
