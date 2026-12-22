import { useEffect, type RefObject } from 'react'
import { wheelZoom, zoomAround, type CanvasView } from '../../utils/maps/canvas-view'

/** Safari's own pinch: how far the fingers have spread since it began. */
interface GestureEvent extends UIEvent {
  readonly scale: number
  readonly clientX: number
  readonly clientY: number
}

/**
 * The wheel over the Canvas: a scroll pans (Shift turns it sideways),
 * Ctrl+scroll or a pinch zooms round the pointer (Safari sends a pinch as
 * gesture events, the others as a Ctrl+scroll). A scroll over the Unsorted
 * strip (`stripRef`) scrolls the strip.
 */
export function useWheelPanZoom(
  viewportRef: RefObject<HTMLElement | null>,
  stripRef: RefObject<HTMLElement | null>,
  setView: (next: CanvasView | ((v: CanvasView) => CanvasView)) => void,
): void {
  useEffect(() => {
    const vp = viewportRef.current
    if (!vp) return
    const onWheel = (e: WheelEvent) => {
      if (stripRef.current?.contains(e.target as Node) && !e.ctrlKey) return
      e.preventDefault()
      const r = vp.getBoundingClientRect()
      const p = { x: e.clientX - r.left, y: e.clientY - r.top }
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.height : 1
      if (e.ctrlKey || e.metaKey) {
        setView((v) => zoomAround(v, p, v.zoom * wheelZoom(e.deltaY * unit)))
        return
      }
      const dx = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX
      const dy = e.shiftKey && e.deltaX === 0 ? 0 : e.deltaY
      setView((v) => ({ ...v, x: v.x - dx * unit, y: v.y - dy * unit }))
    }
    let scale = 1
    const onGesture = (event: Event) => {
      // Held back always: Safari would zoom the page.
      event.preventDefault()
      const e = event as GestureEvent
      if (e.type === 'gesturestart' || !(e.scale > 0)) {
        scale = 1
        return
      }
      const r = vp.getBoundingClientRect()
      const by = e.scale / scale
      scale = e.scale
      setView((v) => zoomAround(v, { x: e.clientX - r.left, y: e.clientY - r.top }, v.zoom * by))
    }
    vp.addEventListener('wheel', onWheel, { passive: false })
    vp.addEventListener('gesturestart', onGesture)
    vp.addEventListener('gesturechange', onGesture)
    return () => {
      vp.removeEventListener('wheel', onWheel)
      vp.removeEventListener('gesturestart', onGesture)
      vp.removeEventListener('gesturechange', onGesture)
    }
  }, [setView, stripRef, viewportRef])
}
