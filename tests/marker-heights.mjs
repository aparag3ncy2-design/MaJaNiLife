// Run against a local Vite dev server. Probe the actual batched geometry,
// including rooftop equipment and domes, rather than the nominal wall height.
import assert from 'node:assert/strict'
import { webkit } from 'playwright'

const url = new URL(process.env.PREVIEW_URL ?? 'http://127.0.0.1:5173')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
const browser = await webkit.launch({ executablePath: process.env.WEBKIT })
try {
  const page = await browser.newPage()
  await page.route('**/__heights', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<body></body>' }),
  )
  await page.goto(new URL('/__heights', url).href)
  const result = await page.evaluate(async (night) => {
    const { Raycaster, Vector3 } = await import('/@id/three')
    const { makeBuildings } = await import('/src/flight/buildings.ts')
    const { groundHeight, markerHeight, roomHeight, world } =
      await import('/src/flight/registration.ts')
    const { landmarks } = await import('/src/geo.ts')
    const { roomLocation } = await import('/src/roomLocations.ts')
    const { findPlace } = await import('/src/places.ts')
    const buildings = makeBuildings(night)
    buildings.updateMatrixWorld()
    // The detached solar rectangle behind A/B has three floors, independent
    // of Block B's taller return. Check the central bay on the drive side.
    const [sx, sz] = world([781, 1208])
    const across = new Vector3(Math.cos(0.26), 0, Math.sin(0.26))
    for (const height of [1.97, 5.38, 9.02]) {
      const start = new Vector3(sx, height, sz).addScaledVector(across, -9)
      const [pane] = new Raycaster(start, across, 0, 3).intersectObject(buildings)
      if (pane?.object.name !== 'Buildings • pane')
        throw Error('Missing rear solar block windows at ' + height)
    }
    const above = new Vector3(sx + 2.93 * across.z, 20, sz - 2.93 * across.x)
    const hits = new Raycaster(above, new Vector3(0, -1, 0)).intersectObject(buildings)
    for (const [finish, expected] of [['roof', 10.92], ['solar', 11.28]]) {
      const face = hits.find(({ object }) => object.name === 'Buildings • ' + finish)
      if (!face || Math.abs(face.point.y - expected) > 0.02)
        throw Error('Incorrect rear solar block ' + finish + ' height')
    }
    const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0))
    const rows = []
    function probe(label, point, pin, room) {
      const [x, z] = world(point)
      ray.ray.origin.set(x, 100, z)
      const hits = ray.intersectObject(buildings)
      const hit = hits.find(({ object }) => !object.material.transparent)
      const top = Math.max(groundHeight(x, z), hit?.point.y ?? -Infinity)
      // Solar panels may be the first hit. There must also be a roof below
      // each room pin, even for a rear bay or a cottage beside the lightwell.
      const roof = hits.some(({ object }) => object.name === 'Buildings • roof')
      rows.push({ label, room, pin, top, roof, material: hit?.object.name })
    }
    for (const [id, point] of Object.entries(landmarks)) probe(id, point, markerHeight(id), false)
    for (let number = 100; number < 10000; number++) {
      const unit = roomLocation(String(number))
      if (unit.id === 'rooms') continue
      const location = unit.cottage?.location ?? findPlace(unit.id).location
      probe(unit.title, unit.point, roomHeight(location), true)
    }
    return rows
  }, !!process.env.NIGHT)
  const rooms = result.filter((r) => r.room)
  assert.equal(rooms.length, 118)
  for (const [label, height] of [['Room 101', 12], ['Room 114', 15.6], ['Room 126', 15.6]]) {
    assert.ok(rooms.find((r) => r.label === label)?.top >= height, label + ' lost a floor')
  }
  if (process.env.VERBOSE) console.table(result)
  const failures = result.filter((r) => !(r.pin > r.top) || (r.room && !r.roof))
  assert.deepEqual(failures, [])
  console.log(rooms.length, 'room pins and', result.length - rooms.length, 'landmarks clear the model')
} finally {
  await browser.close()
}
