import { useEffect, useState } from 'react'
import { line } from '../icons'
import { allowNotifications, deviceSubscription, orderSettings, request, support, type Settings } from '../phoneAlerts'

const Mobile = line('M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM10 5h4m-3 14h2')

export function OrderPhoneAlerts({ setPhoneEnabled }: { setPhoneEnabled: (enabled: boolean) => void }) {
  const [platform, setPlatform] = useState(support)
  const [current, setCurrent] = useState<Settings | null>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)
  const [scheduled, setScheduled] = useState(false)
  const active = !!current?.active && platform === 'supported'

  useEffect(() => {
    if (busy) return
    function refresh() {
      if (document.hidden) return
      const next = support()
      setPlatform(next)
      if (next === 'supported' && current && Notification.permission !== 'granted') {
        setCurrent(undefined)
        setPhoneEnabled(false)
      }
    }
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [busy, current, setPhoneEnabled])

  useEffect(() => {
    setError('')
    setCurrent(undefined)
    if (platform !== 'supported' || Notification.permission !== 'granted') {
      setPhoneEnabled(false)
      return
    }
    // Check an existing subscription for this staff login. Permission by
    // itself is never a reason to subscribe a phone or send a test.
    let cancelled = false
    setBusy(true)
    orderSettings().then((value) => {
      if (cancelled) return
      setCurrent(value)
      setPhoneEnabled(!!value?.active)
    }).catch(() => {
      if (!cancelled) setError('Couldn’t check phone alerts. Check your connection.')
    }).finally(() => {
      if (!cancelled) setBusy(false)
    })
    return () => { cancelled = true }
  }, [platform, attempt, setPhoneEnabled])

  useEffect(() => {
    if (!scheduled) return
    const timer = setTimeout(() => setScheduled(false), 20000)
    return () => clearTimeout(timer)
  }, [scheduled])

  async function update(action: 'enable' | 'disable' | 'test') {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (action === 'enable') {
        if (await allowNotifications() !== 'granted') return
        const config = current ?? await orderSettings()
        if (!config) return setCurrent(null)
        const subscription = await deviceSubscription(config)
        if (!subscription) throw Error()
        const saved = await request('admin', { action: 'subscribeOrders', subscription: subscription.toJSON() })
        if (saved.subscribed !== true) throw Error()
        setCurrent({ ...config, active: true, subscription })
        setPhoneEnabled(true)
      } else if (current?.subscription) {
        const { endpoint } = current.subscription
        if (action === 'test') {
          const result = await request('admin', { action: 'testOrder', endpoint })
          if (!Number.isSafeInteger(result.scheduledFor)) throw Error()
          setScheduled(true)
        } else {
          // Remove only the order audience. This browser may also use push
          // for other features sharing the service worker.
          const saved = await request('admin', { action: 'unsubscribeOrders', endpoint })
          if (saved.subscribed !== false) throw Error()
          setScheduled(false)
          setCurrent({ ...current, active: false })
          setPhoneEnabled(false)
        }
      }
    } catch (error) {
      if (action === 'enable' && error instanceof Error && error.cause === 409)
        setError('Check your staff sign-in. If this browser receives guest alerts, use another browser for orders.')
      else setError(action === 'test' ? 'Couldn’t schedule a test.' : 'Couldn’t confirm phone alerts.')
    } finally {
      setPlatform(support())
      setBusy(false)
    }
  }

  let message
  if (platform === 'install')
    message = <>In Safari, tap <strong>Share → Add to Home Screen</strong>. Open MaJaNiLife from its icon, sign in with your staff code and enable alerts in Orders.</>
  else if (platform === 'blocked')
    message = 'Allow MaJaNiLife notifications in your browser or phone settings, then return here.'
  else if (platform === 'unsupported')
    message = 'This browser only supports in-app order alerts.'
  else if (error) message = error
  else if (current === null) message = 'Phone alerts are temporarily unavailable.'
  else if (busy) message = 'Checking this device…'
  else if (scheduled) message = 'Lock your phone now. Listen for a test in 15 seconds.'
  else if (active) message = 'Uses your phone’s notification sound while signed in.'
  else message = 'Hear new orders even with your phone locked.'

  return (
    <div className="desk-phone-alerts">
      <div role="status">
        <strong><Mobile size={17} aria-hidden />{active ? 'Phone alerts on' : 'Phone alerts'}</strong>
        <small>{message}</small>
      </div>
      {platform === 'supported' && (error || current === null ? (
        <button className="desk-light" aria-label="Retry order alerts" onClick={() => retry(n => n + 1)}>Retry</button>
      ) : active ? (
        <>
          <button className="desk-light" aria-label="Test order alerts" disabled={busy || scheduled}
            onClick={() => update('test')}>Test</button>
          <button aria-label="Turn off order alerts" disabled={busy} onClick={() => update('disable')}>Turn off</button>
        </>
      ) : (
        <button className="desk-primary" aria-label="Enable order alerts" disabled={busy}
          onClick={() => update('enable')}>Enable</button>
      ))}
    </div>
  )
}
