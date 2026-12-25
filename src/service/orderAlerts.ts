import { useCallback, useEffect, useRef, useState } from 'react'
import type { Order, Snapshot } from './model'

const muteKey = 'royal.orders.muted'
type Sound = 'on' | 'muted' | 'enable' | 'unavailable'

function preference(): Sound {
  try {
    return localStorage.getItem(muteKey) === '1' ? 'muted' : 'enable'
  } catch {
    return 'enable'
  }
}

// One short ascending chime. Schedule both notes on the audio clock so a
// busy list render cannot stretch the gap between them.
function ring(audio: AudioContext) {
  const now = audio.currentTime
  for (const [frequency, offset] of [[880, 0], [1318.51, .135]]) {
    const when = now + offset
    const tone = audio.createOscillator()
    const level = audio.createGain()
    tone.frequency.value = frequency
    level.gain.setValueAtTime(0, when)
    level.gain.linearRampToValueAtTime(.16, when + .009)
    level.gain.exponentialRampToValueAtTime(.0001, when + .52)
    tone.connect(level).connect(audio.destination)
    tone.start(when)
    tone.stop(when + .55)
  }
}

export type OrderAlerts = ReturnType<typeof useOrderAlerts>

// Keep the baseline at session level. Filtering the list or visiting another
// staff tool must never replay an existing ticket.
export function useOrderAlerts(data: Snapshot | undefined) {
  const desk = data?.role === 'admin' ? data.team ?? 'owner' : undefined
  const delivery = desk === 'delivery'
  const orders = data?.role === 'admin' && (desk === 'owner' || desk === 'mart' || delivery || desk === 'eventOwner') ? data.orders : undefined
  const previous = useRef<Set<string> | undefined>(undefined)
  const audio = useRef<AudioContext | undefined>(undefined)
  const [phoneEnabled, setPhoneEnabled] = useState(false)
  const [sound, setSound] = useState(preference)
  const [notice, setNotice] = useState<{ order: Order; count: number }>()

  const release = useCallback(() => {
    const current = audio.current
    audio.current = undefined
    if (current) {
      current.onstatechange = null
      void current.close().catch(() => {})
    }
  }, [])

  // Invoke from the staff sign-in gesture before waiting for the network.
  // On restored sessions a browser may require a fresh tap to resume audio.
  const prepare = useCallback((preview = false) => {
    if (!delivery && !preview && !audio.current && preference() === 'muted') return
    try {
      const context = audio.current ??= new AudioContext()
      const update = () => {
        if (context === audio.current) setSound(context.state === 'running' ? 'on' : 'enable')
      }
      context.onstatechange = update
      update()
      void context.resume().then(() => {
        update()
        if (preview && context === audio.current && context.state === 'running') ring(context)
      }).catch(update)
    } catch {
      setSound('unavailable')
    }
  }, [delivery])

  const allowed = !!orders
  useEffect(() => release, [release])
  useEffect(() => {
    if (allowed) {
      if (!audio.current) prepare()
      return
    }
    release()
    setPhoneEnabled(false)
    setNotice(undefined)
    setSound(preference())
  }, [allowed, desk, prepare, release])

  useEffect(() => {
    if (!allowed || delivery || sound !== 'enable') return
    const unlock = (event: Event) => {
      if (!(event.target instanceof Element && event.target.closest('.desk-sound'))) prepare()
    }
    document.addEventListener('click', unlock, true)
    document.addEventListener('keydown', unlock, true)
    return () => {
      document.removeEventListener('click', unlock, true)
      document.removeEventListener('keydown', unlock, true)
    }
  }, [allowed, delivery, sound, prepare])

  useEffect(() => {
    const seen = previous.current
    previous.current = orders && new Set(orders.map(o => o.id))
    if (!orders || !seen) return
    const fresh = orders.filter(o => o.status === 'Placed' && !seen.has(o.id))
    if (!fresh.length) return
    setNotice({ order: fresh[0], count: fresh.length })
    // The OS already plays the notification sound on subscribed phones.
    if ((delivery || desk === 'eventOwner' || !phoneEnabled) && audio.current?.state === 'running' && !document.hidden) ring(audio.current)
  }, [orders, phoneEnabled, delivery, desk])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(undefined), 10000)
    return () => clearTimeout(timer)
  }, [notice])

  function toggle() {
    if (delivery) return prepare(true)
    const mute = sound === 'on'
    try { localStorage.setItem(muteKey, mute ? '1' : '0') } catch { /* session only */ }
    if (mute) {
      release()
      setSound('muted')
    } else prepare(true)
  }

  return { phoneEnabled, setPhoneEnabled, sound, prepare, release, toggle, notice, dismiss: () => setNotice(undefined) }
}
