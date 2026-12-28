// Run after building. Only the disposable preview database is used.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, webkit } from 'playwright'
import { preview } from 'vite'
import { fillLogin } from './guest-login.mjs'

const dir = mkdtempSync(join(tmpdir(), 'mj-delete-'))
process.env.ROOM_SERVICE_TEST_DB = join(dir, 'guests.db')
const server = await preview({
  build: { outDir: process.argv[2] || 'dist' },
  preview: { host: '127.0.0.1', port: 4592 },
  logLevel: 'error',
})
const url = server.resolvedUrls.local[0]
const button = (page, name) => page.getByRole('button', { name, exact: true })
async function check(engine, width, height, key, name) {
  const browser = await engine.launch({ executablePath: process.env[engine.name().toUpperCase()] })
  try {
    const errors = []
    async function signIn(tab, login) {
      const p = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true })
      p.on('pageerror', e => errors.push(e.message))
      p.setDefaultTimeout(12000)
      await p.goto(url + '#' + tab)
      await fillLogin(p, login)
      await button(p, 'Sign in').tap()
      if (tab === 'admin') await button(p, 'Guests').tap()
      return p
    }
    const guest = await signIn('stay', key)
    await guest.locator('.stay-room').waitFor()
    const record = p => p.locator('.desk-guest').filter({ hasText: name })
    const desk = await signIn('admin', 'ROYAL-HOSPITALITY')
    await record(desk).tap()
    await button(desk, 'Revoke access').waitFor()
    assert.equal(await button(desk, 'Delete guest').count(), 0)

    const owner = await signIn('admin', 'ROYAL-DESK')
    await owner.getByLabel('Find a guest or room').fill(name)
    await record(owner).tap()
    const remove = button(owner, 'Delete guest')
    const dialog = owner.getByRole('dialog', { name: 'Delete guest?' })
    const shot = async label => {
      if (process.env.SHOTS)
        await owner.screenshot({ path: join(process.env.SHOTS, label + '-' + width + '.png'), animations: 'disabled' })
    }
    await remove.scrollIntoViewIfNeeded()
    await shot('access')
    await remove.tap()
    await dialog.waitFor()
    assert.ok((await dialog.innerText()).includes(name))
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth))
    await shot('confirm')
    await button(dialog, 'Keep guest').tap()
    assert.equal((await (await guest.request.get(url + 'api/service')).json()).role, 'guest')
    await remove.tap()
    await button(dialog, 'Confirm delete').tap()
    await owner.getByText('Guest deleted', { exact: true }).waitFor()
    assert.equal(await record(owner).count(), 0)
    await guest.reload()
    await guest.getByLabel('Mobile number', { exact: true }).waitFor()
    await owner.reload()
    await button(owner, 'Guests').tap()
    await button(owner, 'Add guest').waitFor()
    assert.equal(await record(owner).count(), 0)
    assert.deepEqual(errors, [])
    console.log(engine.name(), width, 'role checks, confirmation, deletion, sign-out and refresh passed')
  } finally {
    await browser.close()
  }
}
try {
  await check(webkit, 320, 568, 204, 'Anaya Mehta')
  await check(chromium, 390, 844, 307, 'Kabir Rao')
} finally {
  await server.close()
  rmSync(dir, { recursive: true, force: true })
}
