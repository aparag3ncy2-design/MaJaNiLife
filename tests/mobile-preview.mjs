import { chromium } from 'playwright'
import { readFileSync, writeFileSync } from 'node:fs'
const browser = await chromium.launch({
  ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: 'chrome' }),
  timeout: 24000,
  args: ['--enable-unsafe-swiftshader'],
})
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  timezoneId: 'Asia/Kolkata',
})
const page = await context.newPage()
try {
  if (process.env.ICONS) {
    // Keep the couple's original outlines. Add a little weight to the
    // hairlines at favicon sizes, where a hairline is less than one pixel.
    const paths = readFileSync('public/wedding/mj.svg', 'utf8').match(/<path [^>]+>/g)
    if (paths?.length !== 2) throw Error('Expected the two MJ monogram outlines')
    const mark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" role="img" aria-label="MaJaNiLife">
  <defs>
    <linearGradient id="blue" x1="0" y1="0" x2=".4" y2="1">
      <stop stop-color="#285183"/><stop offset=".58" stop-color="#153258"/><stop offset="1" stop-color="#09203f"/>
    </linearGradient>
  </defs>
  <style>
    @media (max-width: 64px) { g { stroke-width: 16 } }
    @media (max-width: 24px) { g { stroke-width: 32 } }
  </style>
  <rect width="1000" height="1000" fill="white"/>
  <g transform="translate(212 120)" fill="url(#blue)" stroke="url(#blue)" stroke-width="5" stroke-linejoin="round">
    ${paths.join('\n    ')}
  </g>
</svg>\n`
    writeFileSync('public/majanilife.svg', mark)
    for (const s of [32, 180, 192, 512]) {
      await page.setViewportSize({ width: s, height: s })
      await page.setContent(
        '<meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0">' + mark,
      )
      await page.screenshot({ path: 'public/icon-' + s + '.png' })
    }
  }
  if (process.env.ICONS !== 'only') {
    page.setDefaultTimeout(26000)
    page.on('pageerror', console.error)
    for (const [theme, w, h] of [
      ['Night', 390, 844],
      ['Day', 375, 667],
      ['Night', 320, 568],
      ['Day', 430, 932],
      ['Night', 1366, 850],
      ['Night', 360, 740],
    ]) {
      await page.setViewportSize({ width: w, height: h })
      await page.clock.setFixedTime(
        new Date(theme === 'Day' ? '2026-12-16T06:45:00Z' : '2026-12-16T16:45:00Z'),
      )
      await page.goto(new URL('#map', process.env.PREVIEW_URL || 'http://127.0.0.1:5173').href, {
        waitUntil: 'networkidle',
      })
      await page.locator('.' + theme.toLowerCase() + ' .model.loaded').waitFor()
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: '/private/tmp/royal-' + theme + w + '.png' })
    }
  }
} finally {
  await browser.close()
}
