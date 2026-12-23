import { isMapObjectRole, type MapDoc, type MapNode, type MapPoint } from '../../models/maps/map-doc'
import { itemRoots } from './item-selection'
import { clipOf, pasteClip } from './map-clip'
import { branchIds, removeNode, setNodeFolded } from './map-edits'
import { parentsOf } from './map-links'
import { plural } from '../text'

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

/** How many lines join what `ids` name (with all it holds) to what stays: moved or cut away, they go. */
function linesToOthers(doc: Pick<MapDoc, 'nodes' | 'links'>, ids: readonly string[]): number {
  const going = new Set(ids.flatMap((id) => [...branchIds(doc, id)]))
  return doc.links.filter((l) => going.has(l.from) !== going.has(l.to)).length
}

/** What a move or a cut of `ids` adds to its step's words: how many lines went; nothing when none did. */
export function linesGone(doc: Pick<MapDoc, 'nodes' | 'links'>, ids: readonly string[]): string {
  const lines = linesToOthers(doc, ids)
  return lines === 0 ? '' : ` (${plural(lines, 'line')} removed)`
}

/**
 * `ids` of `from` moved to `to`: last in its box `into`, which opens; with
 * none, things of the canvas beside what is there, laid out as they were,
 * and items (or a mix) last in its Unsorted. They keep
 * everything but the lines to what stays, a row its table's cells; a task
 * stays a task. Null when there is no
 * room for them there.
 */
export function moveToMap(from: Stored, to: Stored, ids: readonly string[], into?: string): { from: MapDoc; to: MapDoc; ids: string[] } | null {
  const roots = itemRoots(from, ids)
  const byId = new Map(from.nodes.map((n) => [n.id, n]))
  // An object is never in a box.
  if (into !== undefined && (to.nodes.find((n) => n.id === into)?.role !== 'part' || roots.some((id) => isMapObjectRole(byId.get(id)?.role ?? 'item')))) return null
  const things = into === undefined && roots.every((id) => { const n = byId.get(id); return n?.parentId === null && n.at !== undefined })
  const clip = clipOf(from, roots, !things, { w: 0, h: 0 })
  if (!clip) return null
  const out = pasteClip(to, clip, things ? { at: placeBeside(to) } : { into: into ?? null }, () => true)
  if (out.ids.length === 0) return null
  const opened = into === undefined ? out.doc : parentsOf(out.doc, into).reduce<MapDoc>((d, n) => setNodeFolded(d, n.id, false), out.doc)
  return { from: roots.reduce<MapDoc>((d, id) => removeNode(d, id), from), to: opened, ids: out.ids }
}
