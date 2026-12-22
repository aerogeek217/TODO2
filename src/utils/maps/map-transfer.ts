import { isMapObjectRole, type MapDoc, type MapNode, type MapPoint } from '../../models/maps/map-doc'
import { itemRoots } from './item-selection'
import { clipOf, pasteClip } from './map-clip'
import { removeNode } from './map-edits'

/** Moving things from one map to another, pure: both maps after it. */

type Stored = MapDoc & { id: number }

/** Room left between what a map holds and what arrives beside it. */
const GAP = 60
/** Width a thing with none of its own is taken to have: a box or note, and a table or object. */
const WIDTH = 300
const WIDE = 640

/** A free place on `doc`'s canvas, undrawn: right of everything on it, level with the top. */
function placeBeside(doc: Pick<MapDoc, 'nodes'>): MapPoint {
  const tops = doc.nodes.flatMap((n) => (n.parentId === null && n.at ? [{ at: n.at, w: n.width ?? (n.form === 'grid' || isMapObjectRole(n.role) ? WIDE : WIDTH) }] : []))
  if (tops.length === 0) return { x: 0, y: 0 }
  return { x: Math.round(Math.max(...tops.map((t) => t.at.x + t.w)) + GAP), y: Math.round(Math.min(...tops.map((t) => t.at.y))) }
}

/** The first of `ids` that reads a table (a chart, a board, a comparison) not among them: moved away it would read nothing. */
export function leftReading(doc: Pick<MapDoc, 'nodes'>, ids: readonly string[]): MapNode | undefined {
  return doc.nodes.find((n) => ids.includes(n.id) && n.reads !== undefined && !ids.includes(n.reads))
}

/**
 * `ids` of `from` moved to `to`: things of the canvas beside what is there,
 * laid out as they were; items (or a mix) last in its Unsorted. They keep
 * everything but the lines to what stays, a row its table's cells; a task
 * stays a task. Null when there is no
 * room for them there.
 */
export function moveToMap(from: Stored, to: Stored, ids: readonly string[]): { from: MapDoc; to: MapDoc; ids: string[] } | null {
  const roots = itemRoots(from, ids)
  const byId = new Map(from.nodes.map((n) => [n.id, n]))
  const things = roots.every((id) => { const n = byId.get(id); return n?.parentId === null && n.at !== undefined })
  const clip = clipOf(from, roots, !things, { w: 0, h: 0 })
  if (!clip) return null
  const out = pasteClip(to, clip, things ? { at: placeBeside(to) } : { into: null }, () => true)
  if (out.ids.length === 0) return null
  return { from: roots.reduce<MapDoc>((d, id) => removeNode(d, id), from), to: out.doc, ids: out.ids }
}
