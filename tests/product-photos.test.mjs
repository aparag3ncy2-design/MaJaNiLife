import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { blobPhotos, decodePhoto, localPhotos, validPhotoId } from '../server/product-photos.mjs'
import { ServiceError } from '../server/validation.mjs'

const id = 'upload-' + randomUUID()
const prefix = 'data:image/jpeg;base64,'
// A one-pixel grayscale JPEG.
const jpeg = Buffer.from([
  255, 216, 255, 219, 0, 67, 0, ...Array(64).fill(1),
  255, 192, 0, 11, 8, 0, 1, 0, 1, 1, 1, 17, 0,
  255, 196, 0, 38, 0, 1, ...Array(16).fill(0), 16, 1, ...Array(16).fill(0),
  255, 218, 0, 8, 1, 1, 0, 0, 63, 0, 63, 255, 217,
])
const encode = (bytes) => prefix + bytes.toString('base64')
const rejected = (status) => (error) => error instanceof ServiceError && error.status === status

test('product photos reject malformed input, incomplete scans and oversized uploads', () => {
  assert.deepEqual(decodePhoto(encode(jpeg)), jpeg)
  for (const input of [null, 'data:image/png;base64,AA==', prefix + '<svg>', encode(jpeg) + '?',
    encode(Buffer.from([255, 216, 255, 217])), encode(Buffer.concat([jpeg, jpeg]))])
    assert.throws(() => decodePhoto(input), rejected(400))
  for (let size = 0; size < jpeg.length; size++)
    assert.throws(() => decodePhoto(encode(jpeg.subarray(0, size))), rejected(400))
  for (const dimension of [76, 78]) {
    const image = Buffer.from(jpeg)
    image.writeUInt16BE(961, dimension)
    assert.throws(() => decodePhoto(encode(image)), rejected(413))
  }
  assert.throws(() => decodePhoto(encode(Buffer.alloc(300 * 1024 + 1))), rejected(413))
})

test('product photos use private, immutable keys separate from the room database', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'mj-product-photos-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const key = 'product-photos/' + id + '.jpg'
  let saved
  const storage = blobPhotos({
    async put(path, bytes, options) {
      assert.equal(path, key)
      assert.equal(options.access, 'private')
      assert.equal(options.contentType, 'image/jpeg')
      assert.equal(options.allowOverwrite, false)
      assert.equal(options.addRandomSuffix, false)
      saved = bytes
    },
    async get(path, options) {
      assert.equal(path, key)
      assert.equal(options.access, 'private')
      return saved ? { statusCode: 200, stream: new Response(saved).body } : null
    },
    async del(path) {
      assert.equal(path, key)
      saved = undefined
    },
  })
  assert.ok(validPhotoId(id))
  for (const store of [storage, localPhotos(dir)]) {
    for (const bad of ['../room-service/rooms-v1.sqlite.enc', 'upload-1', id + '/x', [id]]) {
      assert.equal(validPhotoId(bad), false)
      await assert.rejects(store.read(bad), rejected(400))
      await assert.rejects(store.write(bad, jpeg), rejected(400))
      await assert.rejects(store.remove(bad), rejected(400))
    }
    assert.equal(await store.read(id), null)
    await store.write(id, jpeg)
    assert.deepEqual(await store.read(id), jpeg)
    await store.remove(id)
    assert.equal(await store.read(id), null)
  }
})
