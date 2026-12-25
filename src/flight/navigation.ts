// Ground coordinates in metres. Pitch is elevation above the horizon, yaw is
// clockwise map rotation from north up. The host owns the camera and frame loop.
export type MapPose = { x: number; z: number; yaw: number; pitch: number; distance: number }
type Point = { x: number; y: number }
type Touch = Point & { time: number }
type Options = {
  // Vertical field of view in degrees. CSS pixels from the viewport centre to
  // the rendered target, positive to the right and down.
  view: () => { w: number; h: number; fov: number; offsetX: number; offsetY: number }
  onGesture?: () => void
  wake?: () => void
  reducedMotion?: () => boolean
}
type Move = {
  from: MapPose
  to: MapPose
  duration: number
  elapsed: number
  lift: number
  anchor?: Point
}
const rad = Math.PI / 180
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const turn = (degrees: number) => (((degrees % 360) + 540) % 360) - 180
const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

function bound(p: MapPose): MapPose {
  const distance = clamp(p.distance, 28, 800)
  const minPitch = Math.max(24, Math.asin(19.5 / distance) / rad)
  return {
    x: clamp(p.x, -122, 110),
    z: clamp(p.z, -185, 185),
    yaw: p.yaw,
    pitch: clamp(p.pitch, minPitch, 86),
    distance,
  }
}

export function createNavigation(surface: HTMLElement, initial: MapPose, options: Options) {
  let pose = bound(initial)
  let move: Move | undefined
  let fling = false
  let vx = 0,
    vz = 0
  const media = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
  const reduced = options.reducedMotion ?? (() => media?.matches ?? false)
  const wake = () => options.wake?.()
  function stop() {
    move = undefined
    fling = false
    vx = vz = 0
  }

  // Intersect the camera ray with the ground plane twice. Preserve the point
  // under the finger as the scale, heading and principal point change.
  function anchored(from: MapPose, to: MapPose, before: Point, after = before): MapPose {
    const { w: width, h: height, fov, offsetX, offsetY } = options.view()
    const focal = Math.max(1, height) / (2 * Math.tan((fov * rad) / 2))
    function ground(p: MapPose, screen: Point) {
      const u = (screen.x - width / 2 - offsetX) / focal
      const v = (screen.y - height / 2 - offsetY) / focal
      const sin = Math.sin(p.pitch * rad)
      // Limit motion for touches at or above the horizon.
      const scale = p.distance / Math.max(sin * 0.28, sin + v * Math.cos(p.pitch * rad))
      const right = scale * u * sin,
        back = scale * v
      const a = Math.sin(p.yaw * rad),
        b = Math.cos(p.yaw * rad)
      return { x: right * b + back * a, z: back * b - right * a }
    }
    const old = ground(from, before),
      next = ground(to, after)
    return bound({ ...to, x: from.x + old.x - next.x, z: from.z + old.z - next.z })
  }

  function animate(to: MapPose, duration: number, lift = 0, anchor?: Point) {
    stop()
    if (duration > 0 && !reduced()) move = { from: pose, to, elapsed: 0, duration, lift, anchor }
    else pose = to
    wake()
  }
  function flyTo(target: Partial<MapPose>, durationSeconds = 0.9) {
    const to = bound({ ...pose, ...target })
    to.yaw = pose.yaw + turn(to.yaw - pose.yaw)
    const travel = Math.hypot(to.x - pose.x, to.z - pose.z)
    const lift = Math.min(
      800 - Math.max(to.distance, pose.distance),
      Math.max(0, travel - 35) * 0.27,
    )
    animate(to, durationSeconds, lift)
  }
  function zoom(factor: number, anchor?: Point, seconds = 0.32) {
    if (!Number.isFinite(factor) || factor <= 0) return
    const end = move?.to ?? pose
    const to = bound({ ...(anchor ? pose : end), distance: end.distance / factor })
    animate(anchor ? anchored(pose, to, anchor) : to, seconds, 0, anchor)
  }
  function rotate(deltaDegrees: number) {
    const end = move?.to ?? pose
    animate({ ...end, yaw: end.yaw + deltaDegrees }, 0.4)
  }
  function update(dtSeconds: number) {
    const dt = Math.max(0, dtSeconds)
    if (move) {
      const { from, to, duration, anchor, lift } = move
      move.elapsed += dt
      const u = reduced() ? 1 : Math.min(1, move.elapsed / duration)
      if (u >= 1) {
        pose = to
        stop()
      } else {
        const t = anchor ? 1 - (1 - u) ** 3 : u * u * (3 - 2 * u)
        pose = bound({
          x: mix(from.x, to.x, t),
          z: mix(from.z, to.z, t),
          yaw: mix(from.yaw, to.yaw, t),
          pitch: mix(from.pitch, to.pitch, t),
          distance:
            from.distance * (to.distance / from.distance) ** t + lift * Math.sin(Math.PI * t) ** 2,
        })
        if (anchor) pose = anchored(from, pose, anchor)
      }
    } else if (fling) {
      if (reduced()) {
        stop()
        return pose
      }
      // Integrate exponential drag in seconds for frame-rate independent travel.
      const damping = Math.exp(-6.8 * dt)
      const travel = (1 - damping) / 6.8
      const x = pose.x + vx * travel,
        z = pose.z + vz * travel
      pose = bound({ ...pose, x, z })
      // At the map edge, glide along the free axis without pushing into the limit.
      vx = pose.x === x ? vx * damping : 0
      vz = pose.z === z ? vz * damping : 0
      if (Math.hypot(vx, vz) < pose.distance * 0.002) stop()
    }
    return pose
  }

  const pointers = new Map<number, Touch>()
  // The map is fixed while dragging. Read its origin once per gesture, before
  // camera and pin updates, to avoid forcing layout for every pointer sample.
  let bounds: DOMRect
  function point(e: MouseEvent): Touch {
    if (!pointers.size && e.type !== 'pointerup') bounds = surface.getBoundingClientRect()
    return { x: e.clientX - bounds.left, y: e.clientY - bounds.top, time: e.timeStamp }
  }
  function pair() {
    const [a, b] = pointers.values()
    const dx = b.x - a.x,
      dy = b.y - a.y
    return {
      centre: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      span: Math.max(10, Math.hypot(dx, dy)),
      angle: Math.atan2(dy, dx) / rad,
      dx,
      dy,
    }
  }
  let start: (ReturnType<typeof pair> & { pose: MapPose; tilt: boolean }) | undefined
  let dragged = false,
    orbit = false,
    onButton = false
  let lastTap: Touch | undefined
  let suppressUntil = -1
  const gain = () => 72 / Math.max(290, Math.min(options.view().w, options.view().h))
  function down(e: PointerEvent) {
    if ((e.button !== 0 && e.button !== 2) || pointers.size >= 2) return
    stop()
    const button = (e.target as Element).closest?.(
      'button, a, [role="button"], input, select, textarea',
    )
    // Capturing on the button keeps a stationary tap targeted at its venue.
    const target = button ?? surface
    if (e.isTrusted) target.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, point(e))
    if (pointers.size === 1) {
      suppressUntil = -1
      dragged = false
      orbit = e.button === 2 || e.shiftKey
      onButton = !!button
      if (onButton || orbit) lastTap = undefined
    } else {
      options.onGesture?.()
      dragged = true
      start = { ...pair(), pose, tilt: false }
      lastTap = undefined
    }
  }
  function twoFingers(origin: NonNullable<typeof start>) {
    const now = pair()
    const dx = now.centre.x - origin.centre.x,
      dy = now.centre.y - origin.centre.y
    const drift = Math.hypot(now.dx - origin.dx, now.dy - origin.dy)
    // A deliberate parallel vertical slide locks tilt until one finger lifts.
    // Evaluate against the initial pair to tolerate staggered touch events.
    if (Math.abs(dy) > Math.max(6, Math.abs(dx) * 1.5) && drift < Math.abs(dy) * 0.6)
      origin.tilt = true
    if (origin.tilt) {
      pose = bound({ ...origin.pose, pitch: origin.pose.pitch + gain() * dy })
    } else {
      const yaw = origin.pose.yaw + now.angle - origin.angle
      const next = bound({
        ...origin.pose,
        yaw: pose.yaw + turn(yaw - pose.yaw),
        distance: (origin.pose.distance * origin.span) / now.span,
      })
      pose = anchored(origin.pose, next, origin.centre, now.centre)
    }
  }
  function drag(e: PointerEvent) {
    const before = pointers.get(e.pointerId)
    if (!before) return
    const next = point(e)
    if (!dragged && gap(before, next) < 4) return
    options.onGesture?.()
    dragged = true
    lastTap = undefined
    pointers.set(e.pointerId, next)
    if (start) twoFingers(start)
    else if (orbit) {
      const scale = gain()
      pose = bound({
        ...pose,
        yaw: pose.yaw + (next.x - before.x) * scale * 1.5,
        pitch: pose.pitch + (next.y - before.y) * scale,
      })
    } else {
      const prev = pose
      pose = anchored(prev, prev, before, next)
      const dt = clamp((next.time - before.time) / 1000, 1 / 150, 0.1)
      const response = 1 - Math.exp(-dt * 26)
      const limit = pose.distance * 1.5
      vx = mix(vx, clamp((pose.x - prev.x) / dt, -limit, limit), response)
      vz = mix(vz, clamp((pose.z - prev.z) / dt, -limit, limit), response)
    }
    wake()
  }
  function up(e: PointerEvent) {
    const prev = pointers.get(e.pointerId)
    if (!prev) return
    pointers.delete(e.pointerId)
    start = undefined
    if (dragged) {
      suppressUntil = e.timeStamp + 400
      fling =
        !pointers.size &&
        e.type === 'pointerup' &&
        !orbit &&
        e.timeStamp - prev.time < 80 &&
        !reduced() &&
        Math.hypot(vx, vz) > pose.distance * 0.04
      wake()
      return
    }
    if (e.type === 'pointerup' && !orbit && !onButton && e.timeStamp - prev.time < 350) {
      const tap = point(e)
      if (lastTap && tap.time - lastTap.time < 320 && gap(lastTap, tap) < 32) {
        options.onGesture?.()
        zoom(1.8, tap)
        lastTap = undefined
      } else lastTap = tap
    }
  }
  const events = new AbortController()
  const opts = { signal: events.signal }
  surface.addEventListener('pointerdown', down, opts)
  surface.addEventListener('pointermove', drag, opts)
  surface.addEventListener('pointerup', up, opts)
  surface.addEventListener('pointercancel', up, opts)
  surface.addEventListener('lostpointercapture', up, opts)
  surface.addEventListener('contextmenu', (e) => e.preventDefault(), opts)
  surface.addEventListener(
    'click',
    (e) => {
      if (e.detail !== 0 && e.timeStamp <= suppressUntil) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    },
    { ...opts, capture: true },
  )
  surface.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      if (pointers.size) return
      options.onGesture?.()
      if (!move?.anchor) stop()
      const units = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? options.view().h : 1
      zoom(Math.exp(-clamp(e.deltaY * units, -300, 300) * 0.0025), point(e), 0.16)
    },
    { ...opts, passive: false },
  )
  return {
    update,
    flyTo,
    zoom,
    rotate,
    stop,
    getPose: () => pose,
    // Direct manipulation already wakes the next frame on each pointermove.
    moving: () => !!move || fling,
    dispose() {
      events.abort()
      pointers.clear()
      stop()
    },
  }
}
