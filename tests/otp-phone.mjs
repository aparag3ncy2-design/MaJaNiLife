// Use --whatsapp with a fresh npm run dev:whatsapp, otherwise use npm run dev:otp.
// This test deliberately has no configurable remote host or real SMS fallback.
import assert from 'node:assert/strict'
import { chromium, devices, webkit } from 'playwright'

const whatsapp = process.argv.includes('--whatsapp')
const origin = whatsapp ? 'http://127.0.0.1:5183' : 'http://127.0.0.1:5182'
const channel = whatsapp ? 'WhatsApp' : 'SMS'

async function check(engine, device, mobile, room) {
  const browser = await engine.launch({
    executablePath: engine === webkit ? process.env.WEBKIT : process.env.CHROMIUM,
  })
  try {
    const page = await browser.newPage({
      ...devices[device],
      timezoneId: 'Asia/Kolkata',
      reducedMotion: 'reduce',
    })
    page.setDefaultTimeout(15000)
    const errors = []
    page.context().on('weberror', (error) => errors.push(error.error().message))
    const sends = []
    page.on('request', (req) => {
      if (req.method() !== 'POST' || req.url() !== origin + '/api/service') return
      const body = req.postDataJSON()
      if (body.action === 'requestOtp') sends.push(body.mobile)
    })
    const button = (name) => page.getByRole('button', { name, exact: true })
    const mobileField = page.locator('#guest-mobile')
    const codeField = page.locator('#sms-code')
    const verify = button('Verify & sign in')
    const fits = async () => {
      const overflow = await page.locator('.rs,.phone-login,.phone-login form').evaluateAll(
        (nodes) => nodes.filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.className),
      )
      assert.deepEqual(overflow, [], device + ' has horizontal overflow')
    }

    const checkout = engine === chromium
    await page.goto(origin + (checkout ? '/#mart' : '/#stay'))
    if (checkout) {
      await button('Add Kurkure').tap()
      await page.getByRole('button', { name: /View cart/ }).tap()
      await button('Sign in to order').tap()
    }
    const demo = button('Use demo number 90000 00204')
    await demo.waitFor() // Only rendered for a confirmed local OTP preview.
    assert.equal(new URL(page.url()).origin, origin)
    await fits()
    for (const invalid of ['204', '1234567890', '+91 90000 00204 9', '+1 90000 00204']) {
      await mobileField.fill(invalid)
      assert.ok(await button('Send code').isDisabled(), 'Invalid number accepted')
    }
    if (engine === webkit) await demo.tap()
    else await mobileField.fill('+91 ' + mobile.slice(0, 5) + '-' + mobile.slice(5))
    assert.equal(await mobileField.inputValue(), mobile)
    await button('Send code').tap()
    await codeField.waitFor()
    assert.equal(await codeField.getAttribute('autocomplete'), 'one-time-code')
    assert.ok(await page.getByRole('button', { name: /^Resend in/ }).isDisabled())
    await fits()

    // Editing a number then returning to the pending one must not send another code.
    await button('Change number').tap()
    await mobileField.fill('9000000000')
    assert.ok(await button('Send code').isEnabled())
    await mobileField.fill(mobile)
    await button('Enter code').tap()
    const [inbox] = await Promise.all([
      page.context().waitForEvent('page', { timeout: 15000 }),
      page.getByRole('link', { name: 'Open ' + channel + ' inbox' }).tap(),
    ])
    await inbox.waitForURL(origin + '/' + channel.toLowerCase() + '-inbox')
    await inbox.bringToFront()
    const card = inbox.locator('article').filter({ hasText: 'Mobile ending in ' + mobile.slice(-4) })
    const code = await card.locator('strong').innerText()
    assert.match(code, /^\d{6}$/)
    if (whatsapp) {
      assert.equal(await inbox.locator('.wallet b').innerText(), checkout ? '₹49.50' : '₹49.75')
      assert.ok((await card.innerText()).includes('MaJaNiLife'))
    }
    await inbox.close()
    await page.bringToFront()
    await codeField.fill(code + '9')
    assert.ok(await verify.isDisabled(), 'A long paste must not silently become a valid OTP')
    await codeField.fill(code === '000000' ? '111111' : '000000')
    await verify.tap()
    await page.locator('.rs-alert[role="alert"]').waitFor()
    await codeField.fill(code)
    await verify.tap()
    if (checkout) {
      await page.locator('.shop-recipient').filter({ hasText: room }).filter({ hasText: 'Kabir Rao' }).waitFor()
      await page.goto(origin + '/#stay')
    }
    const stay = page.locator('.stay-room .room-link').filter({ hasText: room })
    await stay.waitFor()
    await page.reload()
    await stay.waitFor()
    assert.deepEqual(sends, ['+91' + mobile])

    // Guest logout must restore the OTP form and keep staff login available.
    await button('Sign out').tap()
    await button('Use staff code').tap()
    await page.locator('#staff-code').fill('ROYAL-DESK')
    await page.locator('.phone-login').getByRole('button', { name: 'Sign in', exact: true }).tap()
    await page.waitForURL(origin + '/#admin')
    await page.locator('.desk-scroll').waitFor()
    await button('Guests').tap()
    await page.getByText(whatsapp ? /Simulated WhatsApp · \d+ of 200 sends left/ : /Simulated SMS · \d+ of 2000 sends left/).waitFor()
    await button('Add guest').tap()
    await page.getByText(channel + ' sign-in needs a unique Indian mobile').waitFor()
    assert.equal(await page.locator('.stay-room,.phone-login').count(), 0)
    assert.deepEqual(errors, [])
    console.log(device + ' passed local ' + channel + ' OTP, ' + room + ', session restore and staff sign-in')
  } finally {
    await browser.close()
  }
}

await check(webkit, 'iPhone 13', '9000000204', 'Room 204')
await check(chromium, 'Pixel 5', '9000000307', 'Suite 307')
