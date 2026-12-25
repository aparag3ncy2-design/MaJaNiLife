// Compare production builds with one fresh browser context per visit.
import { webkit, chromium } from 'playwright'
import { serveBuild } from './asset-server.mjs'
import assert from 'node:assert/strict'
const { WEBKIT, CHROMIUM, PREFIX, ROUNDS = '3', DELAY = '0', RENDERER } = process.env
const { server, requests, url } = await serveBuild(process.argv[2] ?? 'dist', Number(DELAY))
const gl = RENDERER === 'webgl'
const browser = await (gl ? chromium : webkit).launch(
  gl
    ? {
        executablePath: CHROMIUM,
        // Chromium may still select the hardware WebGPU adapter with SwiftShader enabled.
        args: ['--enable-unsafe-swiftshader', '--disable-features=WebGPUService'],
      }
    : { executablePath: WEBKIT },
)
try {
  if (process.env.CHECK_SHEETS) {
    for (const hash of ['#admin', '#service', '#events', '#meals']) {
      const p = await browser.newPage({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        reducedMotion: 'reduce',
      })
      // Isolate asset requests. The real authentication and order flow has
      // separate API tests, and this server only serves the static build.
      await p.route('**/api/service', (route) => route.fulfill({ json: { role: null } }))
      await p.route(/\/api\/service\?catalog=1$/, (route) =>
        route.fulfill({ json: { products: [], settings: {} } }),
      )
      requests.length = 0
      await p.goto(url + hash)
      const mart = hash === '#service'
      const selector = mart ? '.rs-shop' : hash === '#admin' ? '.rs input' : '.planner .event'
      await p.locator(selector).first().waitFor()
      const expensive = requests.filter(([path]) =>
        /\/flight\/|world\.worker|three[.-]core|\/engine-/.test(path),
      )
      assert.deepEqual(expensive, [], hash + ' should skip the map until requested')
      await p.getByRole('button', { name: mart ? 'Close MJ Mart' : 'Close', exact: true }).tap()
      await p.locator('.wedding-dock').getByRole('button', { name: 'Explore' }).tap()
      await p.locator('.model.loaded .world[data-renderer]').waitFor()
      console.log(hash, 'no map requests before close, 3D starts on Explore')
      await p.close()
    }
  }
  for (const theme of ['day', 'night']) {
    const times = []
    for (let i = 0; i < Number(ROUNDS); i++) {
      const p = await browser.newPage({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        reducedMotion: 'reduce',
        deviceScaleFactor: 1,
      })
      const errors = []
      p.on('pageerror', (e) => errors.push(e.message))
      if (process.env.NO_WORKER)
        await p.addInitScript(() => Object.defineProperty(window, 'Worker', { value: undefined }))
      await p.addInitScript(
        (value) => {
          Date.now = () => value
        },
        Date.parse(theme === 'day' ? '2026-12-16T06:45:00Z' : '2026-12-16T16:45:00Z'),
      )
      await p.addInitScript(() => {
        const record = (window.start = { blocked: 0 })
        if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
          new PerformanceObserver((list) => {
            for (const task of list.getEntries()) record.blocked += Math.max(0, task.duration - 50)
          }).observe({ type: 'longtask', buffered: true })
        }
        const obs = new MutationObserver(() => {
          if (!record.controls && document.querySelector('.controls'))
            record.controls = performance.now()
          if (document.querySelector('.loaded .world[data-renderer]')) {
            record.ready = performance.now()
            obs.disconnect()
          }
        })
        obs.observe(document, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ['class', 'data-renderer'],
        })
      })
      requests.length = 0
      await p.goto(url + '?walk=udaipur#map', {
        waitUntil: 'commit',
      })
      await p.locator('.' + theme + ' .model.loaded').waitFor()
      assert.equal(
        await p.locator('.walk-test,#fix-coordinates,.test-pin,.you').count(),
        0,
        'The guest build must ignore the localhost simulator query',
      )
      const timing = await p.evaluate(() => {
        const info = performance.getEntriesByType('resource')
        const poster = info.find((r) => r.name.includes('/first-'))
        return {
          poster: Math.round(poster?.responseEnd || 0),
          controls: Math.round(window.start.controls),
          ready: Math.round(window.start.ready),
          backend: document.querySelector('.world').dataset.renderer,
          thread: document.querySelector('.world').dataset.thread || 'main',
          blocked: PerformanceObserver.supportedEntryTypes.includes('longtask')
            ? Math.round(window.start.blocked)
            : null,
        }
      })
      assert.ok(timing.ready > 0 && timing.controls > 0)
      if (process.env.EXPECT_THREAD) assert.equal(timing.thread, process.env.EXPECT_THREAD)
      assert.deepEqual(errors, [])
      const paths = requests.map(([path]) => path)
      assert.deepEqual(
        paths.filter((path) => path.includes('/first-')),
        ['/flight/first-' + theme + '.webp'],
      )
      assert.ok(!paths.some((path) => /overhead-(day|night)|places\//.test(path)))
      assert.ok(!paths.some((path) => /\/(Service|Admin)-|\/api\/service/.test(path)))
      for (const art of ['neem', 'scrub', 'aravalli-sky']) {
        assert.equal(paths.filter((path) => path === '/flight/' + art + '.webp').length, 1)
      }
      if (timing.backend === 'webgpu') assert.ok(!paths.some((path) => path.includes('/webgl-')))
      if (gl) {
        assert.equal(timing.backend, 'webgl')
        assert.ok(!paths.some((path) => path.includes('/webgpu-')))
      }
      times.push(timing)
      if (i === 0) {
        const js = requests.filter(([path]) => path.endsWith('.js'))
        console.log(
          theme,
          js.reduce((s, a) => s + a[1], 0),
          'JS bytes,',
          requests.reduce((s, a) => s + a[1], 0),
          'total bytes',
        )
        if (PREFIX) {
          await p.waitForTimeout(420)
          await p.screenshot({ path: PREFIX + '-' + theme + '.png' })
          await p.getByRole('button', { name: 'Infinity Pool', exact: true }).tap()
          await p.waitForTimeout(420)
          await p.screenshot({ path: PREFIX + '-' + theme + '-pool.png' })
        }
      }
      await p.close()
    }
    const median = (k) => {
      const values = times.map((t) => t[k]).sort((a, b) => a - b)
      const center = (values.length - 1) / 2
      return (values[Math.floor(center)] + values[Math.ceil(center)]) / 2
    }
    console.log(theme, times, 'medians (ms)', {
      poster: median('poster'),
      controls: median('controls'),
      ready: median('ready'),
      blocked: times[0].blocked === null ? null : median('blocked'),
    })
  }
} finally {
  await browser.close()
  server.close()
}
