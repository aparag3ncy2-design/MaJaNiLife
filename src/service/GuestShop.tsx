import { useLayoutEffect, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { CaretRight, MagnifyingGlass, X, Clock } from '../icons'
import { martHours } from '../guide'
import { roomLabel, type GuestSnapshot, type Send } from './model'
import { CartBar, Heart, LimitToast, type Line } from './ShopControls'
import { orderLimit } from './orderLimit.mjs'
import ShopMenu, { type ShopScroll } from './ShopMenu'
import { OrderCard } from './GuestExtras'
import { Cart, defaults } from './Cart'
import { isRoomNumber } from './room.mjs'
import './shop.css'

type Tab = 'Menu' | 'Orders' | 'Cart' | 'Favourites' | 'Buy Again'
type Basket = { key: string; lines: Line[]; options: typeof defaults }
type Props = {
  data?: GuestSnapshot
  login: ReactNode
  dismiss: () => void
  send: Send
  busy: boolean
  refresh: () => void
  close: () => void
  wrongRoom: () => void
}
function newBasket(lines: Line[] = [], options = defaults): Basket {
  return { key: crypto.randomUUID(), lines, options }
}
// Keep the draft and its retry key together, scoped to the current tab and session.
// A room or recipient must always come from the active, server-verified guest.
function readBasket(key: string): Basket | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || 'null')
    if (
      typeof saved?.key === 'string' &&
      Array.isArray(saved.lines) &&
      saved.lines.length > 0 &&
      // Older drafts can be over the new limits. Let guests reduce them in the cart.
      saved.lines.length <= 25 &&
      new Set(saved.lines.map((l: Line) => l?.id)).size === saved.lines.length &&
      saved.lines.every(
        (l: Line) =>
          typeof l?.name === 'string' &&
          typeof l.id === 'string' &&
          Number.isInteger(l.quantity) &&
          l.quantity > 0 &&
          l.quantity <= 10,
      ) &&
      saved.lines.reduce((total: number, line: Line) => total + line.quantity, 0) <= 25
    ) {
      const { note = '', scheduledFor } = saved.options ?? {}
      if (typeof note !== 'string' || note.length > 180) return
      if (scheduledFor !== undefined && !Number.isSafeInteger(scheduledFor)) return
      const options = { note, scheduledFor }
      if (saved.lines.some((l: Line) => l.price !== 0))
        return newBasket(
          saved.lines.map((l: Line) => ({ ...l, price: 0 })),
          options,
        )
      return { key: saved.key, lines: saved.lines, options }
    }
  } catch {
    /* Storage may be disabled. */
  }
}
function readFavourites(key: string): string[] {
  try {
    const ids = JSON.parse(
      (key === publicFavourites ? sessionStorage : localStorage).getItem(key) || '[]',
    )
    if (Array.isArray(ids) && ids.every((id) => typeof id === 'string')) return ids
  } catch {
    /* Storage may be disabled. */
  }
  return []
}

type Catalog = Pick<GuestSnapshot, 'products' | 'settings'>
type Draft = {
  basket: Basket
  saved: string[]
  checkout: boolean
  position: ShopScroll
}

const publicBasket = 'royal.basket.public'
const publicFavourites = 'royal.favourites.public'

// Use a separate, cookie-free read. Never reuse a previous guest's snapshot on sign-out.
function useCatalog(enabled: boolean) {
  const [catalog, setCatalog] = useState<Catalog>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!enabled) {
      setCatalog(undefined)
      setFailed(false)
      return
    }
    let active: AbortController | undefined
    const load = async () => {
      if (active || document.hidden) return
      const controller = new AbortController()
      active = controller
      const timeout = setTimeout(() => controller.abort(), 15000)
      try {
        const res = await fetch('/api/service?catalog=1', {
          credentials: 'omit',
          cache: 'no-store',
          signal: controller.signal,
        })
        if (!res.ok) throw new Error()
        const menu: Catalog = await res.json()
        if (!Array.isArray(menu.products)) throw new Error()
        if (active === controller) {
          setCatalog(menu)
          setFailed(false)
        }
      } catch {
        if (active === controller) setFailed(true)
      } finally {
        clearTimeout(timeout)
        active = undefined
      }
    }
    void load()
    const timer = setInterval(load, 30000)
    document.addEventListener('visibilitychange', load)
    window.addEventListener('online', load)
    return () => {
      active?.abort()
      active = undefined
      clearInterval(timer)
      document.removeEventListener('visibilitychange', load)
      window.removeEventListener('online', load)
    }
  }, [enabled, attempt])
  return {
    catalog,
    failed,
    retry: () => {
      setFailed(false)
      setAttempt((n) => n + 1)
    },
  }
}

export default function GuestShop(props: Props) {
  const { data, close } = props
  const { catalog, failed, retry } = useCatalog(!data)
  const [draft, setDraft] = useState<Draft>()
  const deviceId = data?.deviceId

  // A signed-out cart can enter the same tab's first signed-in session, even
  // when the guest used My Stay to sign in. Never fall back to another guest.
  useEffect(() => {
    if (!deviceId) return
    setDraft(undefined)
    try {
      sessionStorage.removeItem(publicBasket)
      sessionStorage.removeItem(publicFavourites)
    } catch {
      // The handoff also works without storage.
    }
  }, [deviceId, draft])

  const menu = data ?? catalog
  if (!menu)
    return (
      <>
        <header className="shop-head">
          <button className="shop-back" aria-label="Close MJ Mart" onClick={close}>
            <CaretRight size={20} aria-hidden />
          </button>
          <h2 id="rs-title">MJ Mart</h2>
        </header>
        <div className="rs-empty" role="status">
          {failed ? (
            <>
              Couldn’t load the menu.<button onClick={retry}>Retry</button>
            </>
          ) : (
            'Opening MJ Mart…'
          )}
        </div>
      </>
    )
  return (
    <>
      {failed && !data && (
        <div className="rs-alert" role="status">
          Menu updates paused.<button onClick={retry}>Retry</button>
        </div>
      )}
      <Storefront
        key={deviceId ?? 'public'}
        {...props}
        menu={menu}
        draft={draft}
        setDraft={setDraft}
      />
    </>
  )
}

function Storefront({
  data,
  menu,
  login,
  dismiss,
  draft,
  setDraft,
  send,
  busy,
  refresh,
  close,
  wrongRoom,
}: Props & { menu: Catalog; draft?: Draft; setDraft: (draft?: Draft) => void }) {
  const guest = data?.guest
  const orders = data?.orders ?? []
  const products = menu.products
  const signingIn = !guest && !!draft
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 15000)
    return () => clearInterval(tick)
  }, [])
  const hours = martHours(menu.settings, now)
  const storageKey = data ? 'royal.basket.' + data.deviceId : publicBasket
  const favouritesKey = data ? 'royal.favourites.' + data.deviceId : publicFavourites
  const [saved, setSaved] = useState(() => [
    ...new Set([
      ...readFavourites(favouritesKey),
      ...(draft?.saved ?? (data ? readFavourites(publicFavourites) : [])),
    ]),
  ])
  const [basket, setBasket] = useState(
    () =>
      draft?.basket ?? readBasket(storageKey) ?? (data && readBasket(publicBasket)) ?? newBasket(),
  )
  const [tab, setTab] = useState<Tab>(() =>
    draft?.checkout || (history.state?.mart === 'Cart' && basket.lines.length) ? 'Cart' : 'Menu',
  )
  const [returnTo, setReturnTo] = useState<'Cart' | 'Menu'>('Menu')
  const [filter, setFilter] = useState('All Items')
  const [term, setTerm] = useState('')
  const [searching, setSearching] = useState(false)
  const { options } = basket
  const deliveryClosed = martHours(menu.settings, options.scheduledFor ?? now).closed
  const activeOrders = orders.filter(
    (o) => o.status !== 'Delivered' && o.status !== 'Cancelled',
  ).length
  const position = useRef<ShopScroll>(draft?.position ?? { list: 0, rail: 0, cart: 0 })
  const head = useRef<HTMLElement>(null)
  const favourites = tab === 'Favourites'
  const browsing = tab === 'Menu' || favourites || tab === 'Buy Again'
  const { lines } = basket
  const count = lines.reduce((n, l) => n + l.quantity, 0)
  const limit = orderLimit(lines)
  const [notice, setNotice] = useState<{ message: string; target: Element }>()

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(undefined), 2200)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    try {
      if (lines.length) sessionStorage.setItem(storageKey, JSON.stringify(basket))
      else sessionStorage.removeItem(storageKey)
    } catch {
      /* In-memory cart remains usable. */
    }
  }, [basket, storageKey, lines])
  useEffect(() => {
    try {
      const storage = favouritesKey === publicFavourites ? sessionStorage : localStorage
      storage.setItem(favouritesKey, JSON.stringify(saved))
    } catch {
      /* In-memory favourites remain usable. */
    }
  }, [saved, favouritesKey])
  function reset() {
    setFilter('All Items')
    setTerm('')
    setSearching(false)
  }
  function go(next: Tab) {
    if (next === 'Favourites' || next === 'Buy Again') {
      setReturnTo(tab === 'Cart' ? 'Cart' : 'Menu')
      reset()
    }
    // Keep one secondary shop entry. Back from checkout returns to the menu
    // with the current cart intact. No order data is stored in browser history.
    if (next === 'Menu') {
      if (history.state?.mart) history.back()
    } else if (history.state?.mart) history.replaceState({ ...history.state, mart: next }, '')
    else history.pushState({ ...history.state, mart: next }, '')
    setTab(next)
  }
  function signIn() {
    setDraft({ basket, saved, checkout: tab === 'Cart', position: position.current })
  }
  function back() {
    if (busy) return
    if (signingIn) {
      setDraft(undefined)
      dismiss()
      return
    }
    if (browsing && searching) {
      setSearching(false)
      setTerm('')
    } else if (favourites) {
      reset()
      go(returnTo)
    } else if (tab === 'Menu') close()
    else go('Menu')
  }
  useLayoutEffect(() => {
    if (!signingIn && searching && browsing)
      head.current?.querySelector('input')?.focus({ preventScroll: true })
    else head.current?.querySelector('h2')?.focus({ preventScroll: true })
  }, [tab, searching, browsing, signingIn])
  useEffect(() => {
    const dialog = head.current?.closest('dialog')
    const cancel = (e: Event) => {
      if (e.target !== dialog) return
      e.preventDefault()
      back()
    }
    dialog?.addEventListener('cancel', cancel)
    return () => dialog?.removeEventListener('cancel', cancel)
  })
  useEffect(() => {
    function navigate(event: PopStateEvent) {
      if (location.hash !== '#mart' && location.hash !== '#service') return
      const next = event.state?.mart
      if (signingIn) {
        setDraft(undefined)
        dismiss()
      }
      if (next === 'Cart' && count) setTab('Cart')
      else if (next === 'Favourites' || (guest && (next === 'Orders' || next === 'Buy Again')))
        setTab(next)
      else setTab('Menu')
    }
    window.addEventListener('popstate', navigate)
    return () => window.removeEventListener('popstate', navigate)
  }, [signingIn, count, guest, setDraft, dismiss])
  function update(line: Line) {
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 0 || busy) return false
    const current = lines.find((l) => l.id === line.id)
    const next = current
      ? lines.map((l) => (l.id === line.id ? line : l))
      : [...lines, line]
    const items = next.filter((l) => l.quantity > 0)
    const message = orderLimit(items)
    if (message && line.quantity > (current?.quantity ?? 0)) {
      // A product sheet is a native modal, above the main shop's stacking context.
      const shop = head.current?.parentElement
      if (shop) setNotice({ message, target: shop.querySelector('.shop-sheet[open]') ?? shop })
      return false
    }
    setNotice(undefined)
    setBasket(newBasket(items, items.length ? options : defaults))
    return true
  }
  const cart = { lines, count, limit, update }
  async function place() {
    if (
      !guest ||
      (!data?.roomOnly && !guest.name.trim()) ||
      !isRoomNumber(guest.room) ||
      deliveryClosed ||
      !count ||
      limit ||
      busy ||
      lines.some((l) => !products.some((p) => l.id === p.id && l.name === p.name))
    )
      return
    const result = await send({
      action: 'order',
      room: guest.room,
      destination: 'room',
      key: basket.key,
      items: lines,
      ...options,
    })
    if (!result?.orderId) {
      refresh()
      return
    }
    // The guest may have switched sections while the request was in flight.
    // A confirmed order must not reappear as an unsent cart on their next visit.
    if (!head.current?.isConnected) {
      try {
        if (readBasket(storageKey)?.key === basket.key) sessionStorage.removeItem(storageKey)
      } catch {
        /* No saved draft to remove. */
      }
      return
    }
    setBasket(newBasket())
    position.current = { list: 0, rail: 0, cart: 0 }
    reset()
    go('Orders')
  }
  if (signingIn)
    return (
      <>
        <header ref={head} className="shop-head">
          <button
            className="shop-back"
            disabled={busy}
            onClick={back}
            aria-label={draft.checkout ? 'Back to cart' : 'Back to menu'}
          >
            <CaretRight size={20} aria-hidden />
          </button>
          <h2 id="rs-title" tabIndex={-1}>
            {draft.checkout ? 'Checkout' : 'MJ Mart'}
          </h2>
        </header>
        {login}
      </>
    )

  const title = tab === 'Menu' ? 'MJ Mart' : tab
  return (
    <div className="rs-shop">
      {notice && createPortal(<LimitToast message={notice.message} />, notice.target)}
      <header ref={head} className="shop-head">
        <button
          className="shop-back"
          disabled={busy}
          aria-label={
            browsing && searching
              ? 'Close search'
              : tab === 'Menu'
                ? 'Close MJ Mart'
                : 'Back to menu'
          }
          onClick={back}
        >
          <CaretRight size={20} aria-hidden />
        </button>
        <div className={browsing && searching ? 'shop-sr' : 'shop-heading'}>
          <h2 id="rs-title" tabIndex={-1}>
            {title}
          </h2>
          {browsing && !searching && guest && (
            <div className="shop-room">
              <span>{isRoomNumber(guest.room) ? roomLabel(guest.room) : 'Room pending'}</span>
              {guest.name && <span>{guest.name}</span>}
            </div>
          )}
        </div>
        {browsing && searching ? (
          <>
            <input
              type="search"
              aria-label="Search MJ Mart"
              placeholder="Search items"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
            />
            {!!term && (
              <button
                aria-label="Clear search"
                onClick={() => {
                  setTerm('')
                  head.current?.querySelector('input')?.focus({ preventScroll: true })
                }}
              >
                <X size={19} aria-hidden />
              </button>
            )}
          </>
        ) : (
          <>
            {browsing && guest && (
              <button className="shop-orders" aria-label="Orders" onClick={() => go('Orders')}>
                Orders
                {activeOrders > 0 && <b>{activeOrders}</b>}
              </button>
            )}
            {(browsing || tab === 'Cart') && (
              <button
                className="shop-favs"
                aria-label="Favourites"
                aria-pressed={favourites}
                disabled={busy}
                onClick={() => (favourites ? back() : go('Favourites'))}
              >
                <Heart filled={favourites} />
              </button>
            )}
            {browsing && (
              <button
                aria-label="Search"
                onClick={() => {
                  setSearching(true)
                  setFilter('All Items')
                }}
              >
                <MagnifyingGlass size={24} aria-hidden />
              </button>
            )}
          </>
        )}
      </header>
      {(browsing || tab === 'Cart') &&
        (hours.closed || (tab === 'Cart' && deliveryClosed)) && (
          <div className="mart-hours" role="status">
            {tab === 'Cart' && options.scheduledFor && deliveryClosed && !menu.settings?.martPaused
              ? 'Outside delivery hours · ' +
                menu.settings?.martOpen +
                '–' +
                menu.settings?.martClose +
                ' IST'
              : hours.label}
          </div>
        )}
      {browsing && (
        <ShopMenu
          cart={cart}
          products={products}
          orders={orders}
          filter={filter}
          select={(name) => {
            setTerm('')
            setSearching(false)
            setFilter(name)
          }}
          favourites={favourites}
          buyAgain={tab === 'Buy Again'}
          saved={saved}
          toggle={(id) =>
            setSaved((old) => (old.includes(id) ? old.filter((i) => i !== id) : [...old, id]))
          }
          term={term}
          signedIn={!!guest}
          open={go}
          account={guest ? () => send({ action: 'logout' }) : signIn}
          busy={busy}
          reset={() => {
            reset()
            go('Menu')
          }}
          position={position}
        />
      )}
      {browsing && <CartBar count={count} open={() => go('Cart')} />}
      {tab === 'Cart' && (
        <Cart
          position={position}
          closed={deliveryClosed}
          settings={menu.settings}
          guest={guest}
          roomOnly={data?.roomOnly}
          signIn={signIn}
          wrongRoom={wrongRoom}
          cart={cart}
          products={products}
          options={options}
          change={(v) => setBasket((b) => newBasket(b.lines, { ...b.options, ...v }))}
          place={place}
          back={() => go('Menu')}
          busy={busy}
        />
      )}
      {tab === 'Orders' && (
        <div className="rs-scroll">
          {!orders.length && (
            <div className="rs-empty">
              <Clock size={32} aria-hidden />
              {data?.roomOnly
                ? 'No orders in this session. For earlier orders, request access in My Stay.'
                : 'You haven’t ordered yet.'}
              <button onClick={() => go('Menu')}>Browse menu</button>
            </div>
          )}
          {data?.roomOnly && orders.length > 0 && (
            <p className="shop-history-note">
              Orders from this session. For earlier orders, request access in My Stay.
            </p>
          )}
          {orders.map((order) => (
            <OrderCard key={order.id} order={order} send={send} busy={busy} />
          ))}
        </div>
      )}
    </div>
  )
}
