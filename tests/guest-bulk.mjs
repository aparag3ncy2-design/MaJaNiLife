// After building, run with node tests/guest-bulk.mjs [dist]. All records are temporary.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, webkit } from 'playwright'
import { preview } from 'vite'
import { fillLogin } from './guest-login.mjs'

const dir = mkdtempSync(join(tmpdir(), 'mj-guest-bulk-'))
process.env.ROOM_SERVICE_TEST_DB = join(dir, 'guests.db')
const server = await preview({
  build: { outDir: process.argv[2] || 'dist' },
  preview: { host: '127.0.0.1', port: 4593 },
  logLevel: 'error',
})
const url = server.resolvedUrls.local[0]
const service = url + 'api/service'
const headers = { origin: new URL(url).origin }
const rows = Array.from({ length: 498 }, (_, i) => ({
  name: 'Sample Guest ' + String(i).padStart(3, '0'),
  mobile: String(9001000000 + i),
  room: String(601 + Math.floor(i / 2)),
}))
const button = (root, name) => root.getByRole('button', { name, exact: true })

async function run(engine, width, height) {
  const browser = await engine.launch({ executablePath: process.env[engine.name().toUpperCase()] })
  try {
    const mobile = width < 500
    const owner = await browser.newPage({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile })
    const press = target => mobile ? target.tap() : target.click()
    const shot = label => process.env.SHOTS &&
      owner.screenshot({ path: join(process.env.SHOTS, 'bulk-' + label + '-' + width + '.png'), animations: 'disabled' })
    const errors = []
    owner.on('pageerror', e => errors.push(e.message))
    owner.setDefaultTimeout(15000)
    await owner.goto(url + '#admin')
    await fillLogin(owner, 'ROYAL-DESK')
    await press(button(owner, 'Sign in'))
    await button(owner, 'Guests').waitFor()
    const imported = await owner.request.post(service + '?guests=1', {
      headers: { ...headers, 'x-service-actor': 'admin' },
      data: { action: 'importGuests', rows },
    })
    assert.equal(imported.status(), 200)
    assert.equal((await imported.json()).guests.length, 500)
    const guest = await browser.newContext()
    const signedIn = await guest.request.post(service, {
      headers, data: { action: 'login', mobile: rows[0].mobile, password: 'local only' },
    })
    assert.equal((await signedIn.json()).role, 'guest')

    const guests = owner.locator('.batch-guest')
    const selected = guests.locator('input:checked')
    const all = owner.locator('.batch-all input')
    const bar = owner.locator('.batch-bar')
    const dialog = owner.locator('.batch-review')
    const search = owner.getByLabel('Find a guest or room')
    async function loadGuests(count) {
      await owner.reload()
      await press(button(owner, 'Guests'))
      await all.waitFor()
      assert.equal(await guests.count(), count)
      assert.equal(await selected.count(), 0)
    }
    async function confirm(label, action, count) {
      const submit = button(dialog, label)
      await dialog.waitFor()
      assert.ok(await submit.isDisabled())
      assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
      await shot(action)
      await press(dialog.locator('.batch-ack input'))
      const [result] = await Promise.all([
        owner.waitForResponse(r => r.request().method() === 'POST' && r.request().postDataJSON().action === action),
        press(submit),
      ])
      assert.equal(result.status(), 200)
      assert.equal(result.request().postDataJSON().guests.length, count)
      await bar.waitFor({ state: 'hidden' })
      assert.equal(await selected.count(), 0)
    }

    await loadGuests(500)
    await press(all)
    assert.equal(await selected.count(), 500)
    assert.ok(await bar.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    assert.ok((await all.boundingBox()).y + 20 <= (await bar.boundingBox()).y)
    await shot('all')
    await press(button(bar, 'Delete'))
    await press(button(dialog, 'Cancel'))
    assert.equal(await selected.count(), 500)
    assert.equal((await (await guest.request.get(service)).json()).role, 'guest')
    await press(button(bar, 'Reset passwords'))
    await confirm('Reset 500 passwords', 'resetGuestPasswords', 500)
    assert.equal((await (await guest.request.get(service)).json()).role, null)
    assert.equal(await guests.count(), 500)

    await search.fill(rows[0].name)
    assert.equal(await guests.count(), 1)
    await press(all)
    await search.fill(rows[2].name)
    assert.equal(await selected.count(), 0)
    await press(guests.locator('input[type=checkbox]'))
    assert.match(await bar.innerText(), /1 outside search/)
    await search.fill('')
    assert.equal(await selected.count(), 2)
    assert.ok(await all.evaluate(el => el.indeterminate))
    await press(button(bar, 'Clear'))
    assert.equal(await selected.count(), 0)

    await press(owner.locator('.room-assignments summary'))
    await owner.getByLabel('Search room assignments').fill(rows[0].room)
    const room = owner.locator('.room-roster h4 input')
    await press(room)
    const first = owner.locator('.room-roster .batch-person input').first()
    assert.ok(await first.isChecked())
    assert.equal(await selected.count(), 2)
    await press(first)
    assert.equal(await selected.count(), 1)
    assert.ok(await room.evaluate(el => el.indeterminate))
    await press(first)
    await shot('room')
    await press(button(bar, 'Delete'))
    await confirm('Delete 2 guests', 'deleteGuests', 2)
    await loadGuests(498)
    for (const row of rows.slice(0, 2)) assert.equal(await guests.filter({ hasText: row.name }).count(), 0)
    assert.equal(await guests.filter({ hasText: rows[2].name }).count(), 1)
    const login = await guest.request.post(service, {
      headers, data: { action: 'login', mobile: rows[2].mobile, password: 'local only' },
    })
    const ticket = await guest.request.post(service, {
      headers: { ...headers, 'x-service-actor': (await login.json()).guest.id },
      data: { action: 'request', request: { kind: 'towels', note: '' } },
    })
    assert.equal(ticket.status(), 200)
    await loadGuests(498)
    await press(all)
    await press(button(bar, 'Delete'))
    await dialog.getByText('Open order or request', { exact: true }).waitFor()
    assert.ok(await button(dialog, 'Delete 498 guests').isDisabled())
    await press(button(dialog, 'Deselect 1 blocked'))
    assert.equal(await selected.count(), 497)
    assert.ok(await button(dialog, 'Delete 497 guests').isDisabled())
    await press(button(dialog, 'Cancel'))
    assert.equal((await (await owner.request.get(service)).json()).guests.length, 498)
    assert.deepEqual(errors, [])
    console.log(engine.name(), width, '500 guests, cancel, reset, search, room selection, deletion and reload passed')
  } finally {
    await browser.close()
  }
}

try {
  await run(webkit, 320, 568)
  await run(chromium, 1280, 820)
} finally {
  await server.close()
  rmSync(dir, { recursive: true, force: true })
}
