import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
const id = 'c9e629b6-6ec6-4d22-9012-c3f08b500616'

function worker() {
  const listeners = {}
  const notices = []
  const windows = []
  const opened = []
  const self = {
    addEventListener: (type, callback) => { listeners[type] = callback },
    registration: {
      showNotification: async (title, opts) => notices.push(structuredClone({ title, ...opts })),
    },
    clients: {
      matchAll: async () => windows,
      openWindow: async url => opened.push(url),
    },
  }
  runInNewContext(source, { self, URL })
  function tab(path) {
    const client = {
      url: 'https://example.com' + path,
      messages: [],
      focused: false,
      async focus() { this.focused = true },
      postMessage(message) { this.messages.push(structuredClone(message)) },
    }
    windows.push(client)
    return client
  }
  async function dispatch(type, data) {
    let pending
    listeners[type]({ ...data, waitUntil: work => { pending = work } })
    await pending
  }
  async function push(payload) {
    await dispatch('push', { data: { json: () => payload } })
    return notices.at(-1)
  }
  async function click(notice) {
    let closed = false
    await dispatch('notificationclick', { notification: { ...notice, close() { closed = true } } })
    assert.ok(closed)
  }
  return { tab, opened, push, click }
}

test('a new order rings once per order tag, keeps guest details private and opens Admin from cold', async () => {
  const { push, click, opened } = worker()
  const notice = await push({ order: true, id, body: 'Room 204', name: 'Anaya', items: ['Milk'] })
  assert.equal(notice.title, 'MJ Mart · New order')
  assert.equal(notice.silent, false)
  assert.equal(notice.renotify, false)
  assert.doesNotMatch(JSON.stringify(notice), /Room 204|Anaya|Milk/)
  assert.equal((await push({ order: true, id })).tag, notice.tag)
  assert.notEqual((await push({ order: true, id: id.replace('c9', 'b7') })).tag, notice.tag)
  await click(notice)
  assert.deepEqual(opened, ['/#admin?order=' + id])
})

test('order pushes refresh admin windows only and a tap focuses an available desk', async () => {
  const { tab, push, click, opened } = worker()
  const guest = tab('/#home')
  const closed = tab('/#admin')
  const desk = tab('/?font=android#admin?order=' + id)
  closed.focus = async () => { throw Error('closed') }
  const notice = await push({ order: true, id })
  assert.deepEqual(closed.messages, [{ type: 'order-received', orderId: id }])
  assert.equal(desk.focused, false)
  await click(notice)
  assert.equal(desk.focused, true)
  assert.deepEqual(desk.messages, [
    { type: 'order-received', orderId: id }, { type: 'open-orders', orderId: id },
  ])
  assert.deepEqual(guest.messages, [])
  assert.equal(guest.focused, false)
  assert.deepEqual(opened, [])
})

test('test alerts never masquerade as a real order or redirect a guest tab', async () => {
  const { tab, opened, push, click } = worker()
  const guest = tab('/#events')
  const check = await push({ orderTest: true, id })
  assert.equal(check.title, 'MJ Mart · Test alert')
  assert.equal(check.silent, false)
  await click(check)
  await click(await push({ order: true, id: 'invalid#room' }))
  assert.deepEqual(opened, ['/#admin', '/#admin'])
  const desk = tab('/#admin')
  await click(await push({ orderTest: true }))
  assert.deepEqual(desk.messages, [{ type: 'open-orders' }])
  assert.equal(guest.focused, false)
  assert.deepEqual(guest.messages, [])
})

test('guest announcements and private sound checks keep their original behavior', async () => {
  const { tab, push, click, opened } = worker()
  const desk = tab('/#admin?order=' + id)
  await click(await push({ id, body: 'Wedding' }))
  assert.deepEqual(opened, ['/#updates'])
  const guest = tab('/#home')
  await click(await push({ id, body: 'Reception' }))
  await click(await push({ soundCheck: true }))
  assert.deepEqual(guest.messages, [{ type: 'open-events', updates: true, meal: false }])
  assert.equal(desk.focused, false)
  assert.deepEqual(desk.messages, [])
})
