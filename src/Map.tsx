import { MapLabel } from './Wayfinding'
import { RoomKey } from './icons'
import { LocationMarker, watchCompass } from './LocationMarker'
import { isLocalWalk } from './simulator/local'
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import type { Point } from './geo'
import type { Fix } from './walk'
import { startWorld } from './flight/start'
import { renderInWorker, supportsRenderWorker } from './flight/thread'
import { mapButtonName, places, type Place } from './places'
import { mapController } from './flight/controller'
export type MapControls = ReturnType<typeof mapController>['controls']
export type MapProps = {
  paused: boolean
  night: boolean
  origin: string
  fitVersion: number
  active?: Place
  roomView: boolean
  roomPin?: { title: string; point: Point }
  track?: Point[]
  fix?: Fix
  select: (place: Place) => void
  onGPS: () => void
  onUnavailable: () => void
}

export const ResortMap = forwardRef<MapControls, MapProps>(function ResortMap(props, ref) {
  const surface = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const controller = useRef<ReturnType<typeof mapController> | null>(null)
  const [webgl, setWebgl] = useState(false)
  const [worker, setWorker] = useState(supportsRenderWorker)
  const [started, setStarted] = useState(!props.paused)
  const [ready, setReady] = useState('')
  const theme = props.night ? 'night' : 'day'
  const worldKey = theme + (worker ? '-worker' : webgl ? '-compat' : '')
  const loading = started && ready !== worldKey
  // Only count visible time. The renderer can be suspended behind another tab.
  useEffect(() => {
    if (!loading || props.paused) return
    let limit: number | undefined
    const schedule = () => {
      clearTimeout(limit)
      if (!document.hidden) limit = window.setTimeout(props.onUnavailable, 15000)
    }
    schedule()
    document.addEventListener('visibilitychange', schedule)
    return () => {
      clearTimeout(limit)
      document.removeEventListener('visibilitychange', schedule)
    }
  }, [loading, props.paused, props.onUnavailable])
  // Direct links to a full-screen sheet do not need the map until it is visible.
  useEffect(() => {
    if (!props.paused) setStarted(true)
  }, [props.paused])
  useLayoutEffect(() => {
    const map = mapController(surface.current!, props)
    controller.current = map
    return () => {
      map.dispose()
      controller.current = null
    }
  }, [])
  useLayoutEffect(() => {
    controller.current?.sync(props)
  }, [props])
  const listenForCompass = !!props.fix && !props.paused && !(import.meta.env.DEV && isLocalWalk())
  useEffect(() => {
    if (listenForCompass) return watchCompass(controller.current!.setCompass)
  }, [listenForCompass])
  useImperativeHandle(ref, () => controller.current!.controls, [])
  useEffect(() => {
    if (!started) return
    const result = canvas.current!,
      map = controller.current!
    const request = new AbortController()
    let failed = false
    const broken = () => {
      if (failed || request.signal.aborted) return
      failed = true
      setReady('')
      if (worker) setWorker(false)
      else if (!webgl && navigator.gpu && result.dataset.backend !== 'webgl') setWebgl(true)
      else props.onUnavailable()
    }
    // A fresh canvas is required to change GPU backends.
    const start = worker ? renderInWorker : startWorld
    start(result, props.night, request.signal, broken, map.current)
      .then((model) => {
        if (!model || request.signal.aborted || failed) return
        result.dataset.renderer = model.backend
        map.setModel(model)
        setReady(worldKey)
      })
      .catch(broken)
    return () => {
      request.abort()
      map.setModel()
    }
  }, [worldKey, started, props.onUnavailable])
  return (
    <div
      className={'terrain model' + (ready === worldKey ? ' loaded' : ' preparing')}
      style={!started ? { backgroundImage: 'none' } : undefined}
      ref={surface}
      role="region"
      aria-label="3D resort map. Drag to move, pinch to zoom, twist to rotate or slide two fingers up and down to tilt."
    >
      <canvas
        key={worldKey}
        ref={canvas}
        className="world"
        data-thread={worker ? 'worker' : 'main'}
        data-fallback={webgl}
        aria-hidden="true"
      />
      {loading && (
        <div className="map-loading glass" role="status">
          <i className="spinner" />
          Loading 3D map
        </div>
      )}
      <svg className="path" width="100%" height="100%" aria-hidden style={{ display: props.track ? '' : 'none' }}>
        <path className="route-approach" />
        <path id="ground-route" />
        <circle r="5" fill="#333b3b" stroke="white" strokeWidth="2.5" />
        <circle r="6" fill="white" stroke="#ffffff70" strokeWidth="4" />
      </svg>
      {places.map((p) => {
        const focused = props.active?.id === p.id
        const room = focused && props.roomPin
        return (
          <button
            key={p.id}
            aria-label={room ? room.title : mapButtonName(p)}
            className={'pin' + (focused ? ' focus-pin' : '') + (room ? ' room-pin' : '')}
            onClick={() => props.select(p)}
          >
            {room ? (
              <>
                <svg className="room-drop" width="30" height="38" viewBox="0 0 30 38" aria-hidden>
                  <path
                    d="M15 36.5C12 32 1.3 23.9 1.3 14.8a13.7 13.7 0 1 1 27.4 0c0 9.1-10.7 17.2-13.7 21.7Z"
                    fill="#df243b"
                    stroke="#fff"
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                  />
                  <circle cx="15" cy="15" r="5.4" fill="#fff" />
                </svg>
                <span className="pin-label">
                  <RoomKey size={17} aria-hidden />
                  {room.title}
                </span>
              </>
            ) : (
              <MapLabel place={p} />
            )}
          </button>
        )
      })}
      {props.fix && <LocationMarker fix={props.fix} onGPS={props.onGPS} />}
    </div>
  )
})
