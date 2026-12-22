import { MAP_COORD_MAX, type MapPoint } from '../../models/maps/map-doc'

/**
 * Nothing overlaps a part on the canvas: when a part grows into a neighbor
 * (or is placed onto one), that neighbor moves just far enough out of the
 * way, and its neighbors in turn. Only parts push: a loose note is moved off
 * a part, but notes may overlap each other. Pure: rects in (canvas units,
 * measured by the canvas), new places out.
 */

/** A top-level box or note as the canvas drew it. */
export interface CanvasRect {
  id: string
  x: number
  y: number
  w: number
  h: number
  /** A part (a box) pushes; a loose note is only pushed. */
  part: boolean
}

/** The room kept between a part and what it pushed. */
export const CANVAS_GAP = 16

type Box = Pick<CanvasRect, 'x' | 'y' | 'w' | 'h'>

/** Whether `a` comes nearer `b` than the gap (touching at exactly the gap is clear). */
export function crowds(a: Box, b: Box, gap = CANVAS_GAP): boolean {
  return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap
}

type Dir = 'right' | 'left' | 'down' | 'up'

const clampCoord = (v: number) => Math.max(-MAP_COORD_MAX, Math.min(MAP_COORD_MAX, v))

/** `r` slid along `dir` until it crowds none of `obstacles`; its travel. */
function slide(r: Box, dir: Dir, obstacles: readonly Box[], gap: number): { at: MapPoint; travel: number } {
  let x = r.x
  let y = r.y
  // Each step clears one obstacle and only goes one way, so one pass per obstacle is enough.
  for (let i = 0; i <= obstacles.length; i++) {
    const hit = obstacles.find((o) => crowds({ x, y, w: r.w, h: r.h }, o, gap))
    if (!hit) break
    if (dir === 'right') x = hit.x + hit.w + gap
    else if (dir === 'left') x = hit.x - gap - r.w
    else if (dir === 'down') y = hit.y + hit.h + gap
    else y = hit.y - gap - r.h
  }
  return { at: { x: clampCoord(x), y: clampCoord(y) }, travel: Math.abs(x - r.x) + Math.abs(y - r.y) }
}

/**
 * Where `r` goes to crowd none of `obstacles`: where it is when it already
 * does not; else slid away from the first obstacle it crowds — right or
 * left as its left edge lies, down or up as its top edge lies, whichever
 * is the shorter way out.
 */
export function placeClear(r: Box, obstacles: readonly Box[], gap = CANVAS_GAP): MapPoint {
  const hit = obstacles.find((o) => crowds(r, o, gap))
  if (!hit) return { x: r.x, y: r.y }
  const across: Dir = r.x >= hit.x ? 'right' : 'left'
  const along: Dir = r.y >= hit.y ? 'down' : 'up'
  const a = slide(r, across, obstacles, gap)
  const b = slide(r, along, obstacles, gap)
  // A tie goes down: a stack below reads on.
  return (a.travel < b.travel ? a : b).at
}

/**
 * The ids of `rects` a selection box `box` touches (any overlap at all), in
 * the order given: what a drag on the empty canvas selects.
 */
export function rectsTouched(rects: Iterable<CanvasRect>, box: Box): string[] {
  const out: string[] = []
  for (const r of rects) {
    if (r.x < box.x + box.w && box.x < r.x + r.w && r.y < box.y + box.h && box.y < r.y + r.h) out.push(r.id)
  }
  return out
}

/** Tops first, then lefts: the order the canvas is read in. */
function byPlace(a: CanvasRect, b: CanvasRect): number {
  return a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

/**
 * The places that change so no part is crowded. The parts named in `first`
 * keep their places, in that order (a part that just grew or was placed);
 * the other parts, top first, then the notes, each stay where they are when
 * nothing settled before them crowds them, else move just clear of all of
 * those. A part settled is in the way of everything after it; a note is in
 * nobody's way. Returns only the rects that move; none when nothing needs
 * to (so nothing jitters or drifts).
 */
export function settleCanvas(rects: readonly CanvasRect[], first: readonly string[] = [], gap = CANVAS_GAP): Map<string, MapPoint> {
  const byId = new Map(rects.map((r) => [r.id, r]))
  const firstParts = first.map((id) => byId.get(id)).filter((r): r is CanvasRect => r !== undefined && r.part)
  const lead = new Set(firstParts.map((r) => r.id))
  const order = [
    ...firstParts,
    ...rects.filter((r) => r.part && !lead.has(r.id)).sort(byPlace),
    ...rects.filter((r) => !r.part).sort(byPlace),
  ]
  const settled: Box[] = []
  const moved = new Map<string, MapPoint>()
  for (const r of order) {
    const at = placeClear(r, settled, gap)
    let { x, y } = r
    if (at.x !== r.x || at.y !== r.y) {
      // A moved place is whole units: settled again, it stays put.
      // Rounded away from where it was, so it never ends a hair short of clear.
      x = at.x > r.x ? Math.ceil(at.x) : at.x < r.x ? Math.floor(at.x) : r.x
      y = at.y > r.y ? Math.ceil(at.y) : at.y < r.y ? Math.floor(at.y) : r.y
      moved.set(r.id, { x, y })
    }
    if (r.part) settled.push({ x, y, w: r.w, h: r.h })
  }
  return moved
}
