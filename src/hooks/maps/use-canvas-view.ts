import { useCallback, useEffect, useRef, useState } from 'react'
import { HOME_VIEW, readView, type CanvasView } from '../../utils/maps/canvas-view'

/**
 * Where each map's canvas is panned and zoomed to, remembered in this
 * browser per map (`localStorage`, beside the open map's key), not in the
 * data: view state is never an undo step and never part of an export.
 */
const VIEW_KEY_PREFIX = 'todo2-maps-view-'

/** How long a run of pans and zooms waits before it is written. */
const WRITE_DELAY_MS = 250

/** The view remembered for map `mapId`, or null when this browser has none. */
function remembered(mapId: number): CanvasView | null {
  try {
    const raw = localStorage.getItem(`${VIEW_KEY_PREFIX}${mapId}`)
    return raw ? readView(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

function remember(mapId: number, view: CanvasView): void {
  try {
    localStorage.setItem(`${VIEW_KEY_PREFIX}${mapId}`, JSON.stringify({ x: Math.round(view.x), y: Math.round(view.y), zoom: view.zoom }))
  } catch {
    // Storage off (a private window): the canvas opens at home next time.
  }
}

/**
 * The map's view and a setter (a value or a function of the view before);
 * written after a short pause and when the map closes. The third value says
 * whether this browser remembered a view for the map when it opened (none:
 * it opens at home, and the canvas fits it in view).
 */
export function useCanvasView(mapId: number): [CanvasView, (next: CanvasView | ((v: CanvasView) => CanvasView)) => void, boolean] {
  const [first] = useState(() => remembered(mapId))
  const [view, setViewState] = useState<CanvasView>(() => first ?? { ...HOME_VIEW })
  const latest = useRef(view)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const setView = useCallback((next: CanvasView | ((v: CanvasView) => CanvasView)) => {
    const value = typeof next === 'function' ? next(latest.current) : next
    latest.current = value
    setViewState(value)
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      remember(mapId, latest.current)
    }, WRITE_DELAY_MS)
  }, [mapId])

  useEffect(() => () => {
    if (timer.current === null) return
    clearTimeout(timer.current)
    remember(mapId, latest.current)
  }, [mapId])

  return [view, setView, first !== null]
}
