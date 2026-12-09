import type { MapDoc, MapPoint } from '../../models/maps/map-doc'
import { addNode, moveNode } from './map-edits'
import { childrenOf, outlineTop } from './outline'

/**
 * The canvas's own edits, each pure over the map document and built on
 * `map-edits`: places written after a push or a drop, notes grouped into a
 * part, and a node put into Unsorted at a place in its list.
 */

/** The map with each top-level placed node in `moves` at its new place; the same map when none changes. */
export function setPlaces(doc: MapDoc, moves: ReadonlyMap<string, MapPoint>): MapDoc {
  let changed = false
  const nodes = doc.nodes.map((n) => {
    const to = moves.get(n.id)
    if (!to || n.parentId !== null || n.at === undefined || (n.at.x === to.x && n.at.y === to.y)) return n
    changed = true
    return { ...n, at: { x: to.x, y: to.y } }
  })
  return changed ? { ...doc, nodes } : doc
}

/**
 * The top-level placed nodes `ids` (parts, notes, timelines) each moved by
 * `dx`, `dy` canvas units; the same map when nothing named is placed or the
 * move is nothing.
 */
export function nudgePlaces(doc: MapDoc, ids: Iterable<string>, dx: number, dy: number): MapDoc {
  if (dx === 0 && dy === 0) return doc
  const wanted = new Set(ids)
  const moves = new Map<string, MapPoint>()
  for (const n of doc.nodes) {
    if (!wanted.has(n.id) || n.parentId !== null || n.at === undefined) continue
    moves.set(n.id, { x: Math.round(n.at.x + dx), y: Math.round(n.at.y + dy) })
  }
  return setPlaces(doc, moves)
}

/**
 * Loose note `id` made an item under the note just before it in reading
 * order (the outline's Tab), last among that note's items, with everything
 * under it; the same map when the node before it is not a note (a part, or
 * nothing) or `id` is not a loose note.
 */
export function noteUnderPrevious(doc: MapDoc, id: string): MapDoc {
  const placed = outlineTop(doc).placed
  const i = placed.findIndex((n) => n.id === id)
  const node = placed[i]
  const before = i > 0 ? placed[i - 1] : undefined
  if (!node || node.role !== 'item' || !before || before.role !== 'item') return doc
  return moveNode(doc, id, { parentId: before.id })
}

/**
 * The loose notes `ids` (top-level placed items; anything else named is
 * left out) grouped into a new part where the first of them sat (their
 * least left and least top), holding them in reading order. The new part's
 * id, or null (the same map) when fewer than one note is named.
 */
export function groupIntoPart(doc: MapDoc, ids: readonly string[]): { doc: MapDoc; id: string | null } {
  const wanted = new Set(ids)
  const notes = outlineTop(doc).placed.filter((n) => wanted.has(n.id) && n.role === 'item')
  if (notes.length === 0) return { doc, id: null }
  const at = {
    x: Math.min(...notes.map((n) => n.at?.x ?? 0)),
    y: Math.min(...notes.map((n) => n.at?.y ?? 0)),
  }
  const made = addNode(doc, { parentId: null, role: 'part', at })
  if (!made.id) return { doc, id: null }
  const partId = made.id
  const next = notes.reduce((d, n, i) => moveNode(d, n.id, { parentId: partId, index: i }), made.doc)
  return { doc: next, id: partId }
}

/**
 * Node `id` (with everything under it) put into Unsorted at `index` in its
 * list (past the end: last). Its place on the canvas goes.
 */
export function putInUnsorted(doc: MapDoc, id: string, index: number): MapDoc {
  const unsorted = outlineTop(doc).unsorted.filter((n) => n.id !== id)
  const before = unsorted[index]
  const top = childrenOf(doc, null).filter((n) => n.id !== id)
  const at = before ? top.findIndex((n) => n.id === before.id) : top.length
  return moveNode(doc, id, { parentId: null, index: at < 0 ? top.length : at, at: null })
}
