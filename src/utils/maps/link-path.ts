import type { MapLinkSide, MapPoint } from '../../models/maps/map-doc'

/**
 * The shape of a line on the canvas (board 2), in canvas units: a curve
 * that leaves one node from a side and lands on the other's, flat where it
 * meets each end.
 */

/**
 * Where a line may meet a node: before it (its glyph, a box's or a note's
 * left edge) and after it (past the words, the right edge); a box and a
 * note also above and below it.
 */
export interface LinkEnds {
  left: MapPoint
  right: MapPoint
  top?: MapPoint
  bottom?: MapPoint
  /** How far right the node's own line reaches (an item's row runs to its box's edge): a loop goes round it. */
  edge?: number
}

/** The sides a line's ends keep to (absent: chosen by where the other end lies). */
interface LinkSides {
  from?: MapLinkSide
  to?: MapLinkSide
}

interface LinkShape {
  /** The path's `d`. */
  d: string
  start: MapPoint
  end: MapPoint
  /** The sides it leaves from and lands on. */
  fromSide: MapLinkSide
  toSide: MapLinkSide
  /** The arrowhead's `d` at `end`, pointing the way the line arrives. */
  head: string
  /** The arrowhead's `d` at `start`, pointing into the node it leaves (a line with heads at both ends). */
  startHead: string
  /** The middle of the curve, where its label sits. */
  middle: MapPoint
  /** The point a fraction `t` of the way along the curve (a label moved off another's place). */
  pointAt: (t: number) => MapPoint
}

/** How far past the one end the other must start for the line to land on its facing side. */
const REACH = 24
/** A flat stretch at each end: the least pull of a control point. */
const PULL = 40
/** How far a loop runs past the nodes it goes round. */
const LOOP_CLEAR = 12
/** The arrowhead's length and half-width. */
const HEAD_LENGTH = 7
const HEAD_HALF = 4.5

/** Each side's outward direction. */
const OUT: Readonly<Record<MapLinkSide, MapPoint>> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
}

const r1 = (n: number) => Math.round(n * 10) / 10
const pt = (p: MapPoint) => `${r1(p.x)} ${r1(p.y)}`

/** The sides of `ends` a line may meet: left and right always, top and bottom for a box or a note. */
function sidesOf(ends: LinkEnds): MapLinkSide[] {
  return ends.top && ends.bottom ? ['left', 'right', 'top', 'bottom'] : ['left', 'right']
}

/** Where `ends` meets a line on `side`; a side it has not (an item's top), none. */
function pointOn(ends: LinkEnds, side: MapLinkSide): MapPoint | undefined {
  return ends[side]
}

/** A head at `tip` for a line arriving there travelling `d` (a unit along an axis). */
function headAt(tip: MapPoint, d: MapPoint): string {
  const perp = { x: Math.abs(d.y), y: Math.abs(d.x) }
  const back = { x: tip.x - d.x * HEAD_LENGTH, y: tip.y - d.y * HEAD_LENGTH }
  return `M${pt({ x: back.x - perp.x * HEAD_HALF, y: back.y - perp.y * HEAD_HALF })}L${pt(tip)}L${pt({ x: back.x + perp.x * HEAD_HALF, y: back.y + perp.y * HEAD_HALF })}`
}

/** The side of `ends` nearest point `p`. */
function nearestSide(ends: LinkEnds, p: MapPoint): MapLinkSide {
  let best: MapLinkSide = 'left'
  let far = Infinity
  for (const side of sidesOf(ends)) {
    const q = pointOn(ends, side)
    if (!q) continue
    const d = Math.hypot(q.x - p.x, q.y - p.y)
    if (d < far) {
      far = d
      best = side
    }
  }
  return best
}

/** The vertical span of `ends`: a box's or note's top to bottom, a line's middle alone. */
function spanY(ends: LinkEnds): { min: number; max: number } {
  return ends.top && ends.bottom ? { min: ends.top.y, max: ends.bottom.y } : { min: ends.left.y, max: ends.left.y }
}

/**
 * Whether `side` of `own` faces away from `other`: `other` lies wholly
 * beyond `own`'s opposite edge (a bottom side with the other node wholly
 * above it), so a line kept to that side would turn back through `own`'s
 * own content.
 */
function facesAway(side: MapLinkSide, own: LinkEnds, other: LinkEnds): boolean {
  if (side === 'right') return other.right.x <= own.left.x
  if (side === 'left') return other.left.x >= own.right.x
  const a = spanY(own)
  const b = spanY(other)
  return side === 'bottom' ? b.max <= a.min : b.min >= a.max
}

/**
 * The line from `from` to `to`. With no sides asked for it leaves from past
 * `from`'s words and lands on `to`'s left when `to` lies to the right; on
 * `to`'s right, leaving `from` on its left, when `to` lies wholly to the left
 * (so it never crosses its own item's words); between two boxes or notes one
 * wholly above the other, from the bottom of the upper to the top of the
 * lower; else it loops out to the right and lands past `to`'s words. A side
 * asked for (`sides`) is kept; one asked for alone, the other end's chosen,
 * is not when it faces away from the other end (the line would turn back
 * through its own node's content: it is drawn as if none were asked for);
 * the other end then takes its side nearest it.
 */
export function linkShape(from: LinkEnds, to: LinkEnds, sides: LinkSides = {}): LinkShape {
  let start: MapPoint
  let end: MapPoint
  let c1: MapPoint
  let c2: MapPoint
  let fromSide: MapLinkSide
  let toSide: MapLinkSide
  const askedFrom = sides.from && pointOn(from, sides.from) ? sides.from : undefined
  const askedTo = sides.to && pointOn(to, sides.to) ? sides.to : undefined
  // Both sides chosen (dropped on a handle): kept whatever. One alone that faces away: drawn as if none were asked.
  const both = askedFrom !== undefined && askedTo !== undefined
  const fixedFrom = askedFrom && (both || !facesAway(askedFrom, from, to)) ? askedFrom : undefined
  const fixedTo = askedTo && (both || !facesAway(askedTo, to, from)) ? askedTo : undefined
  if (fixedFrom || fixedTo) {
    // A side kept: the other end's nearest side, and a curve leaving each side straight out.
    fromSide = fixedFrom ?? nearestSide(from, pointOn(to, fixedTo ?? 'left') ?? to.left)
    toSide = fixedTo ?? nearestSide(to, pointOn(from, fromSide) ?? from.right)
    start = pointOn(from, fromSide) ?? from.right
    end = pointOn(to, toSide) ?? to.left
    const dist = Math.hypot(end.x - start.x, end.y - start.y)
    const a = OUT[fromSide]
    const b = OUT[toSide]
    const k1 = Math.max(PULL, Math.abs((end.x - start.x) * a.x + (end.y - start.y) * a.y) / 2, dist / 4)
    const k2 = Math.max(PULL, Math.abs((start.x - end.x) * b.x + (start.y - end.y) * b.y) / 2, dist / 4)
    c1 = { x: start.x + a.x * k1, y: start.y + a.y * k1 }
    c2 = { x: end.x + b.x * k2, y: end.y + b.y * k2 }
  } else if (to.left.x >= from.right.x + REACH) {
    start = from.right
    end = to.left
    const k = Math.max(PULL, (end.x - start.x) / 2)
    c1 = { x: start.x + k, y: start.y }
    c2 = { x: end.x - k, y: end.y }
    fromSide = 'right'
    toSide = 'left'
  } else if (to.right.x + REACH <= from.left.x) {
    start = from.left
    end = to.right
    const k = Math.max(PULL, (start.x - end.x) / 2)
    c1 = { x: start.x - k, y: start.y }
    c2 = { x: end.x + k, y: end.y }
    fromSide = 'left'
    toSide = 'right'
  } else if (from.top && from.bottom && to.top && to.bottom && (to.top.y >= from.bottom.y + REACH || to.bottom.y + REACH <= from.top.y)) {
    // Two boxes or notes, one wholly above the other: straight down (or up) between them.
    const down = to.top.y >= from.bottom.y + REACH
    start = down ? from.bottom : from.top
    end = down ? to.top : to.bottom
    const k = Math.max(PULL, Math.abs(end.y - start.y) / 2)
    const s = down ? 1 : -1
    c1 = { x: start.x, y: start.y + s * k }
    c2 = { x: end.x, y: end.y - s * k }
    fromSide = down ? 'bottom' : 'top'
    toSide = down ? 'top' : 'bottom'
  } else {
    start = from.right
    end = to.right
    // The loop's farthest point (the curve's middle) clears both nodes' lines, more for ends far apart.
    const reach = Math.max(start.x, end.x, from.edge ?? start.x, to.edge ?? end.x) + LOOP_CLEAR + Math.min(60, Math.abs(end.y - start.y) * 0.15)
    const bulge = (reach - 0.125 * (start.x + end.x)) / 0.75
    c1 = { x: bulge, y: start.y }
    c2 = { x: bulge, y: end.y }
    fromSide = 'right'
    toSide = 'right'
  }
  const pointAt = (t: number): MapPoint => {
    const u = 1 - t
    const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
    return { x: a * start.x + b * c1.x + c * c2.x + d * end.x, y: a * start.y + b * c1.y + c * c2.y + d * end.y }
  }
  const inTo = OUT[toSide]
  const inFrom = OUT[fromSide]
  return {
    d: `M${pt(start)}C${pt(c1)} ${pt(c2)} ${pt(end)}`,
    start,
    end,
    fromSide,
    toSide,
    head: headAt(end, { x: -inTo.x, y: -inTo.y }),
    startHead: headAt(start, { x: -inFrom.x, y: -inFrom.y }),
    middle: pointAt(0.5),
    pointAt,
  }
}
