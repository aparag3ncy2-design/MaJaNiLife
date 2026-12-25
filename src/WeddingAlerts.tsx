import { useEffect, useState } from 'react'
import { BellRinging, BellSimple } from './icons'
import { allowNotifications, enable, request, settings, support, type Settings } from './phoneAlerts'

export default function WeddingAlerts({ actor, onConfigured }: { actor: string; onConfigured: () => void }) {
  const [platform, setPlatform] = useState(support)
  const [current, setCurrent] = useState<Settings | null>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [attempt, retry] = useState(0)

  useEffect(() => {
    if (busy) return
    function refresh() {
      if (!document.hidden) setPlatform(support())
    }
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [busy])

  useEffect(() => {
    if (platform !== 'supported') return
    setCurrent(undefined)
    setError('')
    let cancelled = false
    settings(actor)
      .then((value) => {
        if (!cancelled) setCurrent(value)
      })
      .catch(() => {
        if (!cancelled) setError('Couldn’t check notifications. Check your connection and try again.')
      })
    return () => {
      cancelled = true
    }
  }, [actor, attempt, platform])

  async function toggle() {
    if (!current || busy) return
    setBusy(true)
    setError('')
    try {
      if (current.active && current.subscription) {
        const { endpoint } = current.subscription
        const saved = await request(actor, { action: 'unsubscribe', endpoint })
        if (saved.subscribed !== false) throw Error()
        await current.subscription.unsubscribe().catch(() => false)
        setCurrent({ ...current, active: false, subscription: null })
        onConfigured()
      } else {
        const permission = await allowNotifications()
        if (permission !== 'granted') {
          if (permission === 'default') setError('Choose Allow to turn on notifications.')
          return
        }
        const subscription = await enable(actor, current)
        if (!subscription) throw Error()
        setCurrent({ ...current, active: true, subscription })
        onConfigured()
      }
    } catch {
      setError('Couldn’t confirm your settings. Check your connection and retry.')
    } finally {
      setPlatform(support())
      setBusy(false)
    }
  }

  let message
  if (platform === 'install')
    message = (
      <>
        In Safari, tap <strong>Share</strong> and choose <strong>Add to Home Screen</strong>.
        Open the guide from that icon, sign in and tap <strong>Wedding alerts</strong>.
      </>
    )
  else if (platform === 'unsupported')
    message = 'This browser can’t receive push notifications. Find announcements in Events.'
  else if (platform === 'blocked')
    message = 'Allow notifications for MaJaNiLife in your device or browser settings, then return here.'
  else if (error) message = error
  else if (current === null)
    message = 'Phone alerts are temporarily unavailable. Find announcements in Events.'
  else if (!current) message = 'Checking notifications…'
  else if (current.active) message = 'Alerts are on for this phone.'
  else message = 'Get wedding updates on this phone, even when MaJaNiLife is closed.'

  return (
    <>
      <div className="message" role="status">
        {current?.active && platform === 'supported' ? (
          <BellRinging size={30} weight="fill" aria-hidden />
        ) : (
          <BellSimple size={30} aria-hidden />
        )}
        <p>{message}</p>
      </div>
      {platform === 'supported' && (error || current !== undefined) && (
        <div className="row">
          {error || !current ? (
            <button className="primary" onClick={() => retry((n) => n + 1)}>Retry</button>
          ) : (
            <button className={current.active ? 'soft' : 'primary'} disabled={busy} onClick={toggle}>
              {busy ? 'Saving…' : current.active ? 'Turn off notifications' : 'Turn on notifications'}
            </button>
          )}
        </div>
      )}
    </>
  )
}
