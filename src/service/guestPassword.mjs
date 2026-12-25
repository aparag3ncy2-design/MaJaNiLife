// Shared by the sign-in form, the hospitality desk and the server.
export function guestMobile(value) {
  if (typeof value !== 'string' || value.length > 32) return ''
  // Phone contacts and mobile autofill often use narrow spaces, dots or
  // a domestic trunk prefix. Match the whole number, never its last digits.
  const compact = value.trim().replace(/[\p{Zs}().\u2010\u2011-]/gu, '')
  const indian = /^(?:0|91|0091)?(\d{10})$/.exec(compact)
  if (indian) return '+91' + indian[1]
  return /^\+[1-9]\d{7,14}$/.test(compact) ? compact : ''
}
