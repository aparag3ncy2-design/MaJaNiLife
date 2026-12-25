// Server only. The approved Fast2SMS DLT template has one variable, the OTP.
// https://www.fast2sms.com/help/dlt-sms-api-guide/
export function createFast2Sms({ apiKey, senderId, messageId } = {}, fetchImpl = globalThis.fetch) {
  if (
    typeof apiKey !== 'string' || !/^[\x21-\x7e]+$/.test(apiKey) ||
    typeof senderId !== 'string' || !/^[a-zA-Z]{3,6}$/.test(senderId) ||
    typeof messageId !== 'string' || !/^[1-9]\d{0,17}$/.test(messageId) ||
    typeof fetchImpl !== 'function'
  ) throw new Error('Invalid Fast2SMS configuration.')

  return async function sendCode(mobile, code) {
    if (
      typeof mobile !== 'string' || !/^\+91[6-9]\d{9}$/.test(mobile) ||
      typeof code !== 'string' || !/^\d{6}$/.test(code)
    ) throw new Error('Invalid SMS destination or code.')

    try {
      const response = await fetchImpl('https://www.fast2sms.com/dev/bulkV2', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        headers: { authorization: apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          route: 'dlt',
          sender_id: senderId,
          message: messageId,
          variables_values: code,
          numbers: mobile.slice(3),
        }),
      })
      const result = response.ok && await response.json()
      // Even a manual review hold can return true. Only immediate acceptance
      // counts here, and it does not confirm delivery to the handset.
      if (
        result?.return === true &&
        typeof result.request_id === 'string' && /^S\S+$/.test(result.request_id) &&
        Array.isArray(result.message) && result.message.length === 1 &&
        result.message[0] === 'SMS sent successfully.'
      ) return true
    } catch {
      // Provider and network errors can echo sensitive request data. Never
      // retry an uncertain send here because it may already have been billed.
    }
    throw new Error('SMS acceptance could not be confirmed.')
  }
}
