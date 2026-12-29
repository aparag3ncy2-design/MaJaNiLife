import type { MapProps } from '../Map'
import { position, type Landmark, type Point } from '../geo'
import { glide } from '../walk'
import { groundHeight, roomHeight, world } from './registration'
import { entranceYaw } from './arrival'
import { createNavigation, type MapPose } from './navigation'
import { frameRoute, overview, perspective, rad, type Viewport } from './projection'
import { overlay } from './overlay'
import type { createWorld } from './engine'

type Model = NonNullable<Awaited<ReturnType<typeof createWorld>>>
// Look towards each entrance when a guest selects a venue. The steeper
// garden angle keeps the open lawn visible beyond the cottage roofs.
type FocusView = { yaw: number; pitch?: number; distance?: number }
const parkingView = { yaw: -114, pitch: 65, distance: 76 }
const focusViews: Partial<Record<Landmark, FocusView>> = {
  parkingOne: parkingView,
  parkingTwo: parkingView,
  parkingThree: parkingView,
  gateCars: parkingView,
  busParking: parkingView,
  golfCarts: parkingView,
  lobby: { yaw: 212 },
  hall: { yaw: -70, pitch: 27 },
  cottages: { yaw: 31, pitch: 27 },
  villasEast: { yaw: 66, pitch: 39, distance: 78 },
  villasWest: { yaw: 14, pitch: 40, distance: 79 },
  wing: { yaw: 296 },
  northWing: { yaw: -103, pitch: 34, distance: 77 },
  endWing: { yaw: -100, pitch: 35, distance: 83 },
  recreation: { yaw: -84, pitch: 32, distance: 74 },
  emeraldHall: { yaw: -115, pitch: 32, distance: 72 },
  amphitheatre: { yaw: 137, pitch: 46, distance: 58 },
  spa: { yaw: 22, pitch: 35, distance: 56 },
  gardenEast: { yaw: 148, pitch: 58, distance: 78 },
  necklace: { yaw: -92, pitch: 52, distance: 44 },
  pool: { yaw: 284 },
  fountain: { yaw: 324 },
  lawn: { yaw: 6, distance: 126 },
  gate: { yaw: entranceYaw / rad, pitch: 33, distance: 43 },
  gardenWest: { yaw: -26, pitch: 60, distance: 61 },
}

// Run the perspective camera, pins and GPS together, without re-rendering React
// on each finger movement. Switching light sources only replaces the scene.
export function mapController(surface: HTMLDivElement, initial: MapProps) {
  const media = matchMedia('(prefers-reduced-motion: reduce)')
  const { paint, measureLabels, setCompass } = overlay(surface)
  let state = initial,
    model: Model | undefined
  const reduced = () => media.matches
  let northUp = false
  let disposed = false,
    following = false,
    manual = false,
    dirty = true,
    raf = 0,
    timer = 0,
    last = 0,
    lastDraw = 0,
    elapsed = 0,
    settle = 0
  let here: Point | undefined, destination: Point | undefined
  let step: { from: Point; start: number; duration: number } | undefined
  let prevPose: MapPose | undefined,
    prevOffset = 0,
    lastGesture = -Infinity,
    animating = false
  let slowFrames = 0,
    constrained = false
  const v: Viewport = { w: 1, h: 1, fov: 57, offsetX: 0, offsetY: 0, top: 0, bottom: 0 }
  let version = 0
  let visible: { pose: MapPose; view: Viewport; version: number } | undefined
  let offset = 0
  function measure() {
    measureLabels()
    const rect = surface.getBoundingClientRect()
    v.w = Math.max(1, rect.width)
    v.h = Math.max(1, rect.height)
    const style = getComputedStyle(surface)
    const safeTop = parseFloat(style.paddingTop),
      safeBottom = parseFloat(style.paddingBottom)
    const detail = surface.parentElement!.querySelector<HTMLElement>('.detail')
    const sideCard =
      detail && state.roomPin && getComputedStyle(detail).getPropertyValue('--side-card')
    // Allow for the room search bar as well as the label above the roof.
    const search = state.roomPin && surface.parentElement!.querySelector<HTMLElement>('.room-search')
    v.top = search
      ? search.offsetTop + search.offsetHeight + (state.track ? 32 : 74)
      : safeTop + 60
    v.offsetX = sideCard ? (detail.offsetLeft - v.w) / 2 : 0
    v.bottom = !detail
      ? safeBottom + (v.h <= 735 ? 72 : 86)
      : sideCard
        ? v.h - detail.offsetTop - detail.offsetHeight
        : v.h - detail.offsetTop
    offset = state.active ? (v.top - v.bottom) / 2 : 0
    // A slightly wider lens in landscape keeps both ends of longer walks in view.
    v.fov = v.w > v.h ? 63 : 57
  }
  measure()
  v.offsetY = offset
  const nav = createNavigation(surface, overview(v, northUp), {
    view: () => v,
    wake,
    reducedMotion: reduced,
    onGesture() {
      manual = true
      following = false
      lastGesture = performance.now()
    },
  })
  function wake() {
    if (disposed) return
    dirty = true
    if (!raf && !document.hidden && !state.paused) {
      clearTimeout(timer)
      raf = requestAnimationFrame(tick)
    }
  }
  function sleep() {
    cancelAnimationFrame(raf)
    clearTimeout(timer)
    last = raf = 0
    animating = false
  }
  function tick(t: number) {
    raf = 0
    if (document.hidden || state.paused) return
    const dt = last ? Math.min(0.35, Math.max(0, (t - last) * 0.001)) : 0
    last = t
    // Preserve elapsed time for camera transitions even when an expensive
    // frame misses multiple refreshes. Only clamp the decorative simulation.
    if (model && !constrained && dt > 0) {
      slowFrames = dt > 0.145 ? slowFrames + 1 : 0
      constrained = slowFrames >= 3
    }
    // Drop the idle frame rate on slow GPUs without disabling ambient motion.
    const interval = constrained ? 100 : 48
    const ambient = !reduced() && !!model
    if (ambient) elapsed += Math.min(constrained ? 0.14 : 0.09, dt)
    // A new move must not inherit the idle timer's delay as camera travel.
    const delta = animating ? dt : Math.min(dt, 1 / 60)
    const pose = nav.update(delta)
    const damping = reduced() ? 1 : 1 - Math.exp(-delta * 14)
    const approach = (a: number, b: number) => (Math.abs(b - a) < 0.05 ? b : a + (b - a) * damping)
    v.offsetY = approach(v.offsetY, offset)
    const walking = !!step
    if (step && destination) {
      const progress = reduced() ? 1 : (t - step.start) / step.duration
      here = glide(step.from, destination, progress)
      if (progress >= 1) step = undefined
    }
    animating = nav.moving() || v.offsetY !== offset
    // Navigation replaces its pose on change. Avoid allocating a string key
    // for every animation frame, including those that only move the GPS dot.
    const redraw = dirty || prevPose !== pose || prevOffset !== v.offsetY
    if (redraw) {
      version++
      prevPose = pose
      prevOffset = v.offsetY
      settle = model?.backend === 'webgpu' ? 4 : 1
    }
    // Keep the first pinch, pan and GPS marker responsive even when the
    // worker is finishing a costly landscape frame.
    if ((!model || !state.track) && (redraw || walking)) paint(pose, v, state, here)
    else if (walking && visible) paint(visible.pose, visible.view, state, here)
    dirty = false
    if (animating) lastGesture = t
    const quick = t - lastGesture < 155
    // Marker-only frames can update the overlay without animating the entire
    // landscape at the phone's display refresh rate.
    if (model && (redraw || (!quick && settle > 0) || (ambient && t - lastDraw >= interval))) {
      // The worker may still be drawing a previous camera angle. Project the
      // route using the frame it actually finishes, even on slow GPUs.
      if (!state.track || visible?.version === version) model.draw(quick, constrained)
      else {
        const frame = { pose, view: { ...v }, version }
        model.draw(quick, constrained, () => {
          if (disposed || state.paused || !state.track || visible?.version === frame.version) return
          paint(pose, frame.view, state, here)
          visible = frame
        })
      }
      lastDraw = t
    }
    if (animating || quick || settle-- > 0 || step) {
      if (!raf) raf = requestAnimationFrame(tick)
    } else if (ambient) {
      // Let the water move gently while the GPU rests between frames.
      timer = window.setTimeout(() => {
        raf = requestAnimationFrame(tick)
      }, interval)
    } else last = 0
  }
  const home = () => {
    northUp = true
    following = false
    manual = false
    nav.flyTo(overview(v, northUp), 0.54)
  }
  function locate(first = true) {
    if (!state.fix) return
    manual = false
    following = true
    const [x, z] = world(state.fix.point)
    const pose = nav.getPose()
    const pitch = first ? Math.max(57, pose.pitch) : pose.pitch
    const shift = groundHeight(x, z) / Math.tan(pitch * rad)
    nav.flyTo(
      {
        x: x - Math.sin(pose.yaw * rad) * shift,
        z: z - Math.cos(pose.yaw * rad) * shift,
        ...(first
          ? {
              pitch,
              distance: Math.min(pose.distance, Math.max(105, state.fix.accuracy * 5)),
            }
          : {}),
      },
      first ? 0.56 : state.fix.duration / 1000,
    )
  }
  function frame(instant = false) {
    manual = false
    if (state.active) {
      following = false
      const point = world(state.roomPin?.point ?? position(state.active.location))
      if (state.track) {
        const points = state.track.map(world)
        if (state.fix && state.origin === 'live') points.push(world(state.fix.point))
        points.push(point)
        const view = v.offsetX ? { ...v, w: v.w + v.offsetX * 2 } : v
        const height = state.roomPin ? roomHeight(state.active.location) : 0
        nav.flyTo(frameRoute(view, points, height), instant ? 0 : 0.56)
      } else if (state.active.id === 'parking') {
        // Fit the entire forecourt, including the lobby carts and the
        // highway frontage, above the parking selector on short phones.
        const [x, z] = world([590, 376])
        const available = Math.max(100, v.h - v.top - v.bottom)
        const distance = Math.max(125, (87 * v.h) / v.w, (62 * v.h) / available)
        nav.flyTo({ ...parkingView, x, z, distance }, instant ? 0 : 0.56)
      } else if (state.roomPin) {
        const yaw = focusViews[state.active.location]?.yaw ?? 0
        const pitch = v.h < 650 ? 68 : 57
        const shift = roomHeight(state.active.location) / Math.tan(pitch * rad)
        // The camera aims at the ground. Offset its target so the roof pin
        // lands between the switch and the card even on a short phone.
        nav.flyTo(
          {
            x: point[0] - Math.sin(yaw * rad) * shift,
            z: point[1] - Math.cos(yaw * rad) * shift,
            distance: v.w > v.h ? 62 : 79,
            pitch,
            yaw,
          },
          instant ? 0 : 0.6,
        )
      } else {
        const view = focusViews[state.active.location]
        const yaw = view?.yaw ?? nav.getPose().yaw
        const pitch = view?.pitch ?? 38
        const shift = Math.min(0, groundHeight(...point)) / Math.tan(pitch * rad)
        nav.flyTo(
          {
            x: point[0] - Math.sin(yaw * rad) * shift,
            z: point[1] - Math.cos(yaw * rad) * shift,
            distance: view?.distance ?? 106,
            pitch,
            yaw,
          },
          instant ? 0 : 0.6,
        )
      }
    } else if (following && state.fix) locate()
    else nav.flyTo(overview(v, northUp), instant ? 0 : 0.6)
  }
  function sync(next: MapProps, first = false) {
    const prev = state
    state = next
    if (state.paused && !prev.paused) {
      // Give the sheet the full frame budget. Don't resume a stale fling
      // when a guest comes back from a long scroll through the itinerary.
      sleep()
      if (manual) nav.stop()
    }
    const newFrame =
      first ||
      prev.active?.id !== next.active?.id ||
      prev.active?.location !== next.active?.location ||
      prev.roomView !== next.roomView ||
      prev.roomPin?.title !== next.roomPin?.title ||
      next.origin !== prev.origin ||
      next.fitVersion !== prev.fitVersion
    const moved = state.fix?.point !== prev.fix?.point
    if (first || moved) {
      destination = state.fix?.point
      step =
        state.fix?.duration && here && !reduced()
          ? { from: here, start: performance.now(), duration: state.fix.duration }
          : undefined
      if (!step) here = destination
      if (!state.fix) following = false
      if (state.fix && !state.active && (first || !prev.fix || following))
        locate(first || !prev.fix)
    }
    if (newFrame) {
      measure()
      if (!first || !state.fix || state.active) frame(first || state.paused)
      if (state.paused) v.offsetY = offset
    } else if (state.track && state.origin === 'live' && moved && !manual && destination) {
      // Refit only when the guest walks outside the usable part of the route.
      const ground = world(destination)
      const p = perspective(v, nav.getPose())(...ground, groundHeight(...ground))
      if (p.x < 30 || p.x > v.w - 30 || p.y < v.top + 35 || p.y > v.h - v.bottom - 35) frame()
    }
    wake()
  }
  sync(initial, true)
  const ro = new ResizeObserver(() => {
    const w = v.w,
      h = v.h
    measure()
    if ((w !== v.w || h !== v.h) && !manual) frame(true)
    wake()
  })
  ro.observe(surface)
  surface.querySelectorAll('.pin-label').forEach((label) => ro.observe(label))
  const events = new AbortController()
  document.addEventListener(
    'visibilitychange',
    () => {
      sleep()
      wake()
    },
    { signal: events.signal },
  )
  media.addEventListener('change', wake, { signal: events.signal })
  return {
    sync,
    setCompass,
    current: () => ({ pose: nav.getPose(), view: v, elapsed }),
    setModel(value?: Model) {
      model = value
      visible = undefined
      slowFrames = 0
      constrained = false
      if (value && state.paused) paint(nav.getPose(), v, state, here)
      wake()
    },
    controls: {
      home,
      locate,
      zoom(factor: number) {
        manual = true
        nav.zoom(factor)
      },
      rotate(angle: number) {
        manual = true
        nav.rotate(angle)
      },
      tilt() {
        manual = true
        const { pitch } = nav.getPose()
        nav.flyTo({ pitch: pitch > 66 ? 47 : pitch > 34 ? 25 : 84 }, 0.5)
      },
    },
    dispose() {
      disposed = true
      ro.disconnect()
      events.abort()
      sleep()
      nav.dispose()
      const compass = surface.parentElement?.querySelector<HTMLElement>('.north')
      if (compass) compass.style.removeProperty('transform')
    },
  }
}
