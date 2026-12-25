// Refresh all guest-facing views of the model together after a scene change.
// Run against the local Vite development server.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { webkit } from 'playwright'

const url = new URL(process.env.PREVIEW_URL ?? 'http://127.0.0.1:5173/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
const browser = await webkit.launch({ executablePath: process.env.WEBKIT })
const frames = new Map()
try {
  for (const theme of ['day', 'night']) {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('**/__map_previews', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><canvas></canvas>' }),
    )
    await page.goto(new URL('/__map_previews', url).href)
    const views = await page.evaluate(async (night) => {
      const { startWorld } = await import('/src/flight/start.ts')
      const { overview } = await import('/src/flight/projection.ts')
      const { world } = await import('/src/flight/registration.ts')
      const shots = {}
      const light = night ? 'night' : 'day'
      const ctrl = new AbortController()
      const canvas = document.querySelector('canvas')
      const view = {
        w: 585,
        h: 1266,
        fov: 57,
        offsetX: 0,
        offsetY: 0,
        top: 0,
        bottom: 0,
      }
      let pose = overview({ w: 390, h: 844 })
      const scene = await startWorld(
        canvas,
        night,
        ctrl.signal,
        () => {
          throw new Error('Failed to render the resort')
        },
        () => ({ view, pose, elapsed: 0.5, pixelRatio: 1 }),
      )
      await Promise.all(
        ['aravalli-sky', 'scrub', 'neem'].map(async (name) => {
          const texture = new Image()
          texture.src = '/flight/' + name + '.webp'
          await texture.decode()
        }),
      )
      const output = document.createElement('canvas')
      const ctx = output.getContext('2d')

      // Render the actual opening camera and guide thumbnails with no UI.
      // Read the frame in the same task, before the GPU clears its buffer.
      async function render(name, w, h, camera, fov = 52) {
        Object.assign(view, { w, h, fov })
        pose = camera
        await new Promise(requestAnimationFrame)
        scene.draw()
        output.width = w
        output.height = h
        ctx.drawImage(canvas, 0, 0)
        const pixels = ctx.getImageData(0, 0, w, h).data
        if (pixels.every((value, i) => value === pixels[i % 4]))
          throw new Error('Empty 3D preview for ' + name)
        shots[name] = output.toDataURL().split(',')[1]
      }
      await render('flight/first-' + light, view.w, view.h, pose, view.fov)
      const home = { x: -9, z: 12, yaw: -114, pitch: 47, distance: 206 }
      await render('guide/map-' + light, 900, 452, home)
      await render('guide/map-' + light + '-640', 640, 322, home)

      // Ground grid target, bearing, pitch and camera distance in metres.
      const angles = night
        ? {
            evening: [550, 1175, 94, 36, 74],
            'reception-night': [741, 529, -137, 36, 89],
          }
        : {
            aerial: [640, 830, -114, 54, 365],
            amphitheatre: [474, 1336, 137, 46, 48],
            balcony: [652, 1251, -101, 22, 32],
            blockAEntry: [682, 1099, -108, 34, 66],
            blockBEntry: [647, 1311, -96, 37, 69],
            cottage: [480, 1069, 20, 32, 64],
            courtyard: [806, 935, 145, 65, 58],
            entrance: [703, 477, -148, 33, 44],
            fountain: [522, 1328, 23, 50, 51],
            'garden-walk': [469, 975, -26, 60, 61],
            gate: [556, 235, -118, 32, 40],
            hall: [821, 681, -63, 33, 71],
            'hall-front': [773, 706, -70, 20, 48],
            lawn: [695, 762, -110, 48, 123],
            necklace: [471, 1169, -92, 58, 36],
            parking: [613, 353, -114, 56, 84],
            pool: [553, 1178, 93, 38, 63],
            reception: [738, 529, -144, 37, 79],
            'reception-side': [741, 529, -95, 45, 91],
            rooms: [679, 1098, -99, 22, 49],
            spa: [624, 1004, 22, 35, 42],
            wing: [683, 1220, -99, 32, 139],
          }
      for (const [name, [u, v, yaw, pitch, distance]] of Object.entries(angles)) {
        const [x, z] = world([u, v])
        const size = name === 'aerial' || name === 'evening' ? 300 : 144
        await render('guide/' + name, size, size, { x, z, yaw, pitch, distance })
      }
      ctrl.abort()
      return shots
    }, theme === 'night')
    await page.close()
    assert.deepEqual(errors, [])
    for (const [name, png] of Object.entries(views)) frames.set(name, Buffer.from(png, 'base64'))
  }
} finally {
  await browser.close()
}

// Wait for both frames before updating the public directory, which Vite watches.
for (const [name, input] of frames) {
  const path = 'public/' + name + '.webp'
  const quality = name.startsWith('guide/map-') ? '76' : '82'
  execFileSync('cwebp', ['-quiet', '-q', quality, '-m', '5', '-o', path, '--', '-'], { input })
  console.log(path)
}
