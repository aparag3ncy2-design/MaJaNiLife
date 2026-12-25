import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { BlobPreconditionFailedError } from '@vercel/blob'

const maxBytes = 32 * 1024 * 1024

// Small event database. Every transaction works on its own SQLite snapshot.
// A change is durable only when the conditional write to private storage succeeds.
export function createBlobDatabase({ get, put, key, path }) {
  if (!/^[a-f0-9]{64}$/i.test(key) || !path) throw new Error('Invalid database configuration')
  const secret = Buffer.from(key, 'hex')
  const context = Buffer.from(path)
  let cached
  let queue = Promise.resolve()

  function seal(bytes) {
    if (bytes.length > maxBytes) throw new Error('Database size limit exceeded')
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', secret, iv)
    cipher.setAAD(context)
    const data = cipher.update(deflateRawSync(bytes))
    const tail = cipher.final()
    return Buffer.concat([iv, cipher.getAuthTag(), data, tail])
  }

  function unseal(data) {
    const decipher = createDecipheriv('aes-256-gcm', secret, data.subarray(0, 12))
    decipher.setAAD(context)
    decipher.setAuthTag(data.subarray(12, 28))
    const compressed = Buffer.concat([decipher.update(data.subarray(28)), decipher.final()])
    return inflateRawSync(compressed, { maxOutputLength: maxBytes })
  }

  async function read() {
    const previous = cached
    const result = await get(path, {
      access: 'private',
      useCache: false,
      // The transfer layer can compress larger responses and replace the
      // storage ETag with a weak one. ifMatch requires the original version.
      headers: { 'accept-encoding': 'identity' },
      ifNoneMatch: previous?.etag,
    })
    if (result === null && !previous) return {}
    if (result?.statusCode === 304 && previous) return previous
    if (result?.statusCode !== 200 || !result.blob.etag || result.blob.etag.startsWith('W/'))
      throw new Error('Missing strong database version')
    const data = Buffer.from(await new Response(result.stream).arrayBuffer())
    const snapshot = { bytes: unseal(data), etag: result.blob.etag }
    cached = snapshot
    return snapshot
  }

  async function save(bytes, etag) {
    try {
      const result = await put(path, seal(bytes), {
        access: 'private',
        contentType: 'application/octet-stream',
        addRandomSuffix: false,
        allowOverwrite: Boolean(etag),
        ifMatch: etag,
      })
      if (!result.etag) throw new Error('Missing database version')
      cached = { bytes, etag: result.etag }
    } catch (error) {
      // Only schema setup can encounter an absent object. Another cold start
      // may have created it. For existing objects only a failed ifMatch is safe
      // to retry. RoomService re-runs the entire transaction on a fresh version.
      if (error instanceof BlobPreconditionFailedError || (!etag && (await read()).etag))
        throw Object.assign(new Error('Concurrent database write'), { code: 'SQLITE_BUSY' })
      throw error
    }
  }

  async function transaction(mode) {
    const writing = mode === 'write'
    // Serialize competing writers on this instance. ETags protect across instances.
    let release
    if (writing) {
      const before = queue
      queue = new Promise((resolve) => {
        release = resolve
      })
      await before
    }
    let db, snapshot
    let closed = false
    function close() {
      if (closed) return
      closed = true
      try {
        db?.close()
      } finally {
        release?.()
      }
    }
    try {
      snapshot = await read()
      db = new DatabaseSync(':memory:')
      if (snapshot.bytes) db.deserialize(snapshot.bytes)
      if (!writing) db.exec('PRAGMA query_only=ON')
      db.exec('BEGIN')
    } catch (error) {
      close()
      throw error
    }
    function execute(statement) {
      const { sql, args = [] } = typeof statement === 'string' ? { sql: statement } : statement
      const prepared = db.prepare(sql)
      if (prepared.columns().length) return { rows: prepared.all(...args), rowsAffected: 0 }
      return { rows: [], rowsAffected: Number(prepared.run(...args).changes) }
    }
    return {
      execute,
      batch: (statements) => statements.map(execute),
      close,
      get closed() {
        return closed
      },
      rollback: close,
      async commit() {
        try {
          db.exec('COMMIT')
          if (!writing) return
          const bytes = Buffer.from(db.serialize())
          if (!snapshot.bytes?.equals(bytes)) await save(bytes, snapshot.etag)
        } finally {
          close()
        }
      },
    }
  }
  return {
    transaction,
    async batch(statements, mode) {
      const tx = await transaction(mode)
      try {
        const rows = tx.batch(statements)
        await tx.commit()
        return rows
      } finally {
        tx.close()
      }
    },
  }
}
