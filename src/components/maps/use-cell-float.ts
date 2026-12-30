import { useLayoutEffect, type RefObject } from 'react'
import { CANVAS_ATTR, CANVAS_FRAME_EVENT } from './canvas-context'

/** The gap from what floats to its cell, and to the window's edge, in px. */
const GAP = 4
const EDGE = 8

/**
 * Floats `ref`'s element (the formula assist, a date's hint) under `cell`,
 * the canvas cell being typed in; null: nothing floats. It is drawn over the
 * page, so it is placed from the cell's own box: after every render (what is
 * typed changes its size) and on each canvas frame (`CANVAS_FRAME_EVENT`: a
 * pan, a zoom, a push drawn), as the selection's bar is. Under the cell,
 * above it where there is no room below, inside the window; not shown while
 * the cell is out of the canvas's sight.
 */
export function useCellFloat(ref: RefObject<HTMLElement | null>, cell: HTMLElement | null): void {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !cell) return
    const place = () => {
      const at = cell.getBoundingClientRect()
      const frame = cell.closest(`[${CANVAS_ATTR}]`)?.getBoundingClientRect()
      el.hidden = frame !== undefined && (at.bottom < frame.top || at.top > frame.bottom || at.right < frame.left || at.left > frame.right)
      if (el.hidden) return
      const below = at.bottom + GAP
      const fitsBelow = below + el.offsetHeight <= window.innerHeight - EDGE
      el.style.left = `${Math.max(EDGE, Math.min(at.left, window.innerWidth - el.offsetWidth - EDGE))}px`
      el.style.top = `${fitsBelow ? below : Math.max(EDGE, at.top - GAP - el.offsetHeight)}px`
    }
    place()
    const world = cell.closest('[data-canvas-world]')
    world?.addEventListener(CANVAS_FRAME_EVENT, place)
    world?.addEventListener('transitionend', place)
    window.addEventListener('resize', place)
    return () => {
      world?.removeEventListener(CANVAS_FRAME_EVENT, place)
      world?.removeEventListener('transitionend', place)
      window.removeEventListener('resize', place)
    }
  })
}
