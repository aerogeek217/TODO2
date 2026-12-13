import { isMapLinkSide, type MapLinkSide, type MapPoint } from '../../models/maps/map-doc'
import type { LinkEnds } from '../../utils/maps/link-path'
import { BOX_ATTR, NODE_ATTR, OBJECT_ATTR, RUN_ATTR, TOP_ATTR, UNSORTED_ATTR, WORDS_ATTR, nodeIdOf } from './canvas-context'

/**
 * Where a line meets a node drawn on the canvas, read from the page: the
 * node's own box (moved by a drag's transform, a push's glide or a zoom, it
 * is where it is drawn now), turned into canvas units by the scaled layer's
 * origin and the zoom.
 *
 * - An item in a stack: past its words (and the notes glyph or folded count
 *   after them) on their last line, and before its first glyph. A grid
 *   row's right end is the table's right edge, past the row's own cells.
 * - A note, or a box (a part, folded or not): its left and right edges, by
 *   its title (a note's first lines), and the middles of its top and bottom
 *   as drawn (under a part's + line while it shows).
 *   A part's heading row in a grid: its left end and the table's right edge.
 * - A line of the Unsorted strip, which floats over the canvas: the strip's
 *   left edge, beside the line (kept inside the strip as it scrolls).
 */

/** Room between the words and the dot, and between an edge and a line's end (canvas units). */
const PAST_WORDS = 7
const BEFORE_GLYPH = 5
const OFF_EDGE = 3
/** A note's line meets it within its first lines, not halfway down a tall note. */
const NOTE_REACH = 46

const quote = (id: string) => id.replace(/["\\]/g, '\\$&')

/** The drawn element of node `id`: on the canvas, else in the Unsorted strip. */
export function nodeElement(world: HTMLElement, strip: HTMLElement | null, id: string): HTMLElement | null {
  const sel = `[${NODE_ATTR}="${quote(id)}"]`
  return world.querySelector<HTMLElement>(sel) ?? strip?.querySelector<HTMLElement>(sel) ?? null
}

/** How far outside a node's edge (screen pixels) a handle's middle sits: half its target, so it covers nothing of the node. */
const HANDLE_OUT = 11

/** A node's edges where lines meet it, in client pixels, and how far from each a line's end sits (canvas units). */
interface NodeEdges {
  left: { x: number; y: number }
  right: { x: number; y: number }
  /** A box or a note: above and below it, at its middle. */
  top?: { x: number; y: number }
  bottom?: { x: number; y: number }
  /** Room between each edge and a line's end: before an item's glyph, past its words, off a box's edge. */
  gapLeft: number
  gapRight: number
  /** An item's row: how far right it runs (a loop goes round it). */
  edge?: number
}

/** Whether node element `el` meets lines on all four sides: a part's box (with its title) or a note, not a line of a stack or a grid. */
function fourSided(el: HTMLElement): boolean {
  return el.hasAttribute('data-canvas-note') || (el.hasAttribute(BOX_ATTR) && el.querySelector(':scope > header') !== null)
}

/** Node element `el`'s edges, in client pixels. */
function edgesOf(el: HTMLElement, zoom: number): NodeEdges {
  const strip = el.closest<HTMLElement>(`[${UNSORTED_ATTR}]`)
  if (strip) {
    const s = strip.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    const y = Math.min(Math.max(r.top + r.height / 2, s.top + 12), s.bottom - 12)
    return { left: { x: s.left, y }, right: { x: s.left, y }, gapLeft: OFF_EDGE, gapRight: -OFF_EDGE }
  }
  const r = el.getBoundingClientRect()
  if (el.hasAttribute(BOX_ATTR) || el.hasAttribute('data-canvas-note')) {
    const head = el.hasAttribute(BOX_ATTR) ? el.querySelector(':scope > header')?.getBoundingClientRect() : undefined
    const cy = head ? head.top + head.height / 2 : r.top + Math.min(r.height, NOTE_REACH * zoom) / 2
    // A heading row leaves at the table's right edge, past its own cells, as an item's row does.
    const right = el.closest('table')?.getBoundingClientRect().right ?? r.right
    const out: NodeEdges = { left: { x: r.left, y: cy }, right: { x: right, y: cy }, gapLeft: OFF_EDGE, gapRight: OFF_EDGE }
    if (fourSided(el)) {
      // The box as drawn: while its + line shows (the part pointed at or selected), its bottom is under it, so a
      // line into the bottom meets the edge that is seen (the + line is still no part of its measured size).
      const cx = r.left + r.width / 2
      out.top = { x: cx, y: r.top }
      out.bottom = { x: cx, y: r.bottom }
    }
    return out
  }
  const words = el.querySelector<HTMLElement>(`[${WORDS_ATTR}]`)
  const lines = words ? textLines(words) : []
  const first = lines[0] ?? r
  const last = lines.at(-1) ?? r
  // What follows the words on their line (the folded count, the notes glyph) is passed too. Words cut with an
  // ellipsis (a grid's Item cell) end where they are cut.
  let right = words ? Math.min(last.right, words.getBoundingClientRect().right) : last.right
  const pass = (from: Element | null | undefined) => {
    for (let next = from; next; next = next.nextElementSibling) {
      const b = next.getBoundingClientRect()
      if (b.width > 0 && b.top < last.bottom && b.bottom > last.top) right = Math.max(right, b.right)
    }
  }
  pass(words?.nextElementSibling)
  // The words' run (words, task square, date mark) is followed by the folded count and the notes glyph.
  const run = words?.parentElement?.hasAttribute(RUN_ATTR) ? words.parentElement : null
  if (run) pass(run.nextElementSibling)
  // A grid row leaves at the table's right edge, never across its own cells.
  const table = el.closest('table')
  if (table) right = table.getBoundingClientRect().right
  const glyph = el.firstElementChild?.getBoundingClientRect() ?? r
  return {
    left: { x: glyph.left, y: first.top + first.height / 2 },
    right: { x: right, y: last.top + last.height / 2 },
    gapLeft: BEFORE_GLYPH,
    gapRight: PAST_WORDS,
    edge: r.right,
  }
}

/** Node element `el`'s ends, in canvas units (`world`: the scaled layer). */
export function anchorsOf(el: HTMLElement, world: HTMLElement, zoom: number): LinkEnds {
  const o = world.getBoundingClientRect()
  const at = (p: { x: number; y: number }): MapPoint => ({ x: (p.x - o.left) / zoom, y: (p.y - o.top) / zoom })
  const e = edgesOf(el, zoom)
  const l = at(e.left)
  const r = at(e.right)
  const ends: LinkEnds = { left: { x: l.x - e.gapLeft, y: l.y }, right: { x: r.x + e.gapRight, y: r.y } }
  if (e.top && e.bottom) {
    const t = at(e.top)
    const b = at(e.bottom)
    ends.top = { x: t.x, y: t.y - OFF_EDGE }
    ends.bottom = { x: b.x, y: b.y + OFF_EDGE }
  }
  if (e.edge !== undefined) ends.edge = at({ x: e.edge, y: 0 }).x
  return ends
}

/** One of a node's handles: its side and where its middle sits (canvas units). */
interface HandleSpot {
  side: MapLinkSide
  x: number
  y: number
}

/**
 * Where node element `el`'s handles sit, in canvas units: just outside each
 * side a line meets it on (left and right for a line of a stack or a grid,
 * all four for a box or a note; an Unsorted line's at the strip's edge),
 * `HANDLE_OUT` screen pixels out, so a handle covers nothing of the node.
 */
export function handleSpots(el: HTMLElement, world: HTMLElement, zoom: number): HandleSpot[] {
  const o = world.getBoundingClientRect()
  const at = (x: number, y: number, side: MapLinkSide): HandleSpot => ({ side, x: (x - o.left) / zoom, y: (y - o.top) / zoom })
  const e = edgesOf(el, zoom)
  if (el.closest(`[${UNSORTED_ATTR}]`)) return [at(e.left.x - HANDLE_OUT, e.left.y, 'left')]
  if (!el.hasAttribute(BOX_ATTR) && !el.hasAttribute('data-canvas-note')) {
    // A line of a stack or a grid: at its row's two ends (a grid row's right past the table), never over its
    // words, its empty row (a press there drags it) or another cell.
    const r = el.getBoundingClientRect()
    const right = el.closest('table')?.getBoundingClientRect().right ?? r.right
    return [at(r.left - HANDLE_OUT, e.left.y, 'left'), at(right + HANDLE_OUT, e.right.y, 'right')]
  }
  const spots = [at(e.left.x - HANDLE_OUT, e.left.y, 'left'), at(e.right.x + HANDLE_OUT, e.right.y, 'right')]
  if (e.top && e.bottom) {
    // Below the box as drawn, its + line too when it shows: never over it.
    spots.push(at(e.top.x, e.top.y - HANDLE_OUT, 'top'), at(e.bottom.x, e.bottom.y + HANDLE_OUT, 'bottom'))
  }
  return spots
}

/** Marks a node's handle (its node's id in `data-node`, its side in `data-side`). */
export const HANDLE_ATTR = 'data-map-link-handle'

/**
 * What a press at a client point on a handle of node `handleNode` goes to
 * instead, when the handle sits over another thing's content: the element
 * of that other thing under the point (a neighbor's title, row or frame,
 * or the Unsorted strip), so a neighbor can always be clicked and dragged.
 * Null when the point is over the empty canvas, a line, or the handle's own
 * node or what holds it (an item's handle over its own part's padding).
 */
export function yieldsTo(viewport: HTMLElement, clientX: number, clientY: number, handleNode: string): Element | null {
  const world = viewport.querySelector<HTMLElement>('[data-canvas-world]')
  const strip = viewport.querySelector<HTMLElement>(`[${UNSORTED_ATTR}]`)
  const own = world ? nodeElement(world, strip, handleNode) : null
  const ownHome = own?.closest(`[${TOP_ATTR}], [${UNSORTED_ATTR}]`) ?? null
  for (const el of document.elementsFromPoint(clientX, clientY)) {
    if (!viewport.contains(el) || el.closest('[data-map-links]')) continue
    const home = el.closest(`[${TOP_ATTR}], [${UNSORTED_ATTR}]`)
    return home !== null && home !== ownHome ? el : null
  }
  return null
}

/** The node under a client point, past the lines' layer (its handles and grips): what a press there sat on. */
export function nodeUnder(viewport: HTMLElement, clientX: number, clientY: number): string | null {
  for (const el of document.elementsFromPoint(clientX, clientY)) {
    if (!viewport.contains(el) || el.closest('[data-map-links]')) continue
    return nodeIdOf(el)
  }
  return null
}

/**
 * What a line let go at a client point would end on: a node's handle (that
 * node, kept to that side), else the node under the point (its side chosen),
 * else nothing.
 */
export function dropTargetAt(viewport: HTMLElement, clientX: number, clientY: number): { node: string; side: MapLinkSide | null } | null {
  for (const el of document.elementsFromPoint(clientX, clientY)) {
    if (!viewport.contains(el)) continue
    const handle = el.closest<HTMLElement>(`[${HANDLE_ATTR}]`)
    const node = handle?.dataset.node
    const side = handle?.dataset.side
    if (handle && !handle.hidden && node && isMapLinkSide(side)) return { node, side }
    break
  }
  const node = nodeIdAt(viewport, clientX, clientY)
  return node === null ? null : { node, side: null }
}

/** The boxes of the lines the words' text runs over (a field, or blank words: the element's own box). */
function textLines(words: HTMLElement): DOMRect[] {
  if (!(words instanceof HTMLTextAreaElement) && words.textContent !== '') {
    const range = document.createRange()
    range.selectNodeContents(words)
    const rects = [...range.getClientRects()].filter((b) => b.width > 0)
    if (rects.length > 0) return rects
  }
  return [words.getBoundingClientRect()]
}

/**
 * The node a pointer at a client point is over, on the canvas or in Unsorted
 * (none over a menu, the zoom readout, the tool palette or a line's bar). An
 * object (a timeline, a chart) is named too, so a line pointed at one can
 * say why it won't go.
 */
function nodeIdAt(viewport: HTMLElement, clientX: number, clientY: number): string | null {
  for (const el of document.elementsFromPoint(clientX, clientY)) {
    if (!viewport.contains(el)) continue
    if (el.closest('[data-canvas-zoom], [data-map-link-label], [data-canvas-tools], [data-map-action-bar]')) return null
    const object = el.closest(`[${OBJECT_ATTR}]`)
    if (object) return object.getAttribute(OBJECT_ATTR)
    // A grid's row counts as its item, any cell of it.
    const node = nodeIdOf(el)
    if (node !== null) return node
  }
  return null
}
