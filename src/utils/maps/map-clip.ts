import type { MapDoc, MapNode, MapPoint } from '../../models/maps/map-doc'
import { duplicateSelection } from './map-duplicate'
import { setNodeFolded } from './map-edits'
import { mapAsText, type MapTextOptions } from './map-text'
import { childrenOf } from './outline'

/**
 * What Copy puts on the clipboard beside its text, and what Paste makes of
 * it: boxes, notes and objects of the canvas, or items picked in them, whole
 * (details, dates, types, tables, the lines between them), for this map or
 * another. Pure; a clip off the clipboard is read by `data/maps/map-clip-read`.
 */
export const MAP_CLIP_MIME = 'application/x-todo2-map-things'

export interface MapClip {
  version: 1
  /** The map copied from: its id and when it was made (an id alone may be another database's). */
  map: { id: number; made: number }
  /** What was copied, by node id. */
  roots: string[]
  /** Items picked (they go into a box or Unsorted), not things of the canvas. */
  items: boolean
  /** The box or line all the items were in; null for several, and for Unsorted. */
  from: string | null
  /** The items' own cells, by item then column: a node with no table round it holds none. */
  cells: Record<string, Record<string, string>>
  /** The room the things copied take (canvas units). */
  size: { w: number; h: number }
  /** The roots at the top level, what they hold, and the tables a view among them reads. */
  nodes: MapNode[]
  links: MapDoc['links']
}

type Source = Pick<MapDoc, 'nodes' | 'links' | 'createdAt'> & { id: number }

/**
 * Which tasks of `clip` are tasks again where it is pasted: those of a map
 * of these (`maps`) that sit on none of them now, as after a Cut.
 */
export function homelessTasks(clip: MapClip, maps: readonly Source[], live: (taskId: number) => boolean): (taskId: number) => boolean {
  if (!maps.some((m) => isFrom(clip, m))) return () => false
  const held = new Set(maps.flatMap((m) => m.nodes.map((n) => n.taskId)))
  return (id) => !held.has(id) && live(id)
}

/** `ids` of `doc` as a clip: canvas things, or with `items` the items picked (one inside another goes with it). Null when there is nothing. */
export function clipOf(doc: Source, ids: readonly string[], items: boolean, size: { w: number; h: number }): MapClip | null {
  const byId = new Map(doc.nodes.map((n) => [n.id, n]))
  const wanted = new Set(ids)
  const inside = (n: MapNode): boolean => {
    const seen = new Set<string>()
    for (let p = n.parentId; p !== null && !seen.has(p); p = byId.get(p)?.parentId ?? null) {
      if (wanted.has(p)) return true
      seen.add(p)
    }
    return false
  }
  const roots = [...wanted].flatMap((id) => {
    const n = byId.get(id)
    return n && !inside(n) && (items || (n.parentId === null && n.at !== undefined)) ? [n] : []
  })
  if (roots.length === 0) return null

  const nodes = new Map<string, MapNode>()
  const take = (n: MapNode) => {
    if (nodes.has(n.id)) return
    nodes.set(n.id, n)
    for (const c of childrenOf(doc, n.id)) take(c)
  }
  // Items stand at the top level of their clip, one under another: read in order, and placed as Paste needs them.
  roots.forEach((n, i) => {
    take(n)
    if (items) nodes.set(n.id, { ...n, parentId: null, order: i, at: { x: 0, y: i } })
  })
  const copied = new Set(nodes.keys())
  for (const n of [...nodes.values()]) {
    for (const id of [n.reads, ...(n.shows?.parts ?? [])]) {
      const read = id === undefined ? undefined : byId.get(id)
      if (read && read.parentId === null) take(read)
    }
  }
  const parent = roots[0]?.parentId ?? null
  return {
    version: 1,
    map: { id: doc.id, made: doc.createdAt.getTime() },
    roots: roots.map((n) => n.id),
    items,
    from: items && roots.every((n) => n.parentId === parent) ? parent : null,
    cells: items ? Object.fromEntries(roots.flatMap((n) => (n.cells ? [[n.id, n.cells]] : []))) : {},
    size,
    nodes: [...nodes.values()],
    links: doc.links.filter((l) => copied.has(l.from) && copied.has(l.to)),
  }
}

/** A clip as the text another app gets: its outline (`mapAsText`); for objects alone, their names. */
export function clipText(clip: MapClip, opts: MapTextOptions): string {
  const roots = new Set(clip.roots)
  const read = clip.nodes.filter((n) => n.parentId !== null || roots.has(n.id))
  const text = mapAsText({ nodes: read, links: clip.links }, opts)
  if (text === '') return `${clip.nodes.filter((n) => roots.has(n.id)).map((n) => n.text.trim() || 'Untitled').join('\n')}\n`
  return clip.items ? text.replace(/\n{2,}/g, '\n') : text
}

/** Whether `clip` was copied from `doc` itself. */
function isFrom(clip: MapClip, doc: Source): boolean {
  return clip.map.id === doc.id && clip.map.made === doc.createdAt.getTime()
}

/**
 * `clip` pasted: its canvas things with their top left at `at`, laid out as
 * they were; its items last in `into` (null: Unsorted), which opens. All of
 * it new, tasks as plain items but those `keepTask` names (`duplicateSelection`). A view pasted without
 * its table goes on reading it on the map it is from, and reads nothing on
 * another. A row's cells stay when it is pasted in its own table.
 */
export function pasteClip(doc: MapDoc & { id: number }, clip: MapClip, to: { at: MapPoint } | { into: string | null }, keepTask?: (taskId: number) => boolean): { doc: MapDoc; ids: string[]; notice?: string } {
  const roots = clip.nodes.filter((n) => clip.roots.includes(n.id))
  const home = isFrom(clip, doc)
  const places = new Map<string, MapPoint>()
  if ('at' in to) {
    const x = Math.min(...roots.map((n) => n.at?.x ?? 0))
    const y = Math.min(...roots.map((n) => n.at?.y ?? 0))
    for (const n of roots) places.set(n.id, { x: Math.round((n.at?.x ?? 0) - x + to.at.x), y: Math.round((n.at?.y ?? 0) - y + to.at.y) })
  }
  const out = duplicateSelection(doc, clip.roots, { places, from: { nodes: clip.nodes, links: clip.links, foreign: !home }, keepTask })
  if (out.ids.length === 0 || 'at' in to) return out

  const { into } = to
  const made = new Map(out.ids.map((id, i) => [id, i]))
  const columns = home && into !== null && into === clip.from ? doc.nodes.find((n) => n.id === into)?.columns ?? [] : []
  const last = childrenOf(doc, into).reduce((m, n) => Math.max(m, n.order + 1), 0)
  const nodes = out.doc.nodes.map((n) => {
    const i = made.get(n.id)
    if (i === undefined) return n
    const { at: _at, width: _width, cells: _cells, ...rest } = n
    void _at
    void _width
    void _cells
    const held = clip.cells[clip.roots[i] ?? ''] ?? {}
    const cells = Object.fromEntries(columns.flatMap((c) => (held[c.id] ? [[c.id, held[c.id] ?? '']] : [])))
    return { ...rest, parentId: into, order: last + i, ...(Object.keys(cells).length > 0 ? { cells } : {}) }
  })
  const pasted = { ...out.doc, nodes }
  return { doc: into === null ? pasted : setNodeFolded(pasted, into, false), ids: out.ids }
}
