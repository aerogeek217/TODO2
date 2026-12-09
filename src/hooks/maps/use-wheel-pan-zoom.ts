import { useEffect, type RefObject } from 'react'
import { zoomAround, type CanvasView } from '../../utils/maps/canvas-view'

/**
 * The wheel over the Canvas: a scroll
 * pans (Shift turns it sideways), Ctrl+scroll or a pinch zooms round the
 * pointer. A scroll over the Unsorted strip (`stripRef`) scrolls the strip.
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
        setView((v) => zoomAround(v, p, v.zoom * Math.exp(-e.deltaY * unit * 0.002)))
        return
      }
      const dx = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX
      const dy = e.shiftKey && e.deltaX === 0 ? 0 : e.deltaY
      setView((v) => ({ ...v, x: v.x - dx * unit, y: v.y - dy * unit }))
    }
    vp.addEventListener('wheel', onWheel, { passive: false })
    return () => vp.removeEventListener('wheel', onWheel)
  }, [setView, stripRef, viewportRef])
}
