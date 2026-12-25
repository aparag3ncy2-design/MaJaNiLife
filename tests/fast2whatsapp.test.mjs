import assert from 'node:assert/strict'
import test from 'node:test'
import { createFast2WhatsApp } from '../server/fast2whatsapp.mjs'

const config = { apiKey: 'mock-key', messageId: '20005' }
const phone = '+919000000204'
const otp = '012345'
const template = { message_id: 20005, category: 'AUTHENTICATION', status: 'Approved', var_count: 1 }
const sender = { connection_status: 'CONNECTED', templates: [template] }
const account = { success: true, data: [sender] }
const accepted = { return: true, request_id: 'Wmock', message: ['Whatsapp Message sent successfully.'] }

test('WhatsApp preview cannot open a network connection by default', () => {
  assert.throws(() => createFast2WhatsApp(config), /Invalid Fast2SMS WhatsApp/)
  assert.throws(() => createFast2WhatsApp(config, null), /Invalid Fast2SMS WhatsApp/)
})

test('WhatsApp sends one code with leading zeroes to one Indian mobile after checking the template', async () => {
  const calls = []
  const send = createFast2WhatsApp(config, async (url, options) => {
    calls.push({ url, ...options })
    return Response.json(options.method === 'GET' ? account : accepted)
  })
  assert.equal(await send(phone, otp), true)
  assert.equal(calls.length, 2)
  const [lookup, post] = calls
  assert.equal(lookup.url, 'https://www.fast2sms.com/dev/dlt_manager/whatsapp?type=template')
  assert.equal(lookup.method, 'GET')
  assert.equal(lookup.redirect, 'error')
  assert.equal(lookup.headers.authorization, config.apiKey)
  assert.equal(lookup.body, undefined)
  assert.equal(post.url, 'https://www.fast2sms.com/dev/whatsapp')
  assert.equal(post.method, 'POST')
  assert.equal(post.redirect, 'error')
  assert.equal(post.signal, lookup.signal)
  assert.deepEqual(post.headers, { authorization: config.apiKey, 'Content-Type': 'application/json' })
  assert.deepEqual(JSON.parse(post.body), {
    message_id: '20005', numbers: '9000000204', variables_values: '012345',
  })
})

test('WhatsApp rejects invalid keys, template IDs, recipients and codes before any API request', async () => {
  let calls = 0
  const mock = async () => { calls++ }
  for (const bad of [
    { apiKey: undefined }, { apiKey: 'key\nother' }, { apiKey: '' },
    { messageId: '0' }, { messageId: '1,2' }, { messageId: ['20005'] },
    { messageId: '1000000000000005' }, { messageId: 'template' },
  ]) assert.throws(() => createFast2WhatsApp({ ...config, ...bad }, mock), /Invalid Fast2SMS WhatsApp/)
  const send = createFast2WhatsApp(config, mock)
  for (const mobile of ['9000000204', '+12025550104', '+915000000204', phone + ',9000000307', [phone]])
    await assert.rejects(send(mobile, otp), /Invalid WhatsApp destination or code/)
  for (const code of [123456, '01234', '1234567', '123|45', '012345|678901', [otp]])
    await assert.rejects(send(phone, code), /Invalid WhatsApp destination or code/)
  assert.equal(calls, 0)
})

test('WhatsApp never posts with an unconnected number or wrong, pending or non-authentication template', async () => {
  for (const result of [
    { ...account, success: false },
    { success: true, data: [] },
    { success: true, data: [{ ...sender, connection_status: 'PENDING' }] },
    ...[
      { message_id: 20006 }, { message_id: 20006, template_id: '20005' },
      { category: 'MARKETING' }, { category: 'UTILITY' },
      { status: 'Pending' }, { status: 'PAUSED' }, { var_count: 2 },
    ].map(overrides => ({ success: true, data: [{ ...sender, templates: [{ ...template, ...overrides }] }] })),
  ]) {
    let calls = 0
    const send = createFast2WhatsApp(config, async () => {
      calls++
      return Response.json(result)
    })
    await assert.rejects(send(phone, otp), /WhatsApp acceptance could not be confirmed/)
    assert.equal(calls, 1)
  }
})

test('WhatsApp rejects uncertain sends without retries, fallback or leaking provider details', async () => {
  const privateInfo = [config.apiKey, phone, otp].join(' ')
  for (const reply of [
    () => Response.json({ ...accepted, return: false }),
    () => Response.json({ ...accepted, request_id: 'Ssms' }),
    () => Response.json({ ...accepted, message: ['WhatsApp scheduled successfully.'] }),
    () => Response.json(accepted, { status: 500 }),
    () => Response.redirect('https://example.invalid'),
    () => new Response(privateInfo),
    () => { throw new Error(privateInfo) },
  ]) {
    let calls = 0
    const send = createFast2WhatsApp(config, async () => ++calls === 1 ? Response.json(account) : reply())
    await assert.rejects(send(phone, otp), error => {
      assert.equal(error.message, 'WhatsApp acceptance could not be confirmed.')
      assert.equal(error.cause, undefined)
      return true
    })
    assert.equal(calls, 2)
  }
})

test('WhatsApp aborts a timed out lookup without attempting delivery', async (t) => {
  const timeout = t.mock.method(AbortSignal, 'timeout', () => AbortSignal.abort())
  let calls = 0
  const send = createFast2WhatsApp(config, async (_url, { signal }) => {
    calls++
    signal.throwIfAborted()
    return Response.json(account)
  })
  await assert.rejects(send(phone, otp), /WhatsApp acceptance could not be confirmed/)
  assert.equal(calls, 1)
  assert.deepEqual(timeout.mock.calls[0].arguments, [8000])
})
