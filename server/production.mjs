import { get, put } from '@vercel/blob'
import { QueueClient } from '@vercel/queue'
import { createBlobDatabase } from './blob-database.mjs'
import { queueOptions } from './delivery.mjs'
import { RoomService } from './room-service.mjs'
import { teams } from './wedding.mjs'

export const queue = new QueueClient()

export async function enqueue(id, at, hop = 0) {
  await queue.send('mj-wedding-alerts', { id, hop }, queueOptions(id, hop, at))
}

let store
export function productionStore() {
  if (store) return store
  const key = process.env.ROOM_SERVICE_DB_KEY?.trim()
  const adminSecret = process.env.ROOM_SERVICE_ADMIN_SECRET?.trim()
  if (!process.env.BLOB_READ_WRITE_TOKEN || !key || !adminSecret ||
    adminSecret.length < 24 || adminSecret.length > 256) throw new Error('Missing server settings')
  const db = createBlobDatabase({ get, put, key, path: 'room-service/rooms-v1.sqlite.enc' })
  const teamSecrets = Object.fromEntries(
    teams.map((team) => [
      team,
      process.env['ROOM_SERVICE_' + team.toUpperCase() + '_SECRET']?.trim(),
    ]),
  )
  store = new RoomService(
    db,
    adminSecret,
    undefined,
    teamSecrets,
    process.env.ROOM_SERVICE_ADMIN_PIN?.trim(),
    JSON.parse(process.env.ROOM_SERVICE_STAFF_CODES?.trim() || '{}'),
  )
  return store
}
