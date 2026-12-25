import { useEffect, useState } from 'react'
import { BellRinging } from '../icons'
import { allowNotifications, deviceSubscription, request, settings, support } from '../phoneAlerts'

// Only rendered in the private owner dashboard. This panel has no access
// to the announcement form or its send-to-all action.
export function PrivateSoundCheck() {
  const [busy, setBusy] = useState(false)
  const [scheduled, setScheduled] = useState(false)
  const [status, setStatus] = useState('')

  useEffect(() => {
    if (!scheduled) return
    const timer = window.setTimeout(() => {
      setScheduled(false)
      setStatus('')
    }, 20000)
    return () => clearTimeout(timer)
  }, [scheduled])

  async function test(delayed: boolean) {
    if (busy || scheduled) return
    const platform = support()
    if (platform === 'install') return setStatus('Open MaJaNiLife from your Home Screen to test alerts.')
    if (platform === 'unsupported') return setStatus('This browser doesn’t support push notifications.')
    setBusy(true)
    setStatus('Checking this device…')
    try {
      if (await allowNotifications() !== 'granted')
        return setStatus('Allow notifications for MaJaNiLife in your device settings.')
      // Recheck the session in case another tab signed out or changed accounts.
      const current = await settings('admin')
      if (!current) throw Error()
      if (!delayed) {
        const options = {
          icon: '/icon-192.png',
          silent: false,
          tag: 'mj-sound-check',
          renotify: true,
        }
        await current.registration.showNotification('Sound check', options)
        setStatus('Test sent to this device. If quiet, check Silent Mode, Focus and notification volume.')
        return
      }
      const subscription = await deviceSubscription(current)
      if (!subscription) throw Error()
      const result = await request('admin', { action: 'testSound', subscription: subscription.toJSON() })
      if (!Number.isSafeInteger(result.scheduledFor)) throw Error()
      setScheduled(true)
      setStatus('Close MaJaNiLife now. Stay signed in for the test in about 15 seconds.')
    } catch {
      setStatus('Couldn’t confirm the test. Check your private owner sign-in and connection.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <details className="desk-fold">
      <summary><BellRinging size={18} weight="fill" aria-hidden /> Private sound check</summary>
      <p className="desk-request" role="status">
        {status || 'Only this device will receive the alert. Guests won’t see it.'}
      </p>
      <div className="desk-actions">
        <button type="button" className="desk-light" disabled={busy || scheduled} onClick={() => test(false)}>
          Test sound
        </button>
        <button type="button" className="desk-primary" disabled={busy || scheduled} onClick={() => test(true)}>
          {scheduled ? 'Scheduled' : 'Test in 15s'}
        </button>
      </div>
    </details>
  )
}
