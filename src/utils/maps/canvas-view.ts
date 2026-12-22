import type { MapPoint } from '../../models/maps/map-doc'

/**
 * How the canvas is looked at: panned by `x`, `y` (screen pixels from the
 * viewport's top-left to the canvas origin) and zoomed by `zoom`. A screen
 * point `p` (relative to the viewport) shows the canvas point
 * `(p - pan) / zoom`. View state: never part of the map.
 */
export interface CanvasView {
  x: number
  y: number
  zoom: number
}

const MIN_ZOOM = 0.25
const MAX_ZOOM = 2

/** The view a map is first looked at with. */
export const HOME_VIEW: Readonly<CanvasView> = { x: 0, y: 0, zoom: 1 }

function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom))
}

/** The canvas point under viewport point `p`. */
export function toCanvas(view: CanvasView, p: MapPoint): MapPoint {
  return { x: (p.x - view.x) / view.zoom, y: (p.y - view.y) / view.zoom }
}

/** The view zoomed to `zoom` (clamped) keeping the canvas point under viewport point `p` where it is. */
export function zoomAround(view: CanvasView, p: MapPoint, zoom: number): CanvasView {
  const z = clampZoom(zoom)
  const c = toCanvas(view, p)
  return { x: p.x - c.x * z, y: p.y - c.y * z, zoom: z }
}

/**
 * How many times larger (below 1: smaller) a wheel turned `dy` pixels with
 * Ctrl held makes the canvas. A pinch on a trackpad comes as that wheel in
 * small steps, and zooms as far as the fingers spread; a mouse wheel's notch
 * is one big step, and zooms by about a fifth.
 */
export function wheelZoom(dy: number): number {
  const by = Math.abs(dy)
  return Math.exp(-Math.sign(dy) * Math.max(by * 0.002, Math.min(by * 0.01, 0.2)))
}

/** The zoom steps the − / + buttons go through. */
const STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2]

/** The next step up (`1`) or down (`-1`) from `zoom`. */
export function stepZoom(zoom: number, dir: 1 | -1): number {
  if (dir > 0) return STEPS.find((s) => s > zoom + 0.001) ?? MAX_ZOOM
  return [...STEPS].reverse().find((s) => s < zoom - 0.001) ?? MIN_ZOOM
}

/**
 * The view that shows `bounds` (canvas units) whole in a viewport of
 * `width` × `height` with `margin` pixels round it, at most at 100%; the
 * home view with nothing to show.
 */
export function fitView(bounds: { x: number; y: number; w: number; h: number } | null, width: number, height: number, margin = 32): CanvasView {
  if (!bounds || width <= 0 || height <= 0) return { ...HOME_VIEW }
  const zoom = clampZoom(Math.min(1, (width - margin * 2) / Math.max(1, bounds.w), (height - margin * 2) / Math.max(1, bounds.h)))
  return {
    x: Math.round((width - bounds.w * zoom) / 2 - bounds.x * zoom),
    y: Math.round((height - bounds.h * zoom) / 2 - bounds.y * zoom),
    zoom,
  }
}

/** A stored view read back: a view, or null for anything else. */
export function readView(v: unknown): CanvasView | null {
  if (typeof v !== 'object' || v === null) return null
  const { x, y, zoom } = v as Record<string, unknown>
  if (typeof x !== 'number' || typeof y !== 'number' || typeof zoom !== 'number') return null
  if (![x, y, zoom].every(Number.isFinite)) return null
  return { x, y, zoom: clampZoom(zoom) }
}

/** Room (screen pixels) a bar keeps from the viewport's edges. */
const BAR_EDGE = 8

/**
 * Where a bar of `w` × `h` floats for things drawn over `box` in a viewport
 * of `vw` × `vh` (all in viewport pixels): centered just above them, `gap`
 * clear. With no room above it is pinned to the viewport's top edge, over
 * the things' own top rather than over a neighbor below them; below them
 * only when they are taller than the view, or when the bar may never cover
 * them (`cover` false: a row being typed in). Always inside the viewport.
 * A bar that would lie over `clear` (the Unsorted strip, which floats over
 * the canvas) slides left until it is clear of it.
 */
export function barPlace(
  box: { left: number; top: number; right: number; bottom: number },
  w: number,
  h: number,
  vw: number,
  vh: number,
  gap: number,
  cover = true,
  clear: { left: number; top: number; right: number; bottom: number } | null = null,
): { left: number; top: number; below: boolean } {
  let left = Math.max(BAR_EDGE, Math.min((box.left + box.right) / 2 - w / 2, vw - w - BAR_EDGE))
  let top = box.top - gap - h
  let below = false
  if (top < BAR_EDGE) {
    if (!cover || box.bottom - box.top > vh) {
      top = box.bottom + gap
      below = true
    } else {
      top = BAR_EDGE
    }
  }
  top = Math.max(BAR_EDGE, Math.min(top, vh - h - BAR_EDGE))
  if (clear && left < clear.right && left + w > clear.left && top < clear.bottom && top + h > clear.top) {
    left = Math.max(BAR_EDGE, Math.min(left, clear.left - BAR_EDGE - w))
  }
  return { left: Math.round(left), top: Math.round(top), below }
}
