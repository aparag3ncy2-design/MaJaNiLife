// Run against the local Vite dev server. Look through the actual map renderer at
// fixed survey angles without exposing a camera or test entry point in the app.
import { chromium, webkit } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { gardenLevel, terraceHeight, world } from '../src/flight/registration.ts'
const url = new URL(process.env.PREVIEW_URL ?? 'http://127.0.0.1:5174')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
const dir = process.env.VIEWS ?? '/private/tmp/royal-architecture'
mkdirSync(dir, { recursive: true })
// X and Y on the ground plan, target elevation, camera bearing, pitch, distance.
const views = {
  southPlan: [540,1220,0,0,89.9,142],
  santorini: [516,1328,1,0,85,52],
  amphitheatrePlan: [495,1332.3,0,8.1,89.9,23.68],
  amphitheatreSeats: [486,1336,0.6,86,32,22],
  woods: [477,1240,3,-74,54,93],
  terraceJunction: [391,1157,4,0,81,74],
  woodlandDrive: [398,1164,3.5,-145,35,60],
  rearSolar: [781,1208,5.5,104,29,42],
  rearSolarPlan: [781,1208,9,0,89,48],
  lawnOverview: [690,755,0,-114,89,158],
  lawnSpa: [690,932,1,0,57,35],
  lawnHall: [739,710,1,113,57,45],
  lawnNorth: [651,605,1,160,63,65],
  lawnAccess: [703,632,0,90,68,58],
  spaPatios: [581,974,9,24,84,44],
  restArea: [425,1180,5,35,56,28],
  necklace: [471, 1169, 5, -92, 52, 35],
  blockAFountain: [646, 1098, 1, -47, 36, 22],
  blockBFountain: [604, 1308, 1, -47, 36, 22],
  blockBPlan: [608, 1304, 0, -100, 89.9, 76],
  blockBFront: [602, 1311, 1, -106, 57, 60],
  southSurvey: [594, 1173, 0, 126, 89.9, 173],
  southBirdseye: [577, 1175, 4, 126, 55, 171],
  guestCourt: [562, 1165, 4, -152, 37, 104],
  northSurvey: [790, 542, 0, 0, 89.9, 193],
  spaTop: [630, 1007, 0, 0, 89.9, 48],
  // Reproduce the satellite bearing with very little perspective distortion.
  spaSurvey: [625, 1025, 0, -17.7, 89.999, 289, 9.5],
  spaAerial: [624, 1017, 2, 22, 40, 36],
  spaEntry: [624, 1013, 0, 19, 12, 9.6],
  spaFront: [624, 1003, 2.5, 12, 18, 36],
  gateInside: [556, 235, -7, 36, 32, 23],
  parkingSurvey: [639, 381, 0, -14.5, 89.99, 492, 12],
  approach: [617, 326, -3, -123, 24, 78],
  spaGap: [601, 1077, 0, -17.7, 89.99, 300, 10.8],
  lawnDescent: [691, 937, 0.8, -7, 28, 21],
  rearDrive: [708, 1337, 0, 0, 89.9, 83],
  rearEnd: [699, 1422, 4.6, 35, 26, 55],
  wingA: [673, 1094, 2, -64, 27, 29],
  wingB: [637, 1308, 1, -126, 19, 24],
  serviceLane: [728, 1358, 0, 172, 17, 22],
  hallSide: [857, 682, 5, 92, 17, 67],
  hallGate: [924, 665, 0, 0, 89.9, 62],
  hallRear: [840, 676, 5, -166, 31, 72],
  lobbyRear: [773, 526, 4, 60, 27, 62],
  cottageWell: [391, 1099, 12, 39, 57, 22],
  cottageRear: [494, 1051, gardenLevel + 1, -149, 28, 35],
  cottageGates: [511, 1104, terraceHeight + 1.4, 21, 17, 31],
  lowerPools: [497, 1102, terraceHeight + 0.55, 24, 62, 22],
  westWall: [389, 1166, 2.5, 32, 29, 18],
  westJunction: [386, 1184, 1, -104, 47, 28],
  westLane: [370, 1158, 2.5, -96, 74, 57],
  spaWall: [601, 1055, 2.5, 42, 26, 17],
  spaCorner: [602, 1054, 2.5, -13, 55, 22],
  northRoad: [613, 926, 4, -115, 58, 21],
  northEntry: [611, 931, 4, 164, 30, 30],
  northCorner: [615, 930, 4, 24, 89, 64],
  cottageLink: [582, 922, 7.5, -104, 44, 27],
  cottageLinkPlan: [577, 927, 7, -114, 89, 43],
  cottageLinkGrade: [574, 904, 7, 169, 29, 45],
  spaDrive: [620, 943, 4, 123, 34, 42],
  westPassage: [452, 1103, terraceHeight + 3, 26, 46, 25],
  eastPassage: [554, 1028, terraceHeight + 3, 53, 53, 28],
  cottageOverhead: [480, 1060, 6, 0, 89.9, 80],
  cottagePool: [490, 1110, 7, 32, 11, 96],
  lawnSteps: [470, 1152, terraceHeight, 15, 42, 24],
  westApproach: [457, 1117, terraceHeight + 2, 3, 21, 34],
  eastApproach: [566, 1037, terraceHeight + 2, 67, 23, 29],
  westLanding: [447, 1084, gardenLevel, -162, 56, 23],
  eastLanding: [527, 1017, gardenLevel, -116, 55, 24],
  westBend: [339, 1094, 7, -74, 35, 40],
  westCurve: [340, 1098, 7, -46, 43, 39],
  rearBend: [563, 949, 8, 164, 38, 39],
  amangiri: [469, 975, gardenLevel, -26, 60, 61],
  upperGarden: [460, 1024, gardenLevel, -154, 56, 85],
  hallFront: [763, 714, 4.6, -69.7, 16, 60],
  poolDeck: [599, 1169, 2, -109, 22, 52],
  poolLanding: [590, 1242, 0, -121, 65, 17],
  poolSurrounds: [566, 1162, 0, 133.3, 89.9, 61],
  poolSteps: [554, 1226, 0, 106, 54, 31],
  phone: [534, 997, 7, -99, 45, 28],
  right: [528, 990, 5.4, 91, 61, 28],
  side: [487, 1064, 6, -166, 55, 30],
  kiosk: [579, 1095, 3.4, 34, 34, 39],
  lawn: [439, 1178, 4.5, 0, 38, 50],
  bistro: [610, 1012, 4, 117, 39, 47],
  portico: [711, 491, 4, -144, 31, 43],
  north: [535, 997, 7, -91, 45, 29],
  inners: [537, 996, 5, -98, 73, 31],
  bend: [565, 986, 5, -85, 83, 62],
  west: [497, 1045, 6, -140, 56, 42],
  end: [406, 1069, 6, 166, 50, 43],
  doors: [502, 1099, 7, 28, 35, 38],
  terrace: [475, 1101, 6, 26, 33, 80],
  tops: [448, 1095, 7, 0, 80, 86],
  pool: [549, 1140, 5, 43, 28, 88],
  hotel: [687, 1110, 6, -104, 27, 64],
  hall: [823, 682, 6, -62, 33, 70],
  reception: [721, 506, 6, -140, 32, 66],
  garden: [511, 1321, 2, 32, 40, 50],
  gate: [556, 235, -9, -144, 33, 43],
  aerial: [627, 817, 4, -112, 41, 261],
}
const browser = process.env.RENDERER === 'webgl'
  ? await chromium.launch({
      executablePath: process.env.CHROMIUM,
      args: ['--enable-unsafe-swiftshader', '--disable-features=WebGPUService'],
    })
  : await webkit.launch({ executablePath: process.env.WEBKIT })
try {
  const page = await browser.newPage({
    viewport: process.env.PHONE ? { width: 360, height: 680 } : { width: 920, height: 620 },
    deviceScaleFactor: Number(process.env.SCALE || 1),
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/__survey', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<body style="margin:0"><canvas style="display:block;width:100vw;height:100vh"></canvas></body>',
    }),
  )
  await page.goto(new URL('/__survey', url).href)
  const stats = await page.evaluate(async (night) => {
    const { makeBuildings } = await import('/src/flight/buildings.ts')
    const { gardenLevel, groundHeight, terraceHeight, world } = await import('/src/flight/registration.ts')
    const { cottageBlocks, cottageOrigin, curves, row } = await import('/src/flight/cottages.ts')
    const { route } = await import('/src/geo.ts')
    const { Mesh, Raycaster, Vector3 } = await import('/@id/three')
    const group = makeBuildings(night)
    group.updateMatrixWorld()
    const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0))
    // Compare the routed centreline with the assembled mesh on every flight
    // and its approaches. A ray from head height catches walls across a landing.
    const { resortTerrain } = await import('/src/flight/terrain.ts')
    const { H } = await import('/src/flight/soil.ts')
    const terrain = new Mesh(resortTerrain())
    terrain.rotation.x = -Math.PI / 2
    terrain.position.z = world([640, H / 2])[1]
    terrain.updateMatrixWorld()
    for (const [start, stop] of [
      ['cottage', 'gardenWest'], ['car', 'gardenWest'],
      ['cottageApproach', 'eastCourts'], ['lawn', 'cottageTip'], ['lawn', 'woodlandPatio'],
      ['eastCourts', 'westLanding'], ['westCourts', 'westLanding'], ['laneEast', 'westCourts'],
      ['woodlandPatio', 'path'], ['gardenLane', 'gardenWest'], ['laneJunction', 'deck'],
      ['gardenLane', 'necklace'], ['westPool', 'necklace'], ['pool', 'spa'],
      ['poolGate', 'pool'], ['roomTurn', 'spaWalk'],
    ]) {
      const path = route(start, stop).path.map(world)
      for (let i = 1; i < path.length; i++) {
        const [x, z] = path[i - 1], [u, v] = path[i]
        const samples = Math.ceil(Math.hypot(u - x, v - z) / 0.2)
        for (let j = 0; j <= samples; j++) {
          const a = x + (u - x) * j / samples, b = z + (v - z) * j / samples
          const h = groundHeight(a, b)
          ray.ray.origin.set(a, h + 1.8, b)
          const hit = ray.intersectObjects([group, terrain]).find(({ object }) => !object.material.transparent)
          if (!hit || Math.abs(hit.point.y - h) > 0.21)
            throw Error(`Blocked or missing paving on ${start} walk at segment ${i}, sample ${j}, height ${h}, hit ${hit?.object.name} ${hit?.point.y}`)
        }
      }
    }
    // The roof and both terracotta sweeps frame a single dry green return.
    const { spaRoofHeight, spaCanopyHeight } = await import('/src/flight/pavilion.ts')
    for (const [u, v, height, material] of [
      [620, 990, spaRoofHeight - 0.17, 'plaster'], [640, 1042, spaCanopyHeight, 'plaster'],
      [633, 962, spaRoofHeight - 0.17, 'plaster'], [653, 1001, spaCanopyHeight, 'plaster'],
      [636.2, 1019.9, spaCanopyHeight + 0.02, 'plaster'],
      [607, 1055, 0.034, 'turf'], [605, 1034, 0.034, 'turf'],
      [599, 1046, 0.034, 'turf'], [614, 1036, 0.034, 'turf'], [594, 1064, 0.034, 'turf'],
    ]) {
      const [x, z] = world([u, v])
      ray.ray.origin.set(x, spaRoofHeight + 1, z)
      const hit = ray.intersectObject(group).find(({ object }) => !object.material.transparent)
      if (hit?.object.name !== 'Buildings • ' + material || Math.abs(hit.point.y - height) > 0.01)
        throw Error(`Unexpected spa surface at ${u}, ${v}: ${hit?.object.name} at ${hit?.point.y}`)
    }
    const [west, north] = world([592, 955]), [east, south] = world([670, 1068])
    const vertex = new Vector3()
    for (const mesh of group.children.filter(m => m.name === 'Buildings • water')) {
      const pos = mesh.geometry.attributes.position
      for (let i = 0; i < pos.count; i++) {
        const { x, z } = vertex.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
        if (west < x && x < east && north < z && z < south) throw Error('Unexpected water at Tamara Spa')
      }
    }
    // Check every patio against the assembled water or dry tile surface.
    const [ox, oz] = world(cottageOrigin)
    for (const block of cottageBlocks) {
      const curve = curves(block)
      for (const side of ['front', 'rear']) {
        const base = side === 'front' ? terraceHeight : gardenLevel
        for (const court of row(curve, block[side])) {
          const [u, v] = court.at(0.25, 0.5)
          ray.ray.origin.set(ox + u, base + 1.5, oz + v)
          const hit = ray.intersectObject(group).find(({ object }) => !object.material.transparent)
          const dry = court.dryRoom !== undefined
          const material = dry ? 'paving' : 'water'
          const level = base + (dry ? 0.48 : 0.516)
          if (hit?.object.name !== 'Buildings • ' + material || Math.abs(hit.point.y - level) > 0.01)
            throw Error(`Missing ${side} ${material} for ${court.dryRoom ?? 'plunge pool'} at ${u}, ${v}`)
        }
      }
    }
    // The west opening joins the road directly. The spa side retains its rail.
    for (const { name, head, foot } of [
      { name: 'west', head: [389.79, 1156.35], foot: [387, 1189] },
      { name: 'spa', head: [589.97, 1051.03], foot: [621, 1062] },
    ]) {
      const [x, z] = world(head)
      const [u, v] = world(foot)
      ray.ray.direction.set(0, -1, 0)
      for (const t of [0.15, 0.4, 0.65, 0.9]) {
        ray.ray.origin.set(x + (u - x) * t, terraceHeight + 1.25, z + (v - z) * t)
        const hit = ray.intersectObject(group).find(({ object, point }) =>
          !object.material.transparent && point.y > 0.1)
        if (hit) throw Error(`Unexpected ${hit.object.name} below ${name} terrace at ${t}, height ${hit.point.y}`)
      }
      ray.ray.direction.set(x - u, 0, z - v).normalize()
      ray.ray.origin.set(x, terraceHeight + 0.96, z).sub(ray.ray.direction)
      const rail = ray.intersectObject(group).some(({ distance }) => Math.abs(distance - 1) < 0.1)
      if (rail !== (name === 'spa')) throw Error('Incorrect rail at ' + name + ' terrace')
    }
    ray.ray.direction.set(0, -1, 0)
    // The mapped road at 1101 must be open across its width. Cast from
    // above railing height, checking the assembled walls as well as treads.
    const road = route('lawn', 'cottageBend').path.map(world)
    for (let i = 1; i < road.length; i++) {
      const [x, z] = road[i - 1], [u, v] = road[i]
      const dx = u - x, dz = v - z, length = Math.hypot(dx, dz)
      // Allow 3 m on the drive. The walk narrows beyond the paved landing.
      const halfWidth = i === road.length - 1 ? 1.2 : 1.5
      for (let k = 0; k <= 6; k++) {
        for (const side of [-halfWidth, 0, halfWidth]) {
          ray.ray.origin.set(x + dx * k / 6 + side * dz / length, terraceHeight + 1.25,
            z + dz * k / 6 - side * dx / length)
          const hit = ray.intersectObject(group).find(({ object }) => !object.material.transparent)
          if (hit && hit.point.y > terraceHeight + 0.01)
            throw Error(`Obstruction on north cottage road at segment ${i}, sample ${k}, side ${side}`)
        }
      }
    }
    return group.children.map(({ name, geometry }) => {
      const { position } = geometry.attributes
      for (const attr of Object.values(geometry.attributes))
        if (!attr.array.every(Number.isFinite)) throw Error(name + ' has invalid vertices')
      if (!geometry.index.array.every((i) => i < position.count)) throw Error(name + ' index')
      return [name, position.count]
    })
  }, !!process.env.NIGHT)
  for (const [name, count] of stats) assert.ok(count < 65536, name + ' needs 32-bit indices')
  console.log(stats.length, 'architecture batches with finite 16-bit indexed geometry')
  const backend = await page.evaluate(async (night) => {
    const { startWorld } = await import('/src/flight/start.ts')
    const ctrl = new AbortController()
    const view = {
      w: innerWidth,
      h: innerHeight,
      fov: 52,
      offsetX: 0,
      offsetY: 0,
      top: 0,
      bottom: 0,
    }
    const params = { pose: { x: 0, z: 55, yaw: 0, pitch: 55, distance: 100 }, view, elapsed: 0.5 }
    const scene = await startWorld(
      document.querySelector('canvas'),
      night,
      ctrl.signal,
      () => {
        throw Error('Renderer failed')
      },
      () => params,
    )
    window.shot = async ({ fov, ...pose }) => {
      params.pose = pose
      view.fov = fov
      for (let i = 0; i < 6; i++) {
        await new Promise(requestAnimationFrame)
        params.elapsed += 0.016
        scene.draw()
      }
    }
    return scene.backend
  }, !!process.env.NIGHT)
  console.log(backend)
  let previous
  for (const name of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(views)) {
    const [u, v, h, yaw, pitch, distance, fov = 52] = views[name]
    const [x, z] = world([u, v])
    const dz = h / Math.tan((pitch * Math.PI) / 180)
    await page.evaluate((p) => window.shot(p), {
      x: x - dz * Math.sin((yaw * Math.PI) / 180),
      z: z - dz * Math.cos((yaw * Math.PI) / 180),
      yaw,
      pitch,
      distance,
      fov,
    })
    const frame = await page.screenshot({ path: dir + '/' + name + '.png' })
    assert.ok(!previous || !previous.equals(frame), 'Camera did not update')
    previous = frame
    console.log(name)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
