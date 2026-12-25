// Run with a local Vite development server. The mounted editor gets synthetic
// data and a test double for save. No sign-in or service requests are made.
import { webkit } from 'playwright'
import assert from 'node:assert/strict'
import { guestWorkbook } from '../src/service/guestWorkbook.ts'

const url = new URL('/__assignment-review', process.env.PREVIEW_URL || 'http://127.0.0.1:5173')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
const browser = await webkit.launch({ executablePath: process.env.WEBKIT })
try {
  const page = await browser.newPage({
    isMobile: true, hasTouch: true, viewport: { width: 360, height: 800 },
  })
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('pageerror', error => { errors.push(error.message); console.error(error.message) })
  await page.route('**/*', route => {
    const request = new URL(route.request().url())
    if (request.origin !== url.origin || request.pathname.startsWith('/api/')) {
      errors.push(request.pathname)
      return route.abort()
    }
    if (request.pathname !== url.pathname) return route.continue()
    return route.fulfill({ contentType: 'text/html', body: `<!doctype html>
      <meta name="viewport" content="width=device-width,initial-scale=1">
      <div class="app"><dialog open class="rs"><div class="desk"><div class="desk-scroll" id="editor"></div></div></dialog></div>
      <script type="module">
        import RefreshRuntime from '/@react-refresh'
        import React from '/node_modules/.vite/deps/react.js'
        import DOM from '/node_modules/.vite/deps/react-dom_client.js'
        import '/src/style.css'
        import '/src/wedding.css'
        import '/src/guide.css'
        import '/src/service/service.css'
        import '/src/service/admin.css'
        RefreshRuntime.injectIntoGlobalHook(window)
        window.$RefreshReg$ = () => {}
        window.$RefreshSig$ = () => type => type
        window.__vite_plugin_react_preamble_installed__ = true
        const { GuestExcel } = await import('/src/service/GuestExcel.tsx')
        const root = DOM.createRoot(document.querySelector('#editor'))
        const guests = ['101','Room 101','102','103',''].map((room,i)=>({
          room, name:'Sample '+i, active:i!==3, id:String(i), stay:{mobile:'+91900000000'+i}
        }))
        window.draw = team => {
          const data = { role:'admin', team, guests }
          root.render(React.createElement(GuestExcel, {data, busy:false,
            send:async cmd => { window.saved=cmd; return data }, edit:guest=>window.edited=guest.id
          }))
        }
        draw('hospitality')
      </script>` })
  })
  await page.goto(url.href)
  const button = name => page.getByRole('button', { name, exact: true })
  const dir = page.locator('.room-assignments')
  const panel = page.locator('.guest-excel')
  const addToRoom = button('Add roommate to Room 101')
  const addRoommate = button('Add roommate')
  async function addExistingRoommate(canCreate) {
    await addToRoom.click()
    const search = dir.getByLabel('Find a guest')
    await search.fill('Sample')
    assert.equal(await button('New guest').count(), canCreate ? 1 : 0)
    // Both forms of Room 101 belong to this room. Sample 3 is inactive.
    assert.equal(await dir.getByRole('button', { name: /Sample [013]/ }).count(), 0)
    const before = await page.evaluate(() => window.saved)
    await dir.getByRole('button', { name: /Sample 2/ }).click()
    assert.ok(await dir.getByRole('checkbox').evaluate(box => box.required && !box.checked))
    await addRoommate.click()
    assert.deepEqual(await page.evaluate(() => window.saved), before)
    await search.fill('Sample 4')
    assert.ok(await addRoommate.isDisabled())
    await dir.getByRole('button', { name: /Sample 4/ }).click()
    assert.deepEqual(await page.evaluate(() => window.saved), before)
    if (process.env.SHOTS && canCreate)
      await page.screenshot({path:process.env.SHOTS+'/add-roommate.png', animations:'disabled'})
    await addRoommate.click()
    await addToRoom.waitFor()
    assert.deepEqual(await page.evaluate(() => window.saved), {
      action: 'setGuestRoom', id: '4', room: '101', previous: '',
    })
  }
  await dir.locator('summary').click()
  assert.equal(await dir.locator('section').count(), 2)
  assert.equal(await dir.locator('section').first().getByRole('button', { name: /^Edit assignment/ }).count(), 2)
  assert.equal(await dir.getByRole('button', { name: /^Add roommate to / }).count(), 2)
  if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/room-assignments.png', animations:'disabled'})
  await dir.getByRole('searchbox').fill('Sample 1')
  assert.equal(await dir.locator('section').count(), 1)
  await button('Edit assignment for Sample 1 · Room 101').click()
  assert.equal(await page.evaluate(() => window.edited), '1')
  await addExistingRoommate(true)
  assert.equal(await dir.getByRole('searchbox').inputValue(), 'Sample 1')
  await addToRoom.click()
  await button('New guest').click()
  await dir.getByLabel('Full name').fill(' sample  0 ')
  assert.ok(await addRoommate.isDisabled())
  await dir.getByLabel('Full name').fill('Aarav Mehta')
  await dir.getByLabel('Mobile number').fill('9000000002')
  assert.ok(await addRoommate.isDisabled())
  await dir.getByLabel('Mobile number').fill('')
  await addRoommate.click()
  await addToRoom.waitFor()
  const newGuest = await page.evaluate(() => window.saved)
  assert.equal(newGuest.action, 'saveGuest')
  assert.equal(newGuest.name, 'Aarav Mehta')
  assert.equal(newGuest.room, '101')
  assert.equal(newGuest.id, undefined)
  await dir.locator('summary').click()
  await panel.locator('summary').click()
  const file = panel.locator('input[type=file]')
  const confirm = button('Confirm import')
  await file.setInputFiles({name:'example.csv',mimeType:'text/csv',buffer:Buffer.from(
    'Personal,Unit,Contact,Ignored\nSample 1,102,9000000001,Note\nSample New,101,9000000102,Note')})
  await confirm.waitFor()
  assert.ok(await confirm.isDisabled())
  for (const [i, index] of [0,2,1].entries()) await panel.locator('select').nth(i+1).selectOption(String(index))
  await panel.getByRole('alert').waitFor()
  assert.ok(await confirm.isDisabled())
  await button('Edit row 2').click()
  await panel.locator('.excel-draft').getByLabel('Room number').fill('101')
  await button('Update preview').click()
  assert.ok(await confirm.isEnabled())
  assert.deepEqual(await page.evaluate(() => window.saved), newGuest)
  await confirm.click()
  await panel.getByText(/Guest list saved/).waitFor()
  const saved = await page.evaluate(() => window.saved)
  assert.equal(saved.action, 'importGuests')
  assert.deepEqual(saved.rows[0], { row: 2, name: 'Sample 1', mobile: '9000000001', room: '101' })
  assert.ok(!JSON.stringify(saved).includes('Note'))
  const book = guestWorkbook(Array.from({length:300},(_,i)=>({
    room: String(201 + i % 20), name:'Example '+i, mobile:String(9000001000+i),
  })))
  await file.setInputFiles({name:'example.xlsx',mimeType:book.type,buffer:Buffer.from(await book.arrayBuffer())})
  await panel.getByText(/300 new/).waitFor()
  assert.equal(await panel.locator('li').count(), 300)
  for(const width of [320,390,820]){
    await page.setViewportSize({width,height:750})
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    if (process.env.SHOTS) {
      await panel.locator('legend').evaluate(el => el.scrollIntoView({ block:'start', behavior:'instant' }))
      await page.screenshot({path:process.env.SHOTS+'/import-'+width+'.png', animations:'disabled'})
    }
  }
  await button('Cancel').click()
  await file.setInputFiles({name:'grouped.csv',mimeType:'text/csv',buffer:Buffer.from(
    'Room Number,Name\n101,Sample 0\n,Sample 4')})
  await panel.getByRole('checkbox').check()
  await panel.getByLabel('Spreadsheet layout').selectOption('group')
  await panel.getByText(/1 to update/).waitFor()
  await confirm.click()
  await panel.getByText(/Guest list saved/).waitFor()
  assert.deepEqual(await page.evaluate(() => window.saved), {
    action:'importRooms', rows:[{ id:'4', name:'Sample 4', room:'101', previous:'' }],
  })
  await page.evaluate(() => window.draw('eventOwner'))
  await dir.locator('summary').click()
  await addExistingRoommate(false)
  await button('Edit assignment for Sample 0 · Room 101').click()
  await dir.getByLabel('Room or suite').fill('')
  await dir.getByRole('checkbox').check()
  await button('Save room').click()
  assert.deepEqual(await page.evaluate(() => window.saved), {
    action:'setGuestRoom', id:'0', room:'', previous:'101',
  })
  await dir.locator('summary').click()
  await panel.locator('summary').click()
  assert.equal(await button('Export guest list').count(),0)
  await file.setInputFiles({name:'rooms.csv',mimeType:'text/csv',buffer:Buffer.from(
    'Room Number,Name,Guest 2,Notes\n101,Sample 0,Sample 4,Notes')})
  await panel.getByLabel('Spreadsheet layout').selectOption('room')
  await panel.getByLabel('Guest 2 · Full name').selectOption('2')
  await panel.getByText(/1 to update/).waitFor()
  assert.equal(await panel.getByLabel('Sign-in phone').count(), 0)
  await button('Edit row 2 · Sample 4').click()
  await panel.locator('.excel-draft').getByLabel('Room number').fill('103')
  await button('Update preview').click()
  await confirm.click()
  await panel.getByText(/Guest list saved/).waitFor()
  assert.deepEqual(await page.evaluate(() => window.saved), {
    action:'importRooms', rows:[{ id:'4', name:'Sample 4', room:'103', previous:'' }],
  })
  await page.evaluate(() => window.draw('delivery'))
  await panel.waitFor({ state:'detached' })
  assert.equal(await dir.count(),0)
  assert.deepEqual(errors, [])
  console.log('Room grouping, adding roommates, CSV correction, confirmation, 300-row XLSX, mobile/desktop and access checks passed.')
} finally {
  await browser.close()
}
