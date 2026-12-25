import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'vite'
import { readInbox } from './smsEmulator.mjs'

const host = '127.0.0.1'
const whatsApp = process.argv.includes('--whatsapp')
const port = whatsApp ? 5183 : 5182
const channel = whatsApp ? 'WhatsApp' : 'SMS'
const inboxPath = whatsApp ? '/whatsapp-inbox' : '/sms-inbox'
const origin = 'http://' + host + ':' + port
const hosts = [host + ':' + port, 'localhost:' + port]
const inbox = readFileSync(new URL('./otp-inbox.html', import.meta.url), 'utf8')
  .replaceAll('{{channel}}', channel)
const temp = mkdtempSync(join(tmpdir(), 'mj-otp-'))
process.on('exit', () => rmSync(temp, { recursive: true, force: true }))
process.env.ROOM_SERVICE_TEST_DB = join(temp, 'guest.db')
process.env.MJ_OTP_PREVIEW = whatsApp ? 'whatsapp' : '1'

const server = await createServer({
  mode: 'otp',
  server: { host, port, strictPort: true },
  plugins: [{
    name: 'local-otp-inbox',
    configureServer(vite) {
      vite.middlewares.use(async (req, res, next) => {
        if (![inboxPath, '/__otp/messages'].includes(req.url)) return next()
        res.setHeader('Cache-Control', 'private, no-store')
        res.setHeader('X-Frame-Options', 'DENY')
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
        if (req.method !== 'GET' || req.socket.remoteAddress !== host || !hosts.includes(req.headers.host) ||
          (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)) return res.writeHead(403).end()
        if (req.url === inboxPath) return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(inbox)
        if (req.headers['x-mj-preview'] !== 'inbox' || req.headers['sec-fetch-site'] !== 'same-origin')
          return res.writeHead(403).end()
        try {
          const wallet = whatsApp ? (await import('./whatsappPreview.mjs')).mockWallet() : undefined
          res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ messages: readInbox(), wallet }))
        } catch {
          res.writeHead(503).end()
        }
      })
    },
  }],
})
await server.listen()
console.log('Guest sign-in   ' + origin + '/#stay\nSimulated ' + channel + ' inbox  ' + origin + inboxPath)
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => {
  await server.close()
  process.exit(0)
})
