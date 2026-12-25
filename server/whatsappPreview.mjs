// Loaded only in the disposable localhost preview. No provider credentials,
// network transport, contact list or real wallet are used.
import { createFast2WhatsApp } from './fast2whatsapp.mjs'
import { sendCode } from './smsEmulator.mjs'

const creditPaise = 5000
const messagePaise = 25
const templateId = '20005'
export const messageLimit = creditPaise / messagePaise
let sent = 0

export function mockWallet() {
  return { balancePaise: creditPaise - sent * messagePaise, messagePaise, remaining: messageLimit - sent }
}

// Exercise the same template lookup and request formatting as Fast2SMS.
// Every provider operation terminates here, including an unexpected request.
async function simulate(url, options) {
  if (url === 'https://www.fast2sms.com/dev/dlt_manager/whatsapp?type=template' && options.method === 'GET') {
    return Response.json({
      success: true,
      data: [{
        connection_status: 'CONNECTED',
        templates: [{ message_id: templateId, status: 'Approved', category: 'AUTHENTICATION', var_count: 1 }],
      }],
    })
  }
  if (url !== 'https://www.fast2sms.com/dev/whatsapp' || options.method !== 'POST')
    throw new Error('Unexpected simulated request')
  const { message_id, numbers, variables_values } = JSON.parse(options.body)
  if (message_id !== templateId || sent >= messageLimit) return Response.json({ return: false })
  sent++
  await sendCode('+91' + numbers, variables_values)
  return Response.json({ return: true, request_id: 'Wdemo' + sent, message: ['WhatsApp Message sent successfully.'] })
}

export const sendWhatsApp = createFast2WhatsApp({ apiKey: 'simulation', messageId: templateId }, simulate)
