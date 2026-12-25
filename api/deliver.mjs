import { deliverPush } from '../server/delivery.mjs'
import { enqueue, productionStore, queue } from '../server/production.mjs'

export default queue.handleNodeCallback(async (job) => {
  await deliverPush(productionStore(), job, enqueue)
  console.info('MJ notification queue processed')
})
