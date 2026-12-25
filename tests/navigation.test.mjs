import test from 'node:test'
import assert from 'node:assert/strict'
import { createNavigation } from '../src/flight/navigation.ts'
import { perspective } from '../src/flight/projection.ts'

const view = { w: 390, h: 844, fov: 48, offsetX: -12, offsetY: -73 }
const initial = { x: 0, z: 0, pitch: 44, yaw: 31, distance: 200 }
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-6, `${x} != ${y}`)

function fixture({ reduced = false, button = false } = {}) {
  let time = 0
  let reads = 0
  const surface = Object.assign(new EventTarget(), {
    clientWidth: view.w,
    clientHeight: view.h,
    getBoundingClientRect: () => {
      reads++
      return { left: 22, top: 15, width: view.w, height: view.h }
    },
    closest: () => (button ? surface : null),
  })
  const nav = createNavigation(surface, initial, { view: () => view, reducedMotion: () => reduced })
  function send(type, id, x, y, attrs = {}) {
    const event = Object.assign(new Event(type, { cancelable: true }), {
      pointerId: id,
      clientX: x + 22,
      clientY: y + 15,
      button: 0,
      detail: 1,
      ...attrs,
    })
    Object.defineProperty(event, 'timeStamp', { value: (time += 16) })
    return surface.dispatchEvent(event)
  }
  return { nav, send, reads: () => reads }
}

test('dragging reads layout once and a stationary touch needs no camera loop', () => {
  const { nav, send, reads } = fixture()
  send('pointerdown', 1, 100, 420)
  for (let i = 1; i <= 25; i++) send('pointermove', 1, 100 + 4 * i, 420)
  const held = nav.getPose()
  assert.notEqual(held.x, initial.x)
  assert.equal(nav.moving(), false)
  assert.equal(nav.update(0.15), held)
  send('pointerdown', 2, 270, 420)
  for (let i = 1; i <= 12; i++) send('pointermove', 2, 270 + i, 420)
  assert.ok(nav.getPose().distance < held.distance)
  assert.equal(reads(), 1)
  send('pointerup', 1, 200, 420)
  send('pointerup', 2, 282, 420)
  send('pointerdown', 3, 150, 420)
  assert.equal(reads(), 2)
})

test('inertia ends at a hard map edge', () => {
  const { nav, send } = fixture()
  nav.flyTo({ x: 99, yaw: 0 }, 0)
  send('pointerdown', 1, 200, 420)
  send('pointermove', 1, 120, 420)
  send('pointerup', 1, 120, 420)
  close(nav.update(1 / 60).x, 110)
  assert.equal(nav.moving(), false)
})

test('pan and anchored zoom respect camera projection and composition offsets', () => {
  const { nav, send } = fixture()
  const point = () => perspective(view, nav.getPose())(15, 9)
  const p = point()
  send('pointerdown', 1, p.x, p.y)
  send('pointermove', 1, p.x - 45, p.y + 56)
  close(point().x, p.x - 45)
  close(point().y, p.y + 56)
  send('pointerup', 1, p.x - 45, p.y + 56)
  const anchor = point()
  nav.zoom(1.5, anchor)
  nav.zoom(2, anchor)
  for (let i = 0; i < 25; i++) {
    nav.update(1 / 60)
    close(point().x, anchor.x)
    close(point().y, anchor.y)
  }
  close(nav.getPose().distance, 200 / 3)
})

test('a simultaneous twist, pinch and drag preserves the midpoint on the ground', () => {
  const { nav, send } = fixture()
  const { x, y } = perspective(view, initial)(-5, 12)
  send('pointerdown', 1, x - 50, y)
  send('pointerdown', 2, x + 50, y)
  send('pointermove', 1, x - 40, y - 70)
  send('pointermove', 2, x + 80, y + 90)
  const pose = nav.getPose()
  close(pose.distance, 100)
  close(pose.yaw, initial.yaw + (Math.atan2(4, 3) * 180) / Math.PI)
  const p = perspective(view, pose)(-5, 12)
  close(p.x, x + 20)
  close(p.y, y + 10)
  send('pointerup', 1, x - 40, y - 70)
  send('pointerup', 2, x + 80, y + 90)
  assert.equal(nav.moving(), false)
})

test('parallel vertical drag tilts in place and camera stays above the roofline', () => {
  const { nav, send } = fixture()
  for (const id of [1, 2]) send('pointerdown', id, id * 130, 420)
  for (const id of [1, 2]) send('pointermove', id, id * 130, 300)
  for (const id of [1, 2]) send('pointerup', id, id * 130, 300)
  assert.deepEqual(nav.getPose(), { ...initial, pitch: 24 })
  nav.zoom(50)
  for (let i = 0; i < 24; i++) {
    const p = nav.update(1 / 60)
    assert.ok(p.distance * Math.sin((p.pitch * Math.PI) / 180) >= 19.5 - 1e-8)
  }
  close(nav.getPose().distance, 28)
  nav.flyTo({ x: 300, z: -300, pitch: 92, distance: 900 }, 0)
  assert.deepEqual(nav.getPose(), { ...initial, x: 110, z: -185, pitch: 86, distance: 800 })
})

test('pan inertia is time based and stops at pointer down or with reduced motion', () => {
  function swipe(reduced = false) {
    const { nav, send } = fixture({ reduced })
    send('pointerdown', 1, 150, 400)
    send('pointermove', 1, 180, 410)
    send('pointerup', 1, 180, 410)
    return { nav, send }
  }
  const { nav, send } = swipe()
  const fast = swipe().nav
  const still = swipe(true).nav
  const first = nav.getPose()
  for (let i = 0; i < 24; i++) fast.update(1 / 120)
  nav.update(0.2)
  close(nav.getPose().x, fast.getPose().x)
  close(nav.getPose().z, fast.getPose().z)
  assert.notEqual(nav.getPose().x, first.x)
  assert.deepEqual(still.update(0.2), first)
  send('pointerdown', 1, 180, 410)
  assert.equal(nav.moving(), false)
  still.rotate(45)
  close(still.getPose().yaw, initial.yaw + 45)
})

test('venue taps survive, drags suppress clicks, and map double taps zoom', () => {
  for (const button of [false, true]) {
    const { nav, send } = fixture({ button, reduced: true })
    for (let i = 0; i < 2; i++) {
      send('pointerdown', 1, 150, 400)
      send('pointerup', 1, 150, 400)
      assert.ok(send('click', 1, 150, 400))
    }
    close(nav.getPose().distance, button ? 200 : 200 / 1.8)
    send('pointerdown', 1, 150, 400)
    send('pointermove', 1, 200, 400)
    send('pointerup', 1, 200, 400)
    assert.equal(send('click', 1, 200, 400), false)
    assert.ok(send('click', 1, 200, 400, { detail: 0 }))
  }
})

test('shortest scripted turn, queued rotation, mouse orbit, wheel and cleanup', () => {
  const { nav, send } = fixture()
  nav.flyTo({ yaw: 350 }, 1)
  close(nav.update(0.5).yaw, 10.5)
  nav.rotate(45)
  nav.rotate(45)
  close(nav.update(1).yaw, 80)
  send('pointerdown', 1, 160, 380, { button: 2 })
  send('pointermove', 1, 190, 405)
  send('pointerup', 1, 190, 405)
  assert.ok(nav.getPose().yaw > 80 && nav.getPose().pitch > 44)
  send('wheel', 1, 150, 400, { deltaY: -80 })
  const end = nav.update(1)
  assert.ok(end.distance < initial.distance)
  nav.dispose()
  send('wheel', 1, 150, 400, { deltaY: 80 })
  assert.deepEqual(nav.update(1), end)
})
