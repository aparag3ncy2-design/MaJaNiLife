// Imported only by the disposable localhost preview. The server uses the
// same verification logic as live SMS, with a simulated recipient inbox.
const messages = new Map()

export async function sendCode(mobile, code) {
  messages.set(mobile, { code, ending: mobile.slice(-4), expires: Date.now() + 300000 })
}

export function consumeCode(mobile, code) {
  if (messages.get(mobile)?.code === code) messages.delete(mobile)
}

export function readInbox() {
  for (const [number, item] of messages) {
    if (item.expires <= Date.now()) messages.delete(number)
  }
  return [...messages.values()].sort((a, b) => b.expires - a.expires)
    .map(({ code, ending }) => ({ code, ending }))
}
