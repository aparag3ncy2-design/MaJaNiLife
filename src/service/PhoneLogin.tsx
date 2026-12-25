import { useEffect, useRef, useState } from 'react'
import { line, Phone } from '../icons'
import { desk } from '../places'
import type { Send, Snapshot } from './model'
import './phoneLogin.css'

const Mobile = line('M8 2h8a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3Zm2 3h4m-3 14h2')
const Message = line('M8 19H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-7l-5 3zm-.7-7.5h.2m4.4 0h.2m4.4 0h.2')
const Lock = line('M7 10V7a5 5 0 0 1 10 0v3M6 10h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Zm6 5v2')
type Step = 'phone' | 'verify' | 'staff'
type Props = { data: Snapshot; busy: boolean; send: Send; dismiss: () => void }

// Accept a complete Indian mobile in common pasted or autofilled formats.
// Never turn an overlong number or an international number into another recipient.
function nationalNumber(value: string) {
  const compact = value.replace(/[\s().-]/g, '')
  return /^(?:\+91|0091|91|0)?([6-9]\d{9})$/.exec(compact)?.[1] ?? ''
}

export default function PhoneLogin({ data, busy, send, dismiss }: Props) {
  const preview = import.meta.env.DEV && import.meta.env.MODE === 'otp' && data.otpPreview
  const whatsApp = preview === 'whatsapp'
  const [step, setStep] = useState<Step>('phone')
  const [input, setInput] = useState('')
  const [code, setCode] = useState('')
  const [pending, setPending] = useState<{ mobile: string; retryAt: number; expiresAt: number }>()
  const [now, setNow] = useState(Date.now)
  const field = useRef<HTMLInputElement>(null)
  const verifying = step === 'verify'
  const staff = step === 'staff'
  const number = nationalNumber(input)
  const mobile = '+91' + number
  const resume = pending?.mobile === mobile && now < pending.expiresAt
  const wait = pending ? Math.max(0, Math.ceil((pending.retryAt - now) / 1000)) : 0
  const validCode = /^\d{6}$/.test(code)
  const ready = verifying ? validCode && resume : staff ? !!code.trim() : !!number
  const invalidNumber = !!input && !number && (input.replace(/\D/g, '').length >= 10 || /[^+\d\s().-]/.test(input))
  const invalidCode = !validCode && (code.length >= 6 || /\D/.test(code))
  const Symbol = verifying ? Message : staff ? Lock : Mobile
  const hospitality = data.settings?.contacts?.hospitality
  const phone = hospitality || data.settings?.contacts?.reception

  useEffect(() => {
    if (!pending) return
    const tick = () => {
      const current = Date.now()
      setNow(current)
      if (current >= pending.expiresAt) setPending(undefined)
    }
    // Resume from wall clock time when the user returns from their SMS app.
    const timer = window.setTimeout(tick, wait ? 1000 : Math.max(0, pending.expiresAt - now))
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [pending, now, wait])

  function changeStep(next: Step) {
    dismiss()
    setCode('')
    setStep(next)
  }

  async function requestCode() {
    if (busy || !number || (pending?.mobile === mobile && Date.now() < pending.retryAt)) return
    const result = await send({ action: 'requestOtp', mobile })
    if (result?.otpPending) {
      const current = Date.now()
      setNow(current)
      setPending({
        mobile,
        retryAt: current + (result.retryAfter ?? 30) * 1000,
        expiresAt: current + 300000,
      })
      changeStep('verify')
      if (verifying) field.current?.focus()
    }
  }

  async function submit() {
    if (!ready || busy) return
    if (staff) return send({ action: 'login', unified: true, code: code.trim() })
    if (!verifying) return resume ? changeStep('verify') : requestCode()
    const result = await send({ action: 'verifyOtp', mobile, code })
    if (!result) field.current?.select()
  }

  return (
    <div className="rs-login phone-login">
      <form onSubmit={(event) => { event.preventDefault(); void submit() }} aria-busy={busy}>
        <span className="phone-symbol"><Symbol size={27} aria-hidden /></span>
        <h3>{verifying ? 'Enter your code' : staff ? 'Staff sign-in' : whatsApp ? 'WhatsApp sign-in' : 'Guest sign-in'}</h3>
        {verifying ? (
          <>
            <p id="sms-destination">{whatsApp ? 'WhatsApp preview for' : 'For'} +91 {number.slice(0, 5)} {number.slice(5)}</p>
            <button type="button" className="phone-link" disabled={busy} onClick={() => changeStep('phone')}>
              Change number
            </button>
            <label htmlFor="sms-code">6-digit code</label>
            <input
              id="sms-code"
              ref={field}
              autoFocus
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              enterKeyHint="go"
              aria-describedby="sms-destination sms-hint"
              aria-invalid={invalidCode}
              value={code}
              required
              readOnly={busy}
              onChange={(event) => {
                dismiss()
                setCode(event.target.value.replace(/[\s-]/g, ''))
              }}
            />
            <p className="phone-hint" id="sms-hint" role="status">
              {!resume ? 'Code expired. Request a new one.' : invalidCode
                ? 'Enter exactly six digits.' : 'Your code expires in 5 minutes.'}
            </p>
          </>
        ) : staff ? (
          <>
            <label htmlFor="staff-code">Staff access code</label>
            <input
              id="staff-code"
              autoFocus
              type="password"
              autoComplete="current-password"
              autoCapitalize="none"
              autoCorrect="off"
              value={code}
              required
              readOnly={busy}
              onChange={(event) => { dismiss(); setCode(event.target.value) }}
            />
          </>
        ) : (
          <>
            <p id="mobile-hint">
              {whatsApp ? 'Choose a demo number below to try a WhatsApp code in the local inbox.'
                : 'Use the number registered for your stay. Your first code activates your guest account.'}
            </p>
            <label htmlFor="guest-mobile">{whatsApp ? 'WhatsApp number' : 'Mobile number'}</label>
            <div className="phone-input">
              <span id="phone-prefix">+91</span>
              <input
                id="guest-mobile"
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                aria-describedby="phone-prefix mobile-hint mobile-status"
                aria-invalid={invalidNumber}
                value={input}
                required
                readOnly={busy}
                placeholder="10-digit number"
                enterKeyHint="go"
                onChange={(event) => {
                  dismiss()
                  const value = event.target.value
                  setInput(nationalNumber(value) || value)
                }}
              />
            </div>
            <p className="phone-hint" id="mobile-status" role="status">
              {invalidNumber ? 'Enter a valid 10-digit Indian mobile number.' : ''}
            </p>
          </>
        )}
        <button type="submit" className="rs-action" disabled={!ready || busy}>
          {busy ? 'Please wait…' : verifying ? 'Verify & sign in' : staff ? 'Sign in' : resume ? 'Enter code' : 'Send code'}
        </button>
        {verifying ? (
          <button type="button" className="phone-link" disabled={busy || wait > 0} onClick={requestCode}>
            {wait > 0 ? 'Resend in ' + wait + 's' : 'Resend code'}
          </button>
        ) : (
          <button type="button" className="phone-link" disabled={busy} onClick={() => changeStep(staff ? 'phone' : 'staff')}>
            {staff ? 'Use mobile number' : 'Use staff code'}
          </button>
        )}
        {!staff && !preview && (
          <a className="guest-phone" href={phone ? 'tel:' + phone : desk}>
            <Phone size={16} aria-hidden />
            {hospitality ? 'Call hospitality' : 'Call reception'}
          </a>
        )}
      </form>
      {import.meta.env.DEV && preview && !staff && (
        <aside className="phone-preview">
          {verifying ? (
            <a href={whatsApp ? '/whatsapp-inbox' : '/sms-inbox'} target="_blank" rel="noopener">
              <Message size={18} aria-hidden />{whatsApp ? 'Open WhatsApp inbox' : 'Open SMS inbox'}
            </a>
          ) : (
            <button type="button" disabled={busy} onClick={() => { dismiss(); setInput('9000000204') }}>
              Use demo number 90000 00204
            </button>
          )}
          <small>{whatsApp ? 'Simulation only. No messages or charges.' : 'Local simulation only. No SMS will be sent.'}</small>
        </aside>
      )}
    </div>
  )
}
