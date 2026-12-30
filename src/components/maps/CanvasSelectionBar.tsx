import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { barPlace } from '../../utils/maps/canvas-view'
import { CANVAS_FRAME_EVENT, UNSORTED_ATTR, boxOfTops, type ClientBox } from './canvas-context'
import { MapActionBar, type ActionBarItem } from './MapActionBar'
import styles from './MapCanvas.module.css'

/** Marks where the selection's bar floats over the canvas. */
export const SELECTION_BAR_ATTR = 'data-map-selection-bar'
/** Marks where a selected line's bar floats. */
export const LINE_BAR_ATTR = 'data-map-link-bar-spot'
/** Marks where the bar of the item being typed in floats. */
export const ITEM_BAR_ATTR = 'data-map-item-bar'

/** Room between the bar and what it is over: clear of the handles of one thing (their 22px targets just outside its edge), less without them. */
export const CLEAR_OF_HANDLES = 26
const CLEAR = 10


/** Room a bar keeps from the viewport's edges. */
const EDGE = 8

/** A bar of `w` × `h` on the left of `box` (viewport pixels), `gap` clear, level with its middle, inside the viewport. */
function besidePlace(box: ClientBox, w: number, h: number, vh: number, gap: number): { left: number; top: number; below: boolean } {
  const top = Math.max(EDGE, Math.min((box.top + box.bottom) / 2 - h / 2, vh - h - EDGE))
  return { left: Math.round(Math.max(EDGE, box.left - gap - w)), top: Math.round(top), below: false }
}

/**
 * A bar floating over the canvas's viewport for something drawn on it — the
 * selection, a selected line, the item being typed in — placed by
 * `canvas-view.barPlace`: centered just above it, `gap` clear, pinned to the
 * viewport's top edge when there is no room above (`cover`; else below it,
 * never over it), always inside the viewport; or beside it on its left,
 * level with it (`beside`: a line of the Unsorted strip, which floats at the
 * canvas's right). It follows every canvas frame
 * (a drag, a push, a pan or zoom), a scroll of the Unsorted strip and a
 * resize, set straight on the page — never a render per frame.
 */
export function CanvasFloatingBar({ viewportRef, worldRef, findBox, gap, cover = true, beside = false, attr, label, items, onEscape, onLeave }: {
  viewportRef: RefObject<HTMLElement | null>
  worldRef: RefObject<HTMLElement | null>
  /** What the bar is for, as drawn now (client pixels); null hides it. */
  findBox: () => ClientBox | null
  gap: number
  /** It may cover the thing's own top when there is no room above (false: it goes below instead). */
  cover?: boolean
  /** Beside the thing on its left, level with its middle, instead of above it. */
  beside?: boolean
  /** Marks the bar's place in the page. */
  attr: string
  label: string
  items: readonly ActionBarItem[]
  onEscape: () => void
  /** The focus left the bar for somewhere else. */
  onLeave?: () => void
}) {
  const spotRef = useRef<HTMLDivElement>(null)
  const latest = useRef({ findBox, gap, cover, beside })
  useLayoutEffect(() => { latest.current = { findBox, gap, cover, beside } })

  const place = useCallback(() => {
    const spot = spotRef.current
    const vp = viewportRef.current
    if (!spot || !vp) return
    const box = latest.current.findBox()
    spot.hidden = box === null
    if (!box) return
    const v = vp.getBoundingClientRect()
    const local = { left: box.left - v.left, top: box.top - v.top, right: box.right - v.left, bottom: box.bottom - v.top }
    // The Unsorted strip (or its pill) floats over the canvas: a bar over it would hide its lines.
    const strip = vp.querySelector(`[${UNSORTED_ATTR}]`)?.getBoundingClientRect()
    const clear = strip ? { left: strip.left - v.left, top: strip.top - v.top, right: strip.right - v.left, bottom: strip.bottom - v.top } : null
    const at = latest.current.beside
      ? besidePlace(local, spot.offsetWidth, spot.offsetHeight, v.height, latest.current.gap)
      : barPlace(local, spot.offsetWidth, spot.offsetHeight, v.width, v.height, latest.current.gap, latest.current.cover, clear)
    spot.style.left = `${at.left}px`
    spot.style.top = `${at.top}px`
    spot.toggleAttribute('data-below', at.below)
  }, [viewportRef])

  useLayoutEffect(() => { place() })

  useEffect(() => {
    const world = worldRef.current
    const vp = viewportRef.current
    if (!world || !vp) return
    world.addEventListener(CANVAS_FRAME_EVENT, place)
    world.addEventListener('transitionend', place)
    // The Unsorted strip's own scroll (a scroll does not bubble: caught on its way down).
    vp.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      world.removeEventListener(CANVAS_FRAME_EVENT, place)
      world.removeEventListener('transitionend', place)
      vp.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [place, viewportRef, worldRef])

  return (
    <div
      ref={spotRef}
      className={styles.selectionBar}
      {...{ [attr]: '' }}
      onBlur={(e) => {
        if (onLeave && !e.currentTarget.contains(e.relatedTarget as Node | null)) onLeave()
      }}
    >
      <MapActionBar label={label} items={items} onEscape={onEscape} />
    </div>
  )
}

/**
 * The bar over the canvas's selection (a part, a note, several, a
 * timeline): just above what is selected, clear of the handles of one thing.
 */
export function CanvasSelectionBar({ viewportRef, worldRef, ids, handles, label, items, onEscape }: {
  viewportRef: RefObject<HTMLElement | null>
  worldRef: RefObject<HTMLElement | null>
  /** The things selected. */
  ids: readonly string[]
  /** One thing selected, showing its handles: the bar keeps clear of them. */
  handles: boolean
  label: string
  items: readonly ActionBarItem[]
  onEscape: () => void
}) {
  return (
    <CanvasFloatingBar
      viewportRef={viewportRef}
      worldRef={worldRef}
      findBox={() => boxOfTops(worldRef.current, ids)}
      gap={handles ? CLEAR_OF_HANDLES : CLEAR}
      attr={SELECTION_BAR_ATTR}
      label={label}
      items={items}
      onEscape={onEscape}
    />
  )
}
