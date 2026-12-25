import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { requireValue } from './validation.mjs'

const prefix = 'data:image/jpeg;base64,'
const maxBytes = 300 * 1024
export const MAX_PHOTO_URL_LENGTH = prefix.length + 4 * Math.ceil(maxBytes / 3)
const invalid = 'Choose a valid JPEG photo.'

export function validPhotoId(id) {
  return typeof id === 'string' &&
    /^upload-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)
}

// Accept the browser canvas encoder's baseline or progressive JPEG. Walk marker
// boundaries so a thumbnail in metadata cannot supply the main image dimensions.
export function decodePhoto(dataUrl) {
  requireValue(typeof dataUrl === 'string' && dataUrl.startsWith(prefix), invalid)
  requireValue(dataUrl.length <= MAX_PHOTO_URL_LENGTH, 'Photo exceeds 300 KB.', 413)
  const encoded = dataUrl.slice(prefix.length)
  const bytes = Buffer.from(encoded, 'base64')
  requireValue(bytes.toString('base64') === encoded && bytes[0] === 255 && bytes[1] === 216, invalid)

  let frame = false, quantization = false, huffman = false, scanned = false
  let pos = 2
  while (pos < bytes.length) {
    requireValue(bytes[pos] === 0xff, invalid)
    while (bytes[pos] === 0xff) pos++
    const marker = bytes[pos++]
    if (marker === 0xd9) {
      requireValue(scanned && pos === bytes.length, invalid)
      return bytes
    }
    requireValue(pos + 2 <= bytes.length, invalid)
    const length = bytes.readUInt16BE(pos)
    const end = pos + length
    requireValue(length >= 2 && end <= bytes.length, invalid)
    if (marker === 0xc0 || marker === 0xc2) {
      requireValue(!frame && length >= 11 && bytes[pos + 2] === 8, invalid)
      const height = bytes.readUInt16BE(pos + 3)
      const width = bytes.readUInt16BE(pos + 5)
      const components = bytes[pos + 7]
      requireValue(width && height && [1, 3].includes(components) && length === 8 + 3 * components, invalid)
      requireValue(width <= 960 && height <= 960, 'Photo exceeds 960 × 960 pixels.', 413)
      frame = true
    } else if (marker === 0xdb) {
      requireValue(length >= 67, invalid)
      quantization = true
    } else if (marker === 0xc4) {
      requireValue(length >= 20, invalid)
      huffman = true
    } else if (marker === 0xda) {
      requireValue(frame && quantization && huffman, invalid)
      requireValue(length >= 8 && length === 6 + 2 * bytes[pos + 2], invalid)
      // Stuffed bytes and restart markers belong to the scan, not new segments.
      pos = end
      while (pos < bytes.length) {
        if (bytes[pos] !== 0xff) pos++
        else if (bytes[pos + 1] === 0 || (bytes[pos + 1] >= 0xd0 && bytes[pos + 1] <= 0xd7)) pos += 2
        else break
      }
      requireValue(pos > end, invalid)
      scanned = true
      continue
    } else {
      requireValue((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe ||
        (marker === 0xdd && length === 4), invalid)
    }
    pos = end
  }
  requireValue(false, invalid)
}

function filename(id) {
  requireValue(validPhotoId(id), 'Invalid product photo.')
  return id + '.jpg'
}

export function blobPhotos({ get, put, del }) {
  const key = (id) => 'product-photos/' + filename(id)
  return {
    async read(id) {
      const result = await get(key(id), { access: 'private', useCache: false })
      if (!result) return null
      if (result.statusCode !== 200) throw new Error('Unexpected product photo response')
      return Buffer.from(await new Response(result.stream).arrayBuffer())
    },
    async write(id, bytes) {
      await put(key(id), bytes, {
        access: 'private', contentType: 'image/jpeg', addRandomSuffix: false, allowOverwrite: false,
      })
    },
    async remove(id) {
      await del(key(id))
    },
  }
}

export function localPhotos(directory) {
  const path = (id) => join(directory, filename(id))
  return {
    async read(id) {
      try {
        return await readFile(path(id))
      } catch (error) {
        if (error.code === 'ENOENT') return null
        throw error
      }
    },
    async write(id, bytes) {
      const target = path(id)
      await mkdir(directory, { recursive: true, mode: 0o700 })
      await writeFile(target, bytes, { flag: 'wx', mode: 0o600 })
    },
    async remove(id) {
      await rm(path(id), { force: true })
    },
  }
}
