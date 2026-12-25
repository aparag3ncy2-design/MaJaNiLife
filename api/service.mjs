import { get, put, del } from '@vercel/blob'
import { blobPhotos } from '../server/product-photos.mjs'
import { createService, unavailable } from '../server/http.mjs'
import { deliverPush } from '../server/delivery.mjs'
import { enqueue, productionStore } from '../server/production.mjs'

let service

// Checkout has committed before the first order job is submitted. If queue
// admission fails, try its pending devices directly. A late queue copy will
// see the same leases. Scheduled tests and announcements still need the queue.
async function dispatch(id, at) {
  try {
    await enqueue(id, at)
  } catch (error) {
    if (!id.startsWith('order-') || id.startsWith('order-test-')) throw error
    console.warn('MJ Mart queue unavailable, sending order alert directly')
    await deliverPush(productionStore(), { id, hop: 0 }, enqueue)
  }
}

export default function handler(req, res) {
  try {
    service ??= createService({
      store: productionStore(),
      enqueue: dispatch,
      productPhotos: blobPhotos({ get, put, del }),
    })
  } catch {
    return unavailable(res)
  }
  return service(req, res)
}
