import { webkit } from 'playwright'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
const folder = mkdtempSync(join(tmpdir(), 'resort-map-'))
console.log(folder)
const files = []
const browser = await webkit.launch({ executablePath: process.env.WEBKIT })
try {
  const c = await browser.newContext({
    viewport: { width: 390, height: 844 },
    timezoneId: 'Asia/Kolkata',
    isMobile: true,
    hasTouch: true,
    permissions: ['geolocation'],
    geolocation: { latitude: 24.4941136, longitude: 73.654232, accuracy: 6 },
  })
  const p = await c.newPage()
  await p.addInitScript(() => {
    localStorage.setItem('royal.setup.v1', 'done')
    localStorage.setItem('royal.setup.v1.safari', 'done')
  })
  p.on('pageerror', console.error)
  await p.clock.install({ time: new Date('2026-12-16T10:04:00Z') })
  await p.clock.pauseAt(new Date('2026-12-16T10:05:00Z'))
  await p.goto(new URL('#map', process.env.PREVIEW_URL || 'http://127.0.0.1:4173').href)
  const press = (name) =>
    p
      .getByRole('button', { name, exact: true })
      .first()
      .evaluate((el) => el.click())
  const ready = async (theme) => {
    const model = p.locator('.' + theme + ' .model.loaded')
    for (let i = 0; i < 240 && !(await model.count()); i++) {
      await p.clock.fastForward(20)
      await p.waitForTimeout(65)
    }
    await model.waitFor()
    for (let i = 0; i < 8; i++) await p.clock.fastForward(40)
    console.log(await p.locator('canvas.world').getAttribute('data-renderer'))
  }
  const record = async (n) => {
    for (let i = 0; i < n; i++) {
      await p.clock.fastForward(48)
      const path = join(folder, String(files.length).padStart(3, '0') + '.png')
      await p.screenshot({ path })
      files.push(path)
      if (files.length % 25 === 0) console.log(files.length)
    }
  }
  await ready('day')
  await record(21)
  await p.keyboard.press('ArrowRight')
  await record(19)
  await p.keyboard.press('t')
  await record(20)
  await p.keyboard.press('=')
  await record(16)
  await press('Reset map, north up')
  await record(21)
  await press('Infinity Pool')
  await record(26)
  await press('View route')
  await p.locator('.from select').selectOption('reception')
  await record(28)
  await press('End route')
  await press('Close place')
  await p.clock.fastForward(10 * 60 * 60 * 1000)
  await ready('night')
  await record(18)
  await press('Locate me')
  await press('Use my location')
  await p.locator('.you').waitFor({ state: 'attached', timeout: 5000 })
  await record(28)
  await p.keyboard.press('ArrowRight')
  await record(23)
  await p.keyboard.press('=')
  await record(20)
} finally {
  await browser.close()
}
execFileSync(
  'img2webp',
  ['-loop', '0', '-lossy', '-q', '77', '-m', '3', '-d', '50', ...files, '-o', 'previews/map.webp'],
  { stdio: 'inherit' },
)
