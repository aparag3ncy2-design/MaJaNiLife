import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { resolve, extname, sep } from 'node:path'
import { gzipSync } from 'node:zlib'

export async function serveBuild(directory, delay) {
  const root = resolve(directory)
  const files = new Map()
  const types = {
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.html': 'text/html',
    '.webp': 'image/webp',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.ttf': 'font/ttf',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.webmanifest': 'application/manifest+json',
  }
  const requests = []
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname
    const file = resolve(root, path === '/' ? 'index.html' : '.' + path)
    const ext = extname(file)
    if (!file.startsWith(root + sep) || !types[ext]) return res.writeHead(404).end()
    const zipped = !/^(image|font)\//.test(types[ext])
    if (!files.has(file)) {
      try {
        const bytes = readFileSync(file)
        files.set(file, zipped ? gzipSync(bytes) : bytes)
      } catch {
        return res.writeHead(404).end()
      }
    }
    const data = files.get(file)
    requests.push([path, data.length])
    setTimeout(() => {
      if (zipped) res.setHeader('Content-Encoding', 'gzip')
      res.writeHead(200, {
        'Content-Length': data.length,
        'Content-Type': types[ext],
        'Cache-Control': 'public, max-age=600',
      })
      res.end(data)
    }, delay)
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))

  return { server, requests, url: 'http://127.0.0.1:' + server.address().port + '/' }
}
