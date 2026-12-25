import { useCallback, useRef } from 'react'
import { MagnifyingGlass, landmarkIcons } from '../icons'
import { revealResults } from './scroll'
import type { AdminSnapshot, Send } from './model'

export type DeskProps = { data: AdminSnapshot; busy: boolean; send: Send }
export function limitedDesk(team: AdminSnapshot['team']) {
  return team === 'delivery' || team === 'eventOwner'
}
export function textField(fields: FormData, key: string) {
  return String(fields.get(key) ?? '').trim()
}

export const time = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
})

export function matches(query: string, ...fields: string[]) {
  return fields.join(' ').toLowerCase().includes(query.trim().toLowerCase())
}

// Keep an open editor from silently overwriting a change picked up by polling.
export function changed<T extends { id: string }>(initial: T, records: T[]) {
  const latest = records.find((record) => record.id === initial.id)
  return !latest || JSON.stringify(initial) !== JSON.stringify(latest)
}

export function ChangedRecord({ close }: { close: () => void }) {
  return (
    <div className="desk-empty" role="alert">
      <p>These details have changed. Open the entry again to see the latest version.</p>
      <button className="desk-light" onClick={close}>
        Back to list
      </button>
    </div>
  )
}

export function Search({
  label,
  value,
  change,
}: {
  label: string
  value: string
  change: (q: string) => void
}) {
  return (
    <label className="desk-search">
      <MagnifyingGlass size={19} aria-hidden />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => {
          revealResults(e.currentTarget.parentElement!)
          change(e.target.value)
        }}
        autoComplete="off"
      />
    </label>
  )
}

export function Empty({ query, message }: { query: string; message: string }) {
  return (
    <div className="desk-empty" role="status">
      {query ? (
        <MagnifyingGlass size={32} aria-hidden />
      ) : (
        <landmarkIcons.reception size={36} aria-hidden />
      )}
      <p>{query ? 'No matches. Try a different search.' : message}</p>
    </div>
  )
}

// The list and editor share one pane. Record its position when the list
// unmounts, without scheduling work on every frame of a swipe.
export function useDeskListPosition() {
  const position = useRef(0)
  return useCallback((heading: HTMLDivElement | null) => {
    const pane = heading?.closest('.desk-scroll')
    if (!pane) return
    pane.scrollTo({ top: position.current, behavior: 'instant' })
    return () => {
      position.current = Math.max(0, pane.scrollTop)
    }
  }, [])
}

function focusTitle(title: HTMLHeadingElement | null) {
  if (!title) return
  const section = title.closest('.desk-scroll')
  title.focus({ preventScroll: true })
  section?.scrollTo({ top: 0, behavior: 'instant' })
}

export function FormTitle({
  title,
  close,
  busy,
}: {
  title: string
  close: () => void
  busy: boolean
}) {
  return (
    <div className="desk-bar">
      <h3 tabIndex={-1} ref={focusTitle}>
        {title}
      </h3>
      <button className="desk-light" type="button" disabled={busy} onClick={close}>
        Cancel
      </button>
    </div>
  )
}
