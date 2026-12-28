import { createHash, randomBytes } from 'node:crypto'
import { ServiceError } from './validation.mjs'
import { RoomService } from './room-service.mjs'
import { MAX_PHOTO_URL_LENGTH, validPhotoId } from './product-photos.mjs'

const MAX_BODY = 16 * 1024
const localClient = /^(::ffff:)?127\.0\.0\.1$|^::1$/
const localHost = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/

function send(res, code, data) {
  res.statusCode = code
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (code === 304) return res.end()
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(data))
}

export function unavailable(res) {
  send(res, 503, { error: 'Room service is unavailable. Please contact reception.' })
}

// Vite passes through the Node request stream. Vercel can also supply a parsed body.
async function jsonBody(req, upload, guestBatch) {
  const limit = upload ? MAX_BODY + MAX_PHOTO_URL_LENGTH : guestBatch ? 320 * 1024 : MAX_BODY
  if (Number(req.headers['content-length']) > limit)
    throw new ServiceError(413, 'Request too large.')
  let body
  try {
    body = req.body
    if (body === undefined) {
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > limit) throw new ServiceError(413, 'Request too large.')
        chunks.push(chunk)
      }
      body = Buffer.concat(chunks)
    }
    if (Buffer.isBuffer(body) || typeof body === 'string') body = JSON.parse(body.toString())
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      if (guestBatch && !['importGuests', 'importRooms', 'deleteGuests', 'resetGuestPasswords'].includes(body.action))
        throw new ServiceError(400, 'Choose a guest list.')
      if (upload && (body.action !== 'saveProduct' || typeof body.image !== 'string'))
        throw new ServiceError(400, 'Choose a product photo.')
      if (!upload && body.image !== undefined)
        throw new ServiceError(400, 'Use the photo upload option.')
      if (Buffer.byteLength(JSON.stringify(body)) > limit ||
        (upload && Buffer.byteLength(JSON.stringify({ ...body, image: undefined })) > MAX_BODY))
        throw new ServiceError(413, 'Request too large.')
      return body
    }
  } catch (e) {
    if (e instanceof ServiceError) throw e
  }
  throw new ServiceError(400, 'Invalid request.')
}

export function createService({ db, adminSecret, adminPin, demo, teamSecrets, staffCodes, enqueue, productPhotos, smsOtp,
  store = new RoomService(db, adminSecret, demo, teamSecrets, adminPin, staffCodes, smsOtp) }) {
  const otp = store.smsOtp
  // Browser cookies are shared between ports on the same loopback host.
  const localPrefix = demo?.whatsapp ? 'royal_whatsapp' : 'royal_otp'
  const cookie = demo ? (otp ? localPrefix + '_demo' : 'royal_demo') : '__Host-royal_service'
  const challengeCookie = demo ? localPrefix + '_challenge' : '__Host-royal_otp_challenge'
  const setCookie = (res, value, seconds, name = cookie) => {
    const flags = 'Path=/; HttpOnly; SameSite=Strict' + (demo ? '' : '; Secure')
    const session = `${name}=${value}; Max-Age=${seconds}; ${flags}`
    res.setHeader('Set-Cookie', session)
  }

  return async function handle(req, res) {
    try {
      const { host, origin } = req.headers
      if (demo && (!localHost.test(host) || !localClient.test(req.socket.remoteAddress)))
        return send(res, 403, { error: 'Preview is only available on localhost.' })
      const url = new URL(req.url || '/', 'https://localhost')
      const push = url.pathname === '/api/push'
      const catalog = !push && url.searchParams.get('catalog') === '1'
      const upload = !push && url.searchParams.get('image') === '1'
      if (!push && url.searchParams.has('photo')) {
        // Like the public catalogue, product images are readable without a session.
        // Only accept an opaque image ID, never an arbitrary storage path.
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.setHeader('Allow', 'GET, HEAD')
          return send(res, 405, { error: 'Method not allowed.' })
        }
        const id = url.searchParams.get('photo')
        const image = validPhotoId(id) && productPhotos && await productPhotos.read(id)
        if (!image) return send(res, 404, { error: 'Photo not found.' })
        res.setHeader('Content-Type', 'image/jpeg')
        res.setHeader('Content-Length', image.length)
        res.setHeader('X-Content-Type-Options', 'nosniff')
        res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300')
        res.statusCode = 200
        return res.end(req.method === 'HEAD' ? undefined : image)
      }
      if (req.method !== 'GET' && (catalog || req.method !== 'POST')) {
        res.setHeader('Allow', catalog ? 'GET' : 'GET, POST')
        return send(res, 405, { error: 'Method not allowed.' })
      }
      if (catalog) return send(res, 200, await store.publicCatalog())
      if (req.method === 'POST') {
        // The production endpoint is HTTPS only, even behind a TLS-terminating proxy.
        const protocol = demo && !req.socket.encrypted ? 'http' : 'https'
        if (!host || origin !== `${protocol}://${host}`)
          return send(res, 403, { error: 'Invalid origin.' })
        if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''))
          return send(res, 415, { error: 'JSON required.' })
      }
      const cookies = (req.headers.cookie || '').split(';').map((pair) => pair.trim())
      const readCookie = (name) => {
        const value = cookies.find((pair) => pair.startsWith(name + '='))?.slice(name.length + 1)
        return /^[a-zA-Z0-9_-]{43}$/.test(value || '') ? value : ''
      }
      const token = readCookie(cookie)
      const data = req.method === 'POST' ? await jsonBody(req, upload, !push && !upload && url.searchParams.get('guests') === '1') : null
      if (push) {
        const config = await store.manageAlerts(token, data, req.headers['x-service-actor'], enqueue)
        return send(res, 200, config)
      }
      let result
      const verifyOtp = data?.action === 'verifyOtp'
      if (['signup', 'approveSignup', 'rejectSignup'].includes(data?.action) ||
          (!otp && (data?.action === 'requestOtp' || verifyOtp)))
        return send(res, 400, { error: 'Sign in with your mobile number and password.' })
      if (data?.action === 'login' || data?.action === 'requestOtp' || verifyOtp) {
        const ip = demo
          ? req.socket.remoteAddress
          : req.headers['x-vercel-forwarded-for'] || req.socket.remoteAddress
        const key = createHash('sha256').update(String(ip).split(',')[0].trim()).digest('hex')
        if (data.action === 'requestOtp') {
          const ticket = randomBytes(32).toString('base64url')
          const pending = await otp.request(store, data.mobile, ticket, key)
          setCookie(res, ticket, otp.ttlSeconds, challengeCookie)
          return send(res, 200, pending)
        }
        const newToken = randomBytes(32).toString('base64url')
        // SMS sign-in accepts the usual staff credentials, never a room code.
        const login = verifyOtp
          ? await otp.verify(store, data, readCookie(challengeCookie), newToken, token)
          : await store.login(otp ? { code: data.code, staff: true } : data, key, newToken, token)
        setCookie(res, newToken, login.seconds)
        result = (await store.snapshot(newToken)).body
      } else if (data) {
        const extra = await store.write(token, data, req.headers['x-service-actor'], enqueue, productPhotos)
        if (data.action === 'logout') {
          setCookie(res, '', 0)
          result = await store.anonymous()
        } else result = { ...(await store.snapshot(token)).body, ...extra }
      } else {
        const { etag, body } = await store.snapshot(token, req.headers['if-none-match'])
        if (etag) res.setHeader('ETag', etag)
        if (!body) return send(res, 304)
        result = body
      }
      if (otp && result.role === null) {
        result.otpEnabled = true
        if (demo) result.otpPreview = demo.whatsapp ? 'whatsapp' : true
      }
      if (demo?.whatsapp && result.role === 'admin') result.otpPreview = 'whatsapp'
      send(res, 200, result)
    } catch (error) {
      if (error instanceof ServiceError) return send(res, error.status, { error: error.message })
      // Database errors can contain SQL, personal data or connection strings.
      console.error('Room service unavailable', error.code || error.name)
      unavailable(res)
    }
  }
}
