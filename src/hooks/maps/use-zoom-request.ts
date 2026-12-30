import { useEffect, useLayoutEffect, useRef } from 'react'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'

/**
 * A zoom the palette asks of map `mapId`'s panned drawing (Zoom to Fit,
 * Zoom to 100%: `map-dialogs-store.zoomCanvas`), which holds its own pan
 * and zoom: run here, and taken.
 */
export function useZoomRequest(mapId: number, zoomToFit: () => void, zoomTo100: () => void): void {
  const asked = useMapDialogsStore((s) => (s.canvasZoom?.mapId === mapId ? s.canvasZoom : null))
  const actions = useRef({ zoomToFit, zoomTo100 })
  useLayoutEffect(() => { actions.current = { zoomToFit, zoomTo100 } })
  useEffect(() => {
    if (!asked) return
    if (asked.to === 'fit') actions.current.zoomToFit()
    else actions.current.zoomTo100()
    useMapDialogsStore.getState().canvasZoomed(asked.token)
  }, [asked])
}
