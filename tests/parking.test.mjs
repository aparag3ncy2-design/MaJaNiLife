import test from 'node:test'
import assert from 'node:assert/strict'
import { distance, inside, landmarks, meterPerPixel, nodes, route } from '../src/geo.ts'
import { islands, parkingPoints, strips } from '../src/parking.ts'
import { labelCenter } from '../src/labels.ts'
import { overview, perspective } from '../src/flight/projection.ts'
import { groundHeight, markerHeight, routeSurface, world } from '../src/flight/registration.ts'
import { entranceLevel, entranceYaw } from '../src/flight/arrival.ts'

test('the gate faces the uphill lobby across three distinct parking terraces', () => {
  const height = id => groundHeight(...world(landmarks[id]))
  assert.equal(height('gate'), entranceLevel)
  assert.equal(height('gateCars'), entranceLevel)
  assert.equal(height('busParking'), entranceLevel)
  assert.ok(height('parkingThree') > height('gate'))
  assert.ok(height('parkingTwo') > height('parkingThree'))
  assert.ok(height('parkingOne') > height('parkingTwo'))
  assert.equal(height('parkingOne'), height('lobby'))
  assert.equal(height('lobby'), 0)
  const [x, z] = world(landmarks.gate)
  const [u, v] = world(landmarks.lobby)
  assert.ok(Math.abs(Math.atan2(x - u, z - v) - entranceYaw) < 0.1)
  for (const id of ['gateCars', 'busParking'])
    assert.ok(route('gate', id).path.includes(nodes.apron))
})

test('the drawn route climbs the bend and enters each aisle from its open end', () => {
  for (const stop of ['parkingThree', 'parkingTwo', 'parkingOne', 'reception']) {
    const { path } = route('gate', stop)
    const surface = routeSurface(path)
    assert.deepEqual(surface[0], [...world(nodes.gate), entranceLevel])
    assert.deepEqual(surface.at(-1), [...world(nodes[stop]), groundHeight(...world(nodes[stop]))])
    assert.ok(surface.length > path.length)
    for (let i = 1; i < surface.length; i++) {
      const [a, b, h] = surface[i - 1]
      const [x, z, y] = surface[i]
      assert.ok(y >= h - 0.001, stop + ' descends on its way up')
      assert.ok(Math.abs(groundHeight((x + a) / 2, (z + b) / 2) - (h + y) / 2) < 0.07)
    }
  }
})

test('the three forecourt dividers and separate vehicle bays match the printed plan', () => {
  assert.deepEqual(
    islands.map(({ gateSide, lobbySide }) => [gateSide, lobbySide]),
    [[10, 16], [17, 15], [10, 15]],
  )
  const { guard, gateCars, busParking, golfCarts } = strips
  assert.deepEqual([guard.count, gateCars.count, busParking.count, golfCarts.count], [2, 6, 4, 14])
  assert.ok(golfCarts.depth < gateCars.depth && gateCars.depth < busParking.depth)
  assert.deepEqual(gateCars.at(gateCars.end, 0), busParking.at(busParking.start, 0))
  for (const [id, { at, start, end, depth }] of Object.entries(strips)) {
    for (const point of [at(start, 0), at(end, 0), at(end, depth), at(start, depth)]) {
      assert.ok(inside(point), id)
      assert.ok(point[0] + 0.45 * point[1] > 574.5 + 52, id + ' clear of the highway')
    }
  }
})

test('all six parking destinations have nearby paths, with the highway bays reached via Gate 1', () => {
  assert.equal(Object.keys(parkingPoints).length, 6)
  for (const [id, point] of Object.entries(parkingPoints)) {
    const { path } = route('reception', id)
    assert.ok(distance(point, path.at(-1)) * meterPerPixel < 6, id)
    assert.equal(path.includes(nodes.gate), id === 'gateCars' || id === 'busParking', id)
    assert.ok(route('gate', id).meters > 0)
  }
  const fromGate = ['parkingThree', 'parkingTwo', 'parkingOne', 'golfCarts']
    .map((id) => route('gate', id).meters)
  assert.deepEqual(fromGate, [...fromGate].sort((a, b) => a - b))
})

test('parking and reception have space on the smallest phone overview', () => {
  const view = { w: 320, h: 568, fov: 57, offsetX: 0, offsetY: 0 }
  const project = perspective(view, overview(view))
  const pin = (id) => project(...world(landmarks[id]), markerHeight(id))
  const { x, y } = pin('lobby')
  const tools = { left: 211, bottom: 112 }
  const r = 54
  const center = labelCenter(x, y, r, view.w, [], undefined, tools, { ...pin('hall'), r: 67 })
  assert.notEqual(center, null)
  const sign = pin('parking')
  const parking = labelCenter(sign.x, sign.y, 15, view.w, [{ x, y, center, r }], undefined, tools)
  assert.notEqual(parking, null)
  assert.ok(parking >= 23 && parking + 15 < center - r)
})
