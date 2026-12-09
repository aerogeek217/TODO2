import type { MapPoint } from '../../models/maps/map-doc'

/**
 * Alignment on the canvas, pure over boxes in canvas units: a dragged box,
 * note or timeline (or a selection's bounds) snapped to the edges and
 * centers of the things around it and to the spacing two of them keep, the
 * guides and spacing marks that show it, a width grip's edge snapped the
 * same way, and the selection's Align and Distribute.
 */

export interface SnapBox { x: number; y: number; w: number; h: number }

/** How near (screen pixels, at any zoom) a line must come to snap. */
export const SNAP_DISTANCE = 6

/** A guide along a matched line: `axis` `x` is upright at x = `at`, from y = `from` to `to`; `y` lies across at y = `at`. */
export interface SnapGuide { axis: 'x' | 'y'; at: number; from: number; to: number }

/** A spacing mark in a gap: `axis` `x` lies across from x = `from` to `to` at y = `at`; `y` is upright at x = `at`. */
export interface GapMark { axis: 'x' | 'y'; from: number; to: number; at: number }

interface SnapResult {
  /** How far the moving thing goes to snap (canvas units; 0 on an axis with nothing in reach). */
  dx: number
  dy: number
  guides: SnapGuide[]
  gaps: GapMark[]
}

type Axis = 'x' | 'y'
type Edge = 'start' | 'mid' | 'end'

const lo = (b: SnapBox, a: Axis) => (a === 'x' ? b.x : b.y)
const len = (b: SnapBox, a: Axis) => (a === 'x' ? b.w : b.h)
const hi = (b: SnapBox, a: Axis) => lo(b, a) + len(b, a)
const other = (a: Axis): Axis => (a === 'x' ? 'y' : 'x')
const shift = (b: SnapBox, dx: number, dy: number): SnapBox => ({ ...b, x: b.x + dx, y: b.y + dy })

function lines(b: SnapBox, a: Axis): { v: number; edge: Edge }[] {
  return [{ v: lo(b, a), edge: 'start' }, { v: lo(b, a) + len(b, a) / 2, edge: 'mid' }, { v: hi(b, a), edge: 'end' }]
}

/** Whether `a` and `b` share any of axis `ax`'s span. */
const overlap = (a: SnapBox, b: SnapBox, ax: Axis) => lo(a, ax) < hi(b, ax) && lo(b, ax) < hi(a, ax)

/**
 * Whether lines `m` (of `mb`) and `o` (of `ob`) may be matched on axis `a`:
 * like with like always; an end with a start only when the two do not share
 * the other axis, where meeting would put one against the other.
 */
function matches(m: Edge, o: Edge, mb: SnapBox, ob: SnapBox, a: Axis): boolean {
  if (m === o) return true
  if (m === 'mid' || o === 'mid') return false
  return !overlap(mb, ob, other(a))
}

/** Within this of each other two lines count as one (fractions from centers). */
const SAME = 0.01

/** The nearest box on each side of `m` along axis `a` among `others` sharing its other axis. */
function neighbors(m: SnapBox, others: readonly SnapBox[], a: Axis): { before?: SnapBox; after?: SnapBox } {
  let before: SnapBox | undefined
  let after: SnapBox | undefined
  for (const o of others) {
    if (!overlap(m, o, other(a))) continue
    if (hi(o, a) <= lo(m, a) + SAME && (!before || hi(o, a) > hi(before, a))) before = o
    if (lo(o, a) >= hi(m, a) - SAME && (!after || lo(o, a) < lo(after, a))) after = o
  }
  return { before, after }
}

/** The places along axis `a` where `m` keeps the spacing of its neighbors: between two, or past a pair. */
function gapTargets(m: SnapBox, others: readonly SnapBox[], a: Axis): number[] {
  const out: number[] = []
  const { before, after } = neighbors(m, others, a)
  if (before && after) out.push((hi(before, a) + lo(after, a) - len(m, a)) / 2)
  if (before) {
    const far = neighbors(before, others.filter((o) => o !== before && overlap(o, m, other(a))), a).before
    const g = far ? lo(before, a) - hi(far, a) : 0
    if (far && g > 0) out.push(hi(before, a) + g)
  }
  if (after) {
    const far = neighbors(after, others.filter((o) => o !== after && overlap(o, m, other(a))), a).after
    const g = far ? lo(far, a) - hi(after, a) : 0
    if (far && g > 0) out.push(lo(after, a) - g - len(m, a))
  }
  return out
}

/** The shortest move along axis `a` that brings a line of `moving` (or `bounds` to a spacing) within `reach`, else 0. */
function axisSnap(bounds: SnapBox, moving: readonly SnapBox[], others: readonly SnapBox[], a: Axis, reach: number): number {
  let best: number | null = null
  const take = (d: number) => {
    if (Math.abs(d) <= reach && (best === null || Math.abs(d) < Math.abs(best))) best = d
  }
  for (const m of moving) {
    for (const o of others) {
      for (const ml of lines(m, a)) {
        for (const ol of lines(o, a)) if (matches(ml.edge, ol.edge, m, o, a)) take(ol.v - ml.v)
      }
    }
  }
  for (const t of gapTargets(bounds, others, a)) take(t - lo(bounds, a))
  return best ?? 0
}

/** The guides along every line of `moving` that meets a line of `others` (merged per line, spanning all it joins). */
function guidesOf(moving: readonly SnapBox[], others: readonly SnapBox[]): SnapGuide[] {
  const out: SnapGuide[] = []
  for (const a of ['x', 'y'] as const) {
    const c = other(a)
    for (const m of moving) {
      for (const o of others) {
        for (const ml of lines(m, a)) {
          for (const ol of lines(o, a)) {
            if (Math.abs(ol.v - ml.v) > SAME || !matches(ml.edge, ol.edge, m, o, a)) continue
            const from = Math.min(lo(m, c), lo(o, c))
            const to = Math.max(hi(m, c), hi(o, c))
            const same = out.find((g) => g.axis === a && Math.abs(g.at - ol.v) <= SAME)
            if (same) {
              same.from = Math.min(same.from, from)
              same.to = Math.max(same.to, to)
            } else out.push({ axis: a, at: ol.v, from, to })
          }
        }
      }
    }
  }
  return out
}

/** A mark across the gap from `a` to `b` along axis `ax`, in the middle of the span they share. */
function mark(a: SnapBox, b: SnapBox, ax: Axis): GapMark {
  const c = other(ax)
  const at = (Math.max(lo(a, c), lo(b, c)) + Math.min(hi(a, c), hi(b, c))) / 2
  return { axis: ax, from: hi(a, ax), to: lo(b, ax), at }
}

/** The spacing marks where `m` keeps its neighbors' spacing exactly: in both gaps it splits, or in its gap and the pair's. */
function gapsOf(m: SnapBox, others: readonly SnapBox[]): GapMark[] {
  const out: GapMark[] = []
  const eq = (p: number, q: number) => Math.abs(p - q) <= 0.5
  for (const a of ['x', 'y'] as const) {
    const { before, after } = neighbors(m, others, a)
    if (before && after && eq(lo(m, a) - hi(before, a), lo(after, a) - hi(m, a))) {
      out.push(mark(before, m, a), mark(m, after, a))
      continue
    }
    if (before) {
      const far = neighbors(before, others.filter((o) => o !== before && overlap(o, m, other(a))), a).before
      if (far && lo(before, a) - hi(far, a) > 0 && eq(lo(m, a) - hi(before, a), lo(before, a) - hi(far, a))) {
        out.push(mark(far, before, a), mark(before, m, a))
        continue
      }
    }
    if (after) {
      const far = neighbors(after, others.filter((o) => o !== after && overlap(o, m, other(a))), a).after
      if (far && lo(far, a) - hi(after, a) > 0 && eq(lo(after, a) - hi(m, a), lo(far, a) - hi(after, a))) {
        out.push(mark(m, after, a), mark(after, far, a))
      }
    }
  }
  return out
}

/**
 * A move snapped: `bounds` (the selection's box, at the place the pointer
 * says) and `own` (the dragged thing's box there, when several move) are
 * matched against `others` — edges with edges, centers with centers, and
 * the spacing two of them keep — within `reach` canvas units (the snap
 * distance over the zoom). Each axis takes its nearest match.
 */
export function snapMove(bounds: SnapBox, own: SnapBox | null, others: readonly SnapBox[], reach: number): SnapResult {
  const moving = own ? [bounds, own] : [bounds]
  const dx = axisSnap(bounds, moving, others, 'x', reach)
  const dy = axisSnap(bounds, moving, others, 'y', reach)
  const placed = moving.map((b) => shift(b, dx, dy))
  return { dx, dy, guides: guidesOf(placed, others), gaps: gapsOf(placed[0] ?? bounds, others) }
}

/**
 * A width grip's edge snapped: box `b` with its right edge where the
 * pointer says, matched against the upright lines of `others` within
 * `reach`. The width it takes and the guides that show it.
 */
export function snapWidth(b: SnapBox, others: readonly SnapBox[], reach: number): { w: number; guides: SnapGuide[] } {
  let best: number | null = null
  const right = b.x + b.w
  for (const o of others) {
    for (const ol of lines(o, 'x')) {
      if (!matches('end', ol.edge, b, o, 'x')) continue
      const d = ol.v - right
      if (Math.abs(d) <= reach && (best === null || Math.abs(d) < Math.abs(best))) best = d
    }
  }
  const w = b.w + (best ?? 0)
  const sized = { ...b, w }
  const guides = guidesOf([sized], others).filter((g) => g.axis === 'x' && Math.abs(g.at - (sized.x + w)) <= SAME)
  return { w, guides }
}

export type AlignHow = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'

/** The places that line `boxes` up on the selection's bounds: their left, center or right edges, tops, middles or bottoms. */
export function alignBoxes(boxes: readonly (SnapBox & { id: string })[], how: AlignHow): Map<string, MapPoint> {
  const out = new Map<string, MapPoint>()
  if (boxes.length === 0) return out
  const left = Math.min(...boxes.map((b) => b.x))
  const right = Math.max(...boxes.map((b) => b.x + b.w))
  const top = Math.min(...boxes.map((b) => b.y))
  const bottom = Math.max(...boxes.map((b) => b.y + b.h))
  for (const b of boxes) {
    const x = how === 'left' ? left : how === 'right' ? right - b.w : how === 'center' ? (left + right) / 2 - b.w / 2 : b.x
    const y = how === 'top' ? top : how === 'bottom' ? bottom - b.h : how === 'middle' ? (top + bottom) / 2 - b.h / 2 : b.y
    if (x !== b.x || y !== b.y) out.set(b.id, { x, y })
  }
  return out
}

/** The places that space `boxes` evenly along `axis`: the first and last stay, the gaps between them all equal (whole units). */
export function distributeBoxes(boxes: readonly (SnapBox & { id: string })[], axis: Axis): Map<string, MapPoint> {
  const out = new Map<string, MapPoint>()
  if (boxes.length < 3) return out
  const sorted = [...boxes].sort((a, b) => lo(a, axis) - lo(b, axis) || (a.id < b.id ? -1 : 1))
  const first = sorted[0]
  const last = sorted.at(-1)
  if (!first || !last) return out
  const room = hi(last, axis) - lo(first, axis) - sorted.reduce((s, b) => s + len(b, axis), 0)
  const gap = room / (sorted.length - 1)
  let at = lo(first, axis)
  sorted.forEach((b, i) => {
    const v = i === sorted.length - 1 ? lo(b, axis) : Math.round(at)
    at += len(b, axis) + gap
    if (v === lo(b, axis)) return
    out.set(b.id, axis === 'x' ? { x: v, y: b.y } : { x: b.x, y: v })
  })
  return out
}
