import assert from 'node:assert/strict'
import test from 'node:test'
import { createFast2Sms } from '../server/fast2sms.mjs'

const config = { apiKey: 'mock-test-key', senderId: 'DemoTR', messageId: '10001' }
const mobile = '+919000000204'
const code = '012345'
const success = { return: true, request_id: 'Sa1B2c3D4e5F6g7', message: ['SMS sent successfully.'] }

test('Fast2SMS submits one DLT SMS with no URL parameters and preserves leading zeroes', async () => {
  const calls = []
  const send = createFast2Sms(config, async (...args) => {
    calls.push(args)
    return Response.json(success)
  })
  assert.equal(await send(mobile, code), true)
  assert.equal(calls.length, 1)
  const [url, options] = calls[0]
  assert.equal(url, 'https://www.fast2sms.com/dev/bulkV2')
  assert.equal(options.method, 'POST')
  assert.equal(options.redirect, 'error')
  assert.deepEqual(options.headers, { authorization: config.apiKey, 'Content-Type': 'application/json' })
  assert.deepEqual(JSON.parse(options.body), {
    route: 'dlt', sender_id: 'DemoTR', message: '10001', variables_values: code, numbers: '9000000204',
  })
})

test('Fast2SMS rejects invalid credentials, template IDs, recipients and codes before sending', async () => {
  let calls = 0
  const mock = async () => { calls++ }
  for (const bad of [
    { apiKey: '' }, { apiKey: 'a\nb' }, { apiKey: undefined },
    { senderId: '12' }, { senderId: 'SENDER1' }, { senderId: 'A-B' },
    { messageId: '0' }, { messageId: 'template' }, { messageId: '1234567890123456789' },
  ]) assert.throws(() => createFast2Sms({ ...config, ...bad }, mock), /Invalid Fast2SMS configuration/)
  const send = createFast2Sms(config, mock)
  for (const number of ['9000000204', '+12025550104', '+915000000204', mobile + ',9000000307', [mobile]])
    await assert.rejects(send(number, code), /Invalid SMS destination or code/)
  for (const otp of [123456, '12345', '1234567', '123|45', '012345|678901', [code]])
    await assert.rejects(send(mobile, otp), /Invalid SMS destination or code/)
  assert.equal(calls, 0)
})

test('Fast2SMS fails closed on API failures, held messages and uncertain sends without retries', async () => {
  const details = [mobile, code, config.apiKey].join(' ')
  for (const mock of [
    () => Response.json({ ...success, return: false, status_code: 416 }),
    () => Response.json({ ...success, message: ['After approval, SMS will be sent.'] }),
    () => Response.json({ ...success, message: ['SMS scheduled successfully.'] }),
    () => Response.json({ ...success, request_id: '' }),
    () => Response.json(success, { status: 503 }),
    () => Response.redirect('https://example.invalid/'),
    () => new Response(details),
    () => { throw new Error(details) },
  ]) {
    let calls = 0
    const send = createFast2Sms(config, async () => {
      calls++
      return mock()
    })
    await assert.rejects(send(mobile, code), (error) => {
      assert.equal(error.message, 'SMS acceptance could not be confirmed.')
      assert.equal(error.cause, undefined)
      return true
    })
    assert.equal(calls, 1)
  }
})

test('Fast2SMS passes a bounded timeout to the transport', async (t) => {
  const aborted = AbortSignal.abort()
  const timeout = t.mock.method(AbortSignal, 'timeout', () => aborted)
  const send = createFast2Sms(config, async (_url, { signal }) => {
    signal.throwIfAborted()
    return Response.json(success)
  })
  await assert.rejects(send(mobile, code), /SMS acceptance could not be confirmed/)
  assert.equal(timeout.mock.callCount(), 1)
  assert.deepEqual(timeout.mock.calls[0].arguments, [8000])
})
