// Server only. https://www.fast2sms.com/help/whatsapp-api-send-template/
// A read-only lookup prevents an incorrect ID from spending credit on another
// template category. Meta template IDs are different from Fast2SMS message IDs.
function approvedSender(account, messageId) {
  if (account?.success !== true || !Array.isArray(account.data)) return
  return account.data.find((sender) =>
    sender?.connection_status === 'CONNECTED' &&
    Array.isArray(sender.templates) && sender.templates.some((template) =>
      [messageId, Number(messageId)].includes(template?.message_id) &&
      template.category === 'AUTHENTICATION' &&
      ['Approved', 'APPROVED'].includes(template.status) &&
      [1, '1'].includes(template.var_count),
    ),
  )
}

// The preview must explicitly provide a simulator. Never default to network access.
export function createFast2WhatsApp({ apiKey, messageId } = {}, fetchImpl) {
  if (
    typeof apiKey !== 'string' || !/^[\x21-\x7e]+$/.test(apiKey) ||
    typeof messageId !== 'string' || !/^[1-9]\d{0,14}$/.test(messageId) ||
    typeof fetchImpl !== 'function'
  ) throw new Error('Invalid Fast2SMS WhatsApp configuration.')

  return async function sendCode(mobile, code) {
    if (
      typeof mobile !== 'string' || !/^\+91[6-9]\d{9}$/.test(mobile) ||
      typeof code !== 'string' || !/^\d{6}$/.test(code)
    ) throw new Error('Invalid WhatsApp destination or code.')

    try {
      const signal = AbortSignal.timeout(8000)
      const lookup = await fetchImpl('https://www.fast2sms.com/dev/dlt_manager/whatsapp?type=template', {
        method: 'GET', redirect: 'error', cache: 'no-store', signal,
        headers: { authorization: apiKey },
      })
      const sender = lookup.ok && approvedSender(await lookup.json(), messageId)
      if (!sender) throw new Error()

      // Fast2SMS places the same code in the body and on the copy-code button.
      const response = await fetchImpl('https://www.fast2sms.com/dev/whatsapp', {
        method: 'POST', redirect: 'error', signal,
        headers: { authorization: apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message_id: messageId,
          numbers: mobile.slice(3),
          variables_values: code,
        }),
      })
      const result = response.ok && await response.json()
      // Acknowledges queue acceptance only. The provider reports delivery later.
      if (
        result?.return === true &&
        typeof result.request_id === 'string' && /^W\S+$/.test(result.request_id) &&
        Array.isArray(result.message) && result.message.length === 1 &&
        typeof result.message[0] === 'string' && /^WhatsApp Message sent successfully\.$/i.test(result.message[0])
      ) return true
    } catch {
      // Never surface a provider response or retry an uncertain charge.
    }
    throw new Error('WhatsApp acceptance could not be confirmed.')
  }
}
