import { useEffect, useRef, useState, type FormEvent, type Ref } from 'react'
import { Bag, BellRinging, CalendarDays, Car, CaretRight, MapIcon, ServiceBell, UsersThree, line } from '../icons'
import { GuestExcel } from './GuestExcel'
import { GuestActions, GuestCheck, GuestSelectAll, useGuestSelection } from './GuestBatch'
import { OrderPhoneAlerts } from './OrderPhoneAlerts'
import { guestIdentity as identity } from './guestImport.mjs'
import { prepareProductPhoto } from './productPhoto'
import { guestMobile } from './guestPassword.mjs'
import { isRoomNumber } from './room.mjs'
import {
  photos,
  photoUrl,
  requestTime,
  roomLabel,
  stageLabel,
  type Guest,
  type Order,
  type Product,
} from './model'
import {
  changed,
  ChangedRecord,
  Empty,
  FormTitle,
  limitedDesk,
  matches,
  Search,
  textField,
  time,
  useDeskListPosition,
  type DeskProps as Props,
} from './DeskControls'
import { Contacts, Hours, GuestDetails, guestStay } from './DeskSupport'
import { Requests, Transfers, requestActive, teamLabels } from './DeskDispatch'
import Planner from './DeskPlanner'
import type { Team } from './weddingModel'
import type { OrderAlerts } from './orderAlerts'
import { orderFromHash } from '../guide'
import './admin.css'

const tools = { Orders, Products, Guests, Requests, Transfers, Events: Planner }
type Tab = keyof typeof tools
const tabIcons = {
  Orders: Bag,
  Products: line('M3 7 12 2l9 5v10l-9 5-9-5ZM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5'),
  Guests: UsersThree,
  Requests: ServiceBell,
  Transfers: Car,
  Events: CalendarDays,
}
const permissions: Record<Team | 'owner', Tab[]> = {
  owner: ['Orders', 'Products', 'Guests', 'Requests', 'Transfers', 'Events'],
  delivery: ['Orders', 'Products', 'Guests', 'Requests', 'Transfers'],
  eventOwner: ['Orders', 'Products', 'Guests', 'Requests', 'Transfers', 'Events'],
  hospitality: ['Requests', 'Guests'],
  mart: ['Orders', 'Products'],
  transport: ['Requests', 'Transfers'],
  planner: ['Events'],
  hotel: ['Requests'],
  medical: ['Requests'],
}
const active = (order: Order) => order.status !== 'Cancelled' && order.status !== 'Delivered'

type Desk = Props & { alerts: OrderAlerts; target?: string; onExplore?: () => void }

export default function Admin(props: Desk) {
  const { notice, dismiss } = props.alerts
  const [jump, setJump] = useState<{ target?: string; sequence: number }>()
  const team = props.data.team ?? 'owner'
  const tabs = permissions[team]
  const [selected, setTab] = useState<Tab>(tabs[0])
  function openOrder(target?: string) {
    setJump(last => ({ target, sequence: (last?.sequence ?? 0) + 1 }))
    setTab('Orders')
  }
  useEffect(() => {
    function handleLink() {
      const id = orderFromHash(location.hash)
      if (!id) return
      history.replaceState(history.state, '', '#admin')
      if (tabs.includes('Orders')) openOrder(id === 'test' ? undefined : id)
    }
    handleLink()
    window.addEventListener('hashchange', handleLink)
    return () => window.removeEventListener('hashchange', handleLink)
  }, [tabs])
  const tab = tabs.includes(selected) ? selected : tabs[0]
  const Tool = tools[tab]
  const pane = useRef<HTMLElement>(null)
  const urgent = props.data.requests?.filter((r) => r.kind === 'medical' && requestActive(r)).length
  const counts: Partial<Record<Tab, number>> = {
    Orders: props.data.orders.filter(active).length,
    Guests: props.data.guests.filter((g) => g.accessRequests?.length).length,
    Requests: props.data.requests?.filter(requestActive).length,
  }
  return (
    <div className="desk">
      <div className="desk-rail">
        {team !== 'owner' && <div className="desk-team">{teamLabels[team]}</div>}
        {tabs.length > 1 && (
          <nav className="desk-tabs" aria-label="Staff tools">
            {tabs.map((t) => {
              const Icon = tabIcons[t]
              const pending = counts[t] ?? 0
              return (
                <button
                  key={t}
                  aria-pressed={tab === t}
                  disabled={props.busy}
                  onClick={() => {
                    if (tab === t) pane.current?.scrollTo({ top: 0 })
                    else {
                      setJump(undefined)
                      setTab(t)
                    }
                  }}
                >
                  {t}
                  <Icon size={20} aria-hidden />
                  {pending > 0 && <span aria-hidden>{pending > 99 ? '99+' : pending}</span>}
                </button>
              )
            })}
            {team === 'delivery' && props.onExplore && (
              <button type="button" disabled={props.busy} onClick={props.onExplore}>
                Explore
                <MapIcon size={20} aria-hidden />
              </button>
            )}
          </nav>
        )}
      </div>
      <div className="desk-stage">
        {!!urgent && tab !== 'Requests' && (
          <button className="desk-priority" disabled={props.busy} onClick={() => setTab('Requests')}>
            Medical help · {urgent} open
            <CaretRight size={15} aria-hidden />
          </button>
        )}
        {notice && tabs.includes('Orders') && (
          <div className="desk-arrival" role="status">
            <button disabled={props.busy} onClick={() => {
              openOrder(notice.order.id)
              dismiss()
            }}>
              <BellRinging weight="fill" size={20} aria-hidden />
              {notice.count > 1 ? notice.count + ' new orders' : 'New order · ' + notice.order.destination}
              <span>View</span>
            </button>
          </div>
        )}
        <section key={team + tab} className="desk-scroll" aria-label={tab} ref={pane}>
          <Tool key={jump?.sequence} {...props} target={jump?.target} />
        </section>
      </div>
    </div>
  )
}

const advances = {
  Placed: ['Preparing', 'Start packing'],
  Preparing: ['On the way', 'Send for delivery'],
  'On the way': ['Delivered', 'Mark delivered'],
} as const
const deliverySteps = {
  Placed: ['Preparing', 'Started packing'],
  Preparing: ['Delivered', 'Delivered'],
  'On the way': ['Delivered', 'Delivered'],
} as const

type TicketProps = Pick<Props, 'send' | 'busy'> & { order: Order }
function Assignment({ order, send, busy }: TicketProps) {
  const [editing, setEditing] = useState(false)
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const assignee = textField(new FormData(e.currentTarget), 'assignee')
    if (await send({ action: 'assign', id: order.id, assignee })) setEditing(false)
  }
  if (editing)
    return (
      <form onSubmit={save} autoComplete="off" className="desk-access">
        <fieldset disabled={busy}>
          <label>
            Delivery staff
            <input name="assignee" maxLength={70} defaultValue={order.assignee} required />
          </label>
          <div className="desk-actions">
            <button type="button" className="desk-light" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button className="desk-primary">Assign</button>
          </div>
        </fieldset>
      </form>
    )
  return (
    <div className="desk-bar">
      <small>{order.assignee ? 'Assigned to ' + order.assignee : 'Unassigned'}</small>
      <button className="desk-light" disabled={busy} onClick={() => setEditing(true)}>
        {order.assignee ? 'Reassign' : 'Assign delivery'}
      </button>
    </div>
  )
}

const correctionWindow = 15 * 60_000
function Ticket({
  order, send, busy, now, expanded, toggle, photos, summary, twoSteps,
}: TicketProps & {
  twoSteps: boolean
  now: number
  expanded: boolean
  toggle: () => void
  photos: Map<string, Product['photo']>
  summary?: Ref<HTMLButtonElement>
}) {
  const [confirm, setConfirm] = useState<'cancel' | 'early' | 'undo'>()
  const [reason, setReason] = useState('')
  const { id, status } = order
  const next = status === 'Cancelled' || status === 'Delivered'
    ? null : (twoSteps ? deliverySteps : advances)[status]
  const code = '#' + id.slice(0, 6).toUpperCase()
  const early = !!order.scheduledFor && order.scheduledFor > now
  const needsAssignee = early && status !== 'Placed' && !order.assignee
  const canUndo = status === 'Delivered' && (order.updatedAt ?? 0) + correctionWindow > now
  const undo = confirm === 'undo'
  return (
    <article className="desk-ticket desk-order" aria-label={'Order ' + code}>
      <button ref={summary} className="desk-summary" aria-expanded={expanded} onClick={toggle} disabled={busy}>
        <span className="desk-id">{code}</span>
        <span className="desk-customer">{order.name}</span>
        <strong>{order.destination}</strong>
        <span className="desk-date">{time.format(order.createdAt)}</span>
        <span className="desk-quantity">{order.items.reduce((sum, item) => sum + item.quantity, 0)}</span>
        <span className="desk-state" data-state={status}>{stageLabel[status]}</span>
        <CaretRight size={16} aria-hidden />
      </button>
      <div className="desk-detail" data-compact={!expanded}>
        <ul className="desk-items" aria-label="Ordered items">
          {order.items.map(item => (
            <li key={item.id} title={item.quantity + ' × ' + item.name}>
              <Photo photo={photos.get(item.id) ?? 'none'} />
              <span className="desk-units">{item.quantity}<span> × </span></span>
              <span className="desk-item-name">{item.name}</span>
            </li>
          ))}
        </ul>
        {expanded && (
          <div className="desk-fulfil">
            {order.destination !== roomLabel(order.room) && <p>{roomLabel(order.room)}</p>}
            {order.scheduledFor && (
              <div className="desk-request">
                <time dateTime={new Date(order.scheduledFor).toISOString()}>
                  Requested for {time.format(order.scheduledFor)} IST
                </time>
              </div>
            )}
            {order.note && <p className="desk-message">{order.note}</p>}
            {order.cancelReason && <p className="desk-message">{order.cancelReason}</p>}
            {next && !twoSteps ? (
              <Assignment key={order.assignee} order={order} send={send} busy={busy} />
            ) : (
              <>
                {order.assignee && <small>Assigned to {order.assignee}</small>}
                {!next && order.updatedAt && <small>Closed · {time.format(order.updatedAt)}</small>}
              </>
            )}
            {twoSteps && next && (
              <div className="desk-actions">
                {early && <p>Available at the requested delivery time.</p>}
                <button
                  className="desk-primary"
                  disabled={busy || early}
                  onClick={() => send({ action: 'status', id, status: next[0] })}
                >
                  {next[1]}
                </button>
              </div>
            )}
            {!twoSteps && (next || canUndo) && (
              <div className="desk-actions">
                {confirm === 'early' && next ? (
                  <>
                    <p>Requested for {time.format(order.scheduledFor)} IST. {next[1]} early?</p>
                    <button className="desk-light" disabled={busy} onClick={() => setConfirm(undefined)}>
                      Go back
                    </button>
                    <button
                      className="desk-danger"
                      disabled={busy || needsAssignee}
                      onClick={() => send({ action: 'status', id, status: next[0], confirmEarly: true })}
                    >
                      Confirm early
                    </button>
                  </>
                ) : confirm ? (
                  <>
                    <label>
                      {undo ? 'Why reopen this delivery? · Staff only' : 'Cancellation reason for the guest'}
                      <textarea
                        rows={2}
                        maxLength={180}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        required
                      />
                    </label>
                    {undo && <p>The order will return to Out for delivery.</p>}
                    <button className="desk-light" disabled={busy} onClick={() => setConfirm(undefined)}>
                      Go back
                    </button>
                    <button
                      className="desk-danger"
                      disabled={busy || !reason.trim()}
                      onClick={() => send(undo
                        ? { action: 'status', id, status: 'On the way', correction: true, correctionReason: reason }
                        : { action: 'status', id, status: 'Cancelled', cancelReason: reason })}
                    >
                      {undo ? 'Reopen delivery' : 'Yes, cancel'}
                    </button>
                  </>
                ) : next ? (
                  <>
                    {needsAssignee && <p>Assign delivery before sending this scheduled order early.</p>}
                    <button disabled={busy} onClick={() => setConfirm('cancel')}>
                      Cancel order
                    </button>
                    <button
                      className="desk-primary"
                      disabled={busy || needsAssignee}
                      onClick={() => early
                        ? setConfirm('early')
                        : send({ action: 'status', id, status: next[0] })}
                    >
                      {next[1]}
                    </button>
                  </>
                ) : (
                  <button className="desk-light" disabled={busy} onClick={() => setConfirm('undo')}>
                    Undo delivery
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  )
}

const Muted = line('M4 4l16 16M10 5a5 5 0 0 1 7 4v2l1 3M6 8l-.5 5L3 17h13m-6 3q2 2 4 0')

function Orders({ data, send, busy, alerts, target }: Desk) {
  const targetOrder = target ? data.orders.find(o => o.id === target) : undefined
  const focusOrder = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    focusOrder.current?.focus({ preventScroll: true })
    focusOrder.current?.scrollIntoView({ block: 'start', behavior: 'instant' })
  }, [targetOrder?.id])
  const soundOn = alerts.sound === 'on'
  const productPhotos = new Map(data.products.map(p => [p.id, p.photo]))
  const filters = ['Active', 'Scheduled', 'History'] as const
  const [filter, setFilter] = useState<typeof filters[number]>(
    targetOrder && !active(targetOrder) ? 'History' : 'Active',
  )
  const [selected, select] = useState<string | null | undefined>(target)
  const history = filter === 'History'
  const [query, setQuery] = useState('')
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000)
    return () => window.clearInterval(timer)
  }, [])
  const show = data.orders.filter((o) => active(o) !== history &&
    (filter !== 'Scheduled' || (o.scheduledFor ?? 0) > now))
  const tickets = show
    .filter((o) =>
      matches(query, '#' + o.id, o.name, roomLabel(o.room), o.destination, o.assignee ?? '',
        ...o.items.map(item => item.name)),
    )
    .sort((a, b) =>
      history
        ? (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt)
        : (a.scheduledFor ?? a.createdAt) - (b.scheduledFor ?? b.createdAt),
    )
  const expanded = selected === null ? null : tickets.find(o => o.id === selected) ?? tickets[0]
  const scheduledFrom = filter !== 'Active' ? -1 : tickets.findIndex((o) => (o.scheduledFor ?? 0) > now)
  return (
    <>
      <div className="desk-bar desk-order-header">
        <div>
          <h3>Orders</h3>
          <small role="status">{tickets.length} {tickets.length === 1 ? 'order' : 'orders'} found</small>
        </div>
        {(!alerts.phoneEnabled || data.team === 'delivery' || data.team === 'eventOwner') && (
          <button className="desk-sound" aria-label="Order sound" aria-pressed={soundOn}
            disabled={alerts.sound === 'unavailable' || (data.team === 'delivery' && soundOn)}
            onClick={alerts.toggle}>
            {soundOn ? <BellRinging weight="fill" size={18} aria-hidden /> : <Muted size={18} aria-hidden />}
            {{ on: 'Sound on', muted: 'Sound off', enable: 'Enable sound', unavailable: 'No audio' }[alerts.sound]}
          </button>
        )}
        <Search label="Search orders" value={query} change={setQuery} />
      </div>
      <OrderPhoneAlerts setPhoneEnabled={alerts.setPhoneEnabled} />
      <div className="desk-filters" role="group" aria-label="Order filters">
        {filters.map(label => (
          <button
            key={label}
            aria-label={label === 'Active' && history ? 'View active' : label}
            aria-pressed={label === filter}
            onClick={() => {
              setFilter(label)
              select(undefined)
              setQuery('')
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="desk-columns" aria-hidden>
        <span>Order ID</span>
        <span>Guest</span>
        <span>Destination</span>
        <span>Placed · IST</span>
        <span>Items</span>
        <span>Status</span>
      </div>
      {tickets.length === 0 && (
        <Empty
          query={query}
          message={filter === 'Scheduled' ? 'No upcoming scheduled orders.' : history ? 'No completed or cancelled orders.' : 'New orders will appear here.'}
        />
      )}
      {tickets.map((o, index) => (
        <div key={o.id + o.status}>
          {index === scheduledFrom && <h3 className="desk-day">Scheduled · {tickets.length - index}</h3>}
          <Ticket
            order={o} busy={busy} send={send} now={now}
            twoSteps={limitedDesk(data.team)}
            expanded={expanded?.id === o.id} photos={productPhotos}
            summary={target === o.id ? focusOrder : undefined}
            toggle={() => select(expanded?.id === o.id ? null : o.id)}
          />
        </div>
      ))}
    </>
  )
}

const photoNames = {
  kurkure: 'Kurkure',
  dairymilk: 'Dairy Milk',
  bhujia: 'Bhujia',
  aampanna: 'Aam Panna',
  goodday: 'Good Day',
  coffee: 'Coffee',
  tictac: 'Tic Tac',
  wipes: 'Wet Wipes',
  lipbalm: 'Lip Balm',
  bandaid: 'Band-Aid',
  crocin: 'Crocin',
  ors: 'ORS',
  chai: 'Chai',
  water: 'Water',
  towels: 'Towels',
  dental: 'Dental Kit',
  pads: 'Sanitary Pads',
  hairties: 'Hair Ties',
  pins: 'Safety Pins',
  tape: 'Fashion Tape',
  sewing: 'Sewing Kit',
  cable: 'Charging Cable',
  powerbank: 'Powerbank',
  none: 'No photo',
}
const Upload = line('M12 15V3m-5 5 5-5 5 5M4 14v4a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-4')
const Trash = line('M3 6h18M9 6V3h6v3M5 6l1 13a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-13M10 10v7m4-7v7')

function Photo({ photo, preview }: { photo: Product['photo']; preview?: string }) {
  const url = preview || photoUrl(photo)
  const [failed, setFailed] = useState('')
  return url && url !== failed ? (
    <img className="desk-photo" src={url} alt="" loading="lazy" onError={() => setFailed(url)} />
  ) : (
    <span className="desk-photo">
      <Bag size={20} aria-hidden />
    </span>
  )
}

function Availability({
  label,
  available,
  change,
  busy,
}: {
  label: string
  available: boolean
  change: () => void
  busy: boolean
}) {
  return (
    <button
      type="button"
      className="desk-switch"
      role="switch"
      aria-label={label}
      aria-checked={available}
      disabled={busy}
      onClick={change}
    >
      <span />
      {available ? 'Available' : 'Hidden'}
    </button>
  )
}

function ProductForm({
  product,
  categories,
  send,
  busy,
  close,
}: Pick<Props, 'send' | 'busy'> & {
  product?: Product
  categories: string[]
  close: (message?: string) => void
}) {
  const [category, setCategory] = useState(product?.category ?? categories[0])
  const [description, setDescription] = useState(product?.description ?? '')
  const validCategory = categories.includes(category)
  const [photo, setPhoto] = useState<Product['photo']>(product?.photo ?? 'none')
  const [image, setImage] = useState<string>()
  const [processing, setProcessing] = useState(false)
  const [photoError, setPhotoError] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const confirmation = useRef<HTMLDialogElement>(null)
  const hasPhoto = !!image || photo !== 'none'
  const [available, setAvailable] = useState(product?.available ?? true)

  function selectPhoto(next: Product['photo'], preview?: string) {
    setImage(preview)
    setPhoto(next)
    setPhotoError('')
  }
  async function upload(file: File) {
    setProcessing(true)
    setPhotoError('')
    try {
      selectPhoto('none', await prepareProductPhoto(file))
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Choose another photo.')
    } finally {
      setProcessing(false)
    }
  }
  async function remove() {
    confirmation.current?.close()
    if (product && (await send({ action: 'deleteProduct', id: product.id, previous: product })))
      close('Product deleted')
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || processing || !validCategory) return
    const fields = new FormData(e.currentTarget)
    if (
      await send({
        action: 'saveProduct',
        previous: product,
        image,
        product: {
          id: product?.id,
          name: String(fields.get('name')).trim(),
          category,
          photo,
          available,
          price: 0,
          description: description.trim(),
        },
      })
    )
      close(product ? 'Product saved' : 'Product added')
  }
  return (
    <form className="desk-product-form" onSubmit={save} autoComplete="off">
      <div className="desk-product-header">
        <FormTitle title={product ? 'Edit product' : 'Add product'} close={() => close()} busy={busy} />
        <button className="desk-primary" type="submit" disabled={processing || busy}>
          Save product
        </button>
      </div>
      <fieldset disabled={busy}>
        <div className="desk-photo-tools">
          <Photo photo={photo} preview={image} />
          <div>
            <input
              ref={picker}
              type="file"
              hidden
              aria-label="Product photo"
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif"
              onChange={(e) => {
                const file = e.currentTarget.files?.[0]
                e.currentTarget.value = ''
                if (file) void upload(file)
              }}
            />
            <button
              className="desk-light"
              type="button"
              disabled={processing}
              onClick={() => picker.current?.click()}
            >
              <Upload size={18} aria-hidden />
              {processing ? 'Preparing…' : hasPhoto ? 'Replace photo' : 'Upload photo'}
            </button>
            {hasPhoto && (
              <button type="button" disabled={processing} onClick={() => selectPhoto('none')}>
                Remove photo
              </button>
            )}
          </div>
          <label>
            Preset photo
            <select
              aria-label="Photo"
              value={image ? 'preview' : photo}
              disabled={processing}
              onChange={(e) => selectPhoto(e.target.value as Product['photo'])}
            >
              {image && <option value="preview">New upload</option>}
              {product && !photos.some((preset) => preset === product.photo) && (
                <option value={product.photo}>
                  {product.photo.startsWith('upload-') ? 'Saved upload' : 'Current photo'}
                </option>
              )}
              {photos.map((p) => (
                <option key={p} value={p}>
                  {photoNames[p]}
                </option>
              ))}
            </select>
          </label>
          {photoError && <p role="alert">{photoError}</p>}
        </div>
        <label>
          Product name
          <input name="name" required pattern=".*\S.*" maxLength={70} defaultValue={product?.name} />
        </label>
        <div className="desk-description">
          <div>
            <label htmlFor="product-description">Description</label>
            <span>{description.length}/140</span>
            <button
              type="button"
              aria-label="Clear description"
              disabled={!description}
              onClick={() => setDescription('')}
            >
              Clear
            </button>
          </div>
          <textarea
            id="product-description"
            name="description"
            rows={2}
            maxLength={140}
            placeholder="Optional blue note below the name"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
        <label>
          Category
          <select
            name="category"
            aria-label="Category"
            value={validCategory ? category : ''}
            onChange={(e) => setCategory(e.target.value)}
            required
          >
            {!validCategory && (
              <option value="" disabled>
                Choose a category
              </option>
            )}
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          {!validCategory && <small role="alert">This category was removed. Choose another.</small>}
        </label>
        <div className="desk-row">
          Guest menu
          <Availability
            label="Available to guests"
            available={available}
            busy={busy}
            change={() => setAvailable(!available)}
          />
        </div>
        {product && (
          <button
            className="desk-delete-product"
            type="button"
            disabled={processing}
            onClick={() => confirmation.current?.showModal()}
          >
            <Trash size={18} aria-hidden />
            Delete product
          </button>
        )}
      </fieldset>
      {product && (
        <dialog ref={confirmation} className="desk-confirm-delete" aria-labelledby="delete-title">
          <h3 id="delete-title">Delete {product.name}?</h3>
          <p>This removes the item from MJ Mart. Existing orders will stay on record.</p>
          <div className="desk-actions">
            <button type="button" className="desk-light" onClick={() => confirmation.current?.close()}>
              Keep product
            </button>
            <button type="button" className="desk-primary" onClick={remove} disabled={busy}>
              Confirm delete
            </button>
          </div>
        </dialog>
      )}
    </form>
  )
}

function ProductCategories({ data, send, busy, notify }: Props & { notify: (s: string) => void }) {
  const { categories, products } = data
  const [editing, setEditing] = useState<{ name: string; previous: string[] }>()
  const [removing, setRemoving] = useState('')
  const confirmation = useRef<HTMLDialogElement>(null)
  const counts = new Map<string, number>()
  for (const { category } of products) counts.set(category, (counts.get(category) ?? 0) + 1)
  const count = counts.get(removing) ?? 0
  const canRemove = categories.length > 1
  const confirming = canRemove && categories.includes(removing)
  const stale = editing && (
    editing.previous.length !== categories.length ||
    editing.previous.some((name, i) => categories[i] !== name)
  )

  useEffect(() => {
    if (confirming) confirmation.current?.showModal()
    else confirmation.current?.close()
  }, [confirming])

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || stale) return
    const form = e.currentTarget
    const fields = new FormData(form)
    const name = textField(fields, 'name')
    if (editing) {
      const position = Number(fields.get('position'))
      if (await send({ action: 'updateCategory', ...editing, nextName: name, position })) {
        setEditing(undefined)
        notify('Category updated')
      }
    } else if (await send({ action: 'addCategory', name })) {
      form.reset()
      notify('Category added')
    }
  }
  async function remove(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || !confirming) return
    const moveTo = count ? textField(new FormData(e.currentTarget), 'moveTo') : undefined
    confirmation.current?.close()
    if (await send({ action: 'removeCategory', name: removing, moveTo }))
      notify(count ? 'Category removed and products moved' : 'Category removed')
  }
  return (
    <details className="desk-fold desk-categories">
      <summary>
        <Bag size={18} aria-hidden /> Manage categories
      </summary>
      <form
        key={editing?.name ?? ''}
        className={editing ? 'desk-category-editor' : 'desk-row'}
        onSubmit={save}
        autoComplete="off"
      >
        {editing && <strong>Edit {editing.name}</strong>}
        <input
          name="name"
          aria-label="Category name"
          placeholder="Category name"
          defaultValue={editing?.name}
          autoFocus={!!editing}
          maxLength={32}
          pattern=".*\S.*"
          disabled={busy}
          required
        />
        {editing ? (
          <>
            <label>
              Display position
              <select
                name="position"
                aria-label="Display position"
                defaultValue={editing.previous.indexOf(editing.name) + 1}
                disabled={busy || stale}
              >
                <option value="1">1 · First</option>
                {editing.previous.filter((c) => c !== editing.name).map((c, i) => (
                  <option key={c} value={i + 2}>{i + 2} · After {c}</option>
                ))}
              </select>
            </label>
            {stale && <small role="alert">Categories changed. Cancel and reopen to edit.</small>}
            <div className="desk-actions">
              <button type="button" onClick={() => setEditing(undefined)} disabled={busy}>
                Cancel
              </button>
              <button className="desk-primary" disabled={busy || stale}>Save category</button>
            </div>
          </>
        ) : (
          <button className="desk-primary" disabled={busy}>
            Add category
          </button>
        )}
      </form>
      {categories.map((name) => (
        <div key={name} className="desk-row">
          <span>
            {name} · {counts.get(name) ?? 0}
          </span>
          <button
            aria-label={'Edit category ' + name}
            disabled={busy || !!editing}
            onClick={() => setEditing({ name, previous: categories })}
          >
            Edit
          </button>
          {canRemove && (
            <button
              aria-label={'Remove ' + name}
              disabled={busy || !!editing}
              onClick={() => setRemoving(name)}
            >
              <Trash size={16} aria-hidden /> Remove
            </button>
          )}
        </div>
      ))}
      {!canRemove && <small>Add another category before removing this one.</small>}
      <dialog
        ref={confirmation}
        className="desk-confirm-delete"
        aria-labelledby="remove-category-title"
        onClose={() => setRemoving('')}
      >
        <h3 id="remove-category-title">Remove {removing}?</h3>
        <p>
          {count === 0
            ? 'This category is empty.'
            : count === 1
              ? 'Choose a new category for this product.'
              : `Choose where to move all ${count} products. Hidden items will stay hidden.`}
        </p>
        <form key={removing} className="desk-actions" onSubmit={remove}>
          {count > 0 && (
            <label>
              Move products to
              <select name="moveTo" aria-label="Move products to" defaultValue="" required>
                <option value="" disabled>
                  Choose a category
                </option>
                {categories
                  .filter((name) => name !== removing)
                  .map((name) => (
                    <option key={name}>{name}</option>
                  ))}
              </select>
            </label>
          )}
          <button type="button" className="desk-light" onClick={() => confirmation.current?.close()}>
            Keep category
          </button>
          <button className="desk-primary" disabled={busy}>
            Remove category
          </button>
        </form>
      </dialog>
    </details>
  )
}

function Products({ data, send, busy }: Props) {
  const canEdit = !limitedDesk(data.team)
  const Row = canEdit ? 'button' : 'div'
  const listHeading = useDeskListPosition()
  const [query, setQuery] = useState('')
  const [edit, setEdit] = useState<Product | 'new' | null>(null)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 2400)
    return () => clearTimeout(timer)
  }, [notice])
  if (canEdit && edit && edit !== 'new' && changed(edit, data.products))
    return <ChangedRecord close={() => setEdit(null)} />
  if (canEdit && edit)
    return (
      <ProductForm
        product={edit === 'new' ? undefined : edit}
        categories={data.categories}
        busy={busy}
        send={send}
        close={(message) => {
          setEdit(null)
          setNotice(message ?? '')
          if (message && edit === 'new') setQuery('')
        }}
      />
    )
  const list = data.products.filter((p) => matches(query, p.name, p.category, p.description))
  return (
    <>
      <div className="desk-bar" ref={listHeading}>
        <h3>Menu · {data.products.length}</h3>
        {canEdit && (
          <button className="desk-primary" disabled={busy} onClick={() => setEdit('new')}>
            Add product
          </button>
        )}
      </div>
      {canEdit && <Hours data={data} send={send} busy={busy} />}
      {data.team !== 'delivery' && (
        <ProductCategories data={data} send={send} busy={busy} notify={setNotice} />
      )}
      <Search label="Find a product" value={query} change={setQuery} />
      {!list.length && <Empty query={query} message={canEdit ? 'Add a product to start taking orders.' : 'No products yet.'} />}
      {list.map((p) => (
        <div key={p.id} className="desk-product">
          <Row
            className="desk-edit"
            {...(canEdit && { 'aria-label': 'Edit ' + p.name, disabled: busy, onClick: () => setEdit(p) })}
          >
            <Photo photo={p.photo} />
            <span>
              {p.name}
              <small>{p.category}</small>
            </span>
            {canEdit && <span className="desk-edit-label">Edit</span>}
          </Row>
          {data.team === 'delivery' ? (
            <small>{p.available ? 'Available' : 'Hidden'}</small>
          ) : (
            <Availability
              label={'Available · ' + p.name}
              available={p.available}
              busy={busy}
              change={() => send(data.team === 'eventOwner'
                ? { action: 'setAvailability', id: p.id, previous: p.available, available: !p.available }
                : { action: 'saveProduct', previous: p, product: { ...p, available: !p.available } }
              )}
            />
          )}
        </div>
      ))}
      {notice && <span className="desk-notice" role="status">{notice}</span>}
    </>
  )
}

const accessActions = {
  resetGuestPassword: [
    'Have you checked the guest’s identity? This signs out all devices. Have the guest set a new password immediately.',
    'Reset password',
  ],
  signOutGuest: [
    'Sign this guest out on all devices? They can sign in again later.',
    'Sign out all',
  ],
  revoke: ['Sign this guest out and revoke their access?', 'Yes, revoke'],
  restore: ['Allow this guest to sign in again?', 'Restore'],
}

// Only edits to fields this form can overwrite need a conflict warning.
// A device approval, RSVP or transfer can arrive while the desk is typing.
function editableGuest({ name, room, active, stay = {} }: Guest) {
  const { mobile, family, side, intro, wing, roomPlaceId, checkout, wifi } = stay
  return JSON.stringify({ name, room, active, mobile, family, side, intro, wing, roomPlaceId, checkout, wifi })
}

function DeleteGuest({ guest, data, send, busy, done }: Props & { guest: Guest; done: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { id, deleteVersion: version } = guest
  if (data.team !== 'owner' || !version) return null
  const stale = data.guests.find(g => g.id === id)?.deleteVersion !== version
  const hasOrders = data.orders.some(o => o.guestId === id && active(o))
  const hasRequests = data.requests?.some(r => r.guestId === id && requestActive(r))
  const blocked = stale
    ? 'Guest details changed. Reopen this guest to review the latest details.'
    : hasOrders || hasRequests
      ? 'Complete or cancel this guest’s open orders and requests before deleting.'
      : ''
  async function remove() {
    if (busy || blocked || !version) return
    dialog.current?.close()
    const result = await send({ action: 'deleteGuest', id, version })
    if (result?.role === 'admin') done()
  }
  return (
    <>
      <button className="desk-delete-guest" type="button" disabled={busy} onClick={() => dialog.current?.showModal()}>
        <Trash size={18} aria-hidden />
        Delete guest
      </button>
      <dialog
        ref={dialog}
        className="desk-confirm-delete"
        aria-labelledby="delete-guest-title"
        aria-describedby="delete-guest-details delete-guest-warning"
      >
        <h3 id="delete-guest-title">Delete guest?</h3>
        <div className="desk-delete-identity" id="delete-guest-details">
          <strong>{guest.name || guest.stay?.mobile || 'Guest'}</strong>
          <span>{[roomLabel(guest.room), guest.name && guest.stay?.mobile].filter(Boolean).join(' · ')}</span>
        </div>
        <div id="delete-guest-warning">
          {blocked ? <p role="alert">{blocked}</p> : (
            <>
              <p>This permanently deletes the guest’s profile and room assignment and signs them out on all devices.</p>
              <p>Past orders and requests stay on file. {guest.stay?.mobile && 'This number can sign up again as a new guest.'}</p>
            </>
          )}
        </div>
        <div className="desk-actions">
          <button type="button" className="desk-light" onClick={() => dialog.current?.close()}>
            {blocked ? 'Go back' : 'Keep guest'}
          </button>
          {!blocked && (
            <button type="button" className="desk-confirm-guest" disabled={busy} onClick={remove}>
              Confirm delete
            </button>
          )}
        </div>
      </dialog>
    </>
  )
}

function GuestForm({
  guest,
  data,
  channel,
  duplicates,
  send,
  busy,
  close,
  onDeleted,
}: Props & {
  guest?: Guest
  channel?: string
  duplicates: Map<string, string[]>
  close: () => void
  onDeleted: () => void
}) {
  const { guests } = data
  const [name, setName] = useState(guest?.name ?? '')
  const [room, setRoom] = useState(guest?.room ?? '')
  const assigned = room.trim().replace(/\s+/g, ' ')
  const invalidRoom = !!assigned && !isRoomNumber(assigned)
  const duplicate = !!assigned && guest?.active !== false &&
    duplicates.get(identity(name, assigned))?.some((id) => id !== guest?.id)
  const latest = guest && guests.find((g) => g.id === guest.id)
  const conflict = guest && (!latest || editableGuest(guest) !== editableGuest(latest))
  const [confirm, setConfirm] = useState<keyof typeof accessActions | null>(null)
  const [device, setDevice] = useState<string>()
  const [mobile, setMobile] = useState(guest?.stay?.mobile ?? '')
  const phone = guestMobile(mobile)
  const invalidPhone = !!mobile.trim() && !phone
  const matchingSignup = !channel && !!phone && guests.some((g) =>
    (!guest || g.id === guest.id) && g.active && !g.name && !g.room && g.stay?.mobile === phone,
  )
  const [stayEdited, setStayEdited] = useState(false)
  const modified = stayEdited || name !== guest?.name || room !== guest?.room
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (invalidRoom || !name.trim() || duplicate || conflict || invalidPhone) return
    const result = await send({
      action: 'saveGuest',
      id: guest?.id,
      name: name.trim(),
      room: assigned,
      stay: guestStay(new FormData(e.currentTarget)),
    })
    if (result) close()
  }
  async function updateAccess() {
    if (!guest || !confirm) return
    const result = await send({ action: confirm, id: guest.id })
    if (result) close()
  }
  const pending = latest?.accessRequests?.find((r) => r.id === device)
  return (
    <>
      <form onSubmit={save} autoComplete="off">
        <FormTitle title={guest ? 'Guest details' : 'Add guest'} close={close} busy={busy} />
        {conflict && (
          <p className="desk-error" role="alert">
            Another staff member edited this record. Copy your changes and reopen it before saving.
          </p>
        )}
        {modified && !!latest?.accessRequests?.length && (
          <p role="status">Device approval pending. Finish the edit before reviewing access.</p>
        )}
        <fieldset disabled={busy || !!confirm || !!pending}>
          <label>
            Guest name
            <input required value={name} onChange={(e) => setName(e.target.value)} maxLength={70}
              autoComplete="off" placeholder="First name and surname" />
          </label>
          <label>
            Room or suite
            <input
              value={room}
              onChange={(e) => setRoom(e.target.value)}
              maxLength={32}
              placeholder="Leave blank if unassigned"
              aria-invalid={invalidRoom}
              aria-describedby="room-guidance"
            />
          </label>
          <small id="room-guidance" className={invalidRoom || duplicate ? 'desk-error' : undefined}>
            {duplicate
              ? 'This name is already assigned to this room. Edit the existing record or include a middle name.'
              : invalidRoom
              ? 'Enter a room number such as 204 or Suite 42.'
              : assigned
                ? 'This room is used for directions and deliveries.'
                : 'Add a room now or later for directions and deliveries.'}
          </small>
          {guest?.room && guest.room !== assigned && (
            <label className="desk-check">
              <input type="checkbox" required key={assigned} />
              I’ve checked open requests. They will keep their original room. The guest must sign in again.
            </label>
          )}
          <label>
            Registered mobile
            <input
              name="mobile"
              type="tel"
              value={mobile}
              placeholder="Indian mobile or +country code"
              maxLength={32}
              aria-invalid={invalidPhone}
              onChange={(e) => {
                setMobile(e.target.value)
                setStayEdited(true)
              }}
            />
          </label>
          <small className={invalidPhone ? 'desk-error' : undefined}>
            {invalidPhone
              ? 'Enter 10 digits for India or include a country code.'
              : channel
                ? `${channel} sign-in needs a unique Indian mobile number for each guest.`
                : matchingSignup
                  ? 'Someone has signed in with this number. Check it with the guest before assigning a room.'
                  : 'Guests can sign in before you add them. Use the same mobile number to assign their room.'}
          </small>
          <GuestDetails guest={guest} room={assigned} onEdit={() => setStayEdited(true)} />
          {modified && (
            <button className="desk-primary" type="submit" disabled={invalidRoom || invalidPhone || duplicate || !!conflict || !name.trim()}>
              Save guest
            </button>
          )}
        </fieldset>
      </form>
      {guest && !modified && !conflict && (
        <div className="desk-access">
          <strong>{guest.active ? 'Guest access' : 'Access revoked'}</strong>
          {pending ? (
            <>
              <p>
                Check {guest.name}’s identity in person. Match the request time on the guest’s
                phone to {requestTime.format(pending.createdAt)} IST before sharing private details.
              </p>
              <div className="desk-actions">
                <button className="desk-light" disabled={busy} onClick={() => setDevice(undefined)}>
                  Go back
                </button>
                <button
                  className="desk-primary"
                  disabled={busy}
                  onClick={async () => {
                    if (await send({ action: 'approveDevice', id: pending.id })) close()
                  }}
                >
                  Confirm approval
                </button>
              </div>
            </>
          ) : confirm ? (
            <>
              <p>{accessActions[confirm][0]}</p>
              <div className="desk-actions">
                <button className="desk-light" disabled={busy} onClick={() => setConfirm(null)}>
                  Go back
                </button>
                <button
                  className={confirm === 'revoke' ? 'desk-danger' : 'desk-primary'}
                  disabled={busy}
                  onClick={updateAccess}
                >
                  {accessActions[confirm][1]}
                </button>
              </div>
            </>
          ) : (
            <>
              {latest?.accessRequests?.map((req) => (
                <div className="desk-bar" key={req.id}>
                  <small>Requested at {requestTime.format(req.createdAt)} IST</small>
                  <button
                    className="desk-primary"
                    disabled={busy}
                    onClick={() => setDevice(req.id)}
                  >
                    Approve device
                  </button>
                </div>
              ))}
              <div className="desk-actions">
                <button
                  disabled={busy}
                  className="desk-light"
                  onClick={() => setConfirm(guest.active ? 'signOutGuest' : 'restore')}
                >
                  {guest.active ? 'Sign out devices' : 'Restore access'}
                </button>
                {!channel && guest.active && guest.stay?.mobile && (
                  <button
                    disabled={busy}
                    className="desk-light"
                    onClick={() => setConfirm('resetGuestPassword')}
                  >
                    Reset password
                  </button>
                )}
                {guest.active && (
                  <button
                    disabled={busy}
                    className="desk-danger"
                    onClick={() => setConfirm('revoke')}
                  >
                    Revoke access
                  </button>
                )}
              </div>
              <DeleteGuest guest={guest} data={data} send={send} busy={busy} done={onDeleted} />
            </>
          )}
        </div>
      )}
    </>
  )
}

function Guests({ data, send, busy }: Props) {
  const limited = limitedDesk(data.team)
  const selection = useGuestSelection(data.team === 'owner', busy)
  const channel = import.meta.env.DEV && data.otpPreview === 'whatsapp' ? 'WhatsApp' : 'SMS'
  const listHeading = useDeskListPosition()
  const [query, setQuery] = useState('')
  const [edit, setEdit] = useState<Guest | 'new' | null>(null)
  const [deleted, setDeleted] = useState(false)
  useEffect(() => {
    if (!deleted) return
    const timer = setTimeout(() => setDeleted(false), 2600)
    return () => clearTimeout(timer)
  }, [deleted])
  const duplicates = new Map<string, string[]>()
  for (const g of data.guests) {
    if (!g.active || !g.room) continue
    const key = identity(g.name, g.room)
    const ids = duplicates.get(key)
    if (ids) ids.push(g.id)
    else duplicates.set(key, [g.id])
  }
  if (!limited && edit)
    return (
      <GuestForm
        guest={edit === 'new' ? undefined : edit}
        data={data}
        channel={data.smsUsage ? channel : undefined}
        duplicates={duplicates}
        busy={busy}
        send={send}
        close={() => setEdit(null)}
        onDeleted={() => {
          if (edit !== 'new') selection?.toggle([edit], false)
          setEdit(null)
          setDeleted(true)
        }}
      />
    )
  const phone = guestMobile(query)
  const list = data.guests.filter((g) =>
    (phone && g.stay?.mobile === phone) ||
    matches(query, g.name, roomLabel(g.room), g.stay?.mobile ?? '', g.stay?.family ?? ''),
  ).sort((a, b) => Number(!!b.accessRequests?.length) - Number(!!a.accessRequests?.length))
  if (limited)
    return (
      <>
        <div className="desk-bar" ref={listHeading}>
          <h3>Guests · {data.guests.length}</h3>
        </div>
        {data.team === 'eventOwner' && <GuestExcel data={data} send={send} busy={busy} />}
        <Search label="Find a guest or room" value={query} change={setQuery} />
        {!list.length && <Empty query={query} message="No assigned guests yet." />}
        {list.map((g) => (
          <div className="desk-guest" key={g.id}>
            <span>{g.name}</span>
            <strong>{roomLabel(g.room)}</strong>
          </div>
        ))}
      </>
    )
  return (
    <>
      <div className="desk-bar" ref={listHeading}>
        <h3>Guests · {data.guests.length}</h3>
        <button className="desk-primary" disabled={busy} onClick={() => setEdit('new')}>
          Add guest
        </button>
      </div>
      <div className="desk-guest-tools">
        {data.smsUsage && (
          <small role="status">
            {data.smsUsage.limit
              ? `${data.demo ? 'Simulated ' : ''}${channel} · ${Math.max(0, data.smsUsage.limit - data.smsUsage.used)} of ${data.smsUsage.limit} sends left`
              : `${channel} sign-in unavailable. Check provider settings.`}
          </small>
        )}
        <Contacts data={data} send={send} busy={busy} />
        <GuestExcel data={data} send={send} busy={busy} edit={setEdit} selection={selection} />
        {!data.smsUsage && data.guests.some((g) => g.active && !g.name) && (
          <small>Search by phone to add a new guest’s name and room.</small>
        )}
        <Search label="Find a guest or room" value={query} change={setQuery} />
      </div>
      {selection && <GuestSelectAll selection={selection} guests={list} filtered={!!query.trim()} />}
      {!list.length && <Empty query={query} message="Add a guest or import an Excel guest list." />}
      {list.map((g) => (
        <div key={g.id} className={selection ? 'batch-guest' : undefined}>
          {selection && <GuestCheck selection={selection} guests={[g]}
            label={'Select ' + (g.name || g.stay?.mobile || 'guest') + ' · ' + roomLabel(g.room)} />}
          <button className="desk-guest" disabled={busy} onClick={() => setEdit(g)}>
            <span>
              {g.name || g.stay?.mobile || 'Guest'}
              <small>
                {roomLabel(g.room)}
                {data.smsUsage && g.active && !/^\+91[6-9]\d{9}$/.test(g.stay?.mobile ?? '') && ' · Needs +91 mobile'}
                {g.name && g.stay?.mobile && ' · ' + g.stay.mobile}
                {g.active && !g.stay?.mobile && ' · Needs mobile'}
                {!!g.accessRequests?.length && ' · Device approval requested'}
                {g.stay?.wing && ' · ' + g.stay.wing}
              </small>
              {g.stay?.rsvp && (
                <small>
                  RSVP · {{ yes: 'Attending', no: 'Declined', maybe: 'Maybe' }[g.stay.rsvp]}
                </small>
              )}
            </span>
            {!g.active && (
              <span className="desk-state" data-state="Revoked">
                Revoked
              </span>
            )}
            <CaretRight size={17} aria-hidden />
          </button>
        </div>
      ))}
      {deleted && <span className="desk-notice" role="status">Guest deleted</span>}
      {data.team === 'owner' && (
        <details className="desk-fold">
          <summary>Staff access</summary>
          <p>
            Full administrator access includes private guest records. Use individual delivery
            or event owner sign-ins for the wedding team.
          </p>
        </details>
      )}
      {selection && <GuestActions selection={selection} visible={list} data={data} busy={busy} send={send} />}
    </>
  )
}
