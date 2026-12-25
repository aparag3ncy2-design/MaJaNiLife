import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { preview } from 'vite'
import { chromium, webkit } from 'playwright'

const folder = mkdtempSync(join(tmpdir(), 'wedding-tabs-'))
process.env.ROOM_SERVICE_TEST_DB = join(folder, 'test.db')
const server = await preview({ preview: { host: '127.0.0.1', port: 4492 }, logLevel: 'error' })
const url = server.resolvedUrls.local[0]
const tabs = ['Home', 'Events', 'Explore', 'MJ Mart', 'My Stay']
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({ executablePath: process.env[engine.name().toUpperCase()] })
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'no-preference',
      })
      page.setDefaultTimeout(9000)
      const errors = []
      page.on('pageerror', err => errors.push(err.message))
      const dock = page.locator('.wedding-dock')
      const press = name => dock.getByRole('button', { name, exact: true }).tap()
      const capture = async name => {
        if (!process.env.SHOTS) return
        const {x,y,width,height} = await dock.boundingBox()
        await page.screenshot({ path: join(process.env.SHOTS, engine.name() + '-dock-' + name + '.png'),
          clip: { x:x-8, y:y-70, width:width+16, height:height+78 } })
      }
      async function verify(name) {
        const active = dock.getByRole('button', {name, exact:true})
        assert.equal(await active.getAttribute('aria-current'), 'page')
        await dock.evaluate(async n => Promise.allSettled(n.getAnimations({subtree:true}).map(a=>a.finished)))
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
        const a = await active.boundingBox()
        const b = await dock.locator('.dock-disc').boundingBox()
        assert.ok(Math.abs(a.x + a.width/2 - b.x - b.width/2) < 1.5, JSON.stringify({name,a,b}))
        assert.ok(a.width >= 44 && a.height >= 44)
        assert.equal(await dock.locator('.dock-notch[data-open=true]').count(), 1)
        await capture(name)
      }
      await page.goto(url+'#home', {waitUntil:'domcontentloaded'})
      await dock.waitFor()
      await verify('Home')
      await press('Events')
      await page.waitForFunction(() => document.querySelector('.dock-disc').getBoundingClientRect().top <
        document.querySelector('.wedding-dock').getBoundingClientRect().top - 12)
      await capture('flight')
      await verify('Events')
      for (const tab of tabs.slice(2)) {
        await press(tab)
        await verify(tab)
      }
      await press('Home')
      await press('MJ Mart')
      await press('Events')
      await verify('Events')
      await page.emulateMedia({ reducedMotion:'reduce' })
      for (const [width,height] of [[320,568],[667,375],[768,1024],[1366,768]]) {
        await page.setViewportSize({width,height})
        const name = width === 320 || width === 768 ? 'My Stay' : 'Home'
        await press(name)
        assert.equal(await dock.locator('.dock-disc').evaluate(n=>n.getAnimations().length),0)
        await verify(name)
        await capture(width)
      }
      await dock.getByRole('button', {name:'Events'}).press('Enter')
      await verify('Events')
      assert.deepEqual(errors, [])
      console.log(engine.name(), 'passed tab movement, rapid taps, keyboard and reduced motion')
    } finally {
      await browser.close()
    }
  }
} finally {
  await server.close()
  rmSync(folder,{recursive:true,force:true})
}
