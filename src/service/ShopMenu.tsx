import { useRef, useState, useEffect, useLayoutEffect, type RefObject } from 'react'
import { Rotate, Profile } from '../icons'
import type { Product, Order } from './model'
import { Photo, ProductDescription, Quantity, SaveItem, Sheet, type CartActions } from './ShopControls'

function Categories() {
  return (
    <svg
      width="23"
      height="23"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      aria-hidden
    >
      <rect x="2.5" y="2.5" width="7.5" height="7.5" rx="2.4" />
      <rect x="14" y="2.5" width="7.5" height="7.5" rx="2.4" fill="currentColor" />
      <rect x="2.5" y="14" width="7.5" height="7.5" rx="2.4" />
      <rect x="14" y="14" width="7.5" height="7.5" rx="2.4" />
    </svg>
  )
}

const searchText = (value: string) => value.toLowerCase().replace(/[\s\p{Pd}]+/gu, '')
export type ShopScroll = { list: number; rail: number; cart: number; view?: string }

// Only move the pane containing the clipped control. scrollIntoView can
// also shift the surrounding dialog when a keyboard is open.
function reveal(pane: HTMLElement, target: Element | null) {
  if (!target) return
  const bounds = pane.getBoundingClientRect()
  const item = target.getBoundingClientRect()
  const top = item.top - bounds.top
  const bottom = item.bottom - bounds.bottom
  if (top >= 0 && bottom <= 0) return
  pane.scrollBy({
    top: top < 0 ? top - 6 : bottom + 6,
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  })
}

type Props = {
  cart: CartActions
  products: Product[]
  orders: Order[]
  filter: string
  select: (s: string) => void
  favourites: boolean
  buyAgain: boolean
  saved: string[]
  toggle: (id: string) => void
  term: string
  signedIn: boolean
  open: (tab: 'Buy Again') => void
  account: () => void
  busy: boolean
  reset: () => void
  position: RefObject<ShopScroll>
}

export default function ShopMenu({
  cart,
  products,
  orders,
  filter: selectedCategory,
  select,
  favourites,
  buyAgain,
  saved,
  toggle,
  term,
  signedIn,
  open,
  account,
  busy,
  reset,
  position,
}: Props) {
  const [selected, setSelected] = useState<string>()
  // The server groups available products in display order. Empty categories
  // stay in the editor until staff add an available item.
  const covers = new Map<string, Product>()
  for (const item of products) {
    const cover = covers.get(item.category)
    if (!cover || cover.photo === 'none') covers.set(item.category, item)
  }
  const filters = ['All Items', ...covers.keys()]
  const filter = filters.includes(selectedCategory) ? selectedCategory : 'All Items'
  useEffect(() => {
    if (selectedCategory !== filter) select(filter)
  }, [selectedCategory, filter, select])
  const product = products.find((p) => p.id === selected)
  const list = useRef<HTMLDivElement>(null)
  const rail = useRef<HTMLElement>(null)
  const hasItems = cart.count > 0
  const hadItems = useRef(hasItems)
  const previous = new Set(
    orders.filter((o) => o.status !== 'Cancelled').flatMap((o) => o.items.map((i) => i.id)),
  )
  const query = searchText(term)
  const matches = products.filter((item) => {
    if (favourites && !saved.includes(item.id)) return false
    if (buyAgain && !previous.has(item.id)) return false
    if (filter !== 'All Items' && item.category !== filter) return false
    const search = [
      item.name,
      item.description,
      item.category,
      item.id === 'ors' ? 'oral rehydration salts' : '',
    ]
    return search.some((text) => searchText(text).includes(query))
  })
  // Snapshot each pane on exit so a fling needs no JavaScript on scroll.
  // A different result set starts at the top, before the next paint.
  const view = [filter, favourites, buyAgain, query].join(':')
  useLayoutEffect(() => {
    const menu = list.current!
    const categories = rail.current!
    const stored = position.current
    if (stored.rail) categories.scrollTop = stored.rail
    if (stored.list) menu.scrollTop = stored.list
    return () => {
      stored.list = Math.max(0, menu.scrollTop)
      stored.rail = Math.max(0, categories.scrollTop)
    }
  }, [position])
  useLayoutEffect(() => {
    const stored = position.current
    if (view === stored.view) return
    if (stored.view !== undefined) {
      list.current!.scrollTop = 0
      const pane = rail.current!
      if (!query) reveal(pane, pane.querySelector('[aria-pressed="true"]'))
    }
    stored.view = view
  }, [view, query, position])
  useLayoutEffect(() => {
    // The first add makes room for the cart bar at the foot of the list.
    if (hasItems && !hadItems.current) {
      const pane = list.current!
      reveal(pane, pane.querySelector('.rs-quantity[data-empty="false"]'))
    }
    hadItems.current = hasItems
  }, [hasItems])
  useEffect(() => {
    if (!product && selected) setSelected(undefined)
  }, [selected, product])
  return (
    <>
      <div className="shop-browser">
        <nav className="shop-rail" aria-label="Categories and guest services" ref={rail}>
          {filters.map((name) => (
            <button key={name} aria-pressed={filter === name} onClick={() => select(name)}>
              <span>{name === 'All Items' ? <Categories /> : <Photo product={covers.get(name)} />}</span>
              {name}
            </button>
          ))}
          {signedIn && (
            <>
              {!buyAgain && (
                <button onClick={() => open('Buy Again')}>
                  <span>
                    <Rotate size={24} aria-hidden />
                  </span>
                  Buy Again
                </button>
              )}
              <hr />
            </>
          )}
          <button className="shop-account" onClick={account} disabled={busy}>
            <span>
              <Profile size={22} aria-hidden />
            </span>
            {signedIn ? 'Sign out' : 'Sign in'}
          </button>
        </nav>
        <div className="shop-list" ref={list}>
          <div className="rs-products">
            {matches.map((item) => (
              <article className="rs-item" key={item.id}>
                <div className="rs-photo">
                  <button
                    className="shop-view"
                    aria-label={'View ' + item.name}
                    onClick={() => setSelected(item.id)}
                  >
                    <Photo product={item} />
                  </button>
                  <SaveItem
                    item={item}
                    saved={saved.includes(item.id)}
                    toggle={() => toggle(item.id)}
                  />
                  <Quantity item={item} cart={cart} />
                </div>
                <div className="rs-product-info">
                  <h4>
                    <button onClick={() => setSelected(item.id)}>{item.name}</button>
                  </h4>
                  <ProductDescription item={item} />
                </div>
              </article>
            ))}
          </div>
          {!matches.length && (
            <div className="rs-empty">
              {query
                ? 'No items found.'
                : favourites
                  ? 'No favourites here yet. Tap a heart to save an item.'
                  : buyAgain
                    ? 'Your previous items will appear here.'
                    : 'Nothing is available right now.'}
              <button onClick={reset}>Show all items</button>
            </div>
          )}
        </div>
      </div>
      {product && (
        <Sheet
          title={product.name}
          close={() => setSelected(undefined)}
          hero={
            <div className="shop-detail-photo">
              <Photo product={product} />
              <SaveItem
                item={product}
                saved={saved.includes(product.id)}
                toggle={() => toggle(product.id)}
              />
              <Quantity item={product} cart={cart} onAdd={() => setSelected(undefined)} />
            </div>
          }
        >
          <ProductDescription item={product} />
        </Sheet>
      )}
    </>
  )
}
