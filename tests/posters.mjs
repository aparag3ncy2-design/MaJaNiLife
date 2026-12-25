import { webkit } from 'playwright'
import { execFileSync } from 'node:child_process'
const browser = await webkit.launch({ executablePath: process.env.WEBKIT })
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1.5,
    reducedMotion: 'reduce',
    isMobile: true,
    hasTouch: true,
  })
  for (const theme of ['day', 'night']) {
    await page.clock.setFixedTime(
      new Date(theme === 'day' ? '2026-12-16T06:45:00Z' : '2026-12-16T16:45:00Z'),
    )
    await page.goto(new URL('#map', process.env.PREVIEW_URL || 'http://127.0.0.1:4173/').href)
    await page.locator('.' + theme + ' .model.loaded .world[data-renderer]').waitFor()
    await page.waitForTimeout(400)
    // Record the real opening frame for slower phones while shaders compile.
    const style = await page.addStyleTag({
      content: '.app>*:not(.model),.model>*:not(canvas){display:none!important}',
    })
    const path = '/private/tmp/royal-model-' + theme + '.png'
    await page.screenshot({ path })
    execFileSync('cwebp', [
      '-quiet',
      '-q',
      '81',
      path,
      '-o',
      'public/flight/first-' + theme + '.webp',
    ])
    await style.evaluate((el) => el.remove())
  }
} finally {
  await browser.close()
}
