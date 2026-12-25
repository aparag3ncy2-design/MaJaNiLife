import { guestMobile } from '../src/service/guestPassword.mjs'

export class ServiceError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export const row = async (db, sql, ...args) => (await db.execute({ sql, args })).rows[0]

export function requireValue(
  ok,
  message = 'Please check the details and try again.',
  status = 400,
) {
  if (!ok) throw new ServiceError(status, message)
}
export function text(value, max, required = true) {
  requireValue(
    typeof value === 'string' && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value),
  )
  const clean = value.trim().replace(/\s+/gu, ' ')
  requireValue(clean.length <= max && (!required || clean.length > 0))
  return clean
}
export function flag(value) {
  requireValue(typeof value === 'boolean')
  return Number(value)
}

export function mobileNumber(input) {
  const phone = guestMobile(input)
  requireValue(phone, 'Enter a mobile number with its country code.')
  return phone
}
