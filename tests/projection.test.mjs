import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { frameRoute, line, overview, perspective, rad } from '../src/flight/projection.ts'
import { landmarks, nodes, route } from '../src/geo.ts'
import { world, groundHeight, roomHeight } from '../src/flight/registration.ts'
import { roomPin } from '../src/roomLocations.ts'

const view = { w: 390, h: 844, fov: 57, top: 63, bottom: 210, offsetX: 0, offsetY: -73.5 }
test('portrait opening keeps the cottages and guest wing clear of the phone controls', () => {
  for (const [w, h, reserved] of [
    [320, 568, 112],
    [360, 680, 118],
    [390, 844, 142],
    [430, 932, 168],
  ]) {
    const phone = { ...view, w, h, offsetY: 0 }
    const project = perspective(phone, overview(phone))
    for (const point of [
      [344, 1092],
      [682, 1425],
      [653, 1429],
      [745, 529],
      [839, 678],
      [549, 1175],
    ]) {
      const { x, y } = project(...world(point))
      assert.ok(x > 8 && x < w - 8 && y > 72 && y < h - reserved, point + ' clipped at ' + w)
    }
    assert.equal(overview(phone, true).yaw, 0)
  }
})
test('landscape follows the printed plan until the guest resets to north', () => {
  for (const [w, h] of [[844, 390], [1024, 768], [1280, 800]]) {
    const screen = { ...view, w, h, fov: 63, offsetY: 0 }
    const project = perspective(screen, overview(screen))
    const at = (id) => project(...world(landmarks[id]))
    assert.ok(at('gate').x < at('lobby').x && at('lobby').x < at('fountain').x)
    assert.ok(at('hall').y < at('lobby').y && at('endWing').y < at('villasWest').y)
    for (const id of Object.keys(landmarks)) {
      const { x, y } = at(id)
      assert.ok(x > 0 && x < w && y > 0 && y < h, id + ' clipped at ' + w)
    }
    assert.equal(overview(screen, true).yaw, 0)
  }
})
test('pins, ground routes and live GPS agree with the Three.js camera through 360 degrees', () => {
  for (const pitch of [25, 39, 57, 84])
    for (const yaw of [0, 40, 90, 174, 214, 295, 359]) {
      const p = { x: 14, z: -12, yaw, pitch, distance: 159 }
      const project = perspective(view, p)
      const camera = new PerspectiveCamera(view.fov, view.w / view.h, 0.65, 6700)
      camera.setViewOffset(view.w, view.h, -view.offsetX, -view.offsetY, view.w, view.h)
      const r = p.distance * Math.cos(pitch * rad)
      camera.position.set(
        p.x + r * Math.sin(yaw * rad),
        p.distance * Math.sin(pitch * rad),
        p.z + r * Math.cos(yaw * rad),
      )
      camera.lookAt(p.x, 0, p.z)
      camera.updateMatrixWorld()
      for (const point of Object.values(nodes))
        for (const y of [0, 0.25, 13]) {
          const [x, z] = world(point)
          const xy = project(x, z, y)
          if (xy.depth < 1) continue
          const clip = new Vector3(x, y, z).project(camera)
          assert.ok(Math.abs(xy.x - ((clip.x + 1) * view.w) / 2) < 0.001)
          assert.ok(Math.abs(xy.y - ((1 - clip.y) * view.h) / 2) < 0.001)
        }
    }
})
test('live route points fit above the directions panel on small and large phones', () => {
  for (const [w, h, bottom] of [
    [320, 568, 192],
    [390, 844, 210],
    [430, 932, 226],
  ]) {
    const v = { ...view, w, h, bottom, offsetY: (view.top - bottom) / 2 }
    for (const stop of Object.keys(nodes)) {
      const walk = route([556, 235], stop).path.map(world)
      const frame = frameRoute(v, walk)
      assert.ok(frame.distance <= 800)
      const screen = perspective(v, frame)
      for (const p of walk) {
        const { x, y } = screen(...p, groundHeight(...p) + 0.25)
        assert.ok(x >= 34 && y > v.top + 32 && x < w - 34 && y < h - bottom - 32)
      }
    }
  }
})
test('room searches keep the red pin between the search bar and directions', () => {
  const paths = new Map()
  for (let n = 100; n <= 3333; n++) {
    const room = roomPin(String(n))
    if (!room) continue
    const blockA = room.id === 'blockA'
    const stop = room.cottage?.stop ?? (blockA ? 'blockAEntry' : 'blockBEntry')
    const height = roomHeight(room.cottage?.location ?? (blockA ? 'northWing' : 'endWing'))
    const point = world(room.point)
    for (const from of ['gate', 'spa', 'pool', 'fountain']) {
      const key = from + '-' + stop
      if (!paths.has(key)) paths.set(key, route(from, stop).path.map(world))
      const points = [...paths.get(key), point]
      for (const [w, h, top, bottom, fov] of [
        [320, 568, 151, 281, 57],
        [390, 844, 157, 372, 57],
        [340, 375, 151, 76, 63], // map space beside the landscape card
      ]) {
        const v = { w, h, top, bottom, fov, offsetX: 0, offsetY: (top - bottom) / 2 }
        const pose = frameRoute(v, points, height)
        // Navigation caps zoom-out even when a route spans the entire resort.
        pose.distance = Math.min(800, pose.distance)
        const { x, y } = perspective(v, pose)(...point, height)
        assert.ok(x >= 15 && x <= w - 15 && y >= top + 6 && y < h - bottom, key + ' ' + n)
      }
    }
  }
})
test('the route disappears behind the camera without mirroring', () => {
  const screen = perspective(view, { x: 0, z: 0, pitch: 25, yaw: 0, distance: 65 })
  assert.equal(line([screen(0, 119), screen(-10, 150)]), '')
  const clipped = line([screen(0, 0), screen(2, 116), screen(5, 14)])
  assert.equal(clipped.split('M').length, 3)
  assert.doesNotMatch(clipped, /NaN|Infinity/)
})
