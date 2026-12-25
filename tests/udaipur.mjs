import assert from 'node:assert/strict'
import { webkit } from 'playwright'

const url = new URL(process.env.PREVIEW_URL || 'http://127.0.0.1:5174/')
url.searchParams.set('walk', 'udaipur')
url.hash = 'map'
const browser = await webkit.launch({ executablePath: process.env.WEBKIT })
try {
  // No device permissions or Playwright geolocation override. The walk supplies its own fixes.
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    permissions: [],
  })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const button = (name) => page.getByRole('button', { name, exact: true })
  const ready = () => page.locator('.model.loaded').waitFor()
  const live = async () => {
    await page.locator('.you').waitFor()
    await page.locator('.accuracy').waitFor()
  }
  const route = page.getByLabel('Walk route', { exact: true })
  const signal = page.getByLabel('GPS signal', { exact: true })
  const progress = page.getByLabel('Walk progress', { exact: true })
  const coords = page.locator('#fix-coordinates')
  const changed = (before) =>
    page.waitForFunction((value) => {
      const text = document.querySelector('#fix-coordinates')?.textContent
      return text && text !== value && /24\.49/.test(text) && /73\.65/.test(text)
    }, before)

  await page.goto(url.href)
  await ready()
  if (await page.evaluate(() => navigator.vendor.startsWith('Apple'))) {
    assert.equal(await page.locator('.world').getAttribute('data-thread'), 'main')
  }
  await live()
  await changed(await coords.textContent())
  await page.locator('.you[data-moving="true"]').waitFor()
  await button('Pause walk').tap()
  await button('Resume walk').waitFor()
  await page.locator('.you[data-moving="false"]').waitFor()
  const paused = await coords.textContent()
  await page.waitForTimeout(1300)
  assert.equal(await coords.textContent(), paused, 'paused coordinates should hold between ticks')

  await progress.fill(Number(await progress.inputValue()) > 50 ? '20' : '80')
  await changed(paused)
  await button('Resume walk').tap()
  await changed(await coords.textContent())
  await button('Restart walk').tap()
  const first = await route.inputValue()
  await route.selectOption({
    index: await route.evaluate((el) => (el.selectedIndex === 0 ? 1 : 0)),
  })
  assert.notEqual(await route.inputValue(), first)
  await signal.selectOption('drift')
  await live()
  await page.waitForFunction(() =>
    document.querySelector('.you')?.style.getPropertyValue('--test-point').includes('px'),
  )
  await page.getByText('GPS input offset').waitFor()

  // Check the actual GPS status and marker disappearance, including the 20 s weak-fix timeout.
  for (const [mode, message] of [
    ['weak', /GPS accuracy is low/],
    ['outside', /outside the resort/],
  ]) {
    await signal.selectOption(mode)
    await page
      .locator('.message [role="status"]')
      .filter({ hasText: message })
      .waitFor({ timeout: 28000 })
    assert.equal(await page.locator('.you').count(), 0)
    await signal.selectOption('clear')
    await live()
  }
  await route.selectOption('-1')
  await page.getByText('Reception · 6.7 m').waitFor()
  const input = page.locator('.test-pin input')
  await input.fill('19.076, 72.8777')
  await button('Check pin').tap()
  await page.getByText(/outside the resort/).waitFor()
  assert.equal(await page.locator('.you').count(), 0)
  await input.fill('24.4941136, 73.654232')
  await button('Check pin').tap()
  await live()

  await page.goto(new URL('/#map', url).href)
  await ready()
  for (const control of [route, signal, progress, coords, button('Restart walk')]) {
    assert.equal(await control.count(), 0, 'simulation controls must stay off the guest map')
  }
  await button('Locate me').tap()
  await button('Use my location').tap()
  await page.getByText(/Location is off/).waitFor()
  assert.equal(await page.locator('.you').count(), 0)
  assert.deepEqual(errors, [])
  console.log('Udaipur walk, pause, seek, signal loss, recovery and isolation from guest GPS OK')
} finally {
  await browser.close()
}
